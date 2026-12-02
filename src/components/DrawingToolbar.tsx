import React, { useState } from 'react';
import {
  ArrowUpRight,
  Circle,
  Crosshair,
  Eraser,
  Grid3X3,
  Hand,
  Highlighter,
  ImagePlus,
  LayoutTemplate,
  Minus,
  MousePointer2,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Pin,
  PinOff,
  Rows3,
  Shapes,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Type,
} from 'lucide-react';
import {
  BoardMode,
  COLOR_PALETTE,
  FontSizeKey,
  PAPER_BACKGROUNDS,
  PaperBackground,
  STICKY_COLORS,
  STROKE_WIDTHS,
  StrokeSizeKey,
  TEXT_SIZES,
  ToolType,
} from '../types/whiteboard';

interface DrawingToolbarProps {
  activeTool: ToolType;
  onSelectTool: (tool: ToolType) => void;
  color: string;
  onSelectColor: (hex: string) => void;
  stickyColor: string;
  onSelectStickyColor: (bgHex: string) => void;
  strokeSize: StrokeSizeKey;
  onSelectStrokeSize: (size: StrokeSizeKey) => void;
  fontSize: FontSizeKey;
  onSelectFontSize: (size: FontSizeKey) => void;
  background: PaperBackground;
  onSelectBackground: (bg: PaperBackground) => void;
  smoothWriting: boolean;
  onToggleSmoothWriting: () => void;
  shapeSnap: boolean;
  onToggleShapeSnap: () => void;
  boardMode?: BoardMode;
  onClearPage: () => void;
  onOpenTemplates: () => void;
  onInsertImageClick: () => void;
  onOpenMindMap?: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  compact?: boolean;
  floatingMode?: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
}

const TOOLS: {
  id: ToolType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  infiniteOnly?: boolean;
}[] = [
  { id: 'select', label: 'Pilih & Geser Objek', icon: MousePointer2 },
  { id: 'hand', label: 'Geser Kanvas (H / Spasi)', icon: Hand, infiniteOnly: true },
  { id: 'laser', label: 'Laser Pointer Sementara (L)', icon: Crosshair },
  { id: 'pen', label: 'Spidol', icon: PenTool },
  { id: 'highlighter', label: 'Stabilo', icon: Highlighter },
  { id: 'text', label: 'Teks', icon: Type },
  { id: 'sticky', label: 'Catatan Tempel', icon: StickyNote },
  { id: 'line', label: 'Garis', icon: Minus },
  { id: 'arrow', label: 'Panah', icon: ArrowUpRight },
  { id: 'rect', label: 'Kotak', icon: Square },
  { id: 'ellipse', label: 'Lingkaran', icon: Circle },
  { id: 'eraser', label: 'Hapus', icon: Eraser },
];

const SHORT_TEXT_LABELS: Record<FontSizeKey, string> = {
  sm: 'S',
  md: 'M',
  lg: 'L',
  xl: 'XL',
};

