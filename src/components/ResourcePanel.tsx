import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  FileSpreadsheet,
  FileText,
  Film,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Link2,
  Maximize2,
  Move,
  Pause,
  PenTool,
  Play,
  Presentation,
  RotateCw,
  Scissors,
  SendToBack,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ImportedResource, StrokeItem } from '../types/board';
import { drawSmoothStroke } from '../utils/canvasRender';
import { pdfjsLib } from '../utils/fileParsers';
import { rotateImageDataUrl90 } from '../utils/imageProcessor';
import {
  exportStudyResultAsPDF,
  exportStudyResultAsPNG,
  renderStudyResultToImage,
} from '../utils/studyExport';
import { AiStudyResultView } from './AiStudyResultView';

type ViewerMode = 'scroll' | 'pen' | 'highlighter' | 'eraser' | 'snip';

const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const;
const MIN_VIEWER_ZOOM = 0.5;
const MAX_VIEWER_ZOOM = 4.0;

function clampViewerZoom(z: number): number {
  return Math.max(MIN_VIEWER_ZOOM, Math.min(MAX_VIEWER_ZOOM, z));
}

function formatVideoTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

interface ViewerTransform {
  scale: number;
  x: number;
  y: number;
}

interface ResourcePanelProps {
  resource: ImportedResource | null;
  onImportFiles: (files: FileList | File[]) => void;
  onLoadYouTubeUrl: (url: string) => void;
  onOpenAiImport?: () => void;
  onUpdateResource?: (next: ImportedResource) => void;
  onSnipToBoard: (dataUrl: string, width: number, height: number, label: string) => void;
  onToast: (message: string) => void;
  isLoading: boolean;
  loadingMessage?: string;
}

