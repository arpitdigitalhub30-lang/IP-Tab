import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Camera,
  CameraOff,
  Check,
  ChevronDown,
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
  Highlighter,
  ImageDown,
  Layers,
  LayoutGrid,
  Minus,
  MonitorDown,
  MousePointer2,
  Palette,
  PenLine,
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
  type BoardBackground,
  type BoardPage,
  type ToolSettings,
  type ToolType,
  type VideoAspectRatio,
  type VoiceFilterId,
} from '../types/board';
import { RecordingIndicator } from './RecordingIndicator';

type PopoverKind = 'thickness' | 'board' | 'more' | null;
type MoreSubTab = 'tools' | 'pages' | 'export';

type ToolbarItemId =
  | 'pen'
  | 'pencil'
  | 'highlighter'
  | 'eraser'
  | 'lasso'
  | 'colors'
  | 'thickness'
  | 'board-style'
  | 'only-pen'
  | 'undo'
  | 'redo'
  | 'clear';

const TOOLBAR_ORDER_STORAGE_KEY = 'sanviboard_toolbar_order';

const DEFAULT_TOOLBAR_ORDER: ToolbarItemId[] = [
  'pen',
  'pencil',
  'highlighter',
  'eraser',
  'lasso',
  'colors',
  'thickness',
  'board-style',
  'only-pen',
  'undo',
  'redo',
  'clear',
];

function loadSavedToolbarOrder(): ToolbarItemId[] {
  try {
    const raw = window.localStorage.getItem(TOOLBAR_ORDER_STORAGE_KEY);
    if (!raw) return DEFAULT_TOOLBAR_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_TOOLBAR_ORDER;
    const validSet = new Set<string>(DEFAULT_TOOLBAR_ORDER);
    const seen = new Set<ToolbarItemId>();
    const cleaned: ToolbarItemId[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && validSet.has(item) && !seen.has(item as ToolbarItemId)) {
        seen.add(item as ToolbarItemId);
        cleaned.push(item as ToolbarItemId);
      }
    }
    for (const fallback of DEFAULT_TOOLBAR_ORDER) {
      if (!seen.has(fallback)) {
        cleaned.push(fallback);
      }
    }
    return cleaned;
  } catch {
    return DEFAULT_TOOLBAR_ORDER;
  }
}

