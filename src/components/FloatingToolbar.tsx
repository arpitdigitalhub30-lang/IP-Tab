import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Copy,
  Crosshair,
  Download,
  Eraser,
  FileDown,
  FolderOpen,
  Grid2x2,
  GripVertical,
  Highlighter,
  ImageDown,
  Layers,
  Minimize2,
  Minus,
  MonitorDown,
  MousePointer2,
  PenTool,
  Pencil,
  Plus,
  Redo2,
  Ruler,
  Shapes,
  Square,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import {
  BACKGROUNDS,
  HIGHLIGHTER_COLORS,
  PEN_COLORS,
  type BoardBackground,
  type BoardPage,
  type ToolSettings,
  type ToolType,
} from '../types/board';

type PopoverKey =
  | 'pen'
  | 'pencil'
  | 'highlighter'
  | 'laser'
  | 'eraser'
  | 'shapes'
  | 'text'
  | 'board'
  | 'export'
  | null;

interface SizePreset {
  label: 'Small' | 'Medium' | 'Large';
  value: number;
}

interface ToolSizeControlProps {
  label: string;
  value: number;
  onChange: (next: number) => void;
  presets: SizePreset[];
  previewColor: string;
  previewVariant: 'pen' | 'pencil' | 'highlighter' | 'eraser';
}

