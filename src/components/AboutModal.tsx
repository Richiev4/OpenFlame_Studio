import React, { useEffect } from 'react';
import { ExternalLink, Flame, X } from 'lucide-react';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

interface CreditEntry {
  title: string;
  description: React.ReactNode;
}

const APP_VERSION = 'v1.0.0';

const CREDITS: readonly CreditEntry[] = [
  {
    title: 'Scott Draves & Erik Reckase',
    description: (
      <>
        Original Fractal Flame algorithm (<code className="font-mono text-slate-300">flam3</code>)
        and variation specifications.
      </>
    ),
  },
  {
    title: 'Apophysis / Apophysis 7X',
    description: (
      <>
        Mark Townsend and contributors (<code className="font-mono text-slate-300">.flame</code> XML
        format &amp; affine triangle workflow).
      </>
    ),
  },
  {
    title: 'JWildfire',
    description: (
      <>
        Andreas Maschke (<code className="font-mono text-slate-300">thargor6</code>) (extended
        variation formulas &amp; <code className="font-mono text-slate-300">.flame</code> XML
        compatibility).
      </>
    ),
  },
];

export const AboutModal: React.FC<AboutModalProps> = ({ open, onClose }) => {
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

  if (!open) return null;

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
        aria-labelledby="about-modal-title"
        className="w-full max-w-md bg-[#101319] border border-[#252c3b] rounded-lg overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-3.5 border-b border-[#222834] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400" />
            <h2
              id="about-modal-title"
              className="text-sm font-semibold text-slate-100"
            >
              About &amp; Credits
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close about dialog"
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100 tracking-tight">
                OpenFlame Studio
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-amber-300/90">
                {APP_VERSION}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              Browser-based 2D Fractal Flame generator with progressive Chaos Game rendering,
              log-density tone mapping, and interactive affine triangle editing.
            </p>
            <a
              href="https://github.com/Richiev4/OpenFlame_Studio"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300/90 hover:text-amber-200 transition-colors pt-0.5"
            >
              <span>github.com/Richiev4/OpenFlame_Studio</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="pt-3.5 border-t border-[#1e2430] space-y-2.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Algorithm &amp; Ecosystem Credits
            </h4>
            <ul className="space-y-2">
              {CREDITS.map((credit) => (
                <li
                  key={credit.title}
                  className="px-3 py-2.5 rounded bg-[#0d1016] border border-[#222834] space-y-0.5"
                >
                  <div className="text-xs font-medium text-slate-200">{credit.title}</div>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {credit.description}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="px-5 py-3 bg-[#0d1016] border-t border-[#222834] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium rounded bg-[#141821] hover:bg-[#1a1f2b] text-slate-200 border border-[#262d3d] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
