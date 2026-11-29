import JSZip from 'jszip';
import type {
  GradientCategoryNote,
  GradientCategoryNotes,
  SavedGradient,
} from '../types/flame';
import { parseMapGradient } from './gradient';

const MAX_NOTE_CHARS = 24000;

export interface ImportedGradientBatch {
  gradients: SavedGradient[];
  notesByCategory: GradientCategoryNotes;
  categories: string[];
  skippedCount: number;
  hadZip: boolean;
}

interface RawMapSource {
  path: string;
  filename: string;
  category: string;
  readText: () => Promise<string>;
}

interface RawNoteSource {
  filename: string;
  category: string | null;
  scopeCategories?: Set<string>;
  readText: () => Promise<string>;
}

function sanitizeCategoryName(raw: string): string {
  const cleaned = raw.trim().slice(0, 64);
  return cleaned || 'Imported';
}

function isMacOsJunkPath(normalizedPath: string): boolean {
  const parts = normalizedPath.split('/').filter(Boolean);
  if (parts.length === 0) return true;
  if (parts.some((p) => p === '__MACOSX')) return true;
  const leaf = parts[parts.length - 1];
  return leaf.startsWith('._') || leaf === '.DS_Store';
}

function extractParentFolder(normalizedPath: string): string | null {
  const parts = normalizedPath.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return sanitizeCategoryName(parts[parts.length - 2]);
  }
  return null;
}

function addNote(
  target: GradientCategoryNotes,
  category: string,
  note: GradientCategoryNote
): void {
  const existing = target[category] ?? [];
  const lowerName = note.filename.toLowerCase();
  const filtered = existing.filter((n) => n.filename.toLowerCase() !== lowerName);
  target[category] = [...filtered, note];
}

export async function importGradientFiles(
  rawFiles: FileList | File[],
  fromFolder: boolean
): Promise<ImportedGradientBatch> {
  const list = Array.from(rawFiles);
  if (list.length === 0) {
    throw new Error('No files were selected.');
  }

  const mapSources: RawMapSource[] = [];
  const noteSources: RawNoteSource[] = [];
  let hadZip = false;

  const looseFolderCategories = new Set<string>();

  for (const file of list) {
    const normalizedRel = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
    if (isMacOsJunkPath(normalizedRel)) continue;

    if (/\.zip$/i.test(file.name)) {
      hadZip = true;
      const archiveCategory = sanitizeCategoryName(file.name.replace(/\.zip$/i, ''));
      let zip: JSZip;
      try {
        zip = await JSZip.loadAsync(file);
      } catch {
        throw new Error(`Could not open ZIP archive "${file.name}".`);
      }

      const zipEntries = Object.values(zip.files)
        .filter((entry) => !entry.dir)
        .sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
        );

      const zipMapCategories = new Set<string>();
      const pendingZipNotes: Array<{
        filename: string;
        folder: string | null;
        depth: number;
        entry: JSZip.JSZipObject;
      }> = [];

      for (const entry of zipEntries) {
        const entryPath = entry.name.replace(/\\/g, '/');
        if (isMacOsJunkPath(entryPath)) continue;
        const parts = entryPath.split('/').filter(Boolean);
        const leaf = parts[parts.length - 1];

        if (/\.map$/i.test(leaf)) {
          const folder = extractParentFolder(entryPath) ?? archiveCategory;
          zipMapCategories.add(folder);
          mapSources.push({
            path: `${file.name}/${entryPath}`,
            filename: leaf,
            category: folder,
            readText: () => entry.async('string'),
          });
        } else if (/\.txt$/i.test(leaf)) {
          pendingZipNotes.push({
            filename: leaf,
            folder: extractParentFolder(entryPath),
            depth: parts.length,
            entry,
          });
        }
      }

      for (const noteEntry of pendingZipNotes) {
        const matchesSpecificMapFolder =
          noteEntry.folder !== null && zipMapCategories.has(noteEntry.folder);
        noteSources.push({
          filename: noteEntry.filename,
          category: matchesSpecificMapFolder ? noteEntry.folder : null,
          scopeCategories: matchesSpecificMapFolder
            ? undefined
            : zipMapCategories.size > 0
              ? new Set(zipMapCategories)
              : new Set([archiveCategory]),
          readText: () => noteEntry.entry.async('string'),
        });
      }
      continue;
    }

    if (/\.txt$/i.test(file.name)) {
      const folder = fromFolder ? extractParentFolder(normalizedRel) : 'Imported';
      noteSources.push({
        filename: file.name,
        category: folder,
        scopeCategories: fromFolder ? looseFolderCategories : undefined,
        readText: () => file.text(),
      });
      continue;
    }

    if (fromFolder && !/\.map$/i.test(file.name)) {
      continue;
    }

    const category = fromFolder
      ? extractParentFolder(normalizedRel) ?? 'Imported'
      : 'Imported';
    if (fromFolder) {
      looseFolderCategories.add(category);
    }
    mapSources.push({
      path: normalizedRel,
      filename: file.name,
      category,
      readText: () => file.text(),
    });
  }

  mapSources.sort((a, b) =>
    a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' })
  );

  if (mapSources.length === 0) {
    throw new Error(
      hadZip
        ? 'No .map files were found in the selected ZIP archive(s).'
        : fromFolder
          ? 'No .map files were found in the selected folder.'
          : 'No .map or .zip files were selected.'
    );
  }

  const baseTime = Date.now();
  const gradients: SavedGradient[] = [];
  const importedCategories = new Set<string>();
  let skippedCount = 0;

  for (let i = 0; i < mapSources.length; i++) {
    const src = mapSources[i];
    try {
      const text = await src.readText();
      const parsedStops = parseMapGradient(text);
      const strippedName = src.filename.replace(/\.map$/i, '').trim() || 'Imported Gradient';

      importedCategories.add(src.category);
      gradients.push({
        id: `grad-${baseTime}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        name: strippedName.slice(0, 64),
        stops: parsedStops,
        savedAt: baseTime - i,
        category: src.category,
      });
    } catch {
      skippedCount += 1;
    }
  }

  if (gradients.length === 0) {
    throw new Error(
      'Could not find valid RGB color entries in the selected .map file(s).'
    );
  }

  const notesByCategory: GradientCategoryNotes = {};
  for (const src of noteSources) {
    try {
      const rawContent = (await src.readText()).replace(/\r\n/g, '\n').trim();
      if (!rawContent) continue;

      const content =
        rawContent.length > MAX_NOTE_CHARS
          ? `${rawContent.slice(0, MAX_NOTE_CHARS)}\n\n[Truncated]`
          : rawContent;
      const note: GradientCategoryNote = {
        filename: src.filename.trim().slice(0, 96) || 'details.txt',
        content,
      };

      if (src.category && importedCategories.has(src.category)) {
        addNote(notesByCategory, src.category, note);
      } else if (src.scopeCategories && src.scopeCategories.size > 0) {
        for (const cat of src.scopeCategories) {
          if (importedCategories.has(cat)) {
            addNote(notesByCategory, cat, note);
          }
        }
      } else if (importedCategories.size === 1) {
        const onlyCat = Array.from(importedCategories)[0];
        addNote(notesByCategory, onlyCat, note);
      }
    } catch {
      // Ignore unreadable text files so gradient import still succeeds.
    }
  }

  return {
    gradients,
    notesByCategory,
    categories: Array.from(importedCategories),
    skippedCount,
    hadZip,
  };
}