const ToolSizeControl: React.FC<ToolSizeControlProps> = ({
  label,
  value,
  onChange,
  presets,
  previewColor,
  previewVariant,
}) => {
  const clamped = Math.max(1, Math.min(50, Math.round(value)));

  return (
    <div className="space-y-2.5 rounded-xl bg-white/5 p-2.5">
      {/* Header + Live Size Preview Circle */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-medium text-slate-300">{label}</div>
          <div className="font-mono-tabular text-xs font-semibold text-white">
            {clamped}px
          </div>
        </div>

        {/* Live Size Preview Stage (fixed 54px container so layout never shifts) */}
        <div
          aria-label={`Live size preview: ${clamped} pixels`}
          className="flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-xl border border-white/10 bg-slate-950/75"
        >
          {previewVariant === 'eraser' ? (
            <span
              style={{
                width: Math.max(4, clamped),
                height: Math.max(4, clamped),
              }}
              className="rounded-full border border-dashed border-white/90 bg-white/15 transition-[width,height] duration-75"
            />
          ) : (
            <span
              style={{
                width: Math.max(2, clamped),
                height: Math.max(2, clamped),
                backgroundColor: previewColor,
                opacity:
                  previewVariant === 'highlighter'
                    ? 0.45
                    : previewVariant === 'pencil'
                    ? 0.78
                    : 1,
                boxShadow:
                  previewColor.toUpperCase() === '#0F172A' ||
                  previewColor.toUpperCase() === '#334155'
                    ? '0 0 0 1px rgba(255,255,255,0.45)'
                    : undefined,
              }}
              className="rounded-full transition-[width,height] duration-75"
            />
          )}
        </div>
      </div>

      {/* Smooth 1px - 50px Slider */}
      <div className="space-y-1">
        <input
          type="range"
          min={1}
          max={50}
          step={1}
          value={clamped}
          aria-label={`${label} slider`}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-2 w-full cursor-pointer accent-sky-500"
        />
        <div className="font-mono-tabular flex justify-between text-[10px] text-slate-400">
          <span>1px</span>
          <span>25px</span>
          <span>50px</span>
        </div>
      </div>

      {/* Quick Preset Dots: Small, Medium, Large */}
      <div className="grid grid-cols-3 gap-1.5">
        {presets.map((preset) => {
          const isActive = clamped === preset.value;
          const dotPx = Math.min(18, Math.max(5, Math.round(preset.value * 0.45) + 4));
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange(preset.value)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
                isActive
                  ? 'bg-sky-600 text-white'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <span
                style={{ width: dotPx, height: dotPx }}
                className="shrink-0 rounded-full bg-current"
              />
              <span>{preset.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface FloatingToolbarProps {
  settings: ToolSettings;
  onChangeSettings: (patch: Partial<ToolSettings>) => void;
  pages: BoardPage[];
  activePageIndex: number;
  onSelectPage: (index: number) => void;
  onAddPage: () => void;
  onDuplicatePage: () => void;
  onDeletePage: (index: number) => void;
  onChangeBackground: (bg: BoardBackground) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  onClearPage: () => void;
  splitScreen: boolean;
  onToggleSplitScreen: () => void;
  rulerVisible: boolean;
  onToggleRuler: () => void;
  onOpenImport: () => void;
  onExportPNG: () => void;
  onExportPDF: () => void;
  isExporting: boolean;
  isRecording: boolean;
  onOpenRecordingModal: () => void;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallApp: () => void;
}

const SHAPE_TOOLS: Array<{ id: ToolType; label: string; icon: React.ReactNode }> = [
  { id: 'line', label: 'Line', icon: <Minus className="h-4 w-4 -rotate-45" /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight className="h-4 w-4" /> },
  { id: 'rect', label: 'Rectangle', icon: <Square className="h-4 w-4" /> },
  { id: 'circle', label: 'Circle', icon: <Circle className="h-4 w-4" /> },
  { id: 'triangle', label: 'Triangle', icon: <Triangle className="h-4 w-4" /> },
];

const LASER_COLORS = [
  { name: 'Red Laser', hex: '#EF4444' },
  { name: 'Cyan Laser', hex: '#06B6D4' },
  { name: 'Lime Laser', hex: '#22C55E' },
  { name: 'Amber Laser', hex: '#F59E0B' },
];

const PEN_PRESETS: SizePreset[] = [
  { label: 'Small', value: 2 },
  { label: 'Medium', value: 5 },
  { label: 'Large', value: 12 },
];

const PENCIL_PRESETS: SizePreset[] = [
  { label: 'Small', value: 2 },
  { label: 'Medium', value: 4 },
  { label: 'Large', value: 10 },
];

const HIGHLIGHTER_PRESETS: SizePreset[] = [
  { label: 'Small', value: 14 },
  { label: 'Medium', value: 24 },
  { label: 'Large', value: 40 },
];

const ERASER_PRESETS: SizePreset[] = [
  { label: 'Small', value: 10 },
  { label: 'Medium', value: 26 },
  { label: 'Large', value: 44 },
];

export const FloatingToolbar: React.FC<FloatingToolbarProps> = ({
  settings,
  onChangeSettings,
  pages,
  activePageIndex,
  onSelectPage,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onChangeBackground,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  onClearPage,
  splitScreen,
  onToggleSplitScreen,
  rulerVisible,
  onToggleRuler,
  onOpenImport,
  onExportPNG,
  onExportPDF,
  isExporting,
  isRecording,
  onOpenRecordingModal,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallApp,
}) => {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [openPopover, setOpenPopover] = useState<PopoverKey>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  // Floating position (defaults centered near bottom edge for thumb/S-Pen ergonomics)
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.round(window.innerWidth / 2) : 640,
    y: typeof window !== 'undefined' ? Math.max(80, window.innerHeight - 44) : 720,
  }));

  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // Keep toolbar safely inside viewport on resize / rotation
  const clampPosition = (nx: number, ny: number) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = toolbarRef.current?.getBoundingClientRect();
    const halfW = rect ? Math.min(rect.width / 2, vw / 2 - 8) : 32;
    const halfH = rect ? rect.height / 2 : 28;
    return {
      x: Math.max(halfW + 8, Math.min(vw - halfW - 8, nx)),
      y: Math.max(halfH + 8, Math.min(vh - halfH - 8, ny)),
    };
  };

  useEffect(() => {
    const onResize = () => {
      setPos((prev) => clampPosition(prev.x, prev.y));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Close popover when clicking outside toolbar
  useEffect(() => {
    if (!openPopover) return;
    const onOutside = (e: PointerEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
        setConfirmClear(false);
        setShowInstallHelp(false);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [openPopover]);

  const handleDragStart = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    setPos(clampPosition(drag.origX + dx, drag.origY + dy));
  };

  const handleDragEnd = (
    e: React.PointerEvent<HTMLElement>,
    onTapIfNotDragged?: () => void
  ) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    dragRef.current = null;
    if (!drag.moved && onTapIfNotDragged) {
      onTapIfNotDragged();
    }
  };

  const isShapeActive =
    settings.tool === 'line' ||
    settings.tool === 'arrow' ||
    settings.tool === 'rect' ||
    settings.tool === 'circle' ||
    settings.tool === 'triangle';

  const openBelow =
    pos.y < (typeof window !== 'undefined' ? window.innerHeight * 0.45 : 350);
  const activePage = pages[activePageIndex];

  const selectToolWithPopover = (tool: ToolType, popover: PopoverKey) => {
    if (settings.tool === tool) {
      setOpenPopover((prev) => (prev === popover ? null : popover));
    } else {
      onChangeSettings({ tool });
      setOpenPopover(null);
    }
  };

  const handleInstallClick = () => {
    if (isInstallable) {
      onInstallApp();
      setOpenPopover(null);
    } else {
      setShowInstallHelp((prev) => !prev);
    }
  };

  // Collapsed single floating icon button
  if (collapsed) {
    return (
      <div
        ref={toolbarRef}
        style={{
          left: pos.x,
          top: pos.y,
          transform: 'translate(-50%, -50%)',
          touchAction: 'none',
        }}
        className="fixed z-40 select-none"
      >
        <button
          type="button"
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={(e) => handleDragEnd(e, () => setCollapsed(false))}
          onPointerCancel={(e) => handleDragEnd(e)}
          title="Tap to expand Teaching Pad toolbar (or drag to move)"
          aria-label="Expand toolbar"
          className="relative flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-slate-900/90 text-white shadow-2xl backdrop-blur-md transition-transform hover:scale-105 active:scale-95"
        >
          <PenTool className="h-5 w-5" />
          <span
            style={{
              backgroundColor:
                settings.tool === 'pencil' ? settings.pencilColor : settings.penColor,
            }}
            className="absolute bottom-2 right-2 h-2.5 w-2.5 rounded-full ring-2 ring-slate-900"
          />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={toolbarRef}
      style={{
        left: pos.x,
        top: pos.y,
        transform: 'translate(-50%, -50%)',
        touchAction: 'none',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed z-40 max-w-[calc(100vw-16px)] select-none"
    >
      {/* Contextual Floating Popover */}
      {openPopover && (
        <div
          className={`absolute left-1/2 z-50 w-[min(330px,calc(100vw-24px))] -translate-x-1/2 rounded-2xl border border-white/15 bg-slate-900/95 p-3.5 text-white shadow-2xl backdrop-blur-xl ${
            openBelow ? 'top-full mt-2.5' : 'bottom-full mb-2.5'
          }`}
        >
          {/* PEN POPOVER */}
          {openPopover === 'pen' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Smooth Pen</span>
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                  aria-label="Close"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() =>
                      onChangeSettings({
                        penColor: c.hex,
                        shapeColor: c.hex,
                        textColor: c.hex,
                      })
                    }
                    title={c.name}
                    aria-label={c.name}
                    style={{ backgroundColor: c.hex }}
                    className={`h-7 w-7 rounded-full border border-white/25 transition-transform ${
                      settings.penColor === c.hex
                        ? 'scale-110 ring-2 ring-sky-400 ring-offset-2 ring-offset-slate-900'
                        : 'hover:scale-105'
                    }`}
                  />
                ))}
              </div>

              <ToolSizeControl
                label="Pen Thickness"
                value={settings.penSize}
                onChange={(penSize) => onChangeSettings({ penSize })}
                presets={PEN_PRESETS}
                previewColor={settings.penColor}
                previewVariant="pen"
              />

              <button
                type="button"
                onClick={() =>
                  onChangeSettings({ palmRejection: !settings.palmRejection })
                }
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                  settings.palmRejection
                    ? 'bg-sky-600/25 text-sky-200 ring-1 ring-sky-400/40'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <span>S-Pen Palm Rejection (Pen-Only)</span>
                <span className="font-mono-tabular font-semibold">
                  {settings.palmRejection ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          )}

          {/* PENCIL POPOVER */}
          {openPopover === 'pencil' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Graphite Pencil
                </span>
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                  aria-label="Close"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => onChangeSettings({ pencilColor: c.hex })}
                    title={c.name}
                    aria-label={c.name}
                    style={{ backgroundColor: c.hex }}
                    className={`h-7 w-7 rounded-full border border-white/25 transition-transform ${
                      settings.pencilColor === c.hex
                        ? 'scale-110 ring-2 ring-sky-400 ring-offset-2 ring-offset-slate-900'
                        : 'hover:scale-105'
                    }`}
                  />
                ))}
              </div>

              <ToolSizeControl
                label="Pencil Thickness"
                value={settings.pencilSize}
                onChange={(pencilSize) => onChangeSettings({ pencilSize })}
                presets={PENCIL_PRESETS}
                previewColor={settings.pencilColor}
                previewVariant="pencil"
              />

              <button
                type="button"
                onClick={() =>
                  onChangeSettings({ palmRejection: !settings.palmRejection })
                }
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                  settings.palmRejection
                    ? 'bg-sky-600/25 text-sky-200 ring-1 ring-sky-400/40'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <span>S-Pen Palm Rejection (Pen-Only)</span>
                <span className="font-mono-tabular font-semibold">
                  {settings.palmRejection ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          )}

          {/* HIGHLIGHTER POPOVER */}
          {openPopover === 'highlighter' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Translucent Highlighter
                </span>
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-2.5">
                {HIGHLIGHTER_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => onChangeSettings({ highlighterColor: c.hex })}
                    title={c.name}
                    style={{ backgroundColor: c.hex }}
                    className={`h-8 w-8 rounded-full transition-transform ${
                      settings.highlighterColor === c.hex
                        ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-900'
                        : 'hover:scale-105'
                    }`}
                  />
                ))}
              </div>

              <ToolSizeControl
                label="Highlighter Width"
                value={settings.highlighterSize}
                onChange={(highlighterSize) => onChangeSettings({ highlighterSize })}
                presets={HIGHLIGHTER_PRESETS}
                previewColor={settings.highlighterColor}
                previewVariant="highlighter"
              />
            </div>
          )}

          {/* LASER POPOVER */}
          {openPopover === 'laser' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Fading Laser Pointer (2s)
                </span>
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-2.5">
                {LASER_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => onChangeSettings({ laserColor: c.hex })}
                    title={c.name}
                    style={{ backgroundColor: c.hex }}
                    className={`h-8 w-8 rounded-full transition-transform ${
                      settings.laserColor === c.hex
                        ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-900'
                        : ''
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* ERASER POPOVER */}
          {openPopover === 'eraser' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Eraser</span>
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover(null);
                    setConfirmClear(false);
                  }}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeSettings({ eraserMode: 'stroke' })}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                    settings.eraserMode === 'stroke'
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Stroke Eraser
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSettings({ eraserMode: 'area' })}
                  className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                    settings.eraserMode === 'area'
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Area Eraser
                </button>
              </div>

              <ToolSizeControl
                label="Eraser Size"
                value={settings.eraserSize}
                onChange={(eraserSize) => onChangeSettings({ eraserSize })}
                presets={ERASER_PRESETS}
                previewColor="#FFFFFF"
                previewVariant="eraser"
              />

              <div className="border-t border-white/10 pt-2.5">
                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-500/15 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear Current Page</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClearPage();
                        setConfirmClear(false);
                        setOpenPopover(null);
                      }}
                      className="flex-1 rounded-lg bg-rose-600 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      Confirm Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/15"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SHAPES & MATHS TOOLS POPOVER */}
          {openPopover === 'shapes' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Shapes &amp; Maths Tools
                </span>
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {SHAPE_TOOLS.map((sh) => (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => {
                      onChangeSettings({ tool: sh.id });
                      setOpenPopover(null);
                    }}
                    title={sh.label}
                    className={`flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] font-medium transition-colors ${
                      settings.tool === sh.id
                        ? 'bg-sky-600 text-white'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {sh.icon}
                    <span>{sh.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => onChangeSettings({ shapeColor: c.hex })}
                    style={{ backgroundColor: c.hex }}
                    className={`h-6 w-6 rounded-full border border-white/25 ${
                      settings.shapeColor === c.hex
                        ? 'scale-110 ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-900'
                        : ''
                    }`}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 pt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onToggleRuler();
                    setOpenPopover(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                    rulerVisible
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Ruler className="h-3.5 w-3.5" />
                  <span>{rulerVisible ? 'Hide Ruler' : 'Maths Ruler'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeSettings({ showGridOverlay: !settings.showGridOverlay })
                  }
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                    settings.showGridOverlay
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Grid2x2 className="h-3.5 w-3.5" />
                  <span>{settings.showGridOverlay ? 'Grid On' : 'Grid Overlay'}</span>
                </button>
              </div>
            </div>
          )}

          {/* TEXT TOOL POPOVER */}
          {openPopover === 'text' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Text Style</span>
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => onChangeSettings({ textColor: c.hex })}
                    style={{ backgroundColor: c.hex }}
                    className={`h-7 w-7 rounded-full border border-white/25 ${
                      settings.textColor === c.hex
                        ? 'scale-110 ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-900'
                        : ''
                    }`}
                  />
                ))}
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[18, 24, 32, 42].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onChangeSettings({ textSize: sz })}
                    className={`font-mono-tabular rounded-lg py-1.5 text-xs font-semibold ${
                      settings.textSize === sz
                        ? 'bg-sky-600 text-white'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {sz}px
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* BOARD BACKGROUNDS, PAGES & INSTALL APP POPOVER */}
          {openPopover === 'board' && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Board, Pages &amp; App
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover(null);
                    setShowInstallHelp(false);
                  }}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Background Switcher */}
              <div className="grid grid-cols-5 gap-1.5">
                {BACKGROUNDS.map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => onChangeBackground(bg.id)}
                    className={`flex flex-col items-center gap-1 rounded-lg p-1.5 text-[10px] font-medium transition-colors ${
                      activePage.background === bg.id
                        ? 'bg-sky-600/30 text-white ring-1 ring-sky-400'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      style={{ backgroundColor: bg.swatch }}
                      className="h-6 w-full rounded border border-white/20"
                    />
                    <span className="w-full truncate text-center">
                      {bg.label.split(' ')[0]}
                    </span>
                  </button>
                ))}
              </div>

              {/* Multi-Page Controls */}
              <div className="space-y-2 border-t border-white/10 pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">
                    Pages ({activePageIndex + 1} / {pages.length})
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onDuplicatePage}
                      title="Duplicate current page"
                      className="flex h-7 items-center gap-1 rounded-md bg-white/10 px-2 text-[11px] font-medium text-slate-200 hover:bg-white/15"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </button>
                    <button
                      type="button"
                      onClick={onAddPage}
                      className="flex h-7 items-center gap-1 rounded-md bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>New Page</span>
                    </button>
                  </div>
                </div>

                <div className="no-scrollbar flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                  {pages.map((p, idx) => (
                    <div
                      key={p.id}
                      className={`flex items-center rounded-lg border text-xs ${
                        idx === activePageIndex
                          ? 'border-sky-400 bg-sky-600/30 text-white'
                          : 'border-white/10 bg-white/5 text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectPage(idx)}
                        className="font-mono-tabular px-2.5 py-1.5 font-semibold"
                      >
                        {idx + 1}
                      </button>
                      {pages.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeletePage(idx)}
                          title="Delete page"
                          aria-label={`Delete page ${idx + 1}`}
                          className="pr-1.5 text-slate-400 hover:text-rose-400"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Install App Button (Hidden automatically when already installed in standalone mode) */}
              {!isInstalled && (
                <div className="space-y-2 border-t border-white/10 pt-2.5">
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                      isInstallable
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-white/10 text-slate-100 hover:bg-white/15'
                    }`}
                  >
                    <MonitorDown className="h-4 w-4 shrink-0" />
                    <span>
                      {isInstallable
                        ? 'Install App'
                        : isIOS
                        ? 'Install App on iOS'
                        : 'Install App (Android / Laptop)'}
                    </span>
                  </button>

                  {showInstallHelp && (
                    <p className="rounded-lg bg-white/5 px-2.5 py-2 text-[11px] leading-relaxed text-slate-300">
                      {isIOS
                        ? 'In Safari, tap Share at the bottom, then choose "Add to Home Screen".'
                        : 'Open Teaching Pad in its own browser tab (Chrome, Edge, or Samsung Internet) and tap the install icon in the address bar or browser menu -> "Install App".'}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* EXPORT POPOVER */}
          {openPopover === 'export' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Export Lecture Notes
                </span>
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  onExportPDF();
                  setOpenPopover(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl bg-sky-600 px-3.5 py-2.5 text-left text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <FileDown className="h-4 w-4 shrink-0" />
                <span>
                  Export All {pages.length} Page{pages.length > 1 ? 's' : ''} as PDF
                </span>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => {
                  onExportPNG();
                  setOpenPopover(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl bg-white/10 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-50"
              >
                <ImageDown className="h-4 w-4 shrink-0" />
                <span>Export Current Page as PNG</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Semi-Transparent Draggable Pill Toolbar */}
      <div className="flex items-center rounded-full border border-white/15 bg-slate-900/90 px-1.5 py-1.5 text-white shadow-2xl backdrop-blur-md">
        {/* Drag Handle */}
        <button
          type="button"
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={(e) => handleDragEnd(e)}
          onPointerCancel={(e) => handleDragEnd(e)}
          title="Drag toolbar anywhere"
          aria-label="Drag toolbar"
          className="flex h-10 w-7 shrink-0 cursor-grab items-center justify-center rounded-full text-slate-400 hover:text-white active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>

        {/* Horizontally scrollable inner tool strip for narrow phone screens */}
        <div className="no-scrollbar flex items-center gap-0.5 overflow-x-auto px-0.5">
          {/* Select / Move */}
          <button
            type="button"
            onClick={() => {
              onChangeSettings({ tool: 'select' });
              setOpenPopover(null);
            }}
            title="Select, Move & Resize Images/Text"
            aria-label="Select tool"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              settings.tool === 'select'
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <MousePointer2 className="h-4 w-4" />
          </button>

          {/* Smooth Pen */}
          <button
            type="button"
            onClick={() => selectToolWithPopover('pen', 'pen')}
            title={`Smooth Pen (${Math.round(settings.penSize)}px) — tap again for size & color`}
            aria-label="Pen tool"
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              settings.tool === 'pen'
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <PenTool className="h-4 w-4" />
            <span
              style={{ backgroundColor: settings.penColor }}
              className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 rounded-full ring-1 ring-white"
            />
          </button>

          {/* Graphite Pencil */}
          <button
            type="button"
            onClick={() => selectToolWithPopover('pencil', 'pencil')}
            title={`Pencil (${Math.round(settings.pencilSize)}px) — tap again for size & color`}
            aria-label="Pencil tool"
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              settings.tool === 'pencil'
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Pencil className="h-4 w-4" />
            <span
              style={{ backgroundColor: settings.pencilColor }}
              className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 rounded-full ring-1 ring-white"
            />
          </button>

          {/* Highlighter */}
          <button
            type="button"
            onClick={() => selectToolWithPopover('highlighter', 'highlighter')}
            title={`Highlighter (${Math.round(settings.highlighterSize)}px) — tap again for size & color`}
            aria-label="Highlighter tool"
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              settings.tool === 'highlighter'
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Highlighter className="h-4 w-4" />
            <span
              style={{ backgroundColor: settings.highlighterColor }}
              className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 rounded-full ring-1 ring-slate-900"
            />
          </button>

          {/* Fading Laser Pointer */}
          <button
            type="button"
            onClick={() => selectToolWithPopover('laser', 'laser')}
            title="Fading Laser Pointer (disappears in 2s)"
            aria-label="Laser pointer"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              settings.tool === 'laser'
                ? 'bg-rose-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Crosshair className="h-4 w-4" />
          </button>

          {/* Eraser */}
          <button
            type="button"
            onClick={() => selectToolWithPopover('eraser', 'eraser')}
            title={`Eraser (${Math.round(settings.eraserSize)}px) — tap again for size, mode & clear`}
            aria-label="Eraser tool"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              settings.tool === 'eraser'
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Eraser className="h-4 w-4" />
          </button>

          {/* Shapes & Maths Tools */}
          <button
            type="button"
            onClick={() => setOpenPopover((p) => (p === 'shapes' ? null : 'shapes'))}
            title="Shapes, Maths Ruler & Grid"
            aria-label="Shapes and math tools"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              isShapeActive || openPopover === 'shapes' || rulerVisible
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Shapes className="h-4 w-4" />
          </button>

          {/* Text Tool */}
          <button
            type="button"
            onClick={() => selectToolWithPopover('text', 'text')}
            title="Text Tool (tap again for size & color)"
            aria-label="Text tool"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              settings.tool === 'text'
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Type className="h-4 w-4" />
          </button>

          <div className="mx-1 h-5 w-px shrink-0 bg-white/20" />

          {/* Prominent Easy-to-Tap Undo (Step Back) & Redo Buttons */}
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title={
              canUndo
                ? `Undo · Step Back (${undoCount} step${undoCount > 1 ? 's' : ''}) [Ctrl+Z]`
                : 'Undo (Ctrl+Z)'
            }
            aria-label="Undo step back"
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 active:scale-95 disabled:bg-transparent disabled:text-slate-500 disabled:opacity-45"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title={
              canRedo
                ? `Redo (${redoCount} step${redoCount > 1 ? 's' : ''}) [Ctrl+Y]`
                : 'Redo (Ctrl+Y)'
            }
            aria-label="Redo"
            className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 active:scale-95 disabled:bg-transparent disabled:text-slate-500 disabled:opacity-45"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          <div className="mx-1 h-5 w-px shrink-0 bg-white/20" />

          {/* Split-Screen Toggle */}
          <button
            type="button"
            onClick={onToggleSplitScreen}
            title={
              splitScreen
                ? 'Switch to Single Full Whiteboard'
                : 'Open Double Window (Split-Screen)'
            }
            aria-label="Toggle split screen"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              splitScreen
                ? 'bg-emerald-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Columns2 className="h-4 w-4" />
          </button>

          {/* Import File */}
          <button
            type="button"
            onClick={onOpenImport}
            title="Import PDF, Image, Word, Excel, or PowerPoint"
            aria-label="Import file"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-200 hover:bg-white/10"
          >
            <FolderOpen className="h-4 w-4" />
          </button>

          {/* Backgrounds, Pages & App Install Menu */}
          <button
            type="button"
            onClick={() => setOpenPopover((p) => (p === 'board' ? null : 'board'))}
            title="Board Backgrounds, Pages & Install App"
            aria-label="Board backgrounds, pages and app menu"
            className={`flex h-10 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors ${
              openPopover === 'board'
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Layers className="h-4 w-4" />
            <span className="font-mono-tabular">
              {activePageIndex + 1}/{pages.length}
            </span>
          </button>

          {/* Quick Prev / Next / Add Page */}
          <button
            type="button"
            disabled={activePageIndex === 0}
            onClick={() => onSelectPage(activePageIndex - 1)}
            title="Previous page"
            aria-label="Previous page"
            className="hidden h-9 w-8 shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 disabled:opacity-30 sm:flex"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (activePageIndex < pages.length - 1) {
                onSelectPage(activePageIndex + 1);
              } else {
                onAddPage();
              }
            }}
            title={activePageIndex < pages.length - 1 ? 'Next page' : 'Add new blank page'}
            aria-label={
              activePageIndex < pages.length - 1 ? 'Next page' : 'Add new blank page'
            }
            className="flex h-9 w-8 shrink-0 items-center justify-center rounded-full text-slate-200 hover:bg-white/10"
          >
            {activePageIndex < pages.length - 1 ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
          </button>

          <div className="mx-1 h-5 w-px shrink-0 bg-white/15" />

          {/* Export Notes */}
          <button
            type="button"
            onClick={() => setOpenPopover((p) => (p === 'export' ? null : 'export'))}
            title="Export Notes as PDF or PNG"
            aria-label="Export notes"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              openPopover === 'export'
                ? 'bg-sky-600 text-white'
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <Download className="h-4 w-4" />
          </button>

          {/* Direct 1-Click Install App button on toolbar when browser install prompt is ready */}
          {isInstallable && !isInstalled && (
            <button
              type="button"
              onClick={onInstallApp}
              title="Install Teaching Pad as a standalone app"
              aria-label="Install app"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600/25 text-emerald-300 transition-colors hover:bg-emerald-600 hover:text-white"
            >
              <MonitorDown className="h-4 w-4" />
            </button>
          )}

          {/* Record Lecture */}
          <button
            type="button"
            onClick={onOpenRecordingModal}
            title="Record Lecture (Board, Audio, Webcam PiP)"
            aria-label="Record lecture"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
              isRecording
                ? 'bg-rose-600 text-white'
                : 'text-rose-400 hover:bg-rose-500/20 hover:text-rose-300'
            }`}
          >
            <Video className="h-4 w-4" />
          </button>
        </div>

        {/* 1-Tap Minimize / Collapse Toolbar */}
        <button
          type="button"
          onClick={() => {
            setOpenPopover(null);
            setCollapsed(true);
          }}
          title="Minimize toolbar to a single floating icon"
          aria-label="Minimize toolbar"
          className="ml-0.5 flex h-10 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <Minimize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