interface SnipRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const ResourcePanel: React.FC<ResourcePanelProps> = ({
  resource,
  onImportFiles,
  onLoadYouTubeUrl,
  onOpenAiImport,
  onUpdateResource,
  onSnipToBoard,
  onToast,
  isLoading,
  loadingMessage,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const slideImagesInputRef = useRef<HTMLInputElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentStageRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const imgElementRef = useRef<HTMLImageElement>(null);
  const videoElementRef = useRef<HTMLVideoElement>(null);
  const annotationCanvasRef = useRef<HTMLCanvasElement>(null);

  const [mode, setMode] = useState<ViewerMode>('scroll');
  const [fitVersion, setFitVersion] = useState<number>(0);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 600, h: 520 });
  const [pageNum, setPageNum] = useState<number>(1);
  const [sheetIdx, setSheetIdx] = useState<number>(0);
  const [penColor, setPenColor] = useState<string>('#DC2626');
  const [pdfRendering, setPdfRendering] = useState<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 600, h: 400 });

  // Unified GPU-accelerated Pinch-to-Zoom & Pan transform (works for Video, YouTube, PDF, PPT, Images, Word, Excel)
  const [view, setView] = useState<ViewerTransform>({ scale: 1, x: 16, y: 16 });
  const viewRef = useRef<ViewerTransform>({ scale: 1, x: 16, y: 16 });
  const [settledZoom, setSettledZoom] = useState<number>(1);
  const needsAutoCenterRef = useRef<boolean>(true);
  const [spacePressed, setSpacePressed] = useState<boolean>(false);
  const spacePressedRef = useRef<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  // For YouTube iframe: allow toggling between clicking YouTube controls vs panning/pinching the zoomed video
  const [youtubeGestureShield, setYoutubeGestureShield] = useState<boolean>(false);

  // YouTube quick link bar state
  const [showYoutubeBar, setShowYoutubeBar] = useState<boolean>(false);
  const [youtubeInput, setYoutubeInput] = useState<string>('');

  // Local Video Player state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [videoTime, setVideoTime] = useState<number>(0);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [volume, setVolume] = useState<number>(1);
  const [muted, setMuted] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  // Interactive AI Study Viewer state (synced with export / Add to Board)
  const [aiCollapsedIds, setAiCollapsedIds] = useState<Set<string>>(() => new Set());
  const [aiShowAllAnswers, setAiShowAllAnswers] = useState<boolean>(false);
  const [aiExporting, setAiExporting] = useState<boolean>(false);
  const [isRotatingImage, setIsRotatingImage] = useState<boolean>(false);
  const skipNextResourceResetRef = useRef<boolean>(false);

  // Annotations keyed by page/slide/sheet key
  const [annotationsByKey, setAnnotationsByKey] = useState<Record<string, StrokeItem[]>>({});
  const activeStrokeRef = useRef<StrokeItem | null>(null);
  const drawingPointerIdRef = useRef<number | null>(null);
  const drawingPointerTypeRef = useRef<string>('');
  const previousModeRef = useRef<ViewerMode | null>(null);
  const sPenBarrelActiveRef = useRef<boolean>(false);
  const modeRef = useRef<ViewerMode>(mode);
  const [sPenEraserActive, setSPenEraserActive] = useState<boolean>(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const activateViewerSPenEraser = useCallback(() => {
    if (!sPenBarrelActiveRef.current) {
      previousModeRef.current = modeRef.current;
      sPenBarrelActiveRef.current = true;
      setSPenEraserActive(true);
      if (modeRef.current !== 'eraser') {
        setMode('eraser');
      }
    }
  }, []);

  const restoreViewerModeAfterSPenEraser = useCallback((): ViewerMode | null => {
    if (!sPenBarrelActiveRef.current) return null;
    sPenBarrelActiveRef.current = false;
    setSPenEraserActive(false);
    const prev = previousModeRef.current;
    previousModeRef.current = null;
    if (prev && prev !== 'eraser') {
      setMode(prev);
    }
    return prev;
  }, []);

  // Multi-touch & Pan gesture refs
  const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const suppressTouchUntilAllUpRef = useRef<boolean>(false);
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
    contentAnchorX: number;
    contentAnchorY: number;
  } | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const suppressNextVideoClickRef = useRef<boolean>(false);

  // Snip marquee state
  const [snipRect, setSnipRect] = useState<SnipRect | null>(null);
  const snipStartRef = useRef<{ x: number; y: number } | null>(null);

  const panelWidth = Math.max(280, Math.round(viewportSize.w - 32));

  const clampPan = useCallback(
    (scale: number, x: number, y: number, stW = stageSize.w, stH = stageSize.h): ViewerTransform => {
      const vpW = Math.max(100, viewportSize.w);
      const vpH = Math.max(100, viewportSize.h);
      const scaledW = Math.max(1, stW * scale);
      const scaledH = Math.max(1, stH * scale);
      // Keep at least 25% (or 80px) of the content reachable inside the viewport
      const marginX = Math.max(80, Math.min(vpW * 0.65, scaledW * 0.75));
      const marginY = Math.max(80, Math.min(vpH * 0.65, scaledH * 0.75));
      const minX = Math.min(16, vpW - scaledW - 16, marginX - scaledW);
      const maxX = Math.max(vpW - marginX, 16, (vpW - scaledW) / 2);
      const minY = Math.min(16, vpH - scaledH - 16, marginY - scaledH);
      const maxY = Math.max(vpH - marginY, 16, (vpH - scaledH) / 2);

      return {
        scale,
        x: Math.max(minX, Math.min(maxX, x)),
        y: Math.max(minY, Math.min(maxY, y)),
      };
    },
    [stageSize.h, stageSize.w, viewportSize.h, viewportSize.w]
  );

  const applyView = useCallback(
    (next: ViewerTransform, skipClamp = false) => {
      const finalView = skipClamp ? next : clampPan(next.scale, next.x, next.y);
      viewRef.current = finalView;
      setView(finalView);
    },
    [clampPan]
  );

  const centerStageAtOne = useCallback(
    (stW: number, stH: number, vpW = viewportSize.w, vpH = viewportSize.h) => {
      const x = Math.max(12, Math.round((vpW - stW) / 2));
      const y = stH < vpH - 24 ? Math.round((vpH - stH) / 2) : 12;
      const next = { scale: 1, x, y };
      viewRef.current = next;
      setView(next);
    },
    [viewportSize.h, viewportSize.w]
  );

  // Debounce settledZoom so PDF & annotation backing canvases re-render crisp without stuttering during pinch
  useEffect(() => {
    const id = window.setTimeout(() => {
      setSettledZoom(view.scale);
    }, 180);
    return () => window.clearTimeout(id);
  }, [view.scale]);

  // Observe viewport size dynamically when dragging the split-screen divider or rotating mobile
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      const w = Math.max(240, Math.round(el.clientWidth));
      const h = Math.max(180, Math.round(el.clientHeight));
      setViewportSize((prev) =>
        Math.abs(prev.w - w) > 2 || Math.abs(prev.h - h) > 2 ? { w, h } : prev
      );
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track Spacebar for Space + Drag panning inside ResourcePanel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!spacePressedRef.current) {
        spacePressedRef.current = true;
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      spacePressedRef.current = false;
      setSpacePressed(false);
    };
    const onBlur = () => {
      spacePressedRef.current = false;
      setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Laptop Ctrl+Wheel / Trackpad Pinch-to-Zoom & Wheel Scroll/Pan inside Resource Viewer
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !resource) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const curr = viewRef.current;

      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.0045);
        const nextScale = clampViewerZoom(curr.scale * factor);
        const contentX = (sx - curr.x) / curr.scale;
        const contentY = (sy - curr.y) / curr.scale;
        applyView({
          scale: nextScale,
          x: sx - contentX * nextScale,
          y: sy - contentY * nextScale,
        });
      } else {
        applyView({
          scale: curr.scale,
          x: curr.x - e.deltaX,
          y: curr.y - e.deltaY,
        });
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [applyView, resource]);

  // Reset pagination, zoom, and video controls when resource changes
  useEffect(() => {
    if (skipNextResourceResetRef.current) {
      skipNextResourceResetRef.current = false;
      needsAutoCenterRef.current = true;
      return;
    }
    setPageNum(1);
    setSheetIdx(0);
    setAnnotationsByKey({});
    setMode('scroll');
    setIsPlaying(false);
    setVideoTime(0);
    setVideoDuration(0);
    setPlaybackRate(1);
    setYoutubeGestureShield(false);
    setAiCollapsedIds(new Set());
    setAiShowAllAnswers(false);
    needsAutoCenterRef.current = true;
    const reset = { scale: 1, x: 16, y: 16 };
    viewRef.current = reset;
    setView(reset);
    setSettledZoom(1);
  }, [resource]);

  // Re-center nicely when switching slide/page/sheet
  useEffect(() => {
    needsAutoCenterRef.current = true;
  }, [pageNum, sheetIdx, fitVersion]);

  // Auto-center stage once its measured size settles on initial load / page switch / Fit tap
  useEffect(() => {
    if (!resource) return;
    if (needsAutoCenterRef.current && stageSize.w > 10 && stageSize.h > 10) {
      needsAutoCenterRef.current = false;
      centerStageAtOne(stageSize.w, stageSize.h, viewportSize.w, viewportSize.h);
    }
  }, [centerStageAtOne, resource, stageSize.h, stageSize.w, viewportSize.h, viewportSize.w]);

  // Sync playbackRate & volume on local video element
  useEffect(() => {
    const vid = videoElementRef.current;
    if (!vid) return;
    vid.playbackRate = playbackRate;
  }, [playbackRate, resource]);

  useEffect(() => {
    const vid = videoElementRef.current;
    if (!vid) return;
    vid.volume = volume;
    vid.muted = muted;
  }, [volume, muted, resource]);

  const currentPageKey =
    resource?.type === 'pdf'
      ? `pdf-${pageNum}`
      : resource?.type === 'xlsx'
      ? `sheet-${sheetIdx}`
      : resource?.type === 'pptx'
      ? `pptx-${pageNum}`
      : resource?.type === 'image-deck'
      ? `deck-${pageNum}`
      : 'single';

  const currentAnnotations = annotationsByKey[currentPageKey] || [];

  // Render PDF page at fit-to-panel CSS dimensions with crisp HiDPI resolution matching settledZoom
  useEffect(() => {
    if (!resource || resource.type !== 'pdf') return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    const renderPdf = async () => {
      setPdfRendering(true);
      try {
        const loadingTask = pdfjsLib.getDocument({ data: resource.data.slice() });
        const pdf = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }
        const safePage = Math.max(1, Math.min(pageNum, pdf.numPages));
        const page = await pdf.getPage(safePage);
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = panelWidth / Math.max(1, baseViewport.width);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        // Render backing pixels at higher quality when zoomed in so text stays razor-sharp
        const qualityBoost = Math.min(2.5, Math.max(1, settledZoom));
        const renderScale = fitScale * dpr * qualityBoost;
        const viewport = page.getViewport({ scale: renderScale });

        const canvas = pdfCanvasRef.current;
        if (canvas && !cancelled) {
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const cssW = Math.round(baseViewport.width * fitScale);
          const cssH = Math.round(baseViewport.height * fitScale);
          canvas.style.width = `${cssW}px`;
          canvas.style.height = `${cssH}px`;
          setStageSize({ w: cssW, h: cssH });

          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            renderTask = page.render({
              canvasContext: ctx,
              viewport,
              canvas,
            });
            await renderTask.promise;
          }
        }
        await loadingTask.destroy();
      } catch (err) {
        if (!cancelled && (err as Error)?.name !== 'RenderingCancelledException') {
          console.error('PDF render error:', err);
        }
      } finally {
        if (!cancelled) {
          setPdfRendering(false);
        }
      }
    };

    renderPdf();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [resource, pageNum, panelWidth, settledZoom, fitVersion]);

  // Track contentStageRef natural layout size so annotation overlay stays locked to content
  useEffect(() => {
    const el = contentStageRef.current;
    if (!el) return;
    const sync = () => {
      const w = Math.max(1, Math.round(el.offsetWidth));
      const h = Math.max(1, Math.round(el.offsetHeight));
      setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [resource, pageNum, sheetIdx, panelWidth]);

  // Redraw annotation overlay canvas at crisp HiDPI resolution
  const redrawAnnotations = useCallback(
    (extraStroke?: StrokeItem | null) => {
      const canvas = annotationCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelRatio = Math.min(3, dpr * Math.max(1, settledZoom));
      const targetW = Math.max(1, Math.round(stageSize.w * pixelRatio));
      const targetH = Math.max(1, Math.round(stageSize.h * pixelRatio));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      ctx.clearRect(0, 0, stageSize.w, stageSize.h);

      const drawNormalized = (stroke: StrokeItem) => {
        const denorm: StrokeItem = {
          ...stroke,
          points: stroke.points.map((p) => ({
            x: p.x * stageSize.w,
            y: p.y * stageSize.h,
            pressure: p.pressure,
          })),
        };
        drawSmoothStroke(ctx, denorm);
      };

      for (const s of currentAnnotations) {
        drawNormalized(s);
      }
      if (extraStroke) {
        drawNormalized(extraStroke);
      }
    },
    [currentAnnotations, settledZoom, stageSize.h, stageSize.w]
  );

  useEffect(() => {
    redrawAnnotations(null);
  }, [redrawAnnotations]);

  // Cancel any in-progress 1-finger annotation stroke when 2nd finger lands to pinch-zoom
  const cancelActiveAnnotation = useCallback(() => {
    if (activeStrokeRef.current) {
      activeStrokeRef.current = null;
      drawingPointerIdRef.current = null;
      drawingPointerTypeRef.current = '';
      redrawAnnotations(null);
    }
  }, [redrawAnnotations]);

  const getViewportCoords = (clientX: number, clientY: number) => {
    const rect = viewportRef.current!.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  // Capture-phase touch tracking so 2-finger pinch-to-zoom & pan ALWAYS works—even over annotations or local videos!
  const handleViewportPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resource || mode === 'snip') return;

    if (e.pointerType === 'touch') {
      const pt = getViewportCoords(e.clientX, e.clientY);
      touchPointersRef.current.set(e.pointerId, pt);

      if (touchPointersRef.current.size === 2) {
        // Switch immediately into 2-finger pinch-to-zoom & pan!
        e.stopPropagation();
        if (drawingPointerTypeRef.current === 'touch') {
          cancelActiveAnnotation();
        }
        panDragRef.current = null;
        setIsPanning(false);
        suppressTouchUntilAllUpRef.current = true;
        suppressNextVideoClickRef.current = true;

        const pts = Array.from(touchPointersRef.current.values());
        const [p1, p2] = pts;
        const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const curr = viewRef.current;

        pinchRef.current = {
          startDist: dist,
          startScale: curr.scale,
          contentAnchorX: (mid.x - curr.x) / curr.scale,
          contentAnchorY: (mid.y - curr.y) / curr.scale,
        };
        try {
          viewportRef.current?.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else if (touchPointersRef.current.size > 2 || suppressTouchUntilAllUpRef.current) {
        e.stopPropagation();
      }
    }
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resource || mode === 'snip') return;
    if (e.pointerType === 'touch' && suppressTouchUntilAllUpRef.current) return;

    const pt = getViewportCoords(e.clientX, e.clientY);

    // Pan with Middle Mouse, Space + Drag, or 1-finger/mouse drag in 'scroll' mode
    const isMiddleMouse = e.button === 1;
    const isSpacePan = spacePressedRef.current && e.button === 0;
    const isScrollModePan = mode === 'scroll' && e.button === 0;

    if (isMiddleMouse || isSpacePan || isScrollModePan) {
      if (isMiddleMouse || isSpacePan) {
        e.preventDefault();
      }
      // Do not steal pointer capture from interactive buttons/controls or Mind Map interactive nodes
      const targetEl = e.target as HTMLElement | null;
      if (
        !isMiddleMouse &&
        !isSpacePan &&
        targetEl &&
        (targetEl.closest('button, input, a, select, textarea') ||
          (resource.type === 'ai-study' &&
            resource.result.task === 'mindmap' &&
            Boolean(targetEl.closest('svg'))))
      ) {
        return;
      }

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      panDragRef.current = {
        pointerId: e.pointerId,
        startX: pt.x,
        startY: pt.y,
        origX: viewRef.current.x,
        origY: viewRef.current.y,
        moved: false,
      };
      setIsPanning(true);
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resource || mode === 'snip') return;
    const pt = getViewportCoords(e.clientX, e.clientY);

    // 2-finger pinch-to-zoom & pan
    if (e.pointerType === 'touch' && touchPointersRef.current.has(e.pointerId)) {
      touchPointersRef.current.set(e.pointerId, pt);

      if (touchPointersRef.current.size >= 2 && pinchRef.current) {
        const pts = Array.from(touchPointersRef.current.values());
        const [p1, p2] = pts;
        const currDist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const currMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const p = pinchRef.current;

        const nextScale = clampViewerZoom(p.startScale * (currDist / Math.max(10, p.startDist)));
        const nextX = currMid.x - p.contentAnchorX * nextScale;
        const nextY = currMid.y - p.contentAnchorY * nextScale;
        applyView({ scale: nextScale, x: nextX, y: nextY });
        return;
      }

      if (suppressTouchUntilAllUpRef.current) return;
    }

    // 1-finger / mouse / Space+Drag pan
    if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
      const drag = panDragRef.current;
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (Math.hypot(dx, dy) > 5) {
        drag.moved = true;
        suppressNextVideoClickRef.current = true;
      }
      if (drag.moved) {
        applyView({
          scale: viewRef.current.scale,
          x: drag.origX + dx,
          y: drag.origY + dy,
        });
      }
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touchPointersRef.current.delete(e.pointerId);
      if (touchPointersRef.current.size < 2) {
        pinchRef.current = null;
      }
      if (touchPointersRef.current.size === 0) {
        suppressTouchUntilAllUpRef.current = false;
      }
    }

    if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
      const wasDrag = panDragRef.current.moved;
      panDragRef.current = null;
      setIsPanning(false);
      if (wasDrag) {
        window.setTimeout(() => {
          suppressNextVideoClickRef.current = false;
        }, 60);
      }
    }
  };

  // Handle annotation pointer drawing over the resource (1-finger / S-Pen / mouse)
  const isViewerStylus = (pointerType: string): boolean =>
    pointerType === 'pen' || pointerType === 'eraser';

  const isViewerSPenEraser = (
    e: React.PointerEvent,
    includeButtonProp: boolean
  ): boolean => {
    const ptrType = e.pointerType as string;
    if (ptrType === 'eraser') return true;
    if (ptrType !== 'pen') return false;
    const hasBarrelBits =
      e.buttons === 32 ||
      e.buttons === 2 ||
      (e.buttons & 32) !== 0 ||
      (e.buttons & 2) !== 0;
    if (hasBarrelBits) return true;
    if (includeButtonProp && (e.button === 5 || e.button === 2)) return true;
    return false;
  };

  const handleAnnotateDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'pen' && mode !== 'highlighter' && mode !== 'eraser') return;
    if (spacePressedRef.current) return;

    const isStylus = isViewerStylus(e.pointerType);
    const isBarrelEraser = isViewerSPenEraser(e, true);
    let restoredMode: ViewerMode | null = null;

    if (isBarrelEraser) {
      e.preventDefault();
      activateViewerSPenEraser();
    } else if (isStylus && sPenBarrelActiveRef.current) {
      restoredMode = restoreViewerModeAfterSPenEraser();
    }

    if (e.button !== 0 && !isBarrelEraser) return;
    if (e.pointerType === 'touch' && (suppressTouchUntilAllUpRef.current || touchPointersRef.current.size >= 2)) {
      return;
    }
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingPointerIdRef.current = e.pointerId;
    drawingPointerTypeRef.current = e.pointerType;

    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    const effectiveMode: ViewerMode = isBarrelEraser ? 'eraser' : restoredMode ?? mode;

    const stroke: StrokeItem = {
      id: `res-str-${Date.now()}`,
      kind: 'stroke',
      tool:
        effectiveMode === 'eraser'
          ? 'area-eraser'
          : effectiveMode === 'highlighter'
          ? 'highlighter'
          : 'pen',
      color: effectiveMode === 'highlighter' ? '#FDE047' : penColor,
      size: effectiveMode === 'eraser' ? 22 : effectiveMode === 'highlighter' ? 22 : 3.5,
      points: [{ x: nx, y: ny, pressure: e.pointerType === 'pen' ? e.pressure : 0.5 }],
    };
    activeStrokeRef.current = stroke;
    redrawAnnotations(stroke);
  };

  const handleAnnotateMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isStylus = isViewerStylus(e.pointerType);
    const barrelHeld = isViewerSPenEraser(e, false);

    if (drawingPointerIdRef.current !== e.pointerId || !activeStrokeRef.current) {
      if (isStylus && drawingPointerIdRef.current === null) {
        if (barrelHeld) {
          activateViewerSPenEraser();
        } else if (sPenBarrelActiveRef.current) {
          restoreViewerModeAfterSPenEraser();
        }
      }
      return;
    }
    if (e.pointerType === 'touch' && suppressTouchUntilAllUpRef.current) {
      cancelActiveAnnotation();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    activeStrokeRef.current.points.push({
      x: nx,
      y: ny,
      pressure: e.pointerType === 'pen' ? e.pressure : 0.5,
    });
    redrawAnnotations(activeStrokeRef.current);
  };

  const handleAnnotateUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const maybeRestore = () => {
      if (!sPenBarrelActiveRef.current) return;
      if (!isViewerStylus(e.pointerType)) return;
      const barrelStillHeld =
        e.type !== 'pointercancel' &&
        e.pointerType === 'pen' &&
        (e.buttons === 32 ||
          e.buttons === 2 ||
          (e.buttons & 32) !== 0 ||
          (e.buttons & 2) !== 0);
      if (!barrelStillHeld) {
        restoreViewerModeAfterSPenEraser();
      }
    };

    if (drawingPointerIdRef.current !== e.pointerId || !activeStrokeRef.current) {
      maybeRestore();
      return;
    }
    drawingPointerIdRef.current = null;
    drawingPointerTypeRef.current = '';
    const committed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setAnnotationsByKey((prev) => ({
      ...prev,
      [currentPageKey]: [...(prev[currentPageKey] || []), committed],
    }));
    maybeRestore();
  };

  // Capture exact current local video frame directly to the Right/Bottom blank whiteboard
  const handleCaptureVideoFrame = () => {
    const vid = videoElementRef.current;
    if (!vid || !resource || resource.type !== 'video') return;
    if (vid.readyState < 2 || vid.videoWidth === 0 || vid.videoHeight === 0) {
      onToast('Wait for video frame to load before capturing');
      return;
    }

    const outW = vid.videoWidth;
    const outH = vid.videoHeight;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(vid, 0, 0, outW, outH);

    // Also include any annotations drawn over the paused video
    if (annotationCanvasRef.current && currentAnnotations.length > 0) {
      ctx.drawImage(annotationCanvasRef.current, 0, 0, outW, outH);
    }

    const dataUrl = canvas.toDataURL('image/png');
    const stamp = formatVideoTime(vid.currentTime);
    onSnipToBoard(dataUrl, outW, outH, `${resource.name} @ ${stamp}`);
  };

  // Capture a cropped snip region cleanly from PDF, Image, Video, or DOM (Word/Excel/PPT)
  const executeSnip = async (rectInViewport: SnipRect) => {
    if (!resource || !viewportRef.current || !contentStageRef.current) return;
    if (rectInViewport.w < 16 || rectInViewport.h < 16) return;

    const vpRect = viewportRef.current.getBoundingClientRect();
    const stageRect = contentStageRef.current.getBoundingClientRect();

    const selLeft = vpRect.left + rectInViewport.x;
    const selTop = vpRect.top + rectInViewport.y;
    const selW = rectInViewport.w;
    const selH = rectInViewport.h;

    const dpr = 2;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.round(selW * dpr);
    outCanvas.height = Math.round(selH * dpr);
    const outCtx = outCanvas.getContext('2d')!;
    outCtx.scale(dpr, dpr);
    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillRect(0, 0, selW, selH);

    if (resource.type === 'pdf' && pdfCanvasRef.current) {
      const srcCanvas = pdfCanvasRef.current;
      const srcRect = srcCanvas.getBoundingClientRect();
      const scaleX = srcCanvas.width / Math.max(1, srcRect.width);
      const scaleY = srcCanvas.height / Math.max(1, srcRect.height);

      const sx = (selLeft - srcRect.left) * scaleX;
      const sy = (selTop - srcRect.top) * scaleY;
      const sw = selW * scaleX;
      const sh = selH * scaleY;

      outCtx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, selW, selH);
    } else if (
      (resource.type === 'image' || resource.type === 'image-deck') &&
      imgElementRef.current
    ) {
      const img = imgElementRef.current;
      const imgRect = img.getBoundingClientRect();
      const scaleX = img.naturalWidth / Math.max(1, imgRect.width);
      const scaleY = img.naturalHeight / Math.max(1, imgRect.height);

      const sx = (selLeft - imgRect.left) * scaleX;
      const sy = (selTop - imgRect.top) * scaleY;
      const sw = selW * scaleX;
      const sh = selH * scaleY;

      outCtx.drawImage(img, sx, sy, sw, sh, 0, 0, selW, selH);
    } else if (resource.type === 'video' && videoElementRef.current) {
      const vid = videoElementRef.current;
      const vidRect = vid.getBoundingClientRect();
      const scaleX = vid.videoWidth / Math.max(1, vidRect.width);
      const scaleY = vid.videoHeight / Math.max(1, vidRect.height);

      const sx = (selLeft - vidRect.left) * scaleX;
      const sy = (selTop - vidRect.top) * scaleY;
      const sw = selW * scaleX;
      const sh = selH * scaleY;

      outCtx.drawImage(vid, sx, sy, sw, sh, 0, 0, selW, selH);
    } else {
      const offsetX = (selLeft - stageRect.left) / Math.max(0.1, viewRef.current.scale);
      const offsetY = (selTop - stageRect.top) / Math.max(0.1, viewRef.current.scale);
      const unscaledW = selW / Math.max(0.1, viewRef.current.scale);
      const unscaledH = selH / Math.max(0.1, viewRef.current.scale);
      let rasterized = false;

      try {
        const clone = contentStageRef.current.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('canvas').forEach((c) => c.remove());

        const wrapperHtml = new XMLSerializer().serializeToString(clone);
        const svgMarkup = `
          <svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(unscaledW)}" height="${Math.round(unscaledH)}">
            <foreignObject x="${Math.round(-offsetX)}" y="${Math.round(-offsetY)}" width="${Math.round(stageSize.w)}" height="${Math.round(stageSize.h)}">
              <div xmlns="http://www.w3.org/1999/xhtml" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; background: #ffffff; font-size: 14px; line-height: 1.55;">
                <style>
                  table { border-collapse: collapse; width: 100%; font-size: 13px; }
                  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
                  th { background: #f1f5f9; font-weight: 600; }
                  h1 { font-size: 22px; font-weight: 700; margin: 0 0 10px 0; }
                  h2 { font-size: 18px; font-weight: 600; margin: 12px 0 8px 0; }
                  p { margin: 0 0 8px 0; }
                  ul, ol { padding-left: 20px; margin: 0 0 8px 0; }
                </style>
                ${wrapperHtml}
              </div>
            </foreignObject>
          </svg>
        `;
        const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
        const svgUrl = URL.createObjectURL(svgBlob);
        await new Promise<void>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            outCtx.drawImage(img, 0, 0, selW, selH);
            URL.revokeObjectURL(svgUrl);
            rasterized = true;
            resolve();
          };
          img.onerror = () => {
            URL.revokeObjectURL(svgUrl);
            reject(new Error('SVG rasterize blocked'));
          };
          img.src = svgUrl;
        });
      } catch {
        rasterized = false;
      }

      if (!rasterized) {
        const textLines: string[] = [];
        const candidates = contentStageRef.current.querySelectorAll(
          'h1, h2, h3, p, li, tr'
        );
        candidates.forEach((node) => {
          const r = node.getBoundingClientRect();
          const overlaps =
            r.right >= selLeft &&
            r.left <= selLeft + selW &&
            r.bottom >= selTop &&
            r.top <= selTop + selH;
          if (overlaps) {
            const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
            if (txt) textLines.push(txt);
          }
        });

        outCtx.fillStyle = '#FFFFFF';
        outCtx.fillRect(0, 0, selW, selH);
        outCtx.strokeStyle = '#CBD5E1';
        outCtx.lineWidth = 1.5;
        outCtx.strokeRect(1, 1, selW - 2, selH - 2);
        outCtx.fillStyle = '#0F172A';
        outCtx.font = '500 14px "Plus Jakarta Sans", sans-serif';
        const content = textLines.length > 0 ? textLines : [resource.name];
        let cursorY = 24;
        const maxWidth = selW - 24;
        for (const line of content) {
          const words = line.split(' ');
          let current = '';
          for (const w of words) {
            const test = current ? `${current} ${w}` : w;
            if (outCtx.measureText(test).width > maxWidth && current) {
              outCtx.fillText(current, 12, cursorY);
              cursorY += 20;
              current = w;
            } else {
              current = test;
            }
          }
          if (current) {
            outCtx.fillText(current, 12, cursorY);
            cursorY += 24;
          }
          if (cursorY > selH - 12) break;
        }
      }
    }

    // Composite any left-panel annotations drawn over the snipped region
    if (annotationCanvasRef.current) {
      const annCanvas = annotationCanvasRef.current;
      const annRect = annCanvas.getBoundingClientRect();
      const scaleX = annCanvas.width / Math.max(1, annRect.width);
      const scaleY = annCanvas.height / Math.max(1, annRect.height);
      const sx = (selLeft - annRect.left) * scaleX;
      const sy = (selTop - annRect.top) * scaleY;
      const sw = selW * scaleX;
      const sh = selH * scaleY;
      outCtx.drawImage(annCanvas, sx, sy, sw, sh, 0, 0, selW, selH);
    }

    const dataUrl = outCanvas.toDataURL('image/png');
    onSnipToBoard(dataUrl, selW, selH, `Snip · ${resource.name}`);
    setMode('scroll');
  };

  // Snip marquee pointer handlers
  const handleSnipDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'snip' || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = viewportRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    snipStartRef.current = { x, y };
    setSnipRect({ x, y, w: 0, h: 0 });
  };

  const handleSnipMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!snipStartRef.current || !viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const cx = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const cy = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const sx = snipStartRef.current.x;
    const sy = snipStartRef.current.y;
    setSnipRect({
      x: Math.min(sx, cx),
      y: Math.min(sy, cy),
      w: Math.abs(cx - sx),
      h: Math.abs(cy - sy),
    });
  };

  const handleSnipUp = () => {
    if (!snipStartRef.current) return;
    snipStartRef.current = null;
    const finalRect = snipRect;
    setSnipRect(null);
    if (finalRect && finalRect.w >= 16 && finalRect.h >= 16) {
      executeSnip(finalRect);
    } else {
      onToast('Drag a larger area to snip to board');
    }
  };

  const handleSendWholeToBoard = () => {
    if (!resource) return;
    if (resource.type === 'video') {
      handleCaptureVideoFrame();
      return;
    }
    if (resource.type === 'image') {
      onSnipToBoard(resource.src, resource.naturalWidth, resource.naturalHeight, resource.name);
      return;
    }
    if (resource.type === 'image-deck') {
      const slide = resource.slides[pageNum - 1];
      if (slide) {
        onSnipToBoard(slide.src, 520, 340, slide.name);
      }
      return;
    }
    if (resource.type === 'pdf' && pdfCanvasRef.current) {
      const dataUrl = pdfCanvasRef.current.toDataURL('image/png');
      onSnipToBoard(dataUrl, stageSize.w, stageSize.h, `${resource.name} (p.${pageNum})`);
      return;
    }
    if (resource.type === 'ai-study') {
      const rendered = renderStudyResultToImage(resource.result, {
        collapsedIds: aiCollapsedIds,
        includeMcqAnswers: aiShowAllAnswers,
      });
      onSnipToBoard(rendered.dataUrl, rendered.width, rendered.height, resource.result.title);
    }
  };

  const handleExportAiStudy = async (format: 'png' | 'pdf') => {
    if (!resource || resource.type !== 'ai-study') return;
    setAiExporting(true);
    try {
      if (format === 'png') {
        exportStudyResultAsPNG(resource.result, {
          collapsedIds: aiCollapsedIds,
          includeMcqAnswers: aiShowAllAnswers,
        });
        onToast('Downloaded study sheet as PNG');
      } else {
        exportStudyResultAsPDF(resource.result, {
          collapsedIds: aiCollapsedIds,
          includeMcqAnswers: aiShowAllAnswers,
        });
        onToast('Downloaded study sheet as PDF');
      }
    } catch {
      onToast(`Failed to export ${format.toUpperCase()}`);
    } finally {
      setAiExporting(false);
    }
  };

  // One-tap Rotate 90° clockwise for sideways imported test-paper photos in Split-Screen Viewer
  const handleRotateViewerImage = async () => {
    if (!resource || !onUpdateResource || isRotatingImage) return;
    if (resource.type !== 'image' && resource.type !== 'image-deck') return;
    setIsRotatingImage(true);
    try {
      if (resource.type === 'image') {
        const rotated = await rotateImageDataUrl90(resource.src);
        skipNextResourceResetRef.current = true;
        onUpdateResource({
          ...resource,
          src: rotated.dataUrl,
          naturalWidth: rotated.width,
          naturalHeight: rotated.height,
        });
      } else if (resource.type === 'image-deck') {
        const idx = pageNum - 1;
        const target = resource.slides[idx];
        if (!target) return;
        const rotated = await rotateImageDataUrl90(target.src);
        const nextSlides = resource.slides.map((s, i) =>
          i === idx ? { ...s, src: rotated.dataUrl } : s
        );
        skipNextResourceResetRef.current = true;
        onUpdateResource({
          ...resource,
          slides: nextSlides,
        });
      }
    } catch {
      onToast('Could not rotate image');
    } finally {
      setIsRotatingImage(false);
    }
  };

  const handleYouTubeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeInput.trim()) return;
    onLoadYouTubeUrl(youtubeInput);
    setYoutubeInput('');
    setShowYoutubeBar(false);
  };

  const togglePlayPause = () => {
    const vid = videoElementRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  // Zoom around viewport center when using +/- header buttons
  const stepZoom = (delta: number) => {
    const curr = viewRef.current;
    const nextScale = clampViewerZoom(Math.round((curr.scale + delta) * 100) / 100);
    const cx = viewportSize.w / 2;
    const cy = viewportSize.h / 2;
    const contentX = (cx - curr.x) / curr.scale;
    const contentY = (cy - curr.y) / curr.scale;
    applyView({
      scale: nextScale,
      x: cx - contentX * nextScale,
      y: cy - contentY * nextScale,
    });
  };

  const handleFitToPanel = () => {
    setFitVersion((v) => v + 1);
    setYoutubeGestureShield(false);
    centerStageAtOne(stageSize.w, stageSize.h, viewportSize.w, viewportSize.h);
  };

  const totalPages =
    resource?.type === 'pdf'
      ? resource.numPages
      : resource?.type === 'pptx'
      ? resource.slides.length
      : resource?.type === 'image-deck'
      ? resource.slides.length
      : 1;

  const isPresentation =
    resource?.type === 'pptx' ||
    resource?.type === 'pdf' ||
    resource?.type === 'image-deck';

  const isVideo = resource?.type === 'video' || resource?.type === 'youtube';
  const isAnnotating = mode === 'pen' || mode === 'highlighter' || mode === 'eraser';
  const zoomPct = Math.round(view.scale * 100);
  const isZoomedOrPanned = Math.abs(view.scale - 1) > 0.01;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className="relative flex h-full w-full flex-col overflow-hidden bg-slate-100 text-slate-900"
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.xlsx,.csv,.pptx,.mp4,.webm,.mov,.heic,.heif,video/*,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={slideImagesInputRef}
        type="file"
        multiple
        accept=".pdf,.heic,.heif,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Compact Single-Row Resource Header Bar */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {onOpenAiImport && (
            <button
              type="button"
              onClick={onOpenAiImport}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-sky-500 whitespace-nowrap"
              title="Import file or YouTube link and analyze with AI (Mind Map, Notes, MCQs)"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI Study</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            title="Import Video, PDF, PPT, Word, Excel, or Image"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Open File</span>
          </button>

          <button
            type="button"
            onClick={() => setShowYoutubeBar((s) => !s)}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              showYoutubeBar || resource?.type === 'youtube'
                ? 'bg-rose-600 text-white hover:bg-rose-500'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
            title="Paste a YouTube Video URL to play alongside the whiteboard"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>YouTube</span>
          </button>

          {resource && (
            <span
              className="hidden truncate text-xs font-medium text-slate-600 md:inline max-w-[120px]"
              title={resource.name}
            >
              {resource.name}
            </span>
          )}
        </div>

        {/* Viewer Tools (only when a resource is loaded) */}
        {resource && (
          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
            {/* Pan/Scroll vs Annotate */}
            <div className="flex items-center rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setMode('scroll')}
                title="Pan, Pinch-Zoom & Interact"
                aria-label="Pan and interact"
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  mode === 'scroll'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Hand className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMode('pen')}
                title="Draw on top"
                aria-label="Draw on top"
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  mode === 'pen'
                    ? 'bg-white text-rose-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <PenTool className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMode('highlighter')}
                title="Highlight on top"
                aria-label="Highlight on top"
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  mode === 'highlighter'
                    ? 'bg-white text-amber-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Highlighter className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMode('eraser')}
                title="Erase annotations"
                aria-label="Erase annotations"
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  mode === 'eraser'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eraser className="h-4 w-4" />
              </button>
            </div>

            {mode === 'pen' && (
              <div className="hidden items-center gap-1 px-1 lg:flex">
                {['#DC2626', '#2563EB', '#059669', '#0F172A'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setPenColor(hex)}
                    style={{ backgroundColor: hex }}
                    aria-label={`Ink color ${hex}`}
                    className={`h-4 w-4 rounded-full transition-transform ${
                      penColor === hex ? 'scale-125 ring-2 ring-sky-500 ring-offset-1' : ''
                    }`}
                  />
                ))}
              </div>
            )}

            {currentAnnotations.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setAnnotationsByKey((prev) => ({ ...prev, [currentPageKey]: [] }))
                }
                title="Clear annotations on this page"
                aria-label="Clear annotations"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Capture Frame button for local videos OR Snip button for documents/images */}
            {resource.type === 'video' ? (
              <button
                type="button"
                onClick={handleCaptureVideoFrame}
                title="Capture exact current video frame onto the blank whiteboard"
                className="flex h-8 items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-sky-500 whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5 shrink-0" />
                <span>Capture Frame</span>
              </button>
            ) : resource.type !== 'youtube' ? (
              <>
                <div className="mx-0.5 h-5 w-px bg-slate-200" />
                <button
                  type="button"
                  onClick={() => setMode(mode === 'snip' ? 'scroll' : 'snip')}
                  title="Snip any question or diagram directly onto the whiteboard"
                  className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    mode === 'snip'
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'bg-sky-50 text-sky-700 hover:bg-sky-100'
                  }`}
                >
                  <Scissors className="h-3.5 w-3.5" />
                  <span>Snip</span>
                </button>

                {(resource.type === 'image' || resource.type === 'image-deck') &&
                  onUpdateResource && (
                    <button
                      type="button"
                      disabled={isRotatingImage}
                      onClick={handleRotateViewerImage}
                      title="Rotate photo 90° clockwise"
                      aria-label="Rotate 90 degrees"
                      className="flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      <span>Rotate 90°</span>
                    </button>
                  )}

                {(resource.type === 'image' ||
                  resource.type === 'pdf' ||
                  resource.type === 'image-deck' ||
                  resource.type === 'ai-study') && (
                  <button
                    type="button"
                    onClick={handleSendWholeToBoard}
                    title="Place full page, mind map, or study notes onto whiteboard"
                    aria-label="Place on board"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  >
                    <SendToBack className="h-4 w-4" />
                  </button>
                )}
              </>
            ) : null}

            {/* Zoom + Fit to Panel (enabled for ALL resources including Video & YouTube!) */}
            <div className="mx-0.5 h-5 w-px bg-slate-200" />
            <button
              type="button"
              onClick={() => stepZoom(-0.2)}
              title="Zoom out"
              aria-label="Zoom out"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleFitToPanel}
              title="Reset zoom to 100% Fit (2-finger pinch or Ctrl+Wheel to zoom)"
              className={`font-mono-tabular flex h-8 items-center rounded-lg px-1.5 text-[11px] font-semibold transition-colors ${
                isZoomedOrPanned
                  ? 'bg-sky-50 text-sky-700 hover:bg-sky-100'
                  : 'text-slate-600 hover:bg-slate-200'
              }`}
            >
              {zoomPct}%
            </button>
            <button
              type="button"
              onClick={() => stepZoom(0.2)}
              title="Zoom in"
              aria-label="Zoom in"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
            >
              <ZoomIn className="h-4 w-4" />
            </button>

            {/* For YouTube iframe: quick Pan/Zoom Gesture Lock toggle so 2-finger pinch works right over iframe */}
            {resource.type === 'youtube' && (
              <button
                type="button"
                onClick={() => setYoutubeGestureShield((v) => !v)}
                title={
                  youtubeGestureShield
                    ? 'Switch back to clicking YouTube video controls'
                    : 'Enable 2-finger Pinch-to-Zoom & Pan directly over YouTube video'
                }
                className={`ml-0.5 flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  youtubeGestureShield
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Move className="h-3.5 w-3.5" />
                <span>{youtubeGestureShield ? 'Panning' : 'Pinch YT'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Inline YouTube URL Input Bar */}
      {showYoutubeBar && (
        <form
          onSubmit={handleYouTubeSubmit}
          className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-rose-50/70 px-3 py-2"
        >
          <input
            type="url"
            value={youtubeInput}
            onChange={(e) => setYoutubeInput(e.target.value)}
            placeholder="Paste YouTube video URL (youtube.com/watch?v=... or youtu.be/...)"
            autoFocus
            className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none"
          />
          <button
            type="submit"
            className="h-9 shrink-0 rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
          >
            Load Video
          </button>
          <button
            type="button"
            onClick={() => setShowYoutubeBar(false)}
            aria-label="Close YouTube input"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </form>
      )}

      {/* Main Pinch-Zoomable & Pannable Resource Viewport */}
      <div className="relative flex-1 overflow-hidden">
        <div
          ref={viewportRef}
          onPointerDownCapture={handleViewportPointerDownCapture}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onPointerCancel={handleViewportPointerUp}
          onContextMenu={(e) => e.preventDefault()}
          onAuxClick={(e) => {
            if (e.button === 1 || e.button === 2 || e.button === 5) e.preventDefault();
          }}
          style={{ touchAction: resource ? 'none' : 'auto' }}
          className={`relative h-full w-full overflow-hidden select-none ${
            resource
              ? isPanning
                ? 'cursor-grabbing'
                : spacePressed || mode === 'scroll'
                ? 'cursor-grab'
                : ''
              : ''
          }`}
        >
          {isLoading ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-500">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600" />
              <p className="text-sm font-medium">
                {loadingMessage || 'Loading study resource...'}
              </p>
            </div>
          ) : !resource ? (
            /* Clean Empty Dropzone with File Import + YouTube Link Input */
            <div className="flex h-full items-center justify-center overflow-auto p-3 sm:p-5">
              <div className="w-full max-w-md rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center sm:p-7">
                <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                  <Upload className="h-6 w-6" />
                </div>
                <h2 className="text-base font-bold text-slate-900">
                  Import Videos, Slides, or Study Papers
                </h2>
                <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                  Play videos, present slides, pinch-to-zoom, annotate on top, or capture frames &amp; questions onto the blank board.
                </p>

                <div className="mt-4 flex flex-col gap-2">
                  {onOpenAiImport && (
                    <button
                      type="button"
                      onClick={onOpenAiImport}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-sky-500"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>AI Study Analyzer (Mind Map, Notes, MCQs)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Choose File from Device</span>
                  </button>
                </div>

                {/* Quick Paste YouTube URL inside empty panel */}
                <form onSubmit={handleYouTubeSubmit} className="mt-3 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={youtubeInput}
                    onChange={(e) => setYoutubeInput(e.target.value)}
                    placeholder="Or paste a YouTube link..."
                    className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="h-10 shrink-0 rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
                  >
                    Play YT
                  </button>
                </form>

                <div className="mt-5 grid grid-cols-2 gap-1.5 text-left text-xs text-slate-600 sm:grid-cols-3">
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <Film className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                    <span>MP4 / MOV</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <Presentation className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>PPT .pptx</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                    <span>PDF Papers</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <ImageIcon className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                    <span>JPG / HEIC</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    <span>Word .docx</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>Excel .xlsx</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* GPU-Transformed Pinch-Zoomable & Pannable Stage */
            <div
              style={{
                transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
                transformOrigin: '0 0',
                willChange: 'transform',
              }}
              className="inline-block"
            >
              <div
                ref={contentStageRef}
                className={`relative rounded-xl shadow-sm ring-1 ring-slate-200 ${
                  isVideo ? 'overflow-hidden bg-slate-950' : 'inline-block bg-white'
                }`}
              >
                {/* 0A. LOCAL VIDEO PLAYER (.mp4, .webm, .mov) */}
                {resource.type === 'video' && (
                  <div
                    style={{ width: `${Math.min(880, panelWidth)}px` }}
                    className="relative bg-black"
                  >
                    <video
                      ref={videoElementRef}
                      src={resource.src}
                      playsInline
                      onClick={() => {
                        if (suppressNextVideoClickRef.current) return;
                        if (mode === 'scroll') togglePlayPause();
                      }}
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onEnded={() => setIsPlaying(false)}
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        setVideoDuration(v.duration || 0);
                        v.playbackRate = playbackRate;
                        v.volume = volume;
                        v.muted = muted;
                        needsAutoCenterRef.current = true;
                      }}
                      onTimeUpdate={(e) => setVideoTime(e.currentTarget.currentTime)}
                      className="block max-h-[65dvh] w-full bg-black object-contain"
                    />
                  </div>
                )}

                {/* 0B. YOUTUBE VIDEO PLAYER */}
                {resource.type === 'youtube' && (
                  <div
                    style={{ width: `${Math.min(880, panelWidth)}px` }}
                    className="relative aspect-video bg-black"
                  >
                    <iframe
                      src={resource.embedUrl}
                      title={resource.name}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                      className={`h-full w-full border-0 ${
                        youtubeGestureShield || isAnnotating ? 'pointer-events-none' : ''
                      }`}
                    />
                  </div>
                )}

                {/* 1. PDF Renderer */}
                {resource.type === 'pdf' && (
                  <div className="relative">
                    <canvas ref={pdfCanvasRef} className="block rounded-xl" />
                    {pdfRendering && (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/60">
                        <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600" />
                      </div>
                    )}
                  </div>
                )}

                {/* 2. Single Image Renderer */}
                {resource.type === 'image' && (
                  <img
                    ref={imgElementRef}
                    src={resource.src}
                    alt={resource.name}
                    draggable={false}
                    style={{
                      width: `${Math.round(Math.min(resource.naturalWidth, panelWidth))}px`,
                    }}
                    className="block h-auto max-w-none select-none rounded-xl"
                  />
                )}

                {/* 3. Multi-Image Slide Deck */}
                {resource.type === 'image-deck' && resource.slides[pageNum - 1] && (
                  <img
                    ref={imgElementRef}
                    src={resource.slides[pageNum - 1].src}
                    alt={resource.slides[pageNum - 1].name}
                    draggable={false}
                    style={{ width: `${Math.round(panelWidth)}px` }}
                    className="block h-auto max-w-none select-none rounded-xl"
                  />
                )}

                {/* 4. Word (.docx) Sanitized Document Renderer */}
                {resource.type === 'docx' && (
                  <div
                    style={{ width: `${Math.round(Math.min(680, panelWidth))}px` }}
                    className="doc-prose p-6 text-[15px] sm:p-7"
                    dangerouslySetInnerHTML={{ __html: resource.sanitizedHtml }}
                  />
                )}

                {/* 5. Excel (.xlsx / .csv) Structured Table Renderer */}
                {resource.type === 'xlsx' && resource.sheets[sheetIdx] && (
                  <div className="min-w-[460px] p-4 text-[13px]">
                    <table className="w-full border-collapse text-left">
                      <tbody>
                        {resource.sheets[sheetIdx].rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx === 0
                                ? 'bg-slate-100 font-semibold text-slate-900'
                                : 'even:bg-slate-50/60'
                            }
                          >
                            <td className="font-mono-tabular w-10 border border-slate-200 bg-slate-50 px-2 py-1.5 text-center text-[11px] text-slate-400">
                              {rIdx + 1}
                            </td>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="font-mono-tabular border border-slate-200 px-2.5 py-1.5 text-slate-800 whitespace-pre-wrap"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* 6. PowerPoint (.pptx) Slide Renderer (Fit-to-Panel Presentation Stage) */}
                {resource.type === 'pptx' && resource.slides[pageNum - 1] && (
                  <div
                    style={{ width: `${Math.round(panelWidth)}px` }}
                    className="flex min-h-[340px] flex-col justify-between p-6 sm:p-8"
                  >
                    <div>
                      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 text-xs text-slate-500">
                        <span className="font-mono-tabular font-semibold text-slate-600">
                          Slide {pageNum} / {resource.slides.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => slideImagesInputRef.current?.click()}
                          className="font-medium text-sky-600 hover:underline"
                        >
                          Import as PDF / Slide Images
                        </button>
                      </div>
                      <h2 className="text-[22px] font-bold leading-snug text-slate-900">
                        {resource.slides[pageNum - 1].title}
                      </h2>

                      {resource.slides[pageNum - 1].bullets.length > 0 && (
                        <ul className="mt-4 list-disc space-y-2 pl-5 text-[15px] text-slate-700">
                          {resource.slides[pageNum - 1].bullets.map((line, idx) => (
                            <li key={idx} className="leading-relaxed">
                              {line}
                            </li>
                          ))}
                        </ul>
                      )}

                      {resource.slides[pageNum - 1].images.length > 0 && (
                        <div className="mt-5 grid grid-cols-1 gap-3">
                          {resource.slides[pageNum - 1].images.map((src, idx) => (
                            <img
                              key={idx}
                              src={src}
                              alt={`Slide ${pageNum} visual ${idx + 1}`}
                              draggable={false}
                              className="max-h-72 w-auto rounded-lg border border-slate-200 object-contain"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 7. AI Study Analyzer Output (Interactive Mind Map, Summary, MCQs, One-Liners, Custom) */}
                {resource.type === 'ai-study' && (
                  <div
                    style={{
                      width: `${Math.round(
                        resource.result.task === 'mindmap'
                          ? Math.max(580, panelWidth)
                          : Math.min(720, Math.max(320, panelWidth))
                      )}px`,
                    }}
                    className="p-4 sm:p-5"
                  >
                    <AiStudyResultView
                      result={resource.result}
                      collapsedIds={aiCollapsedIds}
                      onCollapsedIdsChange={setAiCollapsedIds}
                      showAllMcqAnswers={aiShowAllAnswers}
                      onToggleShowAllMcqAnswers={setAiShowAllAnswers}
                      compact
                    />
                  </div>
                )}

                {/* Direct Annotation Layer locked onto Document / Video / Slide */}
                <canvas
                  ref={annotationCanvasRef}
                  onPointerDown={handleAnnotateDown}
                  onPointerMove={handleAnnotateMove}
                  onPointerUp={handleAnnotateUp}
                  onPointerCancel={handleAnnotateUp}
                  onPointerLeave={() => {
                    if (drawingPointerIdRef.current === null && sPenBarrelActiveRef.current) {
                      restoreViewerModeAfterSPenEraser();
                    }
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  style={{
                    width: stageSize.w,
                    height: stageSize.h,
                    touchAction: 'none',
                  }}
                  className={`absolute inset-0 z-10 ${
                    isAnnotating
                      ? 'pointer-events-auto cursor-crosshair'
                      : 'pointer-events-none'
                  }`}
                />
              </div>
            </div>
          )}

          {/* Subtle S-Pen Eraser Indicator for Viewer Annotations */}
          {sPenEraserActive && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute left-1/2 top-2.5 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-rose-400/40 bg-[#0B132B]/90 px-3 py-1 text-[11px] font-semibold tracking-tight text-white shadow-lg backdrop-blur-md"
            >
              <Eraser className="h-3.5 w-3.5 text-rose-400" />
              <span>S-Pen Eraser</span>
            </div>
          )}

          {/* Tiny 1-Tap Zoom Reset Badge inside Resource Viewer */}
          {resource && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                handleFitToPanel();
              }}
              title="Tap to reset viewer zoom to 100%"
              aria-label={`Viewer zoom ${zoomPct}%. Tap to reset to 100%`}
              className={`font-mono-tabular absolute bottom-2.5 right-2.5 z-20 rounded-lg px-2 py-1 text-[11px] font-semibold backdrop-blur transition-colors ${
                isZoomedOrPanned
                  ? 'bg-sky-600/90 text-white shadow-md hover:bg-sky-500'
                  : 'bg-slate-900/65 text-white/90 hover:bg-slate-900/85'
              }`}
            >
              {zoomPct}%
            </button>
          )}
        </div>

        {/* Snip-to-Board Full Overlay Marquee */}
        {mode === 'snip' && resource && resource.type !== 'youtube' && (
          <div
            onPointerDown={handleSnipDown}
            onPointerMove={handleSnipMove}
            onPointerUp={handleSnipUp}
            onPointerCancel={handleSnipUp}
            onContextMenu={(e) => e.preventDefault()}
            style={{ touchAction: 'none' }}
            className="absolute inset-0 z-20 cursor-crosshair bg-slate-950/20"
          >
            <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-lg bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
              Drag over any question or diagram to snip onto the whiteboard
            </div>

            {snipRect && snipRect.w > 2 && snipRect.h > 2 && (
              <div
                style={{
                  left: snipRect.x,
                  top: snipRect.y,
                  width: snipRect.w,
                  height: snipRect.h,
                }}
                className="pointer-events-none absolute border-2 border-sky-500 bg-sky-400/15 shadow-sm"
              />
            )}
          </div>
        )}
      </div>

      {/* LOCAL VIDEO PLAYER CONTROLS BAR (Play/Pause, Scrubber, Volume, Speed 0.5x-2x, Capture Frame) */}
      {resource?.type === 'video' && (
        <div className="shrink-0 space-y-2 border-t border-slate-200 bg-white px-3 py-2.5">
          {/* Timeline Scrubber Row */}
          <div className="flex items-center gap-2.5">
            <span className="font-mono-tabular w-11 text-right text-[11px] font-semibold text-slate-600">
              {formatVideoTime(videoTime)}
            </span>
            <input
              type="range"
              min={0}
              max={videoDuration || 0}
              step={0.1}
              value={Math.min(videoTime, videoDuration || 0)}
              aria-label="Video timeline"
              onChange={(e) => {
                const next = Number(e.target.value);
                setVideoTime(next);
                if (videoElementRef.current) {
                  videoElementRef.current.currentTime = next;
                }
              }}
              className="h-2 flex-1 cursor-pointer accent-sky-600"
            />
            <span className="font-mono-tabular w-11 text-[11px] font-semibold text-slate-500">
              {formatVideoTime(videoDuration)}
            </span>
          </div>

          {/* Controls Row: Play/Pause, Volume, Speed Presets, Capture Frame to Board */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause video' : 'Play video'}
                className="flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>Play</span>
                  </>
                )}
              </button>

              {/* Volume & Mute */}
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  if (v > 0 && muted) setMuted(false);
                }}
                className="hidden h-1.5 w-16 cursor-pointer accent-slate-700 sm:block"
              />
            </div>

            {/* Playback Speed Controls (0.5x, 1x, 1.5x, 2x) */}
            <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
              {PLAYBACK_SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackRate(spd)}
                  className={`font-mono-tabular rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                    playbackRate === spd
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            {/* Capture Frame to Board CTA */}
            <button
              type="button"
              onClick={handleCaptureVideoFrame}
              title="Pause video and paste exact frame onto the blank whiteboard"
              className="flex h-9 items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-sky-500 whitespace-nowrap"
            >
              <Camera className="h-3.5 w-3.5 shrink-0" />
              <span>Capture Frame to Board</span>
            </button>
          </div>
        </div>
      )}

      {/* PPT / PDF / SLIDE DECK PRESENTATION FOOTER BAR */}
      {isPresentation && (
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-white px-3">
          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="flex h-9 items-center gap-1 rounded-lg bg-slate-100 px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 disabled:opacity-35 whitespace-nowrap"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Prev Slide</span>
          </button>

          <div className="flex items-center gap-2">
            <span className="font-mono-tabular text-xs font-bold text-slate-800 whitespace-nowrap">
              Slide {pageNum} / {totalPages}
            </span>
            <button
              type="button"
              onClick={handleFitToPanel}
              title="Fit slide cleanly to viewer panel"
              className="flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Fit</span>
            </button>
          </div>

          <button
            type="button"
            disabled={pageNum >= totalPages}
            onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))}
            className="flex h-9 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-35 whitespace-nowrap"
          >
            <span>Next Slide</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Excel Multi-Sheet Switcher Footer */}
      {resource?.type === 'xlsx' && resource.sheets.length > 1 && (
        <div className="no-scrollbar flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-t border-slate-200 bg-white px-2">
          {resource.sheets.map((sheet, idx) => (
            <button
              key={sheet.name}
              type="button"
              onClick={() => setSheetIdx(idx)}
              className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                sheetIdx === idx
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {sheet.name}
            </button>
          ))}
        </div>
      )}

      {/* AI Study Output Action Bar (Add to Board, Export PNG/PDF, Generate Something Else) */}
      {resource?.type === 'ai-study' && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleSendWholeToBoard}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <SendToBack className="h-3.5 w-3.5" />
              <span>Add to Whiteboard</span>
            </button>
            <button
              type="button"
              disabled={aiExporting}
              onClick={() => handleExportAiStudy('png')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              disabled={aiExporting}
              onClick={() => handleExportAiStudy('pdf')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
          </div>
          {onOpenAiImport && (
            <button
              type="button"
              onClick={onOpenAiImport}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-50 px-2.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI Import</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
