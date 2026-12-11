import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Copy,
  Crosshair,
  Download,
  Eraser,
  FileDown,
  FolderPlus,
  Grid2x2,
  GripHorizontal,
  Highlighter,
  ImageDown,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  MonitorDown,
  MousePointer2,
  PenTool,
  Pencil,
  Plus,
  Radio,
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

type SubPanelKey =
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
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-medium text-slate-300">{label}</div>
          <div className="font-mono-tabular text-xs font-semibold text-white">
            {clamped}px
          </div>
        </div>

        {/* Live Size Preview Circle */}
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
  liveMode: boolean;
  onToggleLiveMode: () => void;
  faceCamEnabled: boolean;
  onToggleFaceCam: () => void;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallApp: () => void;
}

const SHAPE_TOOLS: Array<{ id: ToolType; label: string; icon: React.ReactNode }> = [
  { id: 'line', label: 'Line', icon: <Minus className="h-4 w-4 -rotate-45" /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight className="h-4 w-4" /> },
  { id: 'rect', label: 'Rect', icon: <Square className="h-4 w-4" /> },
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
  liveMode,
  onToggleLiveMode,
  faceCamEnabled,
  onToggleFaceCam,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallApp,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);

  // DEFAULT HIDDEN: only one small circular floating popup button is shown on load
  const [expanded, setExpanded] = useState<boolean>(false);
  const [activeSubPanel, setActiveSubPanel] = useState<SubPanelKey>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [showInstallHelp, setShowInstallHelp] = useState<boolean>(false);

  // Brief cooldown after manual close so mouse/S-Pen hover doesn't instantly reopen it
  const suppressHoverUntilRef = useRef<number>(0);

  // Track live viewport so popup width & clamping stay exact on rotation/resize
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  // Floating button position (defaults to bottom-right corner so 100% of board stays open)
  const [fabPos, setFabPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(40, window.innerWidth - 44) : 1200,
    y: typeof window !== 'undefined' ? Math.max(40, window.innerHeight - 44) : 720,
  }));

  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const clampFab = (nx: number, ny: number) => {
    const pad = 32;
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    return {
      x: Math.max(pad, Math.min(w - pad, nx)),
      y: Math.max(pad, Math.min(h - pad, ny)),
    };
  };

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      setFabPos((prev) => clampFab(prev.x, prev.y));
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const collapseMenu = (suppressHoverMs = 350) => {
    suppressHoverUntilRef.current = performance.now() + suppressHoverMs;
    setExpanded(false);
    setActiveSubPanel(null);
    setConfirmClear(false);
    setShowInstallHelp(false);
  };

  // Click / tap anywhere outside the popup collapses it back into the single floating button
  useEffect(() => {
    if (!expanded) return;
    const onPointerDownOutside = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        collapseMenu(200);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        collapseMenu(200);
      }
    };
    window.addEventListener('pointerdown', onPointerDownOutside, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDownOutside, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  const handleDragStart = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: fabPos.x,
      origY: fabPos.y,
      moved: false,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      drag.moved = true;
    }
    setFabPos(clampFab(drag.origX + dx, drag.origY + dy));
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

  const activePage = pages[activePageIndex];

  const handleSelectTool = (tool: ToolType, panel: SubPanelKey) => {
    if (settings.tool === tool) {
      setActiveSubPanel((prev) => (prev === panel ? null : panel));
    } else {
      onChangeSettings({ tool });
      setActiveSubPanel(panel);
    }
  };

  const handleInstallClick = () => {
    if (isInstallable) {
      onInstallApp();
      collapseMenu();
    } else {
      setShowInstallHelp((prev) => !prev);
    }
  };

  const activeColorDot =
    settings.tool === 'pencil'
      ? settings.pencilColor
      : settings.tool === 'highlighter'
      ? settings.highlighterColor
      : settings.tool === 'laser'
      ? settings.laserColor
      : settings.penColor;

  // Compute safe popup anchor coordinates so the popup NEVER overflows off any screen edge
  const vw = viewport.w;
  const vh = viewport.h;
  const popupWidth = Math.min(416, vw - 16);
  const popupLeft = Math.max(
    8,
    Math.min(vw - popupWidth - 8, fabPos.x - popupWidth + 28)
  );
  const openAbove = fabPos.y > vh * 0.45;
  const popupVerticalStyle: React.CSSProperties = openAbove
    ? { bottom: Math.max(12, Math.min(vh - 140, vh - fabPos.y - 26)) }
    : { top: Math.max(12, Math.min(vh - 220, fabPos.y - 26)) };

  return (
    <div ref={rootRef} className="fixed inset-0 z-40 pointer-events-none select-none">
      {/* SINGLE COMPACT MOVABLE FLOATING POPUP BUTTON (Tiny semi-transparent dot in Live Mode) */}
      {!expanded && (
        <div
          style={{
            left: fabPos.x,
            top: fabPos.y,
            transform: 'translate(-50%, -50%)',
            touchAction: 'none',
          }}
          className="pointer-events-auto fixed z-40"
        >
          <button
            type="button"
            onPointerEnter={(e) => {
              // Expand smoothly on mouse or S-Pen hover (respecting brief close cooldown)
              if (
                (e.pointerType === 'mouse' || e.pointerType === 'pen') &&
                !dragRef.current &&
                performance.now() > suppressHoverUntilRef.current
              ) {
                setExpanded(true);
              }
            }}
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={(e) => handleDragEnd(e, () => setExpanded(true))}
            onPointerCancel={(e) => handleDragEnd(e)}
            title={
              liveMode
                ? 'Live Mode active — tap or hover to open tools'
                : 'Tap or hover to open SanviBoard tools (drag to move)'
            }
            aria-label="Open SanviBoard toolbar"
            className={
              liveMode
                ? 'relative flex h-8 w-8 cursor-grab items-center justify-center rounded-full border border-white/30 bg-slate-900/35 text-white/80 opacity-45 shadow-md backdrop-blur-xs transition-all hover:scale-110 hover:bg-slate-900/90 hover:opacity-100 active:cursor-grabbing'
                : 'relative flex h-[52px] w-[52px] cursor-grab items-center justify-center rounded-full border border-white/25 bg-slate-900/90 text-white shadow-2xl backdrop-blur-md transition-transform hover:scale-105 active:scale-95 active:cursor-grabbing'
            }
          >
            {liveMode ? (
              <span
                style={{ backgroundColor: activeColorDot }}
                className="h-2.5 w-2.5 rounded-full ring-2 ring-white/70"
              />
            ) : (
              <>
                <PenTool className="h-5 w-5" />
                <span
                  style={{ backgroundColor: activeColorDot }}
                  className="absolute bottom-2 right-2 h-2.5 w-2.5 rounded-full ring-2 ring-slate-900"
                />
              </>
            )}
            {isRecording && (
              <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500 ring-2 ring-white" />
            )}
          </button>
        </div>
      )}

      {/* EXPANDED RESPONSIVE GRID POPUP TOOLBAR */}
      {expanded && (
        <div
          style={{
            left: popupLeft,
            width: popupWidth,
            touchAction: 'manipulation',
            ...popupVerticalStyle,
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed z-50 flex max-h-[calc(100dvh-24px)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-900/95 text-white shadow-2xl backdrop-blur-xl"
        >
          {/* Compact Top Bar: Drag Handle + Undo/Redo + Close */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
            <div
              onPointerDown={handleDragStart}
              onPointerMove={handleDragMove}
              onPointerUp={(e) => handleDragEnd(e)}
              onPointerCancel={(e) => handleDragEnd(e)}
              style={{ touchAction: 'none' }}
              title="Drag to move toolbar"
              className="flex cursor-grab items-center gap-2 py-1 text-slate-300 active:cursor-grabbing"
            >
              <GripHorizontal className="h-4 w-4 text-slate-400" />
              <img
                src="/assets/aistudio/1797000247936_6386ac87.png"
                alt="SanviBoard logo"
                className="h-5 w-5 rounded-md object-cover ring-1 ring-white/20"
              />
              <span className="text-xs font-semibold tracking-tight text-white whitespace-nowrap">
                SanviBoard
              </span>
              <span className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap">
                · Page {activePageIndex + 1}/{pages.length}
              </span>
            </div>

            <div className="flex items-center gap-1">
              {/* Quick Step Back (Undo) & Redo right in header */}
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
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20 active:scale-95 disabled:bg-transparent disabled:text-slate-500 disabled:opacity-45"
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
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20 active:scale-95 disabled:bg-transparent disabled:text-slate-500 disabled:opacity-45"
              >
                <Redo2 className="h-4 w-4" />
              </button>

              <div className="mx-0.5 h-5 w-px bg-white/15" />

              {/* Close / Collapse back to single button */}
              <button
                type="button"
                onClick={() => collapseMenu(450)}
                title="Collapse toolbar to floating button"
                aria-label="Close toolbar"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Body (fits comfortably on every mobile portrait & landscape screen) */}
          <div className="no-scrollbar space-y-2.5 overflow-y-auto p-3">
            {/* ROW 1: Key Live & Teaching Actions (Balanced 3x2 Grid — Zero Cutoff on Any Mobile/Laptop) */}
            <div className="grid grid-cols-3 gap-1.5">
              {/* 1. YouTube Live / Clean Full-Screen Mode */}
              <button
                type="button"
                onClick={() => {
                  const turningOn = !liveMode;
                  onToggleLiveMode();
                  if (turningOn) {
                    collapseMenu(400);
                  }
                }}
                title={
                  liveMode
                    ? 'Exit YouTube Live Full-Screen Mode'
                    : 'Enter Clean Full-Screen YouTube Live Mode (OBS / Screencast ready)'
                }
                className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  liveMode
                    ? 'bg-amber-500 text-slate-950 shadow-sm hover:bg-amber-400'
                    : 'bg-white/10 text-slate-100 hover:bg-white/15'
                }`}
              >
                {liveMode ? (
                  <Minimize2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Radio className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                )}
                <span>{liveMode ? 'Exit Live' : 'Live Mode'}</span>
              </button>

              {/* 2. Quick Draggable Face-Cam (Webcam PiP) Toggle */}
              <button
                type="button"
                onClick={onToggleFaceCam}
                title={
                  faceCamEnabled
                    ? 'Turn off Face-Cam PiP'
                    : 'Show draggable Face-Cam (Webcam PiP) on screen'
                }
                className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  faceCamEnabled
                    ? 'bg-violet-600 text-white shadow-sm hover:bg-violet-500'
                    : 'bg-white/10 text-slate-100 hover:bg-white/15'
                }`}
              >
                {faceCamEnabled ? (
                  <CameraOff className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Camera className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                )}
                <span>{faceCamEnabled ? 'Cam ON' : 'Face-Cam'}</span>
              </button>

              {/* 3. YouTube Recording Button (Clear Red Accent) */}
              <button
                type="button"
                onClick={() => {
                  collapseMenu(250);
                  onOpenRecordingModal();
                }}
                title={
                  isRecording
                    ? 'Stop and save recording'
                    : 'Record YouTube Teaching Video (Board, Audio, Face-Cam PiP)'
                }
                className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-white transition-colors whitespace-nowrap ${
                  isRecording
                    ? 'bg-rose-700 ring-2 ring-rose-300'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                <Video className="h-3.5 w-3.5 shrink-0" />
                <span>{isRecording ? 'Stop Rec' : 'Record'}</span>
              </button>

              {/* 4. Split-Screen (Multi-Window) */}
              <button
                type="button"
                onClick={onToggleSplitScreen}
                title={
                  splitScreen
                    ? 'Exit Split-Screen to Single Full Whiteboard'
                    : 'Open Split-Screen (Paper Viewer + Blank Whiteboard)'
                }
                className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  splitScreen
                    ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-500'
                    : 'bg-white/10 text-slate-100 hover:bg-white/15'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5 shrink-0" />
                <span>{splitScreen ? 'Split ON' : 'Split-Screen'}</span>
              </button>

              {/* 5. Import File (PDF, PPT, Word, Excel, Image) */}
              <button
                type="button"
                onClick={() => {
                  collapseMenu(250);
                  onOpenImport();
                }}
                title="Import PDF, PPT, Word, Excel, or Image"
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-sky-600/90 px-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500 whitespace-nowrap"
              >
                <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                <span>Import File</span>
              </button>

              {/* 6. Export PDF / PNG */}
              <button
                type="button"
                onClick={() =>
                  setActiveSubPanel((prev) => (prev === 'export' ? null : 'export'))
                }
                title="Export Notes as PDF or PNG"
                className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeSubPanel === 'export'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/10 text-slate-100 hover:bg-white/15'
                }`}
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>Export</span>
              </button>
            </div>

            {liveMode && (
              <div className="flex items-center justify-between rounded-xl bg-amber-500/15 px-3 py-1.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/30">
                <span className="flex items-center gap-1.5">
                  <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                  <span>YouTube Live Clean Full-Screen Active</span>
                </span>
                <button
                  type="button"
                  onClick={onToggleFaceCam}
                  className="font-semibold text-white underline underline-offset-2 hover:text-amber-100"
                >
                  {faceCamEnabled ? 'Hide Face-Cam' : 'Show Face-Cam'}
                </button>
              </div>
            )}

            {/* ROW 2 & 3: Compact 5-Column Tool Grid (Zero Overflow on 360px+ Mobile!) */}
            <div className="grid grid-cols-5 gap-1.5">
              {/* Smooth Pen */}
              <button
                type="button"
                onClick={() => handleSelectTool('pen', 'pen')}
                className={`relative flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  settings.tool === 'pen'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <PenTool className="h-4 w-4" />
                <span>Pen</span>
                <span
                  style={{ backgroundColor: settings.penColor }}
                  className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-1 ring-white/80"
                />
              </button>

              {/* Graphite Pencil */}
              <button
                type="button"
                onClick={() => handleSelectTool('pencil', 'pencil')}
                className={`relative flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  settings.tool === 'pencil'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Pencil className="h-4 w-4" />
                <span>Pencil</span>
                <span
                  style={{ backgroundColor: settings.pencilColor }}
                  className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-1 ring-white/80"
                />
              </button>

              {/* Highlighter */}
              <button
                type="button"
                onClick={() => handleSelectTool('highlighter', 'highlighter')}
                className={`relative flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  settings.tool === 'highlighter'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Highlighter className="h-4 w-4" />
                <span>Highlight</span>
                <span
                  style={{ backgroundColor: settings.highlighterColor }}
                  className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-1 ring-slate-900"
                />
              </button>

              {/* Eraser */}
              <button
                type="button"
                onClick={() => handleSelectTool('eraser', 'eraser')}
                className={`flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  settings.tool === 'eraser'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Eraser className="h-4 w-4" />
                <span>Eraser</span>
              </button>

              {/* Fading Laser Pointer */}
              <button
                type="button"
                onClick={() => handleSelectTool('laser', 'laser')}
                className={`flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  settings.tool === 'laser'
                    ? 'bg-rose-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Crosshair className="h-4 w-4" />
                <span>Laser</span>
              </button>

              {/* Shapes & Maths */}
              <button
                type="button"
                onClick={() =>
                  setActiveSubPanel((prev) => (prev === 'shapes' ? null : 'shapes'))
                }
                className={`flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  isShapeActive || activeSubPanel === 'shapes'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Shapes className="h-4 w-4" />
                <span>Shapes</span>
              </button>

              {/* Text Tool */}
              <button
                type="button"
                onClick={() => handleSelectTool('text', 'text')}
                className={`flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  settings.tool === 'text'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Type className="h-4 w-4" />
                <span>Text</span>
              </button>

              {/* Select / Move */}
              <button
                type="button"
                onClick={() => {
                  onChangeSettings({ tool: 'select' });
                  setActiveSubPanel(null);
                }}
                className={`flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  settings.tool === 'select'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <MousePointer2 className="h-4 w-4" />
                <span>Select</span>
              </button>

              {/* Quick Maths Ruler Toggle */}
              <button
                type="button"
                onClick={() => {
                  onToggleRuler();
                }}
                className={`flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  rulerVisible
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Ruler className="h-4 w-4" />
                <span>Ruler</span>
              </button>

              {/* Board Backgrounds, Pages & Install App */}
              <button
                type="button"
                onClick={() =>
                  setActiveSubPanel((prev) => (prev === 'board' ? null : 'board'))
                }
                className={`flex h-13 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors ${
                  activeSubPanel === 'board'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Layers className="h-4 w-4" />
                <span>Pages</span>
              </button>
            </div>

            {/* Quick Page Bar + Install App shortcut when no sub-panel is expanded */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={activePageIndex === 0}
                  onClick={() => onSelectPage(activePageIndex - 1)}
                  aria-label="Previous page"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-slate-200 hover:bg-white/15 disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="font-mono-tabular px-1.5 text-xs font-semibold text-slate-200 whitespace-nowrap">
                  {activePageIndex + 1} / {pages.length}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (activePageIndex < pages.length - 1) {
                      onSelectPage(activePageIndex + 1);
                    } else {
                      onAddPage();
                    }
                  }}
                  aria-label={
                    activePageIndex < pages.length - 1 ? 'Next page' : 'Add page'
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-slate-200 hover:bg-white/15"
                >
                  {activePageIndex < pages.length - 1 ? (
                    <ChevronRight className="h-4 w-4" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onAddPage}
                  className="flex h-8 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-[11px] font-semibold text-white hover:bg-white/15 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Page</span>
                </button>

                {!isInstalled && (
                  <button
                    type="button"
                    onClick={handleInstallClick}
                    className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      isInstallable
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-white/10 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    <MonitorDown className="h-3.5 w-3.5" />
                    <span>Install App</span>
                  </button>
                )}
              </div>
            </div>

            {showInstallHelp && !isInstalled && (
              <p className="rounded-xl bg-white/5 px-3 py-2 text-[11px] leading-relaxed text-slate-300">
                {isIOS
                  ? 'In Safari, tap Share at the bottom, then choose "Add to Home Screen".'
                  : 'Open SanviBoard in Chrome, Edge, or Samsung Internet and tap the install icon in the address bar or browser menu -> "Install App".'}
              </p>
            )}

            {/* INLINE EXPANDABLE SUB-PANEL (Pen / Pencil / Highlighter / Eraser / Shapes / Text / Board / Export) */}
            {activeSubPanel && (
              <div className="space-y-3 border-t border-white/10 pt-2.5">
                {/* PEN SETTINGS */}
                {activeSubPanel === 'pen' && (
                  <>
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
                  </>
                )}

                {/* PENCIL SETTINGS */}
                {activeSubPanel === 'pencil' && (
                  <>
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
                  </>
                )}

                {/* HIGHLIGHTER SETTINGS */}
                {activeSubPanel === 'highlighter' && (
                  <>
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
                      onChange={(highlighterSize) =>
                        onChangeSettings({ highlighterSize })
                      }
                      presets={HIGHLIGHTER_PRESETS}
                      previewColor={settings.highlighterColor}
                      previewVariant="highlighter"
                    />
                  </>
                )}

                {/* LASER SETTINGS */}
                {activeSubPanel === 'laser' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300">
                      Laser Color (2s fade)
                    </span>
                    <div className="flex items-center gap-2">
                      {LASER_COLORS.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => onChangeSettings({ laserColor: c.hex })}
                          title={c.name}
                          style={{ backgroundColor: c.hex }}
                          className={`h-7 w-7 rounded-full transition-transform ${
                            settings.laserColor === c.hex
                              ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-900'
                              : ''
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* ERASER SETTINGS */}
                {activeSubPanel === 'eraser' && (
                  <>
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
                            collapseMenu(250);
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
                  </>
                )}

                {/* SHAPES & MATHS TOOLS */}
                {activeSubPanel === 'shapes' && (
                  <>
                    <div className="grid grid-cols-5 gap-1.5">
                      {SHAPE_TOOLS.map((sh) => (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => {
                            onChangeSettings({ tool: sh.id });
                            collapseMenu(250);
                          }}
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
                    <button
                      type="button"
                      onClick={() =>
                        onChangeSettings({ showGridOverlay: !settings.showGridOverlay })
                      }
                      className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                        settings.showGridOverlay
                          ? 'bg-sky-600 text-white'
                          : 'bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <Grid2x2 className="h-3.5 w-3.5" />
                      <span>
                        {settings.showGridOverlay
                          ? 'Maths Grid Overlay: ON'
                          : 'Toggle Maths Grid Overlay'}
                      </span>
                    </button>
                  </>
                )}

                {/* TEXT SETTINGS */}
                {activeSubPanel === 'text' && (
                  <>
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
                  </>
                )}

                {/* BOARD BACKGROUNDS & ALL PAGES */}
                {activeSubPanel === 'board' && (
                  <>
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

                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-300">
                        Switch Pages
                      </span>
                      <button
                        type="button"
                        onClick={onDuplicatePage}
                        className="flex h-7 items-center gap-1 rounded-md bg-white/10 px-2 text-[11px] font-medium text-slate-200 hover:bg-white/15"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Duplicate Page</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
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
                              aria-label={`Delete page ${idx + 1}`}
                              className="pr-1.5 text-slate-400 hover:text-rose-400"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* EXPORT NOTES */}
                {activeSubPanel === 'export' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => {
                        onExportPDF();
                        collapseMenu(250);
                      }}
                      className="flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                    >
                      <FileDown className="h-4 w-4 shrink-0" />
                      <span>
                        PDF ({pages.length} Page{pages.length > 1 ? 's' : ''})
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => {
                        onExportPNG();
                        collapseMenu(250);
                      }}
                      className="flex items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-50"
                    >
                      <ImageDown className="h-4 w-4 shrink-0" />
                      <span>Current Page PNG</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
