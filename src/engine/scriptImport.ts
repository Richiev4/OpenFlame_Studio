import JSZip from 'jszip';
import type {
  SavedScript,
  ScriptCategoryNote,
  ScriptCategoryNotes,
} from '../types/flame';

const MAX_SCRIPT_CHARS = 200_000;
const MAX_NOTE_CHARS = 24_000;

const SCRIPT_EXT_RE = /\.(?:js|mjs|jwfscript)$/i;
const NOTE_FILENAME_RE = /(?:^|\/)(?:readme|license|notes?|info|credits?|changelog|about)[^/]*\.(?:txt|md)$/i;

export interface ImportedScriptBatch {
  scripts: SavedScript[];
  notesByCategory: ScriptCategoryNotes;
  categories: string[];
  skippedCount: number;
  hadZip: boolean;
}

interface RawScriptSource {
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

function stripScriptExtension(filename: string): string {
  return (
    filename
      .replace(/\.(?:js|mjs|jwfscript|txt)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim() || 'Imported Script'
  );
}

function extractScriptDescription(code: string): string | undefined {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  for (const rawLine of lines.slice(0, 12)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('//')) {
      const cleaned = line.replace(/^\/\/+\s*/, '').trim();
      if (cleaned.length >= 6) {
        return cleaned.slice(0, 160);
      }
      continue;
    }
    if (line.startsWith('/*')) {
      const cleaned = line
        .replace(/^\/\*+\s*/, '')
        .replace(/\*+\/$/, '')
        .trim();
      if (cleaned.length >= 6) {
        return cleaned.slice(0, 160);
      }
      continue;
    }
    if (line.startsWith('*')) {
      const cleaned = line.replace(/^\*+\s*/, '').trim();
      if (cleaned.length >= 6) {
        return cleaned.slice(0, 160);
      }
      continue;
    }
    break;
  }
  return undefined;
}

function addNote(
  target: ScriptCategoryNotes,
  category: string,
  note: ScriptCategoryNote
): void {
  const existing = target[category] ?? [];
  const lowerName = note.filename.toLowerCase();
  const filtered = existing.filter((n) => n.filename.toLowerCase() !== lowerName);
  target[category] = [...filtered, note];
}

export async function importScriptFiles(
  rawFiles: FileList | File[],
  fromFolder: boolean
): Promise<ImportedScriptBatch> {
  const list = Array.from(rawFiles);
  if (list.length === 0) {
    throw new Error('No files were selected.');
  }

  const scriptSources: RawScriptSource[] = [];
  const noteSources: RawNoteSource[] = [];
  const looseFolderCategories = new Set<string>();
  let hadZip = false;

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

      const zipScriptCategories = new Set<string>();
      const pendingZipNotes: Array<{
        filename: string;
        folder: string | null;
        entry: JSZip.JSZipObject;
      }> = [];

      for (const entry of zipEntries) {
        const entryPath = entry.name.replace(/\\/g, '/');
        if (isMacOsJunkPath(entryPath)) continue;
        const parts = entryPath.split('/').filter(Boolean);
        const leaf = parts[parts.length - 1];

        if (SCRIPT_EXT_RE.test(leaf)) {
          const folder = extractParentFolder(entryPath) ?? archiveCategory;
          zipScriptCategories.add(folder);
          scriptSources.push({
            path: `${file.name}/${entryPath}`,
            filename: leaf,
            category: folder,
            readText: () => entry.async('string'),
          });
        } else if (/\.(?:txt|md)$/i.test(leaf)) {
          pendingZipNotes.push({
            filename: leaf,
            folder: extractParentFolder(entryPath),
            entry,
          });
        }
      }

      for (const noteEntry of pendingZipNotes) {
        const matchesSpecificFolder =
          noteEntry.folder !== null && zipScriptCategories.has(noteEntry.folder);
        noteSources.push({
          filename: noteEntry.filename,
          category: matchesSpecificFolder ? noteEntry.folder : null,
          scopeCategories: matchesSpecificFolder
            ? undefined
            : zipScriptCategories.size > 0
              ? new Set(zipScriptCategories)
              : new Set([archiveCategory]),
          readText: () => noteEntry.entry.async('string'),
        });
      }
      continue;
    }

    if (/\.md$/i.test(file.name) || (fromFolder && NOTE_FILENAME_RE.test(normalizedRel))) {
      const folder = fromFolder ? extractParentFolder(normalizedRel) : 'Imported';
      noteSources.push({
        filename: file.name,
        category: folder,
        scopeCategories: fromFolder ? looseFolderCategories : undefined,
        readText: () => file.text(),
      });
      continue;
    }

    if (fromFolder && !SCRIPT_EXT_RE.test(file.name)) {
      if (/\.txt$/i.test(file.name)) {
        const folder = extractParentFolder(normalizedRel);
        noteSources.push({
          filename: file.name,
          category: folder,
          scopeCategories: looseFolderCategories,
          readText: () => file.text(),
        });
      }
      continue;
    }

    if (!SCRIPT_EXT_RE.test(file.name) && !/\.txt$/i.test(file.name)) {
      continue;
    }

    const category = fromFolder
      ? extractParentFolder(normalizedRel) ?? 'Imported'
      : 'Imported';
    if (fromFolder) {
      looseFolderCategories.add(category);
    }
    scriptSources.push({
      path: normalizedRel,
      filename: file.name,
      category,
      readText: () => file.text(),
    });
  }

  scriptSources.sort((a, b) =>
    a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' })
  );

  if (scriptSources.length === 0) {
    throw new Error(
      hadZip
        ? 'No script files (.js, .mjs, .jwfscript) were found in the selected ZIP archive(s).'
        : fromFolder
          ? 'No script files (.js, .mjs, .jwfscript) were found in the selected folder.'
          : 'No script (.js, .mjs, .jwfscript, .txt) or .zip files were selected.'
    );
  }

  const baseTime = Date.now();
  const scripts: SavedScript[] = [];
  const importedCategories = new Set<string>();
  let skippedCount = 0;

  for (let i = 0; i < scriptSources.length; i++) {
    const src = scriptSources[i];
    try {
      const rawText = (await src.readText()).replace(/\r\n/g, '\n');
      if (!rawText.trim()) {
        skippedCount += 1;
        continue;
      }
      if (rawText.length > MAX_SCRIPT_CHARS) {
        skippedCount += 1;
        continue;
      }

      importedCategories.add(src.category);
      const description = extractScriptDescription(rawText);
      scripts.push({
        id: `script-${baseTime}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        name: stripScriptExtension(src.filename).slice(0, 64),
        code: rawText,
        savedAt: baseTime - i,
        category: src.category,
        filename: src.filename.slice(0, 96),
        ...(description ? { description } : {}),
      });
    } catch {
      skippedCount += 1;
    }
  }

  if (scripts.length === 0) {
    throw new Error('Could not read any non-empty script files from the selection.');
  }

  const notesByCategory: ScriptCategoryNotes = {};
  for (const src of noteSources) {
    try {
      const rawContent = (await src.readText()).replace(/\r\n/g, '\n').trim();
      if (!rawContent) continue;

      const content =
        rawContent.length > MAX_NOTE_CHARS
          ? `${rawContent.slice(0, MAX_NOTE_CHARS)}\n\n[Truncated]`
          : rawContent;
      const note: ScriptCategoryNote = {
        filename: src.filename.trim().slice(0, 96) || 'readme.txt',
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
      // Ignore unreadable note files so script import still succeeds.
    }
  }

  return {
    scripts,
    notesByCategory,
    categories: Array.from(importedCategories),
    skippedCount,
    hadZip,
  };
}
