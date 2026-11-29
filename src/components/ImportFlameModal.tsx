import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, FileCode2, Upload, X } from 'lucide-react';
import { parseFlameXml } from '../engine/flameXml';
import { buildGradientCSS } from '../engine/gradient';
import type { FlamePreset } from '../types/flame';

interface ImportFlameModalProps {
  open: boolean;
  onClose: () => void;
  onLoadFlame: (preset: FlamePreset) => void;
}

export const ImportFlameModal: React.FC<ImportFlameModalProps> = ({
  open,
  onClose,
  onLoadFlame,
}) => {
  const [xmlText, setXmlText] = useState<string>('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setXmlText('');
    setFileName(null);
    setIsDragging(false);
    setSubmitError(null);
    setSelectedIndex(0);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const parsedPreview = useMemo<{
    flames: FlamePreset[];
    error: string | null;
  }>(() => {
    if (xmlText.trim().length === 0) {
      return { flames: [], error: null };
    }
    try {
      const flames = parseFlameXml(xmlText);
      return { flames, error: null };
    } catch (err) {
      return {
        flames: [],
        error: err instanceof Error ? err.message : 'Unable to parse flame XML.',
      };
    }
  }, [xmlText]);

  useEffect(() => {
    if (selectedIndex >= parsedPreview.flames.length) {
      setSelectedIndex(0);
    }
  }, [parsedPreview.flames.length, selectedIndex]);

  if (!open) return null;

  const activeError = submitError ?? parsedPreview.error;
  const selectedFlame = parsedPreview.flames[selectedIndex] ?? parsedPreview.flames[0] ?? null;

  const readSelectedFile = async (file: File) => {
    setSubmitError(null);
    try {
      const text = await file.text();
      setFileName(file.name);
      setXmlText(text);
      setSelectedIndex(0);
    } catch {
      setSubmitError(`Could not read "${file.name}".`);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await readSelectedFile(file);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await readSelectedFile(file);
  };

  const handleLoadClick = () => {
    if (xmlText.trim().length === 0) {
      setSubmitError('Paste raw <flame> XML or choose a .flame / .xml file first.');
      return;
    }

    try {
      const flames = parseFlameXml(xmlText);
      const chosen = flames[selectedIndex] ?? flames[0];
      if (!chosen) {
        setSubmitError('No valid flame found to load.');
        return;
      }
      onLoadFlame(chosen);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Invalid .flame XML.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-flame-title"
        className="w-full max-w-2xl max-h-[88vh] bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-[#222834] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-amber-400" />
            <h2
              id="import-flame-title"
              className="text-sm font-semibold text-slate-100"
            >
              Import Apophysis / JWildfire .flame XML
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close import flame dialog"
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-5 space-y-4">
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`px-4 py-5 rounded-md border border-dashed text-center transition-colors cursor-pointer ${
              isDragging
                ? 'bg-amber-500/10 border-amber-400 text-amber-200'
                : 'bg-[#0d1016] border-[#2c3547] hover:border-amber-500/50 hover:bg-[#121620] text-slate-300'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".flame,.xml,text/xml,application/xml"
              onChange={handleFileInputChange}
              className="hidden"
            />
            <Upload className="w-5 h-5 mx-auto mb-2 text-amber-400" />
            <p className="text-xs font-medium text-slate-200">
              {fileName
                ? `Loaded file: ${fileName}`
                : 'Drop a .flame or .xml file here, or click to browse'}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Supports Apophysis, Flam3, and JWildfire &lt;flames&gt; or standalone &lt;flame&gt; XML
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="flame-xml-textarea"
                className="text-xs font-medium text-slate-300"
              >
                Or Paste Raw XML
              </label>
              {xmlText.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setXmlText('');
                    setFileName(null);
                    setSubmitError(null);
                    setSelectedIndex(0);
                  }}
                  className="text-[11px] text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <textarea
              ref={textareaRef}
              id="flame-xml-textarea"
              rows={9}
              spellCheck={false}
              value={xmlText}
              onChange={(e) => {
                setXmlText(e.target.value);
                setSubmitError(null);
              }}
              placeholder={'<flame name="Spiral" scale="200" center="0 0" gamma="2.2" brightness="4.5">\n  <xform weight="0.5" color="0.2" linear="1" coefs="0.5 0 0 0.5 0 0.5" />\n</flame>'}
              className="w-full px-3 py-2.5 text-xs font-mono leading-relaxed bg-[#0c0f15] border border-[#252c3b] focus:border-amber-500/60 rounded text-slate-200 placeholder:text-slate-600 focus:outline-none resize-y studio-scroll"
            />
            <p className="text-[11px] text-slate-500 pt-0.5">
              Supports standard .flame XML files compatible with Apophysis (Mark Townsend) and JWildfire (Andreas Maschke).
            </p>
          </div>

          {activeError && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3 py-2.5 rounded bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span className="break-words">{activeError}</span>
            </div>
          )}

          {!activeError && parsedPreview.flames.length > 0 && (
            <div className="p-3 rounded bg-[#0d1016] border border-[#242c3b] space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {parsedPreview.flames.length === 1
                      ? 'Valid flame detected'
                      : `${parsedPreview.flames.length} flames detected — select one to load`}
                  </span>
                </div>
                {selectedFlame && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {selectedFlame.transforms.length}{' '}
                    {selectedFlame.transforms.length === 1 ? 'transform' : 'transforms'}
                  </span>
                )}
              </div>

              {parsedPreview.flames.length > 1 ? (
                <div className="max-h-36 overflow-y-auto studio-scroll space-y-1.5">
                  {parsedPreview.flames.map((flame, idx) => {
                    const isSelected = idx === selectedIndex;
                    return (
                      <button
                        key={flame.id}
                        type="button"
                        onClick={() => setSelectedIndex(idx)}
                        className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#1a202d] border-amber-500/60 text-slate-100'
                            : 'bg-[#141821] border-[#252c3b] hover:border-[#343e52] text-slate-300'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium truncate">{flame.name}</div>
                          <div
                            className="h-1.5 w-24 mt-1 rounded-sm border border-black/40"
                            style={{ background: buildGradientCSS(flame.gradientStops) }}
                          />
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {flame.transforms.length} xforms
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                selectedFlame && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-slate-200 truncate">
                      {selectedFlame.name}
                    </span>
                    <div
                      className="h-2 w-32 rounded-sm border border-black/40 shrink-0"
                      style={{ background: buildGradientCSS(selectedFlame.gradientStops) }}
                    />
                  </div>
                )
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-[#0d1016] border-t border-[#222834] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleLoadClick}
            disabled={xmlText.trim().length > 0 && Boolean(parsedPreview.error)}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-45 disabled:pointer-events-none text-[#090b0f] transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Load Flame
          </button>
        </div>
      </div>
    </div>
  );
};