export const DrawingToolbar: React.FC<DrawingToolbarProps> = React.memo(({
  activeTool,
  onSelectTool,
  color,
  onSelectColor,
  stickyColor,
  onSelectStickyColor,
  strokeSize,
  onSelectStrokeSize,
  fontSize,
  onSelectFontSize,
  background,
  onSelectBackground,
  smoothWriting,
  onToggleSmoothWriting,
  shapeSnap,
  onToggleShapeSnap,
  boardMode = 'flipchart',
  onClearPage,
  onOpenTemplates,
  onInsertImageClick,
  onOpenMindMap,
  collapsed,
  onToggleCollapse,
  floatingMode = false,
  pinned = false,
  onTogglePin,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  const visibleTools = TOOLS.filter((t) => !t.infiniteOnly || boardMode === 'infinite');

  const handlePaperSwitch = (bg: PaperBackground) => {
    onSelectBackground(bg);
    if (bg === 'chalkboard' && (color === '#111827' || color === '#0F294A')) {
      onSelectColor('#F8FAFC');
    } else if (bg !== 'chalkboard' && color === '#F8FAFC') {
      onSelectColor('#0F294A');
    }
  };

  const activeToolMeta = TOOLS.find((t) => t.id === activeTool) || TOOLS[2];
  const ActiveToolIcon = activeToolMeta.icon;
  const activeSwatchColor = activeTool === 'sticky' ? stickyColor : color;

  // COLLAPSED STATE: Floating sleek left-edge tab so canvas gets 100% width
  if (collapsed) {
    const canUseHand = boardMode === 'infinite';
    return (
      <div className="fixed left-[max(0.5rem,env(safe-area-inset-left))] top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-1.5 py-2 px-1.5 rounded-2xl bg-white/95 border border-slate-200/90 shadow-lg">
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Buka Mini Sidebar Alat Tulis"
          aria-label="Buka Sidebar Alat Tulis"
          className="w-8 py-1.5 rounded-xl hover:bg-slate-100 flex flex-col items-center gap-2 text-slate-700 transition-all active:scale-95 cursor-pointer"
        >
          <PanelLeftOpen className="w-4 h-4 text-teal-600" />
          <span className="w-5 h-px bg-slate-200" aria-hidden="true" />
          <ActiveToolIcon className="w-4 h-4 text-slate-900" />
          <span
            className="w-4 h-4 rounded-full border border-slate-300 block"
            style={{ backgroundColor: activeSwatchColor }}
          />
        </button>

        <span className="w-5 h-px bg-slate-200" aria-hidden="true" />

        {/* Quick-access pinned tools: Pilih & Geser Objek, Geser Kanvas, Spidol */}
        <button
          type="button"
          onClick={() => onSelectTool('select')}
          aria-pressed={activeTool === 'select'}
          title="Pilih & Geser Objek"
          aria-label="Pilih & Geser Objek"
          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
            activeTool === 'select'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <MousePointer2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (canUseHand) onSelectTool('hand');
          }}
          disabled={!canUseHand}
          aria-pressed={activeTool === 'hand'}
          title={
            canUseHand
              ? 'Geser Kanvas (H / Spasi)'
              : 'Geser Kanvas (aktif di mode Kanvas Bebas)'
          }
          aria-label="Geser Kanvas"
          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all active:scale-95 ${
            activeTool === 'hand'
              ? 'bg-teal-600 text-white shadow-xs cursor-pointer'
              : canUseHand
              ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer'
              : 'text-slate-400 opacity-40 cursor-not-allowed'
          }`}
        >
          <Hand className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTool('pen')}
          aria-pressed={activeTool === 'pen'}
          title="Spidol"
          aria-label="Spidol"
          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
            activeTool === 'pen'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <PenTool className="w-4 h-4" />
        </button>

        <span className="w-5 h-px bg-slate-200" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleSmoothWriting}
          aria-pressed={smoothWriting}
          title={`Haluskan Tulisan (${smoothWriting ? 'AKTIF' : 'MATI'})`}
          aria-label={`Haluskan Tulisan ${smoothWriting ? 'Aktif' : 'Mati'}`}
          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
            smoothWriting
              ? 'bg-teal-600 text-white shadow-xs'
              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleShapeSnap}
          aria-pressed={shapeSnap}
          title={`Rapikan Bentuk (${shapeSnap ? 'AKTIF' : 'MATI'})`}
          aria-label={`Rapikan Bentuk ${shapeSnap ? 'Aktif' : 'Mati'}`}
          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
            shapeSnap
              ? 'bg-slate-900 text-teal-300 shadow-xs'
              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
          }`}
        >
          <Shapes className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  // EXPANDED STATE: Compact 2-column vertical Mini-Sidebar on the left (or floating overlay in Fullscreen)
  return (
    <aside
      aria-label="Mini Sidebar Alat Tulis"
      className={`shrink-0 w-[100px] sm:w-[110px] h-full max-h-full bg-white/95 sm:backdrop-blur-md border border-slate-200/90 rounded-2xl ${
        floatingMode ? 'shadow-2xl' : 'shadow-sm'
      } flex flex-col overflow-hidden z-20`}
    >
      {/* Mini-Sidebar Header with Pin (Floating Mode) or Collapse Button */}
      <div className="shrink-0 flex items-center justify-between px-2.5 py-1.5 border-b border-slate-100">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Alat
        </span>
        {floatingMode && onTogglePin ? (
          <button
            type="button"
            onClick={onTogglePin}
            title={pinned ? 'Lepas Pin (sembunyi otomatis)' : 'Pin Panel Alat agar tetap tampil'}
            aria-label={pinned ? 'Lepas Pin Panel Alat' : 'Pin Panel Alat'}
            className={`min-w-[34px] min-h-[34px] rounded-xl flex items-center justify-center transition-colors ${
              pinned
                ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Ciutkan Sidebar Alat"
            aria-label="Ciutkan Sidebar"
            className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Vertical Rail (Fits without scrolling on Desktop/Tablet, scrolls cleanly on short Phone Landscape) */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-1.5 space-y-2">
        {/* Balanced 2-Column Tool Grid (6x2 in Flipchart, 7x2 with Hand & Mind Map in Kanvas Bebas) */}
        <div
          className="grid grid-cols-2 gap-1"
          role="toolbar"
          aria-label="Alat Tulis"
        >
          {visibleTools.map((tool) => {
            const Icon = tool.icon;
            const isActive = activeTool === tool.id;
            const isLaser = tool.id === 'laser';
            const isHand = tool.id === 'hand';
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectTool(tool.id)}
                title={tool.label}
                aria-label={tool.label}
                className={`min-h-[40px] w-full rounded-xl flex items-center justify-center transition-all active:scale-95 ${
                  isActive
                    ? isLaser
                      ? 'bg-red-600 text-white shadow-xs'
                      : isHand
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'bg-slate-900 text-white shadow-xs'
                    : isLaser
                    ? 'text-red-600 hover:bg-red-50'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={onInsertImageClick}
            title="Sisipkan Gambar / Screenshot Soal (bisa juga Ctrl+V atau Drag & Drop)"
            aria-label="Sisipkan Gambar"
            className="min-h-[40px] w-full rounded-xl flex items-center justify-center text-teal-700 hover:bg-teal-50 transition-all active:scale-95"
          >
            <ImagePlus className="w-4 h-4 shrink-0" />
          </button>
          {boardMode === 'infinite' && onOpenMindMap && (
            <button
              type="button"
              onClick={onOpenMindMap}
              title="Buat Peta Konsep Interaktif (Mind Map ala NotebookLM)"
              aria-label="Buat Peta Konsep"
              className="min-h-[40px] w-full rounded-xl flex items-center justify-center text-indigo-700 hover:bg-indigo-50 transition-all active:scale-95"
            >
              <Network className="w-4 h-4 shrink-0" />
            </button>
          )}
        </div>

        <div className="h-px bg-slate-200/80 mx-1" aria-hidden="true" />

        {/* Contextual Color Grid: Sticky Note Pastel Colors OR Ink Colors */}
        {activeTool === 'sticky' ? (
          <div className="space-y-1">
            <span className="block text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Catatan
            </span>
            <div className="grid grid-cols-3 gap-1 place-items-center" aria-label="Warna Catatan Tempel">
              {STICKY_COLORS.map((swatch) => {
                const isSelected = stickyColor.toLowerCase() === swatch.bg.toLowerCase();
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => onSelectStickyColor(swatch.bg)}
                    title={`Catatan ${swatch.label}`}
                    aria-label={`Warna catatan ${swatch.label}`}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform active:scale-95 ${
                      isSelected ? 'ring-2 ring-offset-1 ring-teal-600 scale-105' : 'hover:scale-105'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-md block border shadow-xs"
                      style={{ backgroundColor: swatch.bg, borderColor: swatch.border }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <span className="block text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Warna
            </span>
            <div className="grid grid-cols-3 gap-1 place-items-center" aria-label="Warna Tinta">
              {COLOR_PALETTE.map((swatch) => {
                const isSelected = color === swatch.hex;
                const isLight = swatch.hex === '#F8FAFC';
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => {
                      onSelectColor(swatch.hex);
                      if (
                        activeTool === 'eraser' ||
                        activeTool === 'select' ||
                        activeTool === 'laser' ||
                        activeTool === 'hand'
                      ) {
                        onSelectTool('pen');
                      }
                    }}
                    title={swatch.label}
                    aria-label={`Warna ${swatch.label}`}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform active:scale-95 ${
                      isSelected ? 'ring-2 ring-offset-1 ring-teal-600 scale-105' : 'hover:scale-105'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full block ${
                        isLight ? 'border border-slate-300 shadow-inner' : ''
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="h-px bg-slate-200/80 mx-1" aria-hidden="true" />

        {/* Contextual Size / Mode Indicator */}
        {activeTool === 'hand' ? (
          <div className="px-1.5 py-1.5 rounded-xl bg-teal-50 border border-teal-200/80 text-teal-800 text-[10px] font-semibold text-center leading-tight">
            Geser bebas · Cubit/Ctrl+Scroll zoom
          </div>
        ) : activeTool === 'laser' ? (
          <div className="px-1.5 py-1.5 rounded-xl bg-red-50 border border-red-200/80 text-red-700 text-[10px] font-semibold text-center leading-tight">
            Laser merah memudar otomatis
          </div>
        ) : activeTool === 'select' ? (
          <div className="px-1.5 py-1.5 rounded-xl bg-teal-50 text-teal-800 text-[10px] font-semibold text-center leading-tight">
            Ketuk &amp; geser objek / mind map
          </div>
        ) : activeTool === 'sticky' ? (
          <div className="px-1.5 py-1.5 rounded-xl bg-amber-50 text-amber-900 text-[10px] font-semibold text-center leading-tight">
            Ketuk papan untuk tempel
          </div>
        ) : activeTool === 'text' ? (
          <div className="space-y-1">
            <span className="block text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Huruf
            </span>
            <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl">
              {(Object.keys(TEXT_SIZES) as FontSizeKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectFontSize(key)}
                  title={`Ukuran ${TEXT_SIZES[key].label}`}
                  className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-colors ${
                    fontSize === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {SHORT_TEXT_LABELS[key]}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <span className="block text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Tebal
            </span>
            <div className="grid grid-cols-3 gap-0.5 bg-slate-100 p-1 rounded-xl">
              {(Object.keys(STROKE_WIDTHS) as StrokeSizeKey[]).map((key) => {
                const dotPx = key === 'thin' ? 5 : key === 'medium' ? 8 : 12;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onSelectStrokeSize(key)}
                    title={`Ketebalan ${STROKE_WIDTHS[key].label}`}
                    aria-label={`Ketebalan ${STROKE_WIDTHS[key].label}`}
                    className={`min-h-[34px] rounded-lg flex items-center justify-center transition-colors ${
                      strokeSize === key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span
                      className="rounded-full bg-current inline-block shrink-0"
                      style={{ width: dotPx, height: dotPx }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="h-px bg-slate-200/80 mx-1" aria-hidden="true" />

        {/* Smart Writing & Shape Snap Toggles */}
        <div className="space-y-1">
          <button
            type="button"
            onClick={onToggleSmoothWriting}
            aria-pressed={smoothWriting}
            title={`Haluskan Tulisan (${smoothWriting ? 'AKTIF' : 'MATI'}) — Menghaluskan goresan spidol & stabilo secara otomatis`}
            aria-label={`Haluskan Tulisan (${smoothWriting ? 'AKTIF' : 'MATI'})`}
            className={`w-full px-1.5 py-1.5 rounded-xl border text-center transition-all active:scale-95 flex flex-col items-center gap-1 ${
              smoothWriting
                ? 'bg-teal-50 border-teal-200 text-teal-900 hover:bg-teal-100/70'
                : 'bg-slate-50 border-slate-200/80 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-1 text-[10px] font-bold leading-none">
              <Sparkles
                className={`w-3 h-3 shrink-0 ${
                  smoothWriting ? 'text-teal-600' : 'text-slate-400'
                }`}
              />
              <span>Haluskan</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold tracking-wider leading-none ${
                smoothWriting
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              {smoothWriting ? 'AKTIF' : 'MATI'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleShapeSnap}
            aria-pressed={shapeSnap}
            title={`Rapikan Bentuk (${shapeSnap ? 'AKTIF' : 'MATI'}) — Tahan pena 0,4 dtk atau gambar garis, kotak, lingkaran untuk merapikan otomatis`}
            aria-label={`Rapikan Bentuk (${shapeSnap ? 'AKTIF' : 'MATI'})`}
            className={`w-full px-1.5 py-1.5 rounded-xl border text-center transition-all active:scale-95 flex flex-col items-center gap-1 ${
              shapeSnap
                ? 'bg-slate-900 border-slate-800 text-white hover:bg-slate-800'
                : 'bg-slate-50 border-slate-200/80 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-1 text-[10px] font-bold leading-tight">
              <Shapes
                className={`w-3 h-3 shrink-0 ${
                  shapeSnap ? 'text-teal-400' : 'text-slate-400'
                }`}
              />
              <span>Rapikan</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold tracking-wider leading-none ${
                shapeSnap
                  ? 'bg-teal-500 text-slate-950'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              {shapeSnap ? 'AKTIF' : 'MATI'}
            </span>
          </button>
        </div>

        <div className="h-px bg-slate-200/80 mx-1" aria-hidden="true" />

        {/* Paper Background 2x2 Selector */}
        <div className="space-y-1">
          <span className="block text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Kertas
          </span>
          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl" aria-label="Latar Kertas">
            {PAPER_BACKGROUNDS.map((bg) => {
              const isActive = background === bg.id;
              return (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => handlePaperSwitch(bg.id)}
                  title={`${bg.label} — ${bg.description}`}
                  aria-label={bg.label}
                  className={`min-h-[34px] rounded-lg flex items-center justify-center transition-colors ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {bg.id === 'white' && (
                    <span className="w-3.5 h-3.5 rounded-xs bg-white border border-slate-300 inline-block" />
                  )}
                  {bg.id === 'grid' && <Grid3X3 className="w-3.5 h-3.5 text-slate-600" />}
                  {bg.id === 'lined' && <Rows3 className="w-3.5 h-3.5 text-sky-600" />}
                  {bg.id === 'chalkboard' && (
                    <span className="w-3.5 h-3.5 rounded-xs bg-[#14332B] border border-emerald-900 inline-block" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="h-px bg-slate-200/80 mx-1" aria-hidden="true" />

        {/* Templates & Clear Page */}
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={onOpenTemplates}
            title="Template Cepat & Kerangka Catatan"
            aria-label="Template Cepat"
            className="min-h-[40px] rounded-xl flex items-center justify-center text-teal-700 hover:bg-teal-50 transition-colors"
          >
            <LayoutTemplate className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setConfirmClear((v) => !v)}
            title="Bersihkan Halaman Aktif"
            aria-label="Bersihkan Halaman"
            className={`min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
              confirmClear
                ? 'bg-red-100 text-red-700'
                : 'text-slate-600 hover:text-red-600 hover:bg-red-50'
            }`}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {confirmClear && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-1.5 space-y-1.5 text-center">
            <span className="block text-[10px] font-bold text-red-700">
              Bersihkan?
            </span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  onClearPage();
                  setConfirmClear(false);
                }}
                className="py-1 rounded-lg bg-red-600 text-white text-[10px] font-bold hover:bg-red-700"
              >
                Ya
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="py-1 rounded-lg bg-white text-slate-700 text-[10px] font-medium hover:bg-slate-100"
              >
                Batal
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
