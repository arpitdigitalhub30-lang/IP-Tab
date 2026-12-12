import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronRight,
  Circle,
  ClipboardPaste,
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
  RotateCcw,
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

type SubPanelKey = 'shapes' | 'board' | 'export' | null;

interface SizePreset {
  label: 'S' | 'M' | 'L';
  value: number;
}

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
  onPasteFromClipboard: () => void;
  onExportPNG: () => void;
  onExportPDF: () => void;
  isExporting: boolean;
  isRecording: boolean;
  onOpenRecordingModal: () => void;
  liveMode: boolean;
  onToggleLiveMode: () => void;
  faceCamEnabled: boolean;
  onToggleFaceCam: () => void;
  zoomPct: number;
  onResetZoom: () => void;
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
  { label: 'S', value: 2 },
  { label: 'M', value: 5 },
  { label: 'L', value: 12 },
];

const PENCIL_PRESETS: SizePreset[] = [
  { label: 'S', value: 2 },
  { label: 'M', value: 4 },
  { label: 'L', value: 10 },
];

const HIGHLIGHTER_PRESETS: SizePreset[] = [
  { label: 'S', value: 14 },
  { label: 'M', value: 24 },
  { label: 'L', value: 40 },
];

const ERASER_PRESETS: SizePreset[] = [
  { label: 'S', value: 10 },
  { label: 'M', value: 26 },
  { label: 'L', value: 44 },
];