function saveToolbarOrder(order: ToolbarItemId[]): void {
  try {
    window.localStorage.setItem(TOOLBAR_ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

/** Crisp Freeform Lasso SVG icon */
const LassoIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M7.5 17.5C4.2 16 2.5 13.2 3.2 10.2C4 6.6 8.2 4.2 13 4.5C17.8 4.8 21.2 7.8 20.8 11.4C20.4 14.8 16.5 17.3 11.5 17.2"
      strokeDasharray="3.2 2.6"
    />
    <circle cx="8.5" cy="17.5" r="2.2" />
    <path d="M9.7 19.3C10.5 20.7 12.1 21.5 14 21.3" />
  </svg>
);

/** Visual mini-preview swatch for each of the 5 board styles */
const BoardSwatchPreview: React.FC<{
  bg: BoardBackground;
  swatch: string;
  className?: string;
}> = ({ bg, swatch, className = 'h-5 w-6' }) => {
  if (bg === 'ruled') {
    return (
      <span
        style={{
          backgroundColor: '#FFFFFF',
          backgroundImage:
            'repeating-linear-gradient(to bottom, transparent 0px, transparent 3px, #93C5FD 3px, #93C5FD 4px)',
        }}
        className={`inline-block shrink-0 rounded border border-slate-300 ${className}`}
      />
    );
  }
  if (bg === 'grid') {
    return (
      <span
        style={{
          backgroundColor: '#FFFFFF',
          backgroundImage:
            'linear-gradient(to right, #CBD5E1 1px, transparent 1px), linear-gradient(to bottom, #CBD5E1 1px, transparent 1px)',
          backgroundSize: '5px 5px',
        }}
        className={`inline-block shrink-0 rounded border border-slate-300 ${className}`}
      />
    );
  }
  return (
    <span
      style={{ backgroundColor: swatch }}
      className={`inline-block shrink-0 rounded border ${
        bg === 'white' ? 'border-slate-300' : 'border-white/35'
      } ${className}`}
    />
  );
};

interface SizePreset {
  label: 'S' | 'M' | 'L';
  value: number;
}

export interface FloatingToolbarProps {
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
  isPaused: boolean;
  elapsedSeconds: number;
  recordingAspectRatio: VideoAspectRatio;
  recordAudio: boolean;
  micLabel: string;
  voiceFilter: VoiceFilterId;
  isMicMuted: boolean;
  onToggleRecordingMute: () => void;
  onChangeVoiceFilter: (filter: VoiceFilterId) => void;
  onTogglePauseRecording: () => void;
  onStopRecording: () => void;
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
  onCollapsedChange?: (collapsed: boolean) => void;
}

const QUICK_SWATCHES = [
  { name: 'Black', hex: '#0F172A' },
  { name: 'Dark Blue', hex: '#1D4ED8' },
  { name: 'Red', hex: '#DC2626' },
  { name: 'Green', hex: '#16A34A' },
  { name: 'Yellow', hex: '#EAB308' },
  { name: 'White', hex: '#FFFFFF' },
] as const;

const SHAPE_TOOLS: Array<{ id: ToolType; label: string; icon: React.ReactNode }> = [
  { id: 'line', label: 'Line', icon: <Minus className="h-4 w-4 -rotate-45" /> },
  { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight className="h-4 w-4" /> },
  { id: 'rect', label: 'Rect', icon: <Square className="h-4 w-4" /> },
  { id: 'circle', label: 'Circle', icon: <Circle className="h-4 w-4" /> },
  { id: 'triangle', label: 'Triangle', icon: <Triangle className="h-4 w-4" /> },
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
  { label: 'S', value: 12 },
  { label: 'M', value: 26 },
  { label: 'L', value: 44 },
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
  onPasteFromClipboard,
  onExportPNG,
  onExportPDF,
  isExporting,
  isRecording,
  isPaused,
  elapsedSeconds,
  recordingAspectRatio,
  recordAudio,
  micLabel,
  voiceFilter,
  isMicMuted,
  onToggleRecordingMute,
  onChangeVoiceFilter,
  onTogglePauseRecording,
  onStopRecording,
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
  onCollapsedChange,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [collapseBtnActive, setCollapseBtnActive] = useState<boolean>(false);
  const [activePopover, setActivePopover] = useState<PopoverKind>(null);
  const [moreTab, setMoreTab] = useState<MoreSubTab>('tools');
  const [showInstallHelp, setShowInstallHelp] = useState<boolean>(false);

  // Persisted Bottom Taskbar tool order (direct long-press ~400ms to drag & reorder, zero edit buttons!)
  const [toolOrder, setToolOrder] = useState<ToolbarItemId[]>(() => loadSavedToolbarOrder());
  const toolOrderRef = useRef<ToolbarItemId[]>(toolOrder);
  useEffect(() => {
    toolOrderRef.current = toolOrder;
  }, [toolOrder]);

  const [draggingId, setDraggingId] = useState<ToolbarItemId | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState<number>(0);

  const shellRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<ToolbarItemId, HTMLDivElement | null>>>({});
  const colorInputRef = useRef<HTMLInputElement>(null);

  const pressStateRef = useRef<{
    id: ToolbarItemId;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    timerId: number | null;
    active: boolean;
    originX: number;
  } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const finishDragSession = useCallback((wasActiveDrag: boolean) => {
    const state = pressStateRef.current;
    if (state?.timerId !== null && state?.timerId !== undefined) {
      window.clearTimeout(state.timerId);
    }
    pressStateRef.current = null;
    if (wasActiveDrag) {
      suppressClickUntilRef.current = performance.now() + 360;
      saveToolbarOrder(toolOrderRef.current);
    }
    setDraggingId(null);
    setDragOffsetX(0);
  }, []);

  // Window-level Pointer Events tracking for smooth long-press drag-reorder without breaking horizontal scroll
  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      const st = pressStateRef.current;
      if (!st || e.pointerId !== st.pointerId) return;

      st.lastX = e.clientX;

      if (!st.active) {
        // Cancel long-press if user starts scrolling horizontally (> 8px movement before 400ms)
        const moved = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
        if (moved > 8) {
          if (st.timerId !== null) {
            window.clearTimeout(st.timerId);
            st.timerId = null;
          }
          pressStateRef.current = null;
        }
        return;
      }

      // Active horizontal drag-reorder mode
      if (e.cancelable) e.preventDefault();

      // Gentle edge auto-scroll when dragging near left/right edge of taskbar on narrow screens
      const strip = stripRef.current;
      if (strip) {
        const stripRect = strip.getBoundingClientRect();
        const edgeThreshold = 48;
        if (e.clientX < stripRect.left + edgeThreshold && strip.scrollLeft > 0) {
          const delta = -10;
          strip.scrollLeft += delta;
          st.originX -= delta;
        } else if (
          e.clientX > stripRect.right - edgeThreshold &&
          strip.scrollLeft + strip.clientWidth < strip.scrollWidth
        ) {
          const delta = 10;
          strip.scrollLeft += delta;
          st.originX -= delta;
        }
      }

      const order = toolOrderRef.current;
      const curIdx = order.indexOf(st.id);
      if (curIdx !== -1) {
        const gapPx = 6;
        // Swap left if pointer crosses previous neighbor's threshold (with hysteresis to prevent jitter)
        if (curIdx > 0) {
          const prevId = order[curIdx - 1];
          const prevEl = itemRefs.current[prevId];
          if (prevEl) {
            const prevRect = prevEl.getBoundingClientRect();
            if (e.clientX < prevRect.left + prevRect.width * 0.42) {
              const nextOrder = [...order];
              [nextOrder[curIdx - 1], nextOrder[curIdx]] = [
                nextOrder[curIdx],
                nextOrder[curIdx - 1],
              ];
              toolOrderRef.current = nextOrder;
              st.originX -= prevRect.width + gapPx;
              setToolOrder(nextOrder);
              saveToolbarOrder(nextOrder);
            }
          }
        }
        // Swap right if pointer crosses next neighbor's threshold (with hysteresis)
        if (curIdx < order.length - 1) {
          const nextId = order[curIdx + 1];
          const nextEl = itemRefs.current[nextId];
          if (nextEl) {
            const nextRect = nextEl.getBoundingClientRect();
            if (e.clientX > nextRect.left + nextRect.width * 0.58) {
              const nextOrder = [...order];
              [nextOrder[curIdx], nextOrder[curIdx + 1]] = [
                nextOrder[curIdx + 1],
                nextOrder[curIdx],
              ];
              toolOrderRef.current = nextOrder;
              st.originX += nextRect.width + gapPx;
              setToolOrder(nextOrder);
              saveToolbarOrder(nextOrder);
            }
          }
        }
      }

      setDragOffsetX(e.clientX - st.originX);
    };

    const onWindowTouchMove = (e: TouchEvent) => {
      // Prevent Android Chrome/WebView from hijacking an active long-press drag into horizontal scroll
      if (pressStateRef.current?.active && e.cancelable) {
        e.preventDefault();
      }
    };

    const onWindowPointerUpOrCancel = (e: PointerEvent) => {
      const st = pressStateRef.current;
      if (!st || e.pointerId !== st.pointerId) return;
      finishDragSession(st.active);
    };

    window.addEventListener('pointermove', onWindowPointerMove, { passive: false });
    window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
    window.addEventListener('pointerup', onWindowPointerUpOrCancel);
    window.addEventListener('pointercancel', onWindowPointerUpOrCancel);
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.removeEventListener('pointerup', onWindowPointerUpOrCancel);
      window.removeEventListener('pointercancel', onWindowPointerUpOrCancel);
      if (pressStateRef.current?.timerId !== null && pressStateRef.current?.timerId !== undefined) {
        window.clearTimeout(pressStateRef.current.timerId);
      }
    };
  }, [finishDragSession]);

  const handleToolPointerDown = (
    id: ToolbarItemId,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    // Only primary mouse button / touch / stylus; never hijack range slider drags
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const targetTag = (e.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT') return;

    if (pressStateRef.current?.timerId !== null && pressStateRef.current?.timerId !== undefined) {
      window.clearTimeout(pressStateRef.current.timerId);
    }

    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;

    const timerId = window.setTimeout(() => {
      const cur = pressStateRef.current;
      if (!cur || cur.pointerId !== pointerId || cur.id !== id) return;
      cur.active = true;
      cur.timerId = null;
      cur.originX = cur.lastX;
      setActivePopover(null);
      setDraggingId(id);
      setDragOffsetX(0);
      try {
        navigator.vibrate?.(25);
      } catch {
        // Ignore if vibration API unavailable
      }
    }, 400);

    pressStateRef.current = {
      id,
      pointerId,
      startX,
      startY,
      lastX: startX,
      timerId,
      active: false,
      originX: startX,
    };
  };

  const handleToolClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  useEffect(() => {
    onCollapsedChange?.(collapsed);
  }, [collapsed, onCollapsedChange]);

  // Close popovers automatically when recording starts so nothing obstructs the board
  useEffect(() => {
    if (isRecording) {
      setActivePopover(null);
    }
  }, [isRecording]);

  // Close open popovers on outside click or Escape key
  useEffect(() => {
    if (!activePopover) return;
    const onPointerDown = (e: PointerEvent) => {
      if (shellRef.current && !shellRef.current.contains(e.target as Node)) {
        setActivePopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActivePopover(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activePopover]);

  const isShapeActive =
    settings.tool === 'line' ||
    settings.tool === 'arrow' ||
    settings.tool === 'rect' ||
    settings.tool === 'circle' ||
    settings.tool === 'triangle';

  const activePage = pages[activePageIndex];
  const activeBgMeta =
    BACKGROUNDS.find((b) => b.id === activePage.background) || BACKGROUNDS[0];

  const activeColor =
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

  const applyColor = (hex: string) => {
    if (settings.tool === 'pencil') {
      onChangeSettings({ pencilColor: hex });
    } else if (settings.tool === 'highlighter') {
      onChangeSettings({ highlighterColor: hex });
    } else if (settings.tool === 'laser') {
      onChangeSettings({ laserColor: hex });
    } else if (settings.tool === 'text') {
      onChangeSettings({ textColor: hex });
    } else if (isShapeActive) {
      onChangeSettings({ shapeColor: hex });
    } else if (
      settings.tool === 'eraser' ||
      settings.tool === 'select' ||
      settings.tool === 'lasso'
    ) {
      // Tapping a color while on eraser/select/lasso switches immediately to pen with that color
      onChangeSettings({
        tool: 'pen',
        penColor: hex,
        shapeColor: hex,
        textColor: hex,
      });
    } else {
      onChangeSettings({
        penColor: hex,
        shapeColor: hex,
        textColor: hex,
      });
    }
  };

  const thicknessConfig: {
    label: string;
    value: number;
    presets: SizePreset[];
    onChange: (next: number) => void;
    previewColor: string;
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
          label: 'Pen Thickness',
          value: settings.penSize,
          presets: PEN_PRESETS,
          onChange: (penSize) => onChangeSettings({ penSize }),
          previewColor: settings.penColor,
        };

  const clampedThickness = Math.max(1, Math.min(50, Math.round(thicknessConfig.value)));
  const isCustomColor = !QUICK_SWATCHES.some(
    (s) => s.hex.toLowerCase() === activeColor.toLowerCase()
  );

  const handleSelectTool = (tool: ToolType) => {
    onChangeSettings({ tool });
    if (activePopover === 'more' || activePopover === 'board') {
      setActivePopover(null);
    }
  };

  const handleCollapse = () => {
    setActivePopover(null);
    setCollapsed(true);
    setCollapseBtnActive(false);
  };

  const handleExpand = () => {
    setCollapseBtnActive(true);
    setCollapsed(false);
  };

  // Render individual reorderable toolbar item by ID
  const renderToolbarItemContent = (id: ToolbarItemId): React.ReactNode => {
    switch (id) {
      case 'pen':
        return (
          <button
            type="button"
            onClick={() => handleSelectTool('pen')}
            title="Pen (hold to reorder)"
            aria-label="Pen"
            className={`relative flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors active:scale-95 whitespace-nowrap ${
              settings.tool === 'pen'
                ? 'bg-sky-500 text-slate-950 shadow-sm'
                : 'bg-white/6 text-slate-200 hover:bg-white/14'
            }`}
          >
            <PenTool className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline">Pen</span>
          </button>
        );

      case 'pencil':
        return (
          <button
            type="button"
            onClick={() => handleSelectTool('pencil')}
            title="Pencil (hold to reorder)"
            aria-label="Pencil"
            className={`relative flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors active:scale-95 whitespace-nowrap ${
              settings.tool === 'pencil'
                ? 'bg-sky-500 text-slate-950 shadow-sm'
                : 'bg-white/6 text-slate-200 hover:bg-white/14'
            }`}
          >
            <Pencil className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline">Pencil</span>
          </button>
        );

      case 'highlighter':
        return (
          <button
            type="button"
            onClick={() => handleSelectTool('highlighter')}
            title="Highlighter (hold to reorder)"
            aria-label="Highlighter"
            className={`relative flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors active:scale-95 whitespace-nowrap ${
              settings.tool === 'highlighter'
                ? 'bg-amber-400 text-slate-950 shadow-sm'
                : 'bg-white/6 text-slate-200 hover:bg-white/14'
            }`}
          >
            <Highlighter className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline">Highlight</span>
          </button>
        );

      case 'eraser':
        return (
          <button
            type="button"
            onClick={() => handleSelectTool('eraser')}
            title="Eraser (hold to reorder)"
            aria-label="Eraser"
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors active:scale-95 whitespace-nowrap ${
              settings.tool === 'eraser'
                ? 'bg-rose-500 text-white shadow-sm'
                : 'bg-white/6 text-slate-200 hover:bg-white/14'
            }`}
          >
            <Eraser className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline">Eraser</span>
          </button>
        );

      case 'lasso':
        return (
          <button
            type="button"
            onClick={() => handleSelectTool('lasso')}
            title="Freeform Lasso Select — circle strokes to Move, Cut, Copy, Paste or Delete (hold to reorder)"
            aria-label="Freeform Lasso Select"
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors active:scale-95 whitespace-nowrap ${
              settings.tool === 'lasso'
                ? 'bg-sky-500 text-slate-950 shadow-sm'
                : 'bg-white/6 text-slate-200 hover:bg-white/14'
            }`}
          >
            <LassoIcon className="h-4 w-4 shrink-0" />
            <span className="hidden md:inline">Lasso</span>
          </button>
        );

      case 'colors':
        return (
          <div
            title="Ink colors (hold to reorder)"
            className="flex items-center gap-1.5 rounded-xl bg-white/6 px-2 py-1"
          >
            {QUICK_SWATCHES.map((swatch) => {
              const isSelected =
                settings.tool !== 'eraser' &&
                settings.tool !== 'lasso' &&
                activeColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => applyColor(swatch.hex)}
                  title={swatch.name}
                  aria-label={`${swatch.name} ink`}
                  style={{ backgroundColor: swatch.hex }}
                  className={`h-7 w-7 shrink-0 rounded-full border transition-transform active:scale-90 ${
                    swatch.hex === '#FFFFFF' ? 'border-slate-300' : 'border-white/30'
                  } ${
                    isSelected
                      ? 'scale-110 ring-2 ring-sky-400 ring-offset-2 ring-offset-[#0B132B]'
                      : 'hover:scale-105'
                  }`}
                />
              );
            })}

            {/* Custom Color Picker */}
            <div className="relative flex shrink-0 items-center">
              <button
                type="button"
                onClick={() => colorInputRef.current?.click()}
                title="Custom ink color"
                aria-label="Pick custom ink color"
                style={
                  isCustomColor
                    ? { backgroundColor: activeColor }
                    : {
                        background:
                          'conic-gradient(from 0deg, #EF4444, #F59E0B, #22C55E, #38BDF8, #8B5CF6, #EF4444)',
                      }
                }
                className={`flex h-7 w-7 items-center justify-center rounded-full border border-white/40 transition-transform hover:scale-105 active:scale-90 ${
                  isCustomColor
                    ? 'scale-110 ring-2 ring-sky-400 ring-offset-2 ring-offset-[#0B132B]'
                    : ''
                }`}
              >
                <Palette className="h-3.5 w-3.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
              </button>
              <input
                ref={colorInputRef}
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(activeColor) ? activeColor : '#0F172A'}
                onChange={(e) => applyColor(e.target.value)}
                aria-label="Custom color input"
                className="pointer-events-none absolute inset-0 h-0 w-0 opacity-0"
              />
            </div>
          </div>
        );

      case 'thickness':
        return (
          <div className="flex items-center gap-1.5 rounded-xl bg-white/6 px-1.5 py-0.5">
            <button
              type="button"
              onClick={() =>
                setActivePopover((prev) => (prev === 'thickness' ? null : 'thickness'))
              }
              title={`Adjust ${thicknessConfig.label} (${clampedThickness}px) (hold to reorder)`}
              aria-label={`Stroke thickness ${clampedThickness}px`}
              aria-expanded={activePopover === 'thickness'}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors active:scale-95 whitespace-nowrap ${
                activePopover === 'thickness'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-100 hover:bg-white/10'
              }`}
            >
              <span
                style={{
                  width: Math.max(6, Math.min(16, Math.round(clampedThickness * 0.5) + 4)),
                  height: Math.max(6, Math.min(16, Math.round(clampedThickness * 0.5) + 4)),
                  backgroundColor:
                    activePopover === 'thickness' ? '#0B132B' : thicknessConfig.previewColor,
                }}
                className="inline-block shrink-0 rounded-full ring-1 ring-white/40"
              />
              <span className="font-mono-tabular">{clampedThickness}px</span>
            </button>

            <input
              type="range"
              min={1}
              max={50}
              step={1}
              value={clampedThickness}
              aria-label="Quick stroke thickness slider"
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => thicknessConfig.onChange(Number(e.target.value))}
              className="hidden h-2 w-16 cursor-pointer accent-sky-400 2xl:block"
            />
          </div>
        );

      case 'board-style':
        return (
          <button
            type="button"
            onClick={() => setActivePopover((prev) => (prev === 'board' ? null : 'board'))}
            aria-expanded={activePopover === 'board'}
            aria-label={`Board Style: ${activeBgMeta.label}`}
            title={`Board Style: ${activeBgMeta.label} — tap to switch Whiteboard, Blackboard, Greenboard, Ruled or Maths Grid (hold to reorder)`}
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors active:scale-95 whitespace-nowrap ${
              activePopover === 'board'
                ? 'bg-sky-500 text-slate-950 shadow-sm'
                : 'bg-white/6 text-slate-100 hover:bg-white/14'
            }`}
          >
            <BoardSwatchPreview
              bg={activeBgMeta.id}
              swatch={activeBgMeta.swatch}
              className="h-4 w-5"
            />
            <span className="hidden lg:inline">Board</span>
          </button>
        );

      case 'only-pen':
        return (
          <button
            type="button"
            onClick={() => onChangeSettings({ palmRejection: !settings.palmRejection })}
            aria-pressed={settings.palmRejection}
            aria-label={settings.palmRejection ? 'Only Pen Mode ON' : 'Only Pen Mode OFF'}
            title={
              settings.palmRejection
                ? 'Only Pen Mode ON (ignores finger/palm writing; stylus only + 2-finger zoom) (hold to reorder)'
                : 'Only Pen Mode OFF (finger, mouse & stylus can write) (hold to reorder)'
            }
            className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors active:scale-95 whitespace-nowrap ${
              settings.palmRejection
                ? 'bg-emerald-500 text-slate-950 shadow-sm ring-1 ring-emerald-300'
                : 'bg-white/6 text-slate-200 hover:bg-white/14'
            }`}
          >
            <PenLine className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">
              Pen Only:{' '}
              <span className="font-bold">{settings.palmRejection ? 'ON' : 'OFF'}</span>
            </span>
            <span className="font-bold sm:hidden">
              {settings.palmRejection ? 'ON' : 'OFF'}
            </span>
          </button>
        );

      case 'undo':
        return (
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title={
              canUndo
                ? `Undo (${undoCount} step${undoCount > 1 ? 's' : ''}) [Ctrl+Z] (hold to reorder)`
                : 'Undo (Ctrl+Z) (hold to reorder)'
            }
            aria-label="Undo"
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/8 text-white transition-colors hover:bg-white/18 active:scale-95 disabled:bg-white/4 disabled:text-slate-500 disabled:opacity-45"
          >
            <Undo2 className="h-4 w-4" />
          </button>
        );

      case 'redo':
        return (
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title={
              canRedo
                ? `Redo (${redoCount} step${redoCount > 1 ? 's' : ''}) [Ctrl+Y] (hold to reorder)`
                : 'Redo (Ctrl+Y) (hold to reorder)'
            }
            aria-label="Redo"
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/8 text-white transition-colors hover:bg-white/18 active:scale-95 disabled:bg-white/4 disabled:text-slate-500 disabled:opacity-45"
          >
            <Redo2 className="h-4 w-4" />
          </button>
        );

      case 'clear':
        return (
          <button
            type="button"
            onClick={onClearPage}
            title="Clear Board ink in one click (Undo restores immediately; keeps photos & Split-Screen) (hold to reorder)"
            aria-label="Clear Board"
            className="flex h-9 items-center gap-1.5 rounded-lg bg-rose-500/20 px-2.5 text-xs font-semibold text-rose-200 ring-1 ring-rose-400/30 transition-colors hover:bg-rose-500/30 hover:text-white active:scale-95 whitespace-nowrap"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        );
    }
  };

  // Collapsed Mode: 100% Blank Canvas with a faint almost-invisible expand button (plus REC pill if recording!)
  if (collapsed) {
    return (
      <div
        ref={shellRef}
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          right: 16,
          bottom: 16,
          zIndex: 9990,
        }}
        className="flex items-center gap-2 select-none"
      >
        {isRecording && (
          <RecordingIndicator
            isRecording={isRecording}
            isPaused={isPaused}
            elapsedSeconds={elapsedSeconds}
            aspectRatio={recordingAspectRatio}
            recordAudio={recordAudio}
            micLabel={micLabel}
            voiceFilter={voiceFilter}
            isMicMuted={isMicMuted}
            onToggleMute={onToggleRecordingMute}
            onChangeVoiceFilter={onChangeVoiceFilter}
            onTogglePause={onTogglePauseRecording}
            onStop={onStopRecording}
          />
        )}

        <button
          type="button"
          onClick={handleExpand}
          onPointerDown={() => setCollapseBtnActive(true)}
          onPointerUp={() => setCollapseBtnActive(false)}
          onPointerLeave={() => setCollapseBtnActive(false)}
          title="Show Bottom Writing Taskbar"
          aria-label="Show Bottom Writing Taskbar"
          style={{
            opacity: collapseBtnActive ? 1 : 0.2,
            backgroundColor: collapseBtnActive ? '#0B132B' : 'rgba(15, 23, 42, 0.55)',
          }}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-white/30 text-white shadow-lg backdrop-blur-md transition-all duration-200 hover:opacity-100 hover:bg-[#0B132B] active:scale-95"
        >
          <PenTool className="h-5 w-5" />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={shellRef}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 9990,
        touchAction: 'manipulation',
      }}
      className="pointer-events-auto select-none"
    >
      {/* BOARD / PAGE STYLE POPOVER (5 Instant Classroom Boards + Smart Auto Ink Contrast) */}
      {activePopover === 'board' && (
        <div
          style={{ zIndex: 9995 }}
          className="fixed bottom-[68px] left-1/2 z-[9995] w-[min(390px,calc(100vw-24px))] -translate-x-1/2 rounded-2xl border border-white/15 bg-[#0B132B]/97 p-3.5 text-white shadow-2xl backdrop-blur-xl"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-white">Board / Page Style</div>
              <div className="text-[11px] text-slate-400">
                Auto-adjusts ink contrast for dark &amp; light boards
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActivePopover(null)}
              aria-label="Close board style menu"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {BACKGROUNDS.map((bg) => {
              const isSelected = activePage.background === bg.id;
              return (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => {
                    onChangeBackground(bg.id);
                    setActivePopover(null);
                  }}
                  className={`relative flex flex-col items-center gap-1.5 rounded-xl p-2 text-center transition-all active:scale-95 ${
                    isSelected
                      ? 'bg-sky-500/25 text-white ring-2 ring-sky-400'
                      : 'bg-white/6 text-slate-200 hover:bg-white/12'
                  }`}
                >
                  <BoardSwatchPreview
                    bg={bg.id}
                    swatch={bg.swatch}
                    className="h-8 w-full rounded-md"
                  />
                  <span className="w-full truncate text-[10px] font-semibold leading-tight">
                    {bg.label}
                  </span>
                  {isSelected && (
                    <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-sky-400 text-slate-950 shadow">
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* STROKE THICKNESS / ERASER POPOVER */}
      {activePopover === 'thickness' && (
        <div
          style={{ zIndex: 9995 }}
          className="fixed bottom-[68px] left-1/2 z-[9995] w-[min(340px,calc(100vw-24px))] -translate-x-1/2 rounded-2xl border border-white/15 bg-[#0B132B]/96 p-3.5 text-white shadow-2xl backdrop-blur-xl"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                style={{
                  width: Math.max(8, Math.min(22, Math.round(clampedThickness * 0.7))),
                  height: Math.max(8, Math.min(22, Math.round(clampedThickness * 0.7))),
                  backgroundColor: thicknessConfig.previewColor,
                }}
                className="inline-block rounded-full ring-1 ring-white/40"
              />
              <span className="text-xs font-semibold text-slate-200">
                {thicknessConfig.label}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {thicknessConfig.presets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => thicknessConfig.onChange(preset.value)}
                  className={`h-7 min-w-[28px] rounded-lg px-2 text-[11px] font-bold transition-colors ${
                    clampedThickness === preset.value
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <span className="font-mono-tabular min-w-[36px] text-right text-xs font-bold text-sky-300">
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
            className="h-2.5 w-full cursor-pointer accent-sky-400"
          />

          {settings.tool === 'eraser' && (
            <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-white/10 pt-2.5">
              <button
                type="button"
                onClick={() => onChangeSettings({ eraserMode: 'stroke' })}
                className={`h-9 rounded-xl text-xs font-semibold transition-colors ${
                  settings.eraserMode === 'stroke'
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-white/10 text-slate-200 hover:bg-white/15'
                }`}
              >
                Stroke Eraser
              </button>
              <button
                type="button"
                onClick={() => onChangeSettings({ eraserMode: 'area' })}
                className={`h-9 rounded-xl text-xs font-semibold transition-colors ${
                  settings.eraserMode === 'area'
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-white/10 text-slate-200 hover:bg-white/15'
                }`}
              >
                Area Eraser
              </button>
            </div>
          )}

          {(settings.tool === 'pen' || settings.tool === 'pencil') && (
            <button
              type="button"
              onClick={() =>
                onChangeSettings({ palmRejection: !settings.palmRejection })
              }
              className={`mt-3 flex h-9 w-full items-center justify-between rounded-xl px-3 text-xs font-semibold transition-colors ${
                settings.palmRejection
                  ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <span>Only Pen Mode (Stylus Only)</span>
              <span className="font-mono-tabular font-bold">
                {settings.palmRejection ? 'ON' : 'OFF'}
              </span>
            </button>
          )}
        </div>
      )}

      {/* MORE / TOOLS MENU DRAWER (Split-Screen, Import/AI, Paste, Face-Cam, Live, Record, Shapes, Pages, Export) */}
      {activePopover === 'more' && (
        <div
          style={{
            zIndex: 9995,
            maxHeight: 'calc(var(--app-height, 100vh) - 86px)',
          }}
          className="fixed bottom-[68px] right-2.5 z-[9995] flex w-[min(420px,calc(100vw-20px))] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0B132B]/97 text-white shadow-2xl backdrop-blur-xl"
        >
          {/* Drawer Header & Quick Tabs */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5">
            <div className="flex items-center gap-1 rounded-xl bg-white/5 p-1">
              {(
                [
                  { id: 'tools', label: 'Teaching' },
                  { id: 'pages', label: `Pages (${activePageIndex + 1}/${pages.length})` },
                  { id: 'export', label: 'Export' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMoreTab(tab.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    moreTab === tab.id
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setActivePopover(null)}
              aria-label="Close tools menu"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="no-scrollbar space-y-3 overflow-y-auto p-3">
            {moreTab === 'tools' && (
              <>
                {/* Core Classroom Actions */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onToggleSplitScreen();
                      setActivePopover(null);
                    }}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      splitScreen
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-white/10 text-slate-100 hover:bg-white/15'
                    }`}
                  >
                    <Columns2 className="h-4 w-4 shrink-0" />
                    <span>{splitScreen ? 'Split ON' : 'Split-Screen'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActivePopover(null);
                      onOpenImport();
                    }}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500 whitespace-nowrap"
                  >
                    <FolderPlus className="h-4 w-4 shrink-0" />
                    <span>Import / AI</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActivePopover(null);
                      onPasteFromClipboard();
                    }}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white/10 px-2 text-xs font-semibold text-sky-200 transition-colors hover:bg-white/15 whitespace-nowrap"
                  >
                    <ClipboardPaste className="h-4 w-4 shrink-0" />
                    <span>Paste</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleFaceCam();
                      setActivePopover(null);
                    }}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      faceCamEnabled
                        ? 'bg-violet-600 text-white hover:bg-violet-500'
                        : 'bg-white/10 text-slate-100 hover:bg-white/15'
                    }`}
                  >
                    {faceCamEnabled ? (
                      <CameraOff className="h-4 w-4 shrink-0" />
                    ) : (
                      <Camera className="h-4 w-4 shrink-0 text-violet-300" />
                    )}
                    <span>{faceCamEnabled ? 'Cam ON' : 'Face-Cam'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActivePopover(null);
                      onToggleLiveMode();
                    }}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      liveMode
                        ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                        : 'bg-white/10 text-slate-100 hover:bg-white/15'
                    }`}
                  >
                    <Radio className="h-4 w-4 shrink-0 text-rose-400" />
                    <span>{liveMode ? 'Exit Live' : 'Live Mode'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActivePopover(null);
                      onOpenRecordingModal();
                    }}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-white transition-colors whitespace-nowrap ${
                      isRecording
                        ? 'bg-rose-700 ring-2 ring-rose-300'
                        : 'bg-rose-600 hover:bg-rose-500'
                    }`}
                  >
                    <Video className="h-4 w-4 shrink-0" />
                    <span>{isRecording ? 'Stop Rec' : 'Record'}</span>
                  </button>
                </div>

                {/* Extra Board Tools: Select, Text, Laser, Ruler, Zoom Reset */}
                <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/5 p-2.5">
                  <div className="text-[11px] font-semibold text-slate-400">
                    Extra Drawing &amp; Board Tools
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectTool('select')}
                      className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors ${
                        settings.tool === 'select'
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <MousePointer2 className="h-4 w-4" />
                      <span>Select</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectTool('text')}
                      className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors ${
                        settings.tool === 'text'
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <Type className="h-4 w-4" />
                      <span>Text</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectTool('laser')}
                      className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors ${
                        settings.tool === 'laser'
                          ? 'bg-rose-600 text-white'
                          : 'bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <Crosshair className="h-4 w-4" />
                      <span>Laser</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onToggleRuler();
                        setActivePopover(null);
                      }}
                      className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors ${
                        rulerVisible
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <Ruler className="h-4 w-4" />
                      <span>Ruler</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onResetZoom();
                        setActivePopover(null);
                      }}
                      className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors ${
                        zoomPct !== 100
                          ? 'bg-sky-600 text-white'
                          : 'bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span className="font-mono-tabular">{zoomPct}%</span>
                    </button>
                  </div>

                  {/* Shapes Row */}
                  <div className="pt-1">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-400">
                      <span className="flex items-center gap-1">
                        <Shapes className="h-3.5 w-3.5" />
                        <span>Shapes</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSettings({ showGridOverlay: !settings.showGridOverlay })
                        }
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          settings.showGridOverlay
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-white/10 text-slate-300 hover:bg-white/15'
                        }`}
                      >
                        <Grid2x2 className="h-3 w-3" />
                        <span>Grid {settings.showGridOverlay ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {SHAPE_TOOLS.map((sh) => (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => handleSelectTool(sh.id)}
                          className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors ${
                            settings.tool === sh.id
                              ? 'bg-sky-500 text-slate-950'
                              : 'bg-white/5 text-slate-200 hover:bg-white/10'
                          }`}
                        >
                          {sh.icon}
                          <span>{sh.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {moreTab === 'pages' && (
              <div className="space-y-3">
                {/* Board Backgrounds */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-400">
                    Board Background
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {BACKGROUNDS.map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => onChangeBackground(bg.id)}
                        className={`flex flex-col items-center gap-1 rounded-xl p-1.5 text-[10px] font-semibold transition-colors ${
                          activePage.background === bg.id
                            ? 'bg-sky-500/25 text-white ring-1 ring-sky-400'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <BoardSwatchPreview
                          bg={bg.id}
                          swatch={bg.swatch}
                          className="h-6 w-full"
                        />
                        <span className="w-full truncate text-center">
                          {bg.label.split(' ')[0]}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Page Controls */}
                <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 p-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={activePageIndex === 0}
                      onClick={() => onSelectPage(activePageIndex - 1)}
                      aria-label="Previous page"
                      className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 disabled:opacity-30"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="font-mono-tabular px-2 text-xs font-bold">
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
                      className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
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
                      onClick={onDuplicatePage}
                      className="flex h-9 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/15"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={onAddPage}
                      className="flex h-9 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-xs font-semibold text-white hover:bg-sky-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>New</span>
                    </button>
                  </div>
                </div>

                {/* Page Chips */}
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
                        className="font-mono-tabular px-3 py-1.5 font-semibold"
                      >
                        Page {idx + 1}
                      </button>
                      {pages.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeletePage(idx)}
                          aria-label={`Delete page ${idx + 1}`}
                          className="pr-2 text-slate-400 hover:text-rose-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {moreTab === 'export' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => {
                      onExportPDF();
                      setActivePopover(null);
                    }}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                  >
                    <FileDown className="h-4 w-4 shrink-0" />
                    <span>
                      Export PDF ({pages.length} Page{pages.length > 1 ? 's' : ''})
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => {
                      onExportPNG();
                      setActivePopover(null);
                    }}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/10 px-3 text-xs font-semibold text-slate-100 hover:bg-white/15 disabled:opacity-50"
                  >
                    <ImageDown className="h-4 w-4 shrink-0" />
                    <span>Current Page PNG</span>
                  </button>
                </div>

                {!isInstalled && (
                  <div className="space-y-1.5 border-t border-white/10 pt-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (isInstallable) {
                          onInstallApp();
                        } else {
                          setShowInstallHelp((prev) => !prev);
                        }
                      }}
                      className={`flex h-10 w-full items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors ${
                        isInstallable
                          ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                          : 'bg-white/10 text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      <MonitorDown className="h-4 w-4" />
                      <span>Install SanviBoard App</span>
                    </button>
                    {showInstallHelp && (
                      <p className="rounded-xl bg-white/5 px-3 py-2 text-[11px] leading-relaxed text-slate-300">
                        {isIOS
                          ? 'In Safari, tap Share at the bottom, then choose "Add to Home Screen".'
                          : 'Open SanviBoard in Chrome, Edge, or Samsung Internet and tap "Install App" from the browser menu.'}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-[11px] text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <Download className="h-3.5 w-3.5 text-sky-400" />
                    <span>Notes export at crisp HiDPI resolution</span>
                  </span>
                  <span className="flex items-center gap-1 text-slate-400">
                    <Layers className="h-3.5 w-3.5" />
                    <span>{pages.length}p</span>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subtle Live Hint Only While Actively Reordering a Tool */}
      {draggingId && (
        <div
          role="status"
          aria-live="polite"
          style={{ zIndex: 9996 }}
          className="pointer-events-none fixed bottom-[70px] left-1/2 z-[9996] -translate-x-1/2 rounded-full border border-sky-400/40 bg-[#0B132B]/95 px-3.5 py-1 text-[11px] font-semibold text-sky-200 shadow-xl backdrop-blur-md whitespace-nowrap"
        >
          Drag left or right to reorder • Release to save
        </div>
      )}

      {/* REACHABLE FULL-WIDTH BOTTOM TASKBAR (Direct Long-Press Drag-Reorder, Zero Extra Edit Buttons) */}
      <div
        style={{
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          backgroundColor: 'rgba(11, 19, 43, 0.96)',
        }}
        className="flex h-[62px] w-full items-center justify-between gap-1.5 border-t border-white/15 px-2 text-white shadow-[0_-8px_28px_rgba(0,0,0,0.35)] backdrop-blur-xl sm:px-3"
      >
        {/* Left Collapse Taskbar Toggle */}
        <button
          type="button"
          onClick={handleCollapse}
          title="Hide Bottom Taskbar for 100% blank canvas"
          aria-label="Hide Bottom Taskbar"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/6 text-slate-400 transition-colors hover:bg-white/15 hover:text-white active:scale-95"
        >
          <ChevronDown className="h-4 w-4" />
        </button>

        <div className="h-6 w-px shrink-0 bg-white/15" />

        {/* Horizontally Scrollable & Long-Press Reorderable Tools Strip */}
        <div
          ref={stripRef}
          style={{
            touchAction: draggingId ? 'none' : 'pan-x',
          }}
          className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 py-2 xl:justify-center"
        >
          {toolOrder.map((itemId) => {
            const isDragging = draggingId === itemId;
            return (
              <div
                key={itemId}
                ref={(el) => {
                  itemRefs.current[itemId] = el;
                }}
                onPointerDown={(e) => handleToolPointerDown(itemId, e)}
                onClickCapture={handleToolClickCapture}
                onContextMenu={(e) => e.preventDefault()}
                style={{
                  WebkitTouchCallout: 'none',
                  userSelect: 'none',
                  ...(isDragging
                    ? {
                        transform: `translate3d(${dragOffsetX}px, -2px, 0) scale(1.12)`,
                        zIndex: 60,
                        touchAction: 'none',
                      }
                    : {}),
                }}
                className={`relative shrink-0 rounded-xl ${
                  isDragging
                    ? 'cursor-grabbing ring-2 ring-sky-400 shadow-[0_0_22px_rgba(56,189,248,0.68)]'
                    : 'transition-transform duration-150'
                }`}
              >
                {renderToolbarItemContent(itemId)}
              </div>
            );
          })}
        </div>

        {/* RIGHT PINNED CORNER: Compact Red Recording Pill + More / Tools Menu Button */}
        <div className="flex shrink-0 items-center gap-1.5 border-l border-white/15 pl-2">
          {/* Compact Red Recording Pill (ONLY visible while recording, zero big overlays!) */}
          {isRecording && (
            <RecordingIndicator
              isRecording={isRecording}
              isPaused={isPaused}
              elapsedSeconds={elapsedSeconds}
              aspectRatio={recordingAspectRatio}
              recordAudio={recordAudio}
              micLabel={micLabel}
              voiceFilter={voiceFilter}
              isMicMuted={isMicMuted}
              onToggleMute={onToggleRecordingMute}
              onChangeVoiceFilter={onChangeVoiceFilter}
              onTogglePause={onTogglePauseRecording}
              onStop={onStopRecording}
            />
          )}

          {/* More / Tools Menu Button */}
          <button
            type="button"
            onClick={() =>
              setActivePopover((prev) => (prev === 'more' ? null : 'more'))
            }
            aria-expanded={activePopover === 'more'}
            aria-label="More classroom tools"
            title="Split-Screen, Import / AI, Paste, Face-Cam, Live Mode, Record, Shapes & Pages"
            className={`flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-all active:scale-95 whitespace-nowrap ${
              activePopover === 'more'
                ? 'bg-sky-500 text-slate-950 shadow-md'
                : 'bg-white/12 text-white hover:bg-white/20'
            }`}
          >
            <LayoutGrid className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Tools</span>
          </button>
        </div>
      </div>
    </div>
  );
};
