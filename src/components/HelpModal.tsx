import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  HelpCircle,
  Keyboard,
  Lightbulb,
  Palette,
  ScrollText,
  Search,
  Sparkles,
  Triangle,
  X,
} from 'lucide-react';
import {
  HELP_SECTIONS,
  searchHelpSections,
  type HelpBlock,
  type HelpIconName,
  type HelpSection,
  type HelpSectionId,
} from '../engine/helpContent';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  initialSectionId?: HelpSectionId;
}

const SECTION_ICONS: Record<HelpIconName, React.FC<{ className?: string }>> = {
  book: BookOpen,
  keyboard: Keyboard,
  triangle: Triangle,
  sparkles: Sparkles,
  palette: Palette,
  camera: Camera,
  scroll: ScrollText,
  folder: FolderOpen,
};

function renderHelpBlock(block: HelpBlock, idx: number, searchTerms: string[]) {
  const highlight = (text: string): React.ReactNode => {
    if (searchTerms.length === 0) return text;
    const escaped = searchTerms
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    if (!escaped) return text;
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = text.split(regex);
    if (parts.length <= 1) return text;
    return parts.map((part, i) =>
      i % 2 === 1 ? (
        <mark
          key={i}
          className="bg-amber-400/25 text-amber-200 rounded-xs px-0.5"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );
  };

  switch (block.type) {
    case 'paragraph':
      return (
        <p key={idx} className="text-xs leading-relaxed text-slate-300">
          {highlight(block.text)}
        </p>
      );

    case 'heading':
      return (
        <h4
          key={idx}
          className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 border-t border-[#1e2430] first:border-t-0 first:pt-0"
        >
          {highlight(block.text)}
        </h4>
      );

    case 'bullets':
      return (
        <ul key={idx} className="space-y-2">
          {block.items.map((item) => (
            <li
              key={item.label}
              className="px-3 py-2.5 rounded bg-[#0d1016] border border-[#222834] space-y-1"
            >
              <div className="text-xs font-medium text-slate-100">
                {highlight(item.label)}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                {highlight(item.detail)}
              </p>
            </li>
          ))}
        </ul>
      );

    case 'shortcuts':
      return (
        <div
          key={idx}
          className="rounded border border-[#222834] bg-[#0d1016] divide-y divide-[#1b202b] overflow-hidden"
        >
          {block.items.map((item) => (
            <div
              key={item.keys}
              className="px-3 py-2 flex items-center justify-between gap-4 text-xs"
            >
              <span className="text-slate-300">{highlight(item.action)}</span>
              <kbd className="px-2 py-0.5 rounded bg-[#161b26] border border-[#2b3446] font-mono text-[11px] text-amber-300 whitespace-nowrap shrink-0">
                {highlight(item.keys)}
              </kbd>
            </div>
          ))}
        </div>
      );

    case 'tip':
      return (
        <div
          key={idx}
          className="px-3.5 py-2.5 rounded bg-amber-500/8 border border-amber-500/30 flex items-start gap-2.5"
        >
          <Lightbulb className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-amber-200">
              {highlight(block.title)}
            </div>
            <p className="text-[11px] leading-relaxed text-amber-100/80">
              {highlight(block.text)}
            </p>
          </div>
        </div>
      );

    case 'code':
      return (
        <div
          key={idx}
          className="rounded border border-[#222834] bg-[#090c11] overflow-hidden"
        >
          {block.label && (
            <div className="px-3 py-1.5 bg-[#12161f] border-b border-[#222834] text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {highlight(block.label)}
            </div>
          )}
          <pre className="p-3 text-[11px] leading-relaxed font-mono text-slate-300 overflow-x-auto studio-scroll">
            <code>{block.code}</code>
          </pre>
        </div>
      );
  }
}

export const HelpModal: React.FC<HelpModalProps> = ({
  open,
  onClose,
  initialSectionId = 'getting-started',
}) => {
  const [selectedId, setSelectedId] = useState<HelpSectionId>(initialSectionId);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedId(initialSectionId);
    setSearchQuery('');
  }, [open, initialSectionId]);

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

  const filteredSections = useMemo(
    () => searchHelpSections(searchQuery),
    [searchQuery]
  );

  const searchTerms = useMemo(
    () => searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [searchQuery]
  );

  const activeSection: HelpSection | null = useMemo(() => {
    if (filteredSections.length === 0) return null;
    return (
      filteredSections.find((s) => s.id === selectedId) ?? filteredSections[0]
    );
  }, [filteredSections, selectedId]);

  useEffect(() => {
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [activeSection?.id]);

  if (!open) return null;

  const activeIdx = activeSection
    ? filteredSections.findIndex((s) => s.id === activeSection.id)
    : -1;
  const prevSection = activeIdx > 0 ? filteredSections[activeIdx - 1] : null;
  const nextSection =
    activeIdx >= 0 && activeIdx < filteredSections.length - 1
      ? filteredSections[activeIdx + 1]
      : null;

  const ActiveIcon = activeSection ? SECTION_ICONS[activeSection.icon] : HelpCircle;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        className="w-full max-w-4xl h-[min(84vh,720px)] bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl flex flex-col"
      >
        <div className="px-5 py-3.5 border-b border-[#222834] flex items-center justify-between gap-3 shrink-0 bg-[#0d1016]">
          <div className="flex items-center gap-2.5 min-w-0">
            <HelpCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <h2
              id="help-modal-title"
              className="text-sm font-semibold text-slate-100 truncate"
            >
              OpenFlame Studio Help Center
            </h2>
            <span className="hidden sm:inline-block text-[11px] font-mono text-slate-500">
              {HELP_SECTIONS.length} topics · Press ? or F1 anytime
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close help dialog"
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-[#222834]">
          {/* Topic Sidebar */}
          <aside className="w-full md:w-64 shrink-0 bg-[#0c0f15] flex flex-col min-h-0 max-h-52 md:max-h-none">
            <div className="p-2.5 border-b border-[#1e2432] shrink-0">
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded bg-[#141821] border border-[#252c3b] focus-within:border-amber-500/60">
                <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search help topics..."
                  aria-label="Search help topics"
                  className="w-full bg-transparent text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear help search"
                    className="text-slate-500 hover:text-slate-300 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <nav
              aria-label="Help topics"
              className="flex-1 min-h-0 overflow-y-auto studio-scroll p-2 space-y-1"
            >
              {filteredSections.length > 0 ? (
                filteredSections.map((section) => {
                  const Icon = SECTION_ICONS[section.icon];
                  const isActive = activeSection?.id === section.id;
                  return (
                    <button
                      key={section.id}
                      type="button"
                      onClick={() => setSelectedId(section.id)}
                      className={`w-full px-2.5 py-2 rounded text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1a202d] text-amber-300 border border-amber-500/35'
                          : 'text-slate-300 hover:bg-[#141821] hover:text-slate-100 border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-amber-400' : 'text-slate-500'
                        }`}
                      />
                      <span className="text-xs font-medium truncate">
                        {section.title}
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-6 text-center space-y-2">
                  <p className="text-xs text-slate-400">
                    No topics match &ldquo;{searchQuery}&rdquo;.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-[11px] text-amber-300 hover:text-amber-200 cursor-pointer"
                  >
                    Clear search
                  </button>
                </div>
              )}
            </nav>
          </aside>

          {/* Topic Content */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#101319]">
            <div
              ref={contentScrollRef}
              className="flex-1 min-h-0 overflow-y-auto studio-scroll p-5 space-y-4"
            >
              {activeSection ? (
                <>
                  <div className="pb-3 border-b border-[#222834] flex items-start gap-3">
                    <div className="p-2 rounded-md bg-[#161b26] border border-[#262d3d] shrink-0">
                      <ActiveIcon className="w-4 h-4 text-amber-400" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-100">
                        {activeSection.title}
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {activeSection.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {activeSection.blocks.map((block, idx) =>
                      renderHelpBlock(block, idx, searchTerms)
                    )}
                  </div>
                </>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-2">
                  <HelpCircle className="w-7 h-7 text-slate-600" />
                  <p className="text-xs text-slate-400">
                    Select a topic or clear your search filter to view documentation.
                  </p>
                </div>
              )}
            </div>

            {/* Footer Navigation */}
            <div className="px-5 py-3 bg-[#0d1016] border-t border-[#222834] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  disabled={!prevSection}
                  onClick={() => prevSection && setSelectedId(prevSection.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] disabled:opacity-40 disabled:pointer-events-none text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline truncate max-w-[140px]">
                    {prevSection ? prevSection.title : 'Previous'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!nextSection}
                  onClick={() => nextSection && setSelectedId(nextSection.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] disabled:opacity-40 disabled:pointer-events-none text-slate-300 border border-[#262d3d] transition-colors cursor-pointer"
                >
                  <span className="hidden sm:inline truncate max-w-[140px]">
                    {nextSection ? nextSection.title : 'Next'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-200 border border-[#262d3d] transition-colors cursor-pointer shrink-0"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