const FAB_SIZE = 54;
const EDGE_MARGIN = 12;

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
  onPasteFromClipboard,
  onExportPNG,
  onExportPDF,
  isExporting,
  isRecording,
  onOpenRecordingModal,
  liveMode,
  onToggleLiveMode,
  faceCamEnabled,
  onToggleFaceCam,
  zoomPct,
  onResetZoom,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallApp,
}) => {
  // Open by default on initial load so all tools are immediately visible
  const [expanded, setExpanded] = useState<boolean>(true);
  const [activeSubPanel, setActiveSubPanel] = useState<SubPanelKey>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [showInstallHelp, setShowInstallHelp] = useState<boolean>(false);

  // Almost-invisible idle Pen Nib button state: solid #0B132B while open, dragging, or briefly active
  const [isDraggingFab, setIsDraggingFab] = useState<boolean>(false);
  const [isFabActive, setIsFabActive] = useState<boolean>(false);
  const fabIdleTimerRef = useRef<number | null>(null);

  const clearFabIdleTimer = () => {
    if (fabIdleTimerRef.current !== null) {
      window.clearTimeout(fabIdleTimerRef.current);
      fabIdleTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearFabIdleTimer();
    };
  }, []);

  // Track live viewport so dock width & clamping stay exact on resize/orientation
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  // Anchor the floating Pen Nib button using right/bottom offsets (defaults to exact bottom: 20px, right: 20px)
  const [fabPos, setFabPos] = useState<{ right: number; bottom: number }>({
    right: 20,
    bottom: 20,
  });

  const dragRef = useRef<{
    startX: number;
    startY: number;
    origRight: number;
    origBottom: number;
    moved: boolean;
  } | null>(null);

  const clampFab = (nextRight: number, nextBottom: number) => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    const maxRight = Math.max(EDGE_MARGIN, w - FAB_SIZE - EDGE_MARGIN);
    const maxBottom = Math.max(EDGE_MARGIN, h - FAB_SIZE - EDGE_MARGIN);
    return {
      right: Math.max(EDGE_MARGIN, Math.min(maxRight, nextRight)),
      bottom: Math.max(EDGE_MARGIN, Math.min(maxBottom, nextBottom)),
    };
  };

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      setFabPos((prev) => clampFab(prev.right, prev.bottom));
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const collapseMenu = () => {
    clearFabIdleTimer();
    setIsFabActive(false);
    setExpanded(false);
    setActiveSubPanel(null);
    setConfirmClear(false);
    setShowInstallHelp(false);
  };

  const toggleMenu = () => {
    clearFabIdleTimer();
    setExpanded((prev) => {
      if (prev) {
        setIsFabActive(false);
        setActiveSubPanel(null);
        setConfirmClear(false);
        setShowInstallHelp(false);
      }
      return !prev;
    });
  };

  // Allow Escape key to quickly collapse the dock when open
  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        collapseMenu();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded]);

  const handleDragStart = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    clearFabIdleTimer();
    setIsDraggingFab(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origRight: fabPos.right,
      origBottom: fabPos.bottom,
      moved: false,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      drag.moved = true;
    }
    setFabPos(clampFab(drag.origRight - dx, drag.origBottom - dy));
  };

  const handleDragEnd = (
    e: React.PointerEvent<HTMLElement>,
    onTapIfNotDragged?: () => void
  ) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    setIsDraggingFab(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore if capture already released
    }
    dragRef.current = null;
    if (!drag.moved && onTapIfNotDragged) {
      onTapIfNotDragged();
    } else if (drag.moved && !expanded) {
      // After dragging while collapsed, keep solid briefly then return to 0.18 opacity after 3s
      setIsFabActive(true);
      clearFabIdleTimer();
      fabIdleTimerRef.current = window.setTimeout(() => {
        setIsFabActive(false);
        fabIdleTimerRef.current = null;
      }, 3000);
    }
  };

  const isShapeActive =
    settings.tool === 'line' ||
    settings.tool === 'arrow' ||
    settings.tool === 'rect' ||
    settings.tool === 'circle' ||
    settings.tool === 'triangle';

  const activePage = pages[activePageIndex];

  const handleSelectTool = (tool: ToolType) => {
    onChangeSettings({ tool });
    setConfirmClear(false);
    if (activeSubPanel === 'shapes' || activeSubPanel === 'export' || activeSubPanel === 'board') {
      setActiveSubPanel(null);
    }
  };

  const handleInstallClick = () => {
    if (isInstallable) {
      onInstallApp();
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
      : isShapeActive
      ? settings.shapeColor
      : settings.tool === 'text'
      ? settings.textColor
      : settings.penColor;

  // Determine current inline stroke thickness & color bindings for instant dock access
  const thicknessConfig: {
    label: string;
    value: number;
    presets: SizePreset[];
    onChange: (next: number) => void;
    previewColor: string;
    isEraser?: boolean;
  } =
    settings.tool === 'pencil'
      ? {
          label: 'Pencil Size',
          value: settings.pencilSize,
          presets: PENCIL_PRESETS,
          onChange: (pencilSize) => onChangeSettings({ pencilSize }),
          previewColor: settings.pencilColor,
        }
      : settings.tool === 'highlighter'
      ? {
          label: 'Highlighter Width',
          value: settings.highlighterSize,
          presets: HIGHLIGHTER_PRESETS,
          onChange: (highlighterSize) => onChangeSettings({ highlighterSize }),
          previewColor: settings.highlighterColor,
        }
      : settings.tool === 'eraser'
      ? {
          label: 'Eraser Size',
          value: settings.eraserSize,
          presets: ERASER_PRESETS,
          onChange: (eraserSize) => onChangeSettings({ eraserSize }),
          previewColor: '#FFFFFF',
          isEraser: true,
        }
      : isShapeActive
      ? {
          label: 'Shape Stroke',
          value: Math.round(settings.shapeSize),
          presets: PEN_PRESETS,
          onChange: (shapeSize) => onChangeSettings({ shapeSize }),
          previewColor: settings.shapeColor,
        }
      : {
          label: 'Stroke Size',
          value: settings.penSize,
          presets: PEN_PRESETS,
          onChange: (penSize) => onChangeSettings({ penSize }),
          previewColor: settings.penColor,
        };

  // Compute safe dock coordinates anchored cleanly beside/above the Pen Nib button
  const vw = viewport.w;
  const vh = viewport.h;
  const dockWidth = Math.min(410, vw - 24);
  const clampedDockRight = Math.max(
    EDGE_MARGIN,
    Math.min(vw - dockWidth - EDGE_MARGIN, fabPos.right)
  );
  const spaceAboveFab = vh - (fabPos.bottom + FAB_SIZE + 12) - EDGE_MARGIN;
  const spaceBelowFab = fabPos.bottom - 12 - EDGE_MARGIN;
  const openAbove = spaceAboveFab >= 240 || spaceAboveFab >= spaceBelowFab;

  const dockPositionStyle: React.CSSProperties = openAbove
    ? {
        right: clampedDockRight,
        bottom: fabPos.bottom + FAB_SIZE + 12,
        width: dockWidth,
        maxHeight: Math.max(220, Math.min(vh - 96, spaceAboveFab)),
      }
    : {
        right: clampedDockRight,
        top: Math.max(EDGE_MARGIN, vh - fabPos.bottom + 12),
        width: dockWidth,
        maxHeight: Math.max(220, Math.min(vh - 96, spaceBelowFab)),
      };

  const clampedThickness = Math.max(1, Math.min(50, Math.round(thicknessConfig.value)));

  return (
    <>
      {/* EXPANDABLE FULL TOOL DOCK (Open by default, smoothly toggles on Pen Nib tap) */}
      <div
        aria-hidden={!expanded}
        style={{
          ...dockPositionStyle,
          zIndex: 9998,
          touchAction: 'manipulation',
        }}
        onPointerDown={(e) => e.stopPropagation()}
        className={`fixed z-[9998] flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-900/95 text-white shadow-2xl backdrop-blur-xl transition-all duration-200 ease-out select-none ${
          expanded
            ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
            : 'pointer-events-none translate-y-3 scale-95 opacity-0'
        }`}
      >
        {/* Dock Header: Drag Handle + Undo / Redo / Clear Page + Collapse */}
        <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-white/10 px-3 py-2">
          <div
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={(e) => handleDragEnd(e)}
            onPointerCancel={(e) => handleDragEnd(e)}
            style={{ touchAction: 'none' }}
            title="Drag to reposition toolbar and Pen Nib button"
            className="flex min-w-0 cursor-grab items-center gap-1.5 py-1 text-slate-300 active:cursor-grabbing"
          >
            <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
            <img
              src="/assets/aistudio/1797000247936_6386ac87.png"
              alt="SanviBoard logo"
              className="h-5 w-5 shrink-0 rounded-md object-cover ring-1 ring-white/20"
            />
            <span className="truncate text-xs font-semibold tracking-tight text-white">
              SanviBoard
            </span>
            <span className="font-mono-tabular shrink-0 text-[11px] text-slate-400">
              · {activePageIndex + 1}/{pages.length}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {/* Undo */}
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title={
                canUndo
                  ? `Undo (${undoCount} step${undoCount > 1 ? 's' : ''}) [Ctrl+Z]`
                  : 'Undo (Ctrl+Z)'
              }
              aria-label="Undo"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20 active:scale-95 disabled:bg-transparent disabled:text-slate-500 disabled:opacity-45"
            >
              <Undo2 className="h-4 w-4" />
            </button>

            {/* Redo */}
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

            {/* Clear Page */}
            <button
              type="button"
              onClick={() => setConfirmClear((prev) => !prev)}
              title="Clear current page"
              aria-label="Clear current page"
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors active:scale-95 ${
                confirmClear
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 hover:text-rose-200'
              }`}
            >
              <Trash2 className="h-4 w-4" />
            </button>

            <div className="mx-0.5 h-5 w-px bg-white/15" />

            {/* Collapse Dock */}
            <button
              type="button"
              onClick={collapseMenu}
              title="Collapse tool dock"
              aria-label="Collapse tool dock"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Inline Clear Page Confirmation Bar */}
        {confirmClear && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-500/30 bg-rose-950/60 px-3 py-2">
            <span className="text-xs font-medium text-rose-100">
              Clear all strokes on Page {activePageIndex + 1}?
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClearPage();
                  setConfirmClear(false);
                }}
                className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Clear Page
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/15"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Full Tool Dock Body */}
        <div className="no-scrollbar space-y-2.5 overflow-y-auto p-3">
          {/* SECTION 1: Teaching Tools (Split-Screen, Import, Face-Cam, Live Mode, Zoom Reset 100%, Record) */}
          <div className="grid grid-cols-3 gap-1.5">
            {/* Split-Screen Toggle */}
            <button
              type="button"
              onClick={onToggleSplitScreen}
              title={
                splitScreen
                  ? 'Exit Split-Screen to Single Full Whiteboard'
                  : 'Open Split-Screen (Resource Viewer + Whiteboard)'
              }
              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                splitScreen
                  ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-500'
                  : 'bg-white/10 text-slate-100 hover:bg-white/15'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5 shrink-0" />
              <span>{splitScreen ? 'Split ON' : 'Split-Screen'}</span>
            </button>

            {/* Import (Files / YouTube / AI Analyzer) */}
            <button
              type="button"
              onClick={() => {
                onOpenImport();
              }}
              title="Import Files, YouTube Link, or AI Study Analyzer"
              className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-sky-600/90 px-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500 whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5 shrink-0" />
              <span>Import</span>
            </button>

            {/* Face-Cam PiP */}
            <button
              type="button"
              onClick={onToggleFaceCam}
              title={
                faceCamEnabled
                  ? 'Turn off Face-Cam PiP'
                  : 'Show draggable Face-Cam PiP on screen'
              }
              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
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

            {/* Live Mode Toggle */}
            <button
              type="button"
              onClick={() => {
                const turningOn = !liveMode;
                onToggleLiveMode();
                if (turningOn) {
                  collapseMenu();
                }
              }}
              title={
                liveMode
                  ? 'Exit Full-Screen Live Mode'
                  : 'Enter Clean Full-Screen Live Mode (OBS / YouTube Screencast ready)'
              }
              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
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

            {/* Zoom Reset (100%) */}
            <button
              type="button"
              onClick={onResetZoom}
              title="Reset board zoom and position to 100%"
              className={`font-mono-tabular flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                zoomPct !== 100
                  ? 'bg-sky-600 text-white hover:bg-sky-500'
                  : 'bg-white/10 text-slate-100 hover:bg-white/15'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>{zoomPct === 100 ? 'Zoom 100%' : `${zoomPct}% -> 100%`}</span>
            </button>

            {/* Record Lecture */}
            <button
              type="button"
              onClick={() => {
                onOpenRecordingModal();
              }}
              title={
                isRecording
                  ? 'Stop and save recording'
                  : 'Record Teaching Video (Board, Audio, Face-Cam PiP)'
              }
              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-white transition-colors whitespace-nowrap ${
                isRecording
                  ? 'bg-rose-700 ring-2 ring-rose-300'
                  : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              <Video className="h-3.5 w-3.5 shrink-0" />
              <span>{isRecording ? 'Stop Rec' : 'Record'}</span>
            </button>
          </div>

          {liveMode && (
            <div className="flex items-center justify-between rounded-xl bg-amber-500/15 px-3 py-1.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/30">
              <span className="flex items-center gap-1.5">
                <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                <span>Live Mode Active</span>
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

          {/* SECTION 2: Drawing Tools Grid (5-Column, Touch-Friendly) */}
          <div className="grid grid-cols-5 gap-1.5">
            {/* Pen */}
            <button
              type="button"
              onClick={() => handleSelectTool('pen')}
              className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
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

            {/* Highlighter */}
            <button
              type="button"
              onClick={() => handleSelectTool('highlighter')}
              className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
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
              onClick={() => handleSelectTool('eraser')}
              className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
                settings.tool === 'eraser'
                  ? 'bg-sky-600 text-white'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Eraser className="h-4 w-4" />
              <span>Eraser</span>
            </button>

            {/* Pencil */}
            <button
              type="button"
              onClick={() => handleSelectTool('pencil')}
              className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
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

            {/* Laser */}
            <button
              type="button"
              onClick={() => handleSelectTool('laser')}
              className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
                settings.tool === 'laser'
                  ? 'bg-rose-600 text-white'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Crosshair className="h-4 w-4" />
              <span>Laser</span>
            </button>

            {/* Shapes */}
            <button
              type="button"
              onClick={() =>
                setActiveSubPanel((prev) => (prev === 'shapes' ? null : 'shapes'))
              }
              className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
                isShapeActive || activeSubPanel === 'shapes'
                  ? 'bg-sky-600 text-white'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Shapes className="h-4 w-4" />
              <span>Shapes</span>
            </button>

            {/* Text */}
            <button
              type="button"
              onClick={() => handleSelectTool('text')}
              className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
                settings.tool === 'text'
                  ? 'bg-sky-600 text-white'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Type className="h-4 w-4" />
              <span>Text</span>
            </button>

            {/* Select */}
            <button
              type="button"
              onClick={() => handleSelectTool('select')}
              className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
                settings.tool === 'select'
                  ? 'bg-sky-600 text-white'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <MousePointer2 className="h-4 w-4" />
              <span>Select</span>
            </button>

            {/* Maths Ruler */}
            <button
              type="button"
              onClick={onToggleRuler}
              className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
                rulerVisible
                  ? 'bg-sky-600 text-white'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Ruler className="h-4 w-4" />
              <span>Ruler</span>
            </button>

            {/* Pages & Board Backgrounds */}
            <button
              type="button"
              onClick={() =>
                setActiveSubPanel((prev) => (prev === 'board' ? null : 'board'))
              }
              className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
                activeSubPanel === 'board'
                  ? 'bg-sky-600 text-white'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Layers className="h-4 w-4" />
              <span>Pages</span>
            </button>
          </div>

          {/* SECTION 3: Always-Visible Color Swatches & Stroke Thickness Slider */}
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/5 p-2.5">
            {/* Color Swatches (adapts cleanly to Pen, Highlighter, Laser, Eraser Mode, or Text) */}
            {settings.tool === 'eraser' ? (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeSettings({ eraserMode: 'stroke' })}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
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
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                    settings.eraserMode === 'area'
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Area Eraser
                </button>
              </div>
            ) : settings.tool === 'highlighter' ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300">Highlighter</span>
                <div className="flex items-center gap-2">
                  {HIGHLIGHTER_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => onChangeSettings({ highlighterColor: c.hex })}
                      title={c.name}
                      aria-label={c.name}
                      style={{ backgroundColor: c.hex }}
                      className={`h-7 w-7 rounded-full transition-transform ${
                        settings.highlighterColor === c.hex
                          ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-900'
                          : 'hover:scale-105'
                      }`}
                    />
                  ))}
                </div>
              </div>
            ) : settings.tool === 'laser' ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300">
                  Laser Color (2s fade)
                </span>
                <div className="flex items-center gap-2">
                  {LASER_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => onChangeSettings({ laserColor: c.hex })}
                      title={c.name}
                      aria-label={c.name}
                      style={{ backgroundColor: c.hex }}
                      className={`h-7 w-7 rounded-full transition-transform ${
                        settings.laserColor === c.hex
                          ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-900'
                          : 'hover:scale-105'
                      }`}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {PEN_COLORS.map((c) => {
                  const selectedHex =
                    settings.tool === 'pencil'
                      ? settings.pencilColor
                      : settings.tool === 'text'
                      ? settings.textColor
                      : isShapeActive
                      ? settings.shapeColor
                      : settings.penColor;
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => {
                        if (settings.tool === 'pencil') {
                          onChangeSettings({ pencilColor: c.hex });
                        } else if (settings.tool === 'text') {
                          onChangeSettings({ textColor: c.hex });
                        } else if (isShapeActive) {
                          onChangeSettings({ shapeColor: c.hex });
                        } else {
                          onChangeSettings({
                            penColor: c.hex,
                            shapeColor: c.hex,
                            textColor: c.hex,
                          });
                        }
                      }}
                      title={c.name}
                      aria-label={c.name}
                      style={{ backgroundColor: c.hex }}
                      className={`h-7 w-7 rounded-full border border-white/25 transition-transform ${
                        selectedHex === c.hex
                          ? 'scale-110 ring-2 ring-sky-400 ring-offset-2 ring-offset-slate-900'
                          : 'hover:scale-105'
                      }`}
                    />
                  );
                })}
              </div>
            )}

            {/* Stroke Thickness Slider (or Text Size presets for Text tool) */}
            {settings.tool === 'text' ? (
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
            ) : settings.tool !== 'laser' && settings.tool !== 'select' ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-300">
                    {thicknessConfig.label}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {thicknessConfig.presets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => thicknessConfig.onChange(preset.value)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          clampedThickness === preset.value
                            ? 'bg-sky-600 text-white'
                            : 'bg-white/10 text-slate-300 hover:bg-white/15'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <span className="font-mono-tabular min-w-[34px] text-right text-xs font-semibold text-white">
                      {clampedThickness}px
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={1}
                  max={50}
                  step={1}
                  value={clampedThickness}
                  aria-label={`${thicknessConfig.label} slider`}
                  onChange={(e) => thicknessConfig.onChange(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-sky-500"
                />
              </div>
            ) : null}

            {/* Quick S-Pen Palm Rejection Toggle when Pen is active */}
            {settings.tool === 'pen' && (
              <button
                type="button"
                onClick={() =>
                  onChangeSettings({ palmRejection: !settings.palmRejection })
                }
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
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
            )}
          </div>

          {/* SECTION 4: Quick Page Navigation, Export & Install Row */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-white/5 px-2.5 py-1.5">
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
              <span className="font-mono-tabular px-1 text-xs font-semibold text-slate-200 whitespace-nowrap">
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
                aria-label={activePageIndex < pages.length - 1 ? 'Next page' : 'Add page'}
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
                onClick={onPasteFromClipboard}
                title="Paste copied image or text from clipboard onto board"
                className="flex h-8 items-center gap-1 rounded-lg bg-sky-500/20 px-2 text-[11px] font-semibold text-sky-200 transition-colors hover:bg-sky-500/30 whitespace-nowrap"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>Paste</span>
              </button>

              <button
                type="button"
                onClick={onAddPage}
                className="flex h-8 items-center gap-1 rounded-lg bg-white/10 px-2 text-[11px] font-semibold text-white hover:bg-white/15 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Page</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveSubPanel((prev) => (prev === 'export' ? null : 'export'))
                }
                title="Export Notes as PDF or PNG"
                className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  activeSubPanel === 'export'
                    ? 'bg-sky-600 text-white'
                    : 'bg-white/10 text-slate-100 hover:bg-white/15'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
              </button>

              {!isInstalled && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    isInstallable
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'bg-white/10 text-slate-200 hover:bg-white/15'
                  }`}
                >
                  <MonitorDown className="h-3.5 w-3.5" />
                  <span>Install</span>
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

          {/* OPTIONAL EXPANDABLE SUB-PANEL (Shapes / Pages & Backgrounds / Export) */}
          {activeSubPanel && (
            <div className="space-y-2.5 border-t border-white/10 pt-2.5">
              {/* SHAPES & MATHS TOOLS */}
              {activeSubPanel === 'shapes' && (
                <>
                  <div className="grid grid-cols-5 gap-1.5">
                    {SHAPE_TOOLS.map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => onChangeSettings({ tool: sh.id })}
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
                    <span className="text-xs font-medium text-slate-300">Switch Pages</span>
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
                    onClick={onExportPDF}
                    className="flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                  >
                    <FileDown className="h-4 w-4 shrink-0" />
                    <span>
                      PDF ({pages.length} Page{pages.length > 1 ? 's' : ''})
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={onExportPNG}
                    className="flex items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-50"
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

      {/* ALWAYS-VISIBLE FLOATING DRAGGABLE PEN NIB TOGGLE BUTTON (Idle: faint 0.18 frosted glass; Click/Drag: solid #0B132B) */}
      {(() => {
        const isSolid = expanded || isDraggingFab || isFabActive;
        return (
          <button
            type="button"
            onClick={(e) => {
              if (e.detail === 0) {
                toggleMenu();
              }
            }}
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={(e) => handleDragEnd(e, toggleMenu)}
            onPointerCancel={(e) => handleDragEnd(e)}
            style={{
              right: fabPos.right,
              bottom: fabPos.bottom,
              zIndex: 9999,
              touchAction: 'none',
              opacity: isSolid ? 1 : 0.18,
              backgroundColor: isSolid ? '#0B132B' : 'rgba(241, 245, 249, 0.72)',
            }}
            title={
              expanded
                ? 'Tap to hide SanviBoard tools (drag to move)'
                : 'Tap to open SanviBoard tools (drag to move)'
            }
            aria-label={expanded ? 'Close SanviBoard toolbar' : 'Open SanviBoard toolbar'}
            aria-expanded={expanded}
            className={`pointer-events-auto fixed z-[9999] flex h-[54px] w-[54px] cursor-grab items-center justify-center rounded-full backdrop-blur-md transition-all duration-300 ease-out active:scale-95 active:cursor-grabbing select-none ${
              isSolid
                ? 'border-2 border-sky-400/70 text-white shadow-2xl ring-4 ring-sky-500/20'
                : 'border border-slate-500/55 text-slate-900 shadow-sm hover:scale-105'
            }`}
          >
            <PenTool className="h-5 w-5" />
            {/* Active ink color swatch dot */}
            <span
              style={{ backgroundColor: activeColorDot }}
              className={`absolute bottom-2 right-2 h-2.5 w-2.5 rounded-full ring-2 ${
                isSolid ? 'ring-[#0B132B]' : 'ring-white/80'
              }`}
            />
            {/* Active recording indicator */}
            {isRecording && (
              <span className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-pulse rounded-full bg-rose-500 ring-2 ring-white" />
            )}
          </button>
        );
      })()}
    </>
  );
};
