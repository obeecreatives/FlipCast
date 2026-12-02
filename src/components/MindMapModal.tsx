import React, { useMemo, useState } from 'react';
import { Check, ChevronRight, Network, Sparkles, X } from 'lucide-react';
import {
  countMindMapNodes,
  MINDMAP_PRESETS,
  parseOutlineToMindMapRoot,
} from '../lib/mindMap';
import { MindMapNode } from '../types/whiteboard';

interface MindMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateMindMap: (root: MindMapNode) => void;
}

export const MindMapModal: React.FC<MindMapModalProps> = ({
  isOpen,
  onClose,
  onCreateMindMap,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(MINDMAP_PRESETS[0].id);
  const [outlineText, setOutlineText] = useState<string>(MINDMAP_PRESETS[0].outline);
  const [startCollapsed, setStartCollapsed] = useState<boolean>(false);

  const previewNodeCount = useMemo(() => {
    const parsed = parseOutlineToMindMapRoot(outlineText, startCollapsed);
    return countMindMapNodes(parsed);
  }, [outlineText, startCollapsed]);

  if (!isOpen) return null;

  const handleSelectPreset = (presetId: string) => {
    const found = MINDMAP_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPresetId(found.id);
    setOutlineText(found.outline);
  };

  const handleCreate = () => {
    const root = parseOutlineToMindMapRoot(outlineText, startCollapsed);
    onCreateMindMap(root);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 sm:backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92dvh] flex flex-col bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
              <Network className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                Buat Peta Konsep Interaktif (Mind Map)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cabang otomatis tersusun rapi &amp; bisa dibuka-tutup (<span className="font-semibold text-slate-700">&lt; / &gt;</span>) saat menjelaskan materi.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[42px] min-h-[42px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0 cursor-pointer"
            aria-label="Tutup dialog Peta Konsep"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {/* Quick Presets */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              Template Cepat
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {MINDMAP_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-500/30'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-slate-900">{preset.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-teal-600 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Indented Outline Editor */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="mindmap-outline-input"
                className="text-xs font-bold uppercase tracking-wider text-slate-500"
              >
                Susunan Topik &amp; Cabang (Gunakan 2 Spasi untuk Sub-Cabang)
              </label>
              <span className="text-[11px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md">
                {previewNodeCount} node
              </span>
            </div>
            <textarea
              id="mindmap-outline-input"
              value={outlineText}
              onChange={(e) => {
                setOutlineText(e.target.value);
                setSelectedPresetId('');
              }}
              onKeyDown={(e) => {
                // Allow Tab key inside outline editor to insert 2 spaces cleanly
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const start = el.selectionStart;
                  const end = el.selectionEnd;
                  const next = `${outlineText.slice(0, start)}  ${outlineText.slice(end)}`;
                  setOutlineText(next);
                  window.requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = start + 2;
                  });
                }
              }}
              rows={10}
              spellCheck={false}
              placeholder={'Topik Utama\n  Cabang 1\n    Sub-cabang 1A\n  Cabang 2'}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white focus:border-teal-600 px-3.5 py-3 text-xs sm:text-sm font-mono text-slate-900 leading-relaxed outline-none resize-y"
            />
            <p className="text-[11px] text-slate-500">
              Tips: Setelah dipasang di papan, klik langsung node manapun (alat <strong>Pilih</strong>) untuk ubah teks, tambah cabang, atau klik lingkaran <strong>&lt; / &gt;</strong> untuk buka-tutup cabang secara live.
            </p>
          </div>

          {/* Start Collapsed Option for Step-by-Step Teaching */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/80 cursor-pointer hover:bg-slate-100/70 transition-colors">
            <input
              type="checkbox"
              checked={startCollapsed}
              onChange={(e) => setStartCollapsed(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-teal-600 rounded cursor-pointer"
            />
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                <span>Mulai sub-cabang dalam keadaan terlipat</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Cocok untuk mengajar bertahap — hanya topik utama &amp; cabang level 1 yang tampil dulu, lalu klik <ChevronRight className="w-3 h-3 inline -mt-0.5" /> satu per satu saat menjelaskan.
              </p>
            </div>
          </label>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-end gap-2 px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50/60 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleCreate}
            className="min-h-[42px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Network className="w-4 h-4" />
            <span>Pasang Peta Konsep di Kanvas</span>
          </button>
        </div>
      </div>
    </div>
  );
};
