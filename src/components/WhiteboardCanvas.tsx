import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ClipboardPaste,
  Copy,
  Eraser,
  Move,
  RotateCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import type {
  BoardBackground,
  CanvasElement,
  CutoutItem,
  ImageItem,
  InkPoint,
  LaserStroke,
  LassoClipboardData,
  PolygonMaskItem,
  RulerState,
  ShapeItem,
  StrokeItem,
  TextItem,
  ToolSettings,
  ToolType,
} from '../types/board';
import {
  capturePolygonCutoutFromInkLayer,
  drawBoardBackground,
  drawInkElement,
  drawLaserTrails,
  getPolygonBounds,
  hitTestErasableElement,
  isDarkBackground,
  isPointNearPolygon,
  loadImageAsync,
  snapPointToRuler,
  type CanvasViewport,
} from '../utils/canvasRender';
import { rotateImageDataUrl90 } from '../utils/imageProcessor';
import { MathsRuler } from './MathsRuler';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4.0;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

export interface WhiteboardCanvasHandle {
  getCompositeCanvases: () => {
    bg: HTMLCanvasElement | null;
    ink: HTMLCanvasElement | null;
    live: HTMLCanvasElement | null;
    width: number;
    height: number;
  };
  getSize: () => { width: number; height: number };
  getRect: () => DOMRect | null;
  getViewport: () => CanvasViewport;
  resetViewport: () => void;
  commitFloatingSelection: () => CanvasElement[] | null;
  discardFloatingSelection: () => boolean;
  pasteLassoClipboard: (clipboard: LassoClipboardData) => Promise<void>;
}

interface WhiteboardCanvasProps {
  background: BoardBackground;
  elements: CanvasElement[];
  settings: ToolSettings;
  ruler: RulerState;
  onRulerChange: (next: RulerState) => void;
  onAddElement: (el: CanvasElement) => void;
  onReplaceElements: (
    next: CanvasElement[],
    pushUndo?: boolean,
    undoBaseline?: CanvasElement[]
  ) => void;
  onUpdateElement: (id: string, patch: Partial<CanvasElement>, pushUndo?: boolean) => void;
  onDeleteElement: (id: string) => void;
  selectedImageId: string | null;
  onSelectImageId: (id: string | null) => void;
  lassoClipboard: LassoClipboardData | null;
  onSetLassoClipboard: (data: LassoClipboardData) => void;
  onToast?: (msg: string) => void;
  onToolChange?: (tool: ToolType) => void;
  onZoomChange?: (zoomPct: number) => void;
  bottomInset?: number;
}

function isStylusPointerType(pointerType: string): boolean {
  return pointerType === 'pen' || pointerType === 'eraser';
}

const isStylusEraserActive = (e: PointerEvent): boolean => {
  if (e.pointerType === 'eraser') return true;
  if (e.pointerType === 'pen') {
    const hasEraserBit = (e.buttons & 32) !== 0;
    const hasSecondaryBit = (e.buttons & 2) !== 0;
    const isBarrelButton = e.button === 5 || e.button === 2;
    return hasEraserBit || hasSecondaryBit || isBarrelButton;
  }
  return false;
};

interface TextDraft {
  x: number;
  y: number;
  value: string;
}

interface FloatingLassoSelection {
  id: string;
  sourcePolygon: Array<{ x: number; y: number }> | null;
  polygon: Array<{ x: number; y: number }>;
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  hasMoved: boolean;
  detachedFromSource: boolean;
  baselineElements: CanvasElement[];
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

export const WhiteboardCanvas = forwardRef<WhiteboardCanvasHandle, WhiteboardCanvasProps>(
  function WhiteboardCanvas(
    {
      background,
      elements,
      settings,
      ruler,
      onRulerChange,
      onAddElement,
      onReplaceElements,
      onUpdateElement,
      onDeleteElement,
      selectedImageId,
      onSelectImageId,
      lassoClipboard,
      onSetLassoClipboard,
      onToast,
      onToolChange,
      onZoomChange,
      bottomInset = 68,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const bgCanvasRef = useRef<HTMLCanvasElement>(null);
    const inkCanvasRef = useRef<HTMLCanvasElement>(null);
    const liveCanvasRef = useRef<HTMLCanvasElement>(null);

    const [size, setSize] = useState({ width: 1280, height: 800 });
    const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Smooth Zoom & Pan viewport state (50% to 400%)
    const [view, setView] = useState<CanvasViewport>({ scale: 1, x: 0, y: 0 });
    const viewRef = useRef<CanvasViewport>({ scale: 1, x: 0, y: 0 });
    const [spacePressed, setSpacePressed] = useState(false);
    const spacePressedRef = useRef(false);
    const [isPanning, setIsPanning] = useState(false);

    const applyView = useCallback(
      (next: CanvasViewport) => {
        viewRef.current = next;
        setView(next);
        onZoomChange?.(Math.round(next.scale * 100));
      },
      [onZoomChange]
    );

    const resetViewport = useCallback(() => {
      applyView({ scale: 1, x: 0, y: 0 });
    }, [applyView]);

    // Cache loaded HTMLImageElements by src for crisp, zero-flicker rendering
    const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const [imageVersion, setImageVersion] = useState(0);

    // Live interactive drawing refs (no React re-renders during active strokes!)
    const activePointerIdRef = useRef<number | null>(null);
    const activePointerTypeRef = useRef<string>('');
    const activeStrokeRef = useRef<StrokeItem | null>(null);
    const activeShapeRef = useRef<ShapeItem | null>(null);
    const activeLassoRef = useRef<Array<{ x: number; y: number }> | null>(null);

    // Floating Pixel-Accurate Polygon Lasso Selection
    const [floatingSelection, setFloatingSelection] =
      useState<FloatingLassoSelection | null>(null);
    const floatingSelectionRef = useRef<FloatingLassoSelection | null>(null);
    const [isDraggingSelection, setIsDraggingSelection] = useState<boolean>(false);
    const floatingDragRef = useRef<{
      pointerId: number;
      startWorldX: number;
      startWorldY: number;
      origX: number;
      origY: number;
      origPolygon: Array<{ x: number; y: number }>;
      moved: boolean;
    } | null>(null);
    const pasteCycleRef = useRef<number>(0);

    const isStrokeErasingRef = useRef<boolean>(false);
    const erasedAnyInDragRef = useRef<boolean>(false);
    const elementsSnapshotRef = useRef<CanvasElement[]>(elements);
    const workingElementsRef = useRef<CanvasElement[]>(elements);
    const cursorPosRef = useRef<{ x: number; y: number } | null>(null);

    // Samsung S-Pen / Stylus side-button automatic Eraser switching state
    const previousToolRef = useRef<ToolType | null>(null);
    const sPenBarrelActiveRef = useRef<boolean>(false);
    const settingsToolRef = useRef<ToolType>(settings.tool);
    const [sPenEraserActive, setSPenEraserActive] = useState<boolean>(false);

    useEffect(() => {
      settingsToolRef.current = settings.tool;
    }, [settings.tool]);

    const activateSPenEraser = useCallback(() => {
      if (!sPenBarrelActiveRef.current) {
        previousToolRef.current = settingsToolRef.current;
        sPenBarrelActiveRef.current = true;
        setSPenEraserActive(true);
        if (settingsToolRef.current !== 'eraser') {
          onToolChange?.('eraser');
        }
      }
    }, [onToolChange]);

    const restoreToolAfterSPenEraser = useCallback((): ToolType | null => {
      if (!sPenBarrelActiveRef.current) return null;
      sPenBarrelActiveRef.current = false;
      setSPenEraserActive(false);
      const prevTool = previousToolRef.current;
      previousToolRef.current = null;
      if (prevTool && prevTool !== 'eraser') {
        onToolChange?.(prevTool);
      }
      return prevTool;
    }, [onToolChange]);

    // Safety restore if window blurs while S-Pen barrel button is held
    useEffect(() => {
      const handleBlur = () => {
        restoreToolAfterSPenEraser();
      };
      window.addEventListener('blur', handleBlur);
      return () => window.removeEventListener('blur', handleBlur);
    }, [restoreToolAfterSPenEraser]);

    // Multi-touch gesture refs (strictly for 2-finger pinch/pan & image pinch-resize)
    const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const suppressTouchUntilAllUpRef = useRef<boolean>(false);

    const boardPinchRef = useRef<{
      startDist: number;
      startScale: number;
      worldAnchorX: number;
      worldAnchorY: number;
    } | null>(null);

    const imagePinchRef = useRef<{
      id: string;
      startDist: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      aspect: number;
      relX: number;
      relY: number;
      moved: boolean;
    } | null>(null);

    const panDragRef = useRef<{
      pointerId: number;
      startScreenX: number;
      startScreenY: number;
      origViewX: number;
      origViewY: number;
    } | null>(null);

    // Fading laser trails & animated lasso outline RAF
    const laserTrailsRef = useRef<LaserStroke[]>([]);
    const activeLaserRef = useRef<LaserStroke | null>(null);
    const liveAnimRafRef = useRef<number | null>(null);

    // Drag/Resize state for placed images/text in Select mode
    const itemDragRef = useRef<{
      id: string;
      pointerId: number;
      mode: 'move' | 'resize';
      corner?: ResizeCorner;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      aspect: number;
      moved: boolean;
    } | null>(null);

    useEffect(() => {
      workingElementsRef.current = elements;
    }, [elements]);

    // Observe container resize accurately (split-screen drags, mobile rotation, TV/panel resolution & fullscreen)
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      let rafId = 0;
      const updateSize = () => {
        const rect = el.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width));
        const h = Math.max(1, Math.round(rect.height));
        setSize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h }
        );
      };
      const scheduleUpdate = () => {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(updateSize);
      };
      updateSize();
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      window.addEventListener('resize', scheduleUpdate);
      window.addEventListener('orientationchange', scheduleUpdate);
      const vv = window.visualViewport;
      vv?.addEventListener('resize', scheduleUpdate);
      return () => {
        if (rafId) cancelAnimationFrame(rafId);
        ro.disconnect();
        window.removeEventListener('resize', scheduleUpdate);
        window.removeEventListener('orientationchange', scheduleUpdate);
        vv?.removeEventListener('resize', scheduleUpdate);
      };
    }, []);

    // Preload ImageItem and CutoutItem sources
    useEffect(() => {
      const mediaItems = elements.filter(
        (e): e is ImageItem | CutoutItem => e.kind === 'image' || e.kind === 'cutout'
      );
      let cancelled = false;
      for (const item of mediaItems) {
        if (!imageCacheRef.current.has(item.src)) {
          loadImageAsync(item.src)
            .then((img) => {
              if (!cancelled) {
                imageCacheRef.current.set(item.src, img);
                setImageVersion((v) => v + 1);
              }
            })
            .catch(() => {
              // ignore broken src
            });
        }
      }
      return () => {
        cancelled = true;
      };
    }, [elements]);

    // Sync HiDPI backing store dimensions for all 3 canvases
    const syncCanvasBacking = useCallback(
      (canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null => {
        if (!canvas) return null;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(size.width * dpr);
        const targetH = Math.round(size.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        return ctx;
      },
      [size.width, size.height]
    );

    const applyWorldTransform = useCallback(
      (ctx: CanvasRenderingContext2D, vp: CanvasViewport) => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.setTransform(
          dpr * vp.scale,
          0,
          0,
          dpr * vp.scale,
          dpr * vp.x,
          dpr * vp.y
        );
      },
      []
    );

    // 1. Render Background + Full-Resolution Base Images Layer (strictly separate from ink layer!)
    useEffect(() => {
      const ctx = syncCanvasBacking(bgCanvasRef.current);
      if (!ctx) return;

      drawBoardBackground(ctx, size.width, size.height, background, settings.showGridOverlay, view);

      ctx.save();
      applyWorldTransform(ctx, view);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      for (const el of elements) {
        if (el.kind === 'image') {
          const img = imageCacheRef.current.get(el.src);
          if (img) {
            ctx.drawImage(img, el.x, el.y, el.width, el.height);
          }
        }
      }
      ctx.restore();
    }, [
      applyWorldTransform,
      background,
      elements,
      imageVersion,
      settings.showGridOverlay,
      size,
      syncCanvasBacking,
      view,
    ]);

    // 2. Render Committed Ink, Shapes, Text, Cutouts & Polygon Masks Layer
    const redrawInkLayer = useCallback(
      (list: CanvasElement[], vp: CanvasViewport = viewRef.current) => {
        const ctx = syncCanvasBacking(inkCanvasRef.current);
        if (!ctx) return;
        ctx.clearRect(0, 0, size.width, size.height);

        ctx.save();
        applyWorldTransform(ctx, vp);
        for (const el of list) {
          drawInkElement(ctx, el, imageCacheRef.current);
        }
        ctx.restore();
      },
      [applyWorldTransform, size, syncCanvasBacking]
    );

    useEffect(() => {
      const sel = floatingSelectionRef.current;
      if (sel && sel.detachedFromSource && sel.sourcePolygon) {
        // Keep source mask applied on ink layer while floating cutout is being dragged/positioned
        const masked: CanvasElement[] = [
          ...elements,
          {
            id: `mask-live-${sel.id}`,
            kind: 'polygon-mask',
            points: sel.sourcePolygon,
          },
        ];
        workingElementsRef.current = masked;
        redrawInkLayer(masked, view);
      } else {
        redrawInkLayer(elements, view);
      }
    }, [elements, imageVersion, redrawInkLayer, view]);

    // 3. Render Live Layer (active stroke, shape preview, freeform lasso loop & cutout, laser trails, eraser cursor)
    const redrawLiveLayer = useCallback(() => {
      const ctx = syncCanvasBacking(liveCanvasRef.current);
      if (!ctx) return;
      ctx.clearRect(0, 0, size.width, size.height);

      const vp = viewRef.current;
      const now = performance.now();
      ctx.save();
      applyWorldTransform(ctx, vp);

      if (activeStrokeRef.current) {
        if (activeStrokeRef.current.tool === 'area-eraser') {
          const inkCtx = syncCanvasBacking(inkCanvasRef.current);
          if (inkCtx) {
            inkCtx.save();
            applyWorldTransform(inkCtx, vp);
            drawInkElement(inkCtx, activeStrokeRef.current, imageCacheRef.current);
            inkCtx.restore();
          }
        } else {
          drawInkElement(ctx, activeStrokeRef.current, imageCacheRef.current);
        }
      }

      if (activeShapeRef.current) {
        drawInkElement(ctx, activeShapeRef.current, imageCacheRef.current);
      }

      // Draw active freehand Lasso drawing path (animated dashed curve)
      if (activeLassoRef.current && activeLassoRef.current.length > 1) {
        const pts = activeLassoRef.current;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fill();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(1.25, 2.2 / vp.scale);
        ctx.setLineDash([7 / vp.scale, 5 / vp.scale]);
        ctx.lineDashOffset = -(now * 0.03) / vp.scale;
        ctx.strokeStyle = isDarkBackground(background) ? '#38BDF8' : '#0284C7';
        ctx.stroke();
        ctx.restore();
      }

      // Draw lifted Floating Freeform Polygon Cutout + subtle glowing dashed outline (NO rectangular box!)
      const sel = floatingSelectionRef.current;
      if (sel && sel.polygon.length >= 3) {
        if (sel.detachedFromSource) {
          const img = imageCacheRef.current.get(sel.src);
          if (img) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, sel.x, sel.y, sel.width, sel.height);
            ctx.restore();
          }
        }

        const poly = sel.polygon;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(poly[0].x, poly[0].y);
        for (let i = 1; i < poly.length; i++) {
          ctx.lineTo(poly[i].x, poly[i].y);
        }
        ctx.closePath();

        // Faint interior tint
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.fill();

        // Subtle glowing halo strictly along the exact freeform polygon
        ctx.shadowColor = isDarkBackground(background)
          ? 'rgba(56, 189, 248, 0.85)'
          : 'rgba(2, 132, 199, 0.55)';
        ctx.shadowBlur = 7 / vp.scale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(1.3, 2.3 / vp.scale);
        ctx.strokeStyle = isDarkBackground(background)
          ? 'rgba(56, 189, 248, 0.42)'
          : 'rgba(2, 132, 199, 0.35)';
        ctx.stroke();

        // Crisp animated marching-ants dashed outline
        ctx.shadowBlur = 0;
        ctx.setLineDash([7 / vp.scale, 5 / vp.scale]);
        ctx.lineDashOffset = -(now * 0.025) / vp.scale;
        ctx.strokeStyle = isDarkBackground(background) ? '#38BDF8' : '#0284C7';
        ctx.stroke();
        ctx.restore();
      }

      // Draw fading laser trails
      if (laserTrailsRef.current.length > 0) {
        const stillActive = drawLaserTrails(ctx, laserTrailsRef.current, now, 2000);
        if (!stillActive) {
          laserTrailsRef.current = [];
        }
      }

      // Draw live eraser ring cursor sized accurately to settings.eraserSize
      if (
        (settings.tool === 'eraser' ||
          isStrokeErasingRef.current ||
          sPenBarrelActiveRef.current) &&
        cursorPosRef.current
      ) {
        const { x, y } = cursorPosRef.current;
        const r = Math.max(4, settings.eraserSize / 2);
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.strokeStyle = isDarkBackground(background)
          ? 'rgba(248,250,252,0.88)'
          : 'rgba(15,23,42,0.78)';
        ctx.lineWidth = Math.max(0.85, 1.6 / vp.scale);
        ctx.setLineDash([4 / vp.scale, 3 / vp.scale]);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }, [
      applyWorldTransform,
      background,
      settings.eraserSize,
      settings.tool,
      size,
      syncCanvasBacking,
    ]);

    useEffect(() => {
      redrawLiveLayer();
    }, [redrawLiveLayer, view, floatingSelection]);

    // Unified live animation loop for fading laser trails AND animated freeform lasso outlines
    const startLiveAnimationLoop = useCallback(() => {
      if (liveAnimRafRef.current !== null) return;
      const tick = () => {
        redrawLiveLayer();
        const now = performance.now();
        laserTrailsRef.current = laserTrailsRef.current.filter((trail) =>
          trail.points.some((p) => now - p.timestamp < 2050)
        );
        const needsAnim =
          laserTrailsRef.current.length > 0 ||
          activeLaserRef.current !== null ||
          activeLassoRef.current !== null ||
          floatingSelectionRef.current !== null;
        if (needsAnim) {
          liveAnimRafRef.current = requestAnimationFrame(tick);
        } else {
          liveAnimRafRef.current = null;
          redrawLiveLayer();
        }
      };
      liveAnimRafRef.current = requestAnimationFrame(tick);
    }, [redrawLiveLayer]);

    useEffect(() => {
      return () => {
        if (liveAnimRafRef.current !== null) {
          cancelAnimationFrame(liveAnimRafRef.current);
        }
      };
    }, []);

    // Commit floating freeform cutout back onto the ink layer cleanly (with single Undo step)
    const commitFloatingSelection = useCallback((): CanvasElement[] | null => {
      const sel = floatingSelectionRef.current;
      if (!sel) return null;
      floatingSelectionRef.current = null;
      setFloatingSelection(null);

      if (sel.hasMoved || sel.detachedFromSource) {
        const nextElements: CanvasElement[] = [...sel.baselineElements];
        if (sel.sourcePolygon) {
          const mask: PolygonMaskItem = {
            id: `mask-${sel.id}`,
            kind: 'polygon-mask',
            points: sel.sourcePolygon,
          };
          nextElements.push(mask);
        }
        const cutout: CutoutItem = {
          id: `cutout-${sel.id}`,
          kind: 'cutout',
          x: sel.x,
          y: sel.y,
          width: sel.width,
          height: sel.height,
          polygon: sel.polygon,
          src: sel.src,
        };
        nextElements.push(cutout);
        workingElementsRef.current = nextElements;
        onReplaceElements(nextElements, true, sel.baselineElements);
        redrawLiveLayer();
        return nextElements;
      } else {
        workingElementsRef.current = sel.baselineElements;
        redrawInkLayer(sel.baselineElements);
        redrawLiveLayer();
        return null;
      }
    }, [onReplaceElements, redrawInkLayer, redrawLiveLayer]);

    // Discard uncommitted floating selection (used when Undo or Clear Page triggers)
    const discardFloatingSelection = useCallback((): boolean => {
      const sel = floatingSelectionRef.current;
      if (!sel) return false;
      const wasModified = sel.hasMoved || sel.detachedFromSource;
      floatingSelectionRef.current = null;
      setFloatingSelection(null);
      workingElementsRef.current = sel.baselineElements;
      redrawInkLayer(sel.baselineElements);
      redrawLiveLayer();
      return wasModified;
    }, [redrawInkLayer, redrawLiveLayer]);

    // Paste copied/cut freeform cutout as an immediately movable floating selection
    const pasteLassoClipboard = useCallback(
      async (clipboard: LassoClipboardData) => {
        if (floatingSelectionRef.current) {
          commitFloatingSelection();
        }
        try {
          if (!imageCacheRef.current.has(clipboard.src)) {
            const img = await loadImageAsync(clipboard.src);
            imageCacheRef.current.set(clipboard.src, img);
          }
        } catch {
          onToast?.('Could not paste selection');
          return;
        }

        pasteCycleRef.current += 1;
        const step = (((pasteCycleRef.current - 1) % 6) + 1) * 28;
        const vp = viewRef.current;
        const visMinX = -vp.x / vp.scale;
        const visMinY = -vp.y / vp.scale;
        const visMaxX = (size.width - vp.x) / vp.scale;
        const visMaxY = (size.height - vp.y) / vp.scale;

        let targetX =
          typeof clipboard.sourceX === 'number'
            ? clipboard.sourceX + step
            : visMinX + (visMaxX - visMinX - clipboard.width) / 2;
        let targetY =
          typeof clipboard.sourceY === 'number'
            ? clipboard.sourceY + step
            : visMinY + (visMaxY - visMinY - clipboard.height) / 2;

        // If original source location is off-screen or on another page, center cleanly inside current view
        const outOfView =
          targetX + clipboard.width < visMinX + 24 ||
          targetX > visMaxX - 24 ||
          targetY + clipboard.height < visMinY + 24 ||
          targetY > visMaxY - 24;
        if (outOfView) {
          targetX = visMinX + (visMaxX - visMinX - clipboard.width) / 2 + (step - 28) * 0.5;
          targetY = visMinY + (visMaxY - visMinY - clipboard.height) / 2 + (step - 28) * 0.5;
        }

        const nextSel: FloatingLassoSelection = {
          id: `paste-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sourcePolygon: null,
          polygon: clipboard.relativePolygon.map((p) => ({
            x: p.x + targetX,
            y: p.y + targetY,
          })),
          x: targetX,
          y: targetY,
          width: clipboard.width,
          height: clipboard.height,
          src: clipboard.src,
          hasMoved: true,
          detachedFromSource: true,
          baselineElements: workingElementsRef.current,
        };

        floatingSelectionRef.current = nextSel;
        setFloatingSelection(nextSel);
        if (settingsToolRef.current !== 'lasso') {
          onToolChange?.('lasso');
        }
        startLiveAnimationLoop();
        onToast?.('Pasted freeform selection — drag to move');
      },
      [commitFloatingSelection, onToast, onToolChange, size.height, size.width, startLiveAnimationLoop]
    );

    // Stamp any active floating selection automatically when switching away from Lasso tool
    useEffect(() => {
      if (settings.tool !== 'lasso' && floatingSelectionRef.current) {
        commitFloatingSelection();
      }
    }, [commitFloatingSelection, settings.tool]);

    useImperativeHandle(
      ref,
      () => ({
        getCompositeCanvases: () => ({
          bg: bgCanvasRef.current,
          ink: inkCanvasRef.current,
          live: liveCanvasRef.current,
          width: size.width,
          height: size.height,
        }),
        getSize: () => size,
        getRect: () => containerRef.current?.getBoundingClientRect() ?? null,
        getViewport: () => viewRef.current,
        resetViewport,
        commitFloatingSelection,
        discardFloatingSelection,
        pasteLassoClipboard,
      }),
      [
        commitFloatingSelection,
        discardFloatingSelection,
        pasteLassoClipboard,
        resetViewport,
        size,
      ]
    );

    // Track Spacebar for Laptop Space + Drag panning & Delete/Ctrl+C/Ctrl+X for floating lasso
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;

        if (e.code === 'Space') {
          e.preventDefault();
          if (!spacePressedRef.current) {
            spacePressedRef.current = true;
            setSpacePressed(true);
          }
          return;
        }

        const sel = floatingSelectionRef.current;
        if (!sel) return;

        if (e.key === 'Escape') {
          e.preventDefault();
          commitFloatingSelection();
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          floatingSelectionRef.current = null;
          setFloatingSelection(null);
          if (sel.sourcePolygon) {
            const nextElements: CanvasElement[] = [
              ...sel.baselineElements,
              {
                id: `mask-${sel.id}`,
                kind: 'polygon-mask',
                points: sel.sourcePolygon,
              },
            ];
            workingElementsRef.current = nextElements;
            onReplaceElements(nextElements, true, sel.baselineElements);
          } else {
            workingElementsRef.current = sel.baselineElements;
            redrawInkLayer(sel.baselineElements);
          }
          redrawLiveLayer();
          onToast?.('Deleted selection — tap Undo to restore');
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
          e.preventDefault();
          onSetLassoClipboard({
            width: sel.width,
            height: sel.height,
            relativePolygon: sel.polygon.map((p) => ({ x: p.x - sel.x, y: p.y - sel.y })),
            src: sel.src,
            sourceX: sel.x,
            sourceY: sel.y,
          });
          onToast?.('Copied freeform selection');
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
          e.preventDefault();
          onSetLassoClipboard({
            width: sel.width,
            height: sel.height,
            relativePolygon: sel.polygon.map((p) => ({ x: p.x - sel.x, y: p.y - sel.y })),
            src: sel.src,
            sourceX: sel.x,
            sourceY: sel.y,
          });
          floatingSelectionRef.current = null;
          setFloatingSelection(null);
          if (sel.sourcePolygon) {
            const nextElements: CanvasElement[] = [
              ...sel.baselineElements,
              {
                id: `mask-${sel.id}`,
                kind: 'polygon-mask',
                points: sel.sourcePolygon,
              },
            ];
            workingElementsRef.current = nextElements;
            onReplaceElements(nextElements, true, sel.baselineElements);
          } else {
            workingElementsRef.current = sel.baselineElements;
            redrawInkLayer(sel.baselineElements);
          }
          redrawLiveLayer();
          onToast?.('Cut freeform selection');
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
    }, [
      commitFloatingSelection,
      onReplaceElements,
      onSetLassoClipboard,
      onToast,
      redrawInkLayer,
      redrawLiveLayer,
    ]);

    // Laptop Ctrl+Wheel / Trackpad Pinch-to-Zoom & Trackpad Pan
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      const handleWheel = (e: WheelEvent) => {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const curr = viewRef.current;

        if (e.ctrlKey || e.metaKey) {
          const zoomFactor = Math.exp(-e.deltaY * 0.0045);
          const nextScale = clampZoom(curr.scale * zoomFactor);
          const worldX = (sx - curr.x) / curr.scale;
          const worldY = (sy - curr.y) / curr.scale;
          applyView({
            scale: nextScale,
            x: sx - worldX * nextScale,
            y: sy - worldY * nextScale,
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
    }, [applyView]);

    // Focus textarea when textDraft opens
    useEffect(() => {
      if (textDraft && textareaRef.current) {
        textareaRef.current.focus();
      }
    }, [textDraft]);

    const commitTextDraft = useCallback(() => {
      if (!textDraft) return;
      const trimmed = textDraft.value.trim();
      if (trimmed) {
        const item: TextItem = {
          id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'text',
          x: textDraft.x,
          y: textDraft.y,
          text: trimmed,
          color: settings.textColor,
          fontSize: settings.textSize,
        };
        onAddElement(item);
      }
      setTextDraft(null);
    }, [onAddElement, settings.textColor, settings.textSize, textDraft]);

    const getScreenCoords = (clientX: number, clientY: number) => {
      const rect = containerRef.current!.getBoundingClientRect();
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
      };
    };

    const screenToWorld = (sx: number, sy: number) => {
      const vp = viewRef.current;
      return {
        x: (sx - vp.x) / vp.scale,
        y: (sy - vp.y) / vp.scale,
      };
    };

    // Snap world ink point to on-screen MathsRuler seamlessly at any zoom/pan
    const snapWorldPointToRuler = (pt: InkPoint): InkPoint => {
      if (!ruler.visible) return pt;
      const vp = viewRef.current;
      const screenPt: InkPoint = {
        x: pt.x * vp.scale + vp.x,
        y: pt.y * vp.scale + vp.y,
        pressure: pt.pressure,
      };
      const snappedScreen = snapPointToRuler(screenPt, ruler);
      return {
        x: (snappedScreen.x - vp.x) / vp.scale,
        y: (snappedScreen.y - vp.y) / vp.scale,
        pressure: pt.pressure,
      };
    };

    // Cancel any accidental 1-finger touch stroke when a 2nd finger lands to pinch-zoom
    const cancelActiveTouchAction = () => {
      const wasAreaErasing = activeStrokeRef.current?.tool === 'area-eraser';
      if (isStrokeErasingRef.current) {
        isStrokeErasingRef.current = false;
        if (erasedAnyInDragRef.current) {
          workingElementsRef.current = elementsSnapshotRef.current;
          redrawInkLayer(elementsSnapshotRef.current);
        }
        erasedAnyInDragRef.current = false;
      }
      if (activeLaserRef.current) {
        laserTrailsRef.current = laserTrailsRef.current.filter(
          (t) => t !== activeLaserRef.current
        );
        activeLaserRef.current = null;
      }
      activeStrokeRef.current = null;
      activeShapeRef.current = null;
      activeLassoRef.current = null;
      floatingDragRef.current = null;
      setIsDraggingSelection(false);
      activePointerIdRef.current = null;
      activePointerTypeRef.current = '';
      itemDragRef.current = null;

      if (wasAreaErasing) {
        redrawInkLayer(workingElementsRef.current);
      }
      redrawLiveLayer();
    };

    const pointInsideImage = (
      img: ImageItem,
      wx: number,
      wy: number,
      pad = 0
    ): boolean => {
      return (
        wx >= img.x - pad &&
        wx <= img.x + img.width + pad &&
        wy >= img.y - pad &&
        wy <= img.y + img.height + pad
      );
    };

    // Detect if a 2-finger pinch is directly targeting an imported image on the board
    const findPinchedImage = (
      p1Screen: { x: number; y: number },
      p2Screen: { x: number; y: number }
    ): ImageItem | null => {
      const w1 = screenToWorld(p1Screen.x, p1Screen.y);
      const w2 = screenToWorld(p2Screen.x, p2Screen.y);
      const wMid = { x: (w1.x + w2.x) / 2, y: (w1.y + w2.y) / 2 };
      const pad = 20 / viewRef.current.scale;

      if (selectedImageId) {
        const sel = workingElementsRef.current.find(
          (el): el is ImageItem => el.kind === 'image' && el.id === selectedImageId
        );
        if (
          sel &&
          (pointInsideImage(sel, wMid.x, wMid.y, pad) ||
            pointInsideImage(sel, w1.x, w1.y, pad) ||
            pointInsideImage(sel, w2.x, w2.y, pad))
        ) {
          return sel;
        }
      }

      const list = workingElementsRef.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const el = list[i];
        if (el.kind !== 'image') continue;
        const bothInside =
          pointInsideImage(el, w1.x, w1.y, pad) && pointInsideImage(el, w2.x, w2.y, pad);
        const midInsideSelect =
          settings.tool === 'select' && pointInsideImage(el, wMid.x, wMid.y, pad);
        if (bothInside || midInsideSelect) {
          return el;
        }
      }

      return null;
    };

    const startTwoFingerGesture = () => {
      const pts = Array.from(touchPointersRef.current.values());
      if (pts.length < 2) return;
      const [p1, p2] = pts;
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };

      if (activePointerTypeRef.current === 'touch' || itemDragRef.current || floatingDragRef.current) {
        cancelActiveTouchAction();
      }
      suppressTouchUntilAllUpRef.current = true;

      const targetImage = findPinchedImage(p1, p2);
      if (targetImage) {
        boardPinchRef.current = null;
        onSelectImageId(targetImage.id);
        elementsSnapshotRef.current = workingElementsRef.current;
        const wMid = screenToWorld(mid.x, mid.y);
        imagePinchRef.current = {
          id: targetImage.id,
          startDist: dist,
          origX: targetImage.x,
          origY: targetImage.y,
          origW: targetImage.width,
          origH: targetImage.height,
          aspect: targetImage.width / Math.max(1, targetImage.height),
          relX: (wMid.x - targetImage.x) / Math.max(1, targetImage.width),
          relY: (wMid.y - targetImage.y) / Math.max(1, targetImage.height),
          moved: false,
        };
        return;
      }

      // Smooth 2-finger Whiteboard Zoom & Pan anchored to finger midpoint
      imagePinchRef.current = null;
      const vp = viewRef.current;
      boardPinchRef.current = {
        startDist: dist,
        startScale: vp.scale,
        worldAnchorX: (mid.x - vp.x) / vp.scale,
        worldAnchorY: (mid.y - vp.y) / vp.scale,
      };
    };

    const startFloatingLassoDrag = (
      e: React.PointerEvent<HTMLElement>,
      fromActionBar: boolean
    ) => {
      const sel = floatingSelectionRef.current;
      if (!sel) return;
      if (!fromActionBar) {
        if (e.pointerType === 'touch' && touchPointersRef.current.size > 0) return;
        if (settings.palmRejection && e.pointerType === 'touch') return;
      }
      e.stopPropagation();
      const sc = getScreenCoords(e.clientX, e.clientY);
      const pos = screenToWorld(sc.x, sc.y);
      try {
        containerRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture restrictions on older WebViews
      }
      floatingDragRef.current = {
        pointerId: e.pointerId,
        startWorldX: pos.x,
        startWorldY: pos.y,
        origX: sel.x,
        origY: sel.y,
        origPolygon: sel.polygon.map((p) => ({ ...p })),
        moved: false,
      };
      setIsDraggingSelection(true);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      const screenPos = getScreenCoords(e.clientX, e.clientY);

      // Track touch pointers for 2-finger pinch-to-zoom & pan (never include S-Pen!)
      if (e.pointerType === 'touch') {
        touchPointersRef.current.set(e.pointerId, screenPos);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore pointer capture issues
        }

        if (touchPointersRef.current.size === 2) {
          startTwoFingerGesture();
          return;
        }
        if (touchPointersRef.current.size > 2 || suppressTouchUntilAllUpRef.current) {
          return;
        }
      }

      // Laptop Pan: Middle mouse button OR Space + Primary Drag
      const isMiddleMouse = e.button === 1;
      const isSpacePan = spacePressedRef.current && e.button === 0;
      if (isMiddleMouse || isSpacePan) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        panDragRef.current = {
          pointerId: e.pointerId,
          startScreenX: screenPos.x,
          startScreenY: screenPos.y,
          origViewX: viewRef.current.x,
          origViewY: viewRef.current.y,
        };
        setIsPanning(true);
        return;
      }

      // S-Pen / Stylus side-button / barrel eraser detection (ALWAYS active whether Only Pen is ON or OFF!)
      const isStylus = isStylusPointerType(e.pointerType);
      const isBarrelEraser = isStylusEraserActive(e.nativeEvent);
      let restoredTool: ToolType | null = null;

      if (isBarrelEraser) {
        e.preventDefault();
        if (floatingSelectionRef.current) {
          commitFloatingSelection();
        }
        activateSPenEraser();
      } else if (isStylus && sPenBarrelActiveRef.current) {
        restoredTool = restoreToolAfterSPenEraser();
      }

      // Only primary button or S-Pen barrel eraser
      if (e.button !== 0 && !isBarrelEraser) return;

      const activeToolForDown: ToolType = isBarrelEraser
        ? 'eraser'
        : restoredTool ?? settings.tool;

      // Respect Only Pen Mode strictly (always allow stylus side-button erasing)
      if (settings.palmRejection && !isBarrelEraser) {
        if (activeToolForDown === 'lasso') {
          // Prompt spec: when Only Pen is ON, allow lasso drawing only via pointerType === 'pen'
          if (e.pointerType !== 'pen') return;
        } else if (activeToolForDown !== 'select') {
          if (!isStylusPointerType(e.pointerType)) {
            return;
          }
        }
      }

      if (textDraft) {
        commitTextDraft();
        return;
      }

      const pos = screenToWorld(screenPos.x, screenPos.y);

      // True Freeform Polygon Lasso Tool
      if (activeToolForDown === 'lasso') {
        if (selectedImageId) {
          onSelectImageId(null);
        }

        const curFloating = floatingSelectionRef.current;
        if (curFloating) {
          // If pointer lands inside the selected freeform polygon, drag it directly!
          if (isPointNearPolygon(pos.x, pos.y, curFloating.polygon, 8 / viewRef.current.scale)) {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            floatingDragRef.current = {
              pointerId: e.pointerId,
              startWorldX: pos.x,
              startWorldY: pos.y,
              origX: curFloating.x,
              origY: curFloating.y,
              origPolygon: curFloating.polygon.map((p) => ({ ...p })),
              moved: false,
            };
            setIsDraggingSelection(true);
            return;
          }

          // Tapped outside the selected freeform polygon -> stamp/commit it onto the ink layer first
          commitFloatingSelection();
        }

        // Begin drawing a fresh freehand lasso polygon loop
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        activePointerIdRef.current = e.pointerId;
        activePointerTypeRef.current = e.pointerType;
        activeLassoRef.current = [{ x: pos.x, y: pos.y }];
        startLiveAnimationLoop();
        return;
      }

      // If switching to any other tool while a floating cutout exists, stamp it cleanly
      if (floatingSelectionRef.current) {
        commitFloatingSelection();
      }

      if (activeToolForDown === 'select') {
        for (let i = elements.length - 1; i >= 0; i--) {
          const el = elements[i];
          if (el.kind === 'image') {
            if (
              pos.x >= el.x &&
              pos.x <= el.x + el.width &&
              pos.y >= el.y &&
              pos.y <= el.y + el.height
            ) {
              onSelectImageId(el.id);
              e.currentTarget.setPointerCapture(e.pointerId);
              itemDragRef.current = {
                id: el.id,
                pointerId: e.pointerId,
                mode: 'move',
                startX: pos.x,
                startY: pos.y,
                origX: el.x,
                origY: el.y,
                origW: el.width,
                origH: el.height,
                aspect: el.width / Math.max(1, el.height),
                moved: false,
              };
              elementsSnapshotRef.current = elements;
              return;
            }
          } else if (el.kind === 'text') {
            const lines = el.text.split('\n');
            const w = Math.max(...lines.map((l) => l.length), 1) * el.fontSize * 0.65;
            const h = lines.length * el.fontSize * 1.4;
            if (
              pos.x >= el.x - 6 &&
              pos.x <= el.x + w + 6 &&
              pos.y >= el.y - 6 &&
              pos.y <= el.y + h + 6
            ) {
              onSelectImageId(null);
              e.currentTarget.setPointerCapture(e.pointerId);
              itemDragRef.current = {
                id: el.id,
                pointerId: e.pointerId,
                mode: 'move',
                startX: pos.x,
                startY: pos.y,
                origX: el.x,
                origY: el.y,
                origW: w,
                origH: h,
                aspect: 1,
                moved: false,
              };
              elementsSnapshotRef.current = elements;
              return;
            }
          }
        }
        onSelectImageId(null);
        return;
      }

      if (selectedImageId) {
        onSelectImageId(null);
      }

      if (activeToolForDown === 'text') {
        setTextDraft({ x: pos.x, y: pos.y, value: '' });
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      cursorPosRef.current = pos;

      const effectiveTool = activeToolForDown;

      if (effectiveTool === 'laser') {
        const stroke: LaserStroke = {
          id: `laser-${Date.now()}`,
          color: settings.laserColor,
          points: [{ x: pos.x, y: pos.y, timestamp: performance.now() }],
        };
        activeLaserRef.current = stroke;
        laserTrailsRef.current.push(stroke);
        startLiveAnimationLoop();
        return;
      }

      if (effectiveTool === 'eraser') {
        if (settings.eraserMode === 'stroke' && !isBarrelEraser) {
          isStrokeErasingRef.current = true;
          erasedAnyInDragRef.current = false;
          elementsSnapshotRef.current = elements;
          const eraseRadius = Math.max(6, settings.eraserSize / 2);
          const remaining = workingElementsRef.current.filter(
            (el) => !hitTestErasableElement(el, pos.x, pos.y, eraseRadius)
          );
          if (remaining.length !== workingElementsRef.current.length) {
            erasedAnyInDragRef.current = true;
            workingElementsRef.current = remaining;
            redrawInkLayer(remaining);
          }
          redrawLiveLayer();
          return;
        } else {
          // Area eraser using destination-out strictly on the ink layer (also used by S-Pen side-button for smooth path erasing!)
          activeStrokeRef.current = {
            id: `erase-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'stroke',
            tool: 'area-eraser',
            color: '#000000',
            size: settings.eraserSize,
            points: [{ x: pos.x, y: pos.y }],
          };
          redrawLiveLayer();
          return;
        }
      }

      if (
        effectiveTool === 'pen' ||
        effectiveTool === 'pencil' ||
        effectiveTool === 'highlighter'
      ) {
        const pt: InkPoint = {
          x: pos.x,
          y: pos.y,
          pressure: e.pointerType === 'pen' ? e.pressure : 0.5,
        };
        const snapped =
          effectiveTool === 'pen' || effectiveTool === 'pencil'
            ? snapWorldPointToRuler(pt)
            : pt;
        const strokeColor =
          effectiveTool === 'pen'
            ? settings.penColor
            : effectiveTool === 'pencil'
            ? settings.pencilColor
            : settings.highlighterColor;
        const strokeSize =
          effectiveTool === 'pen'
            ? settings.penSize
            : effectiveTool === 'pencil'
            ? settings.pencilSize
            : settings.highlighterSize;
        activeStrokeRef.current = {
          id: `str-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'stroke',
          tool: effectiveTool,
          color: strokeColor,
          size: strokeSize,
          points: [snapped],
        };
        redrawLiveLayer();
        return;
      }

      // Shapes
      if (
        effectiveTool === 'line' ||
        effectiveTool === 'arrow' ||
        effectiveTool === 'rect' ||
        effectiveTool === 'circle' ||
        effectiveTool === 'triangle'
      ) {
        activeShapeRef.current = {
          id: `shp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'shape',
          shape: effectiveTool,
          color: settings.shapeColor,
          size: settings.shapeSize,
          x1: pos.x,
          y1: pos.y,
          x2: pos.x,
          y2: pos.y,
        };
        redrawLiveLayer();
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const screenPos = getScreenCoords(e.clientX, e.clientY);

      // Handle 2-finger pinch gestures (Image Pinch-Resize OR Board Pinch-Zoom & Pan)
      if (e.pointerType === 'touch' && touchPointersRef.current.has(e.pointerId)) {
        touchPointersRef.current.set(e.pointerId, screenPos);

        if (touchPointersRef.current.size >= 2) {
          const pts = Array.from(touchPointersRef.current.values());
          const [p1, p2] = pts;
          const currDist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
          const currMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };

          if (imagePinchRef.current) {
            const pinch = imagePinchRef.current;
            const scaleFactor = currDist / Math.max(10, pinch.startDist);
            const nextW = Math.max(48, Math.min(4000, pinch.origW * scaleFactor));
            const nextH = Math.max(36, nextW / pinch.aspect);
            const currMidWorld = screenToWorld(currMid.x, currMid.y);
            const nextX = currMidWorld.x - pinch.relX * nextW;
            const nextY = currMidWorld.y - pinch.relY * nextH;
            pinch.moved = true;
            onUpdateElement(
              pinch.id,
              { x: nextX, y: nextY, width: nextW, height: nextH },
              false
            );
            return;
          }

          if (boardPinchRef.current) {
            const pinch = boardPinchRef.current;
            const nextScale = clampZoom(
              pinch.startScale * (currDist / Math.max(10, pinch.startDist))
            );
            const nextX = currMid.x - pinch.worldAnchorX * nextScale;
            const nextY = currMid.y - pinch.worldAnchorY * nextScale;
            applyView({ scale: nextScale, x: nextX, y: nextY });
            return;
          }
        }

        if (suppressTouchUntilAllUpRef.current) return;
      }

      // Handle Laptop Space+Drag or Middle-Mouse Pan
      if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
        const pan = panDragRef.current;
        const dx = screenPos.x - pan.startScreenX;
        const dy = screenPos.y - pan.startScreenY;
        applyView({
          scale: viewRef.current.scale,
          x: pan.origViewX + dx,
          y: pan.origViewY + dy,
        });
        return;
      }

      const pos = screenToWorld(screenPos.x, screenPos.y);
      cursorPosRef.current = pos;

      // Handle smooth 120fps Floating Freeform Polygon Cutout dragging
      if (floatingDragRef.current && floatingDragRef.current.pointerId === e.pointerId) {
        const drag = floatingDragRef.current;
        const sel = floatingSelectionRef.current;
        if (!sel) return;

        const dx = pos.x - drag.startWorldX;
        const dy = pos.y - drag.startWorldY;
        if (Math.hypot(dx, dy) > 1.5 / viewRef.current.scale) {
          drag.moved = true;
          sel.hasMoved = true;

          if (!sel.detachedFromSource && sel.sourcePolygon) {
            sel.detachedFromSource = true;
            const masked: CanvasElement[] = [
              ...sel.baselineElements,
              {
                id: `mask-live-${sel.id}`,
                kind: 'polygon-mask',
                points: sel.sourcePolygon,
              },
            ];
            workingElementsRef.current = masked;
            redrawInkLayer(masked);
          }
        }

        if (drag.moved) {
          sel.x = drag.origX + dx;
          sel.y = drag.origY + dy;
          sel.polygon = drag.origPolygon.map((p) => ({ x: p.x + dx, y: p.y + dy }));
          redrawLiveLayer();
        }
        return;
      }

      // Handle image/text drag or 4-corner aspect-preserving resize
      if (itemDragRef.current && itemDragRef.current.pointerId === e.pointerId) {
        const drag = itemDragRef.current;
        const dx = pos.x - drag.startX;
        const dy = pos.y - drag.startY;
        if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) {
          drag.moved = true;
        }
        if (drag.mode === 'move') {
          onUpdateElement(
            drag.id,
            { x: drag.origX + dx, y: drag.origY + dy },
            false
          );
        } else {
          const corner = drag.corner ?? 'se';
          let nextW = drag.origW;
          let nextH = drag.origH;
          let nextX = drag.origX;
          let nextY = drag.origY;

          if (corner === 'se') {
            nextW = Math.max(48, Math.min(4000, drag.origW + dx));
            nextH = Math.max(36, nextW / drag.aspect);
          } else if (corner === 'sw') {
            nextW = Math.max(48, Math.min(4000, drag.origW - dx));
            nextH = Math.max(36, nextW / drag.aspect);
            nextX = drag.origX + (drag.origW - nextW);
          } else if (corner === 'ne') {
            nextW = Math.max(48, Math.min(4000, drag.origW + dx));
            nextH = Math.max(36, nextW / drag.aspect);
            nextY = drag.origY + (drag.origH - nextH);
          } else if (corner === 'nw') {
            nextW = Math.max(48, Math.min(4000, drag.origW - dx));
            nextH = Math.max(36, nextW / drag.aspect);
            nextX = drag.origX + (drag.origW - nextW);
            nextY = drag.origY + (drag.origH - nextH);
          }

          onUpdateElement(
            drag.id,
            { x: nextX, y: nextY, width: nextW, height: nextH },
            false
          );
        }
        return;
      }

      const isStylus = isStylusPointerType(e.pointerType);
      const barrelHeld = isStylusEraserActive(e.nativeEvent);

      if (activePointerIdRef.current !== e.pointerId) {
        // Hovering stylus side-button detection (switch immediately on press & restore on release)
        if (isStylus && activePointerIdRef.current === null) {
          if (barrelHeld) {
            activateSPenEraser();
            redrawLiveLayer();
            return;
          } else if (sPenBarrelActiveRef.current) {
            restoreToolAfterSPenEraser();
            redrawLiveLayer();
            return;
          }
        }
        if (settings.tool === 'eraser' || sPenBarrelActiveRef.current) {
          redrawLiveLayer();
        }
        return;
      }

      // If S-Pen side button is pressed mid-stroke, commit/cancel active action & switch immediately to ink-layer Eraser
      if (
        isStylus &&
        barrelHeld &&
        !isStrokeErasingRef.current &&
        activeStrokeRef.current?.tool !== 'area-eraser'
      ) {
        if (activeStrokeRef.current) {
          const committed = activeStrokeRef.current;
          activeStrokeRef.current = null;
          onAddElement(committed);
        }
        if (activeShapeRef.current) {
          activeShapeRef.current = null;
        }
        if (activeLaserRef.current) {
          activeLaserRef.current = null;
        }
        if (activeLassoRef.current) {
          activeLassoRef.current = null;
        }
        activateSPenEraser();
        // Smooth destination-out erase strictly on the ink layer
        activeStrokeRef.current = {
          id: `erase-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'stroke',
          tool: 'area-eraser',
          color: '#000000',
          size: settings.eraserSize,
          points: [{ x: pos.x, y: pos.y }],
        };
        redrawLiveLayer();
        return;
      }

      // If S-Pen side button is released mid-stroke while erasing, commit erase to Undo & restore saved tool immediately
      if (
        isStylus &&
        !barrelHeld &&
        sPenBarrelActiveRef.current &&
        (isStrokeErasingRef.current || activeStrokeRef.current?.tool === 'area-eraser')
      ) {
        if (isStrokeErasingRef.current) {
          isStrokeErasingRef.current = false;
          if (erasedAnyInDragRef.current) {
            onReplaceElements(
              workingElementsRef.current,
              true,
              elementsSnapshotRef.current
            );
            erasedAnyInDragRef.current = false;
          }
        }
        if (activeStrokeRef.current?.tool === 'area-eraser') {
          const committedErase = activeStrokeRef.current;
          activeStrokeRef.current = null;
          onAddElement(committedErase);
        }
        activePointerIdRef.current = null;
        activePointerTypeRef.current = '';
        restoreToolAfterSPenEraser();
        redrawLiveLayer();
        return;
      }

      // Active Freeform Lasso loop drawing
      if (activeLassoRef.current) {
        const pts = activeLassoRef.current;
        const prev = pts[pts.length - 1];
        const minStepSq = 12 / (viewRef.current.scale * viewRef.current.scale);
        if ((pos.x - prev.x) ** 2 + (pos.y - prev.y) ** 2 >= minStepSq) {
          pts.push({ x: pos.x, y: pos.y });
          redrawLiveLayer();
        }
        return;
      }

      // Laser pointer
      if (activeLaserRef.current) {
        const now = performance.now();
        activeLaserRef.current.points.push({ x: pos.x, y: pos.y, timestamp: now });
        return;
      }

      // Stroke eraser
      if (isStrokeErasingRef.current) {
        const eraseRadius = Math.max(6, settings.eraserSize / 2);
        const remaining = workingElementsRef.current.filter(
          (el) => !hitTestErasableElement(el, pos.x, pos.y, eraseRadius)
        );
        if (remaining.length !== workingElementsRef.current.length) {
          erasedAnyInDragRef.current = true;
          workingElementsRef.current = remaining;
          redrawInkLayer(remaining);
        }
        redrawLiveLayer();
        return;
      }

      // Active stroke (use coalesced events for ultra-smooth 120Hz S-Pen ink)
      if (activeStrokeRef.current) {
        const coalesced =
          typeof e.nativeEvent.getCoalescedEvents === 'function'
            ? e.nativeEvent.getCoalescedEvents()
            : [e.nativeEvent];
        const list = coalesced.length > 0 ? coalesced : [e.nativeEvent];
        const minDistSq = 1.5 / (viewRef.current.scale * viewRef.current.scale);

        for (const ev of list) {
          const sc = getScreenCoords(ev.clientX, ev.clientY);
          const local = screenToWorld(sc.x, sc.y);
          const pts = activeStrokeRef.current.points;
          const prev = pts[pts.length - 1];
          const distSq = (local.x - prev.x) ** 2 + (local.y - prev.y) ** 2;
          if (distSq < minDistSq) continue;

          const rawPt: InkPoint = {
            x: local.x,
            y: local.y,
            pressure: e.pointerType === 'pen' ? ev.pressure : 0.5,
          };
          const finalPt =
            activeStrokeRef.current.tool === 'pen' || activeStrokeRef.current.tool === 'pencil'
              ? snapWorldPointToRuler(rawPt)
              : rawPt;
          pts.push(finalPt);
        }
        redrawLiveLayer();
        return;
      }

      // Active shape
      if (activeShapeRef.current) {
        let x2 = pos.x;
        let y2 = pos.y;
        if (e.shiftKey) {
          const { x1, y1, shape } = activeShapeRef.current;
          if (shape === 'line' || shape === 'arrow') {
            const angle = Math.atan2(y2 - y1, x2 - x1);
            const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
            const dist = Math.hypot(x2 - x1, y2 - y1);
            x2 = x1 + Math.cos(snapped) * dist;
            y2 = y1 + Math.sin(snapped) * dist;
          } else {
            const side = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
            x2 = x1 + Math.sign(x2 - x1 || 1) * side;
            y2 = y1 + Math.sign(y2 - y1 || 1) * side;
          }
        }
        activeShapeRef.current.x2 = x2;
        activeShapeRef.current.y2 = y2;
        redrawLiveLayer();
      }
    };

    const finishPointer = async (e: React.PointerEvent<HTMLDivElement>) => {
      // Clean up touch pointer tracking & 2-finger gestures
      if (e.pointerType === 'touch') {
        touchPointersRef.current.delete(e.pointerId);

        if (touchPointersRef.current.size < 2) {
          if (imagePinchRef.current) {
            const pinch = imagePinchRef.current;
            imagePinchRef.current = null;
            if (pinch.moved) {
              onReplaceElements(
                workingElementsRef.current,
                true,
                elementsSnapshotRef.current
              );
            }
          }
          if (boardPinchRef.current) {
            boardPinchRef.current = null;
          }
        }

        if (touchPointersRef.current.size === 0) {
          suppressTouchUntilAllUpRef.current = false;
        }
      }

      // End pan drag
      if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
        panDragRef.current = null;
        setIsPanning(false);
        return;
      }

      // End Floating Freeform Polygon Lasso Drag (commit updated position to React state for Action Bar)
      if (floatingDragRef.current && floatingDragRef.current.pointerId === e.pointerId) {
        floatingDragRef.current = null;
        setIsDraggingSelection(false);
        if (floatingSelectionRef.current) {
          setFloatingSelection({ ...floatingSelectionRef.current });
        }
        return;
      }

      if (itemDragRef.current && itemDragRef.current.pointerId === e.pointerId) {
        const drag = itemDragRef.current;
        itemDragRef.current = null;
        if (drag.moved) {
          onReplaceElements(
            workingElementsRef.current,
            true,
            elementsSnapshotRef.current
          );
        }
        return;
      }

      const maybeRestoreSPenTool = () => {
        if (!sPenBarrelActiveRef.current) return;
        restoreToolAfterSPenEraser();
      };

      if (activePointerIdRef.current !== e.pointerId) {
        maybeRestoreSPenTool();
        return;
      }
      activePointerIdRef.current = null;
      activePointerTypeRef.current = '';

      // Auto-close Freeform Lasso Polygon & capture exact pixel-clipped cutout from the ink layer
      if (activeLassoRef.current) {
        const poly = activeLassoRef.current;
        activeLassoRef.current = null;
        redrawLiveLayer();

        if (poly.length >= 3) {
          const b = getPolygonBounds(poly);
          const span = b ? Math.max(b.maxX - b.minX, b.maxY - b.minY) : 0;
          if (span >= 10 / viewRef.current.scale) {
            const baseline = workingElementsRef.current;
            const captured = await capturePolygonCutoutFromInkLayer(
              poly,
              baseline,
              imageCacheRef.current
            );
            if (captured) {
              try {
                const img = await loadImageAsync(captured.src);
                imageCacheRef.current.set(captured.src, img);
              } catch {
                // ignore
              }
              const nextSel: FloatingLassoSelection = {
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                sourcePolygon: poly,
                polygon: poly,
                x: captured.x,
                y: captured.y,
                width: captured.width,
                height: captured.height,
                src: captured.src,
                hasMoved: false,
                detachedFromSource: false,
                baselineElements: baseline,
              };
              floatingSelectionRef.current = nextSel;
              setFloatingSelection(nextSel);
              startLiveAnimationLoop();
            }
          }
        }
        maybeRestoreSPenTool();
        return;
      }

      if (activeLaserRef.current) {
        activeLaserRef.current = null;
        maybeRestoreSPenTool();
        return;
      }

      if (isStrokeErasingRef.current) {
        isStrokeErasingRef.current = false;
        if (erasedAnyInDragRef.current) {
          onReplaceElements(
            workingElementsRef.current,
            true,
            elementsSnapshotRef.current
          );
        }
        maybeRestoreSPenTool();
        redrawLiveLayer();
        return;
      }

      if (activeStrokeRef.current) {
        const committed = activeStrokeRef.current;
        activeStrokeRef.current = null;
        onAddElement(committed);
        maybeRestoreSPenTool();
        redrawLiveLayer();
        return;
      }

      if (activeShapeRef.current) {
        const committed = activeShapeRef.current;
        activeShapeRef.current = null;
        const dist = Math.hypot(committed.x2 - committed.x1, committed.y2 - committed.y1);
        if (dist >= 3 / viewRef.current.scale) {
          onAddElement(committed);
        }
        maybeRestoreSPenTool();
        redrawLiveLayer();
        return;
      }

      maybeRestoreSPenTool();
    };

    const handlePointerLeave = () => {
      if (activePointerIdRef.current === null) {
        cursorPosRef.current = null;
        if (sPenBarrelActiveRef.current) {
          restoreToolAfterSPenEraser();
        }
        redrawLiveLayer();
      }
    };

    // Floating 5-Button Selection Action Bar Handlers (Cut, Copy, Paste, Delete)
    const handleCutLasso = () => {
      const sel = floatingSelectionRef.current;
      if (!sel) return;
      onSetLassoClipboard({
        width: sel.width,
        height: sel.height,
        relativePolygon: sel.polygon.map((p) => ({ x: p.x - sel.x, y: p.y - sel.y })),
        src: sel.src,
        sourceX: sel.x,
        sourceY: sel.y,
      });
      floatingSelectionRef.current = null;
      setFloatingSelection(null);

      if (sel.sourcePolygon) {
        const nextElements: CanvasElement[] = [
          ...sel.baselineElements,
          {
            id: `mask-${sel.id}`,
            kind: 'polygon-mask',
            points: sel.sourcePolygon,
          },
        ];
        workingElementsRef.current = nextElements;
        onReplaceElements(nextElements, true, sel.baselineElements);
      } else {
        workingElementsRef.current = sel.baselineElements;
        redrawInkLayer(sel.baselineElements);
      }
      redrawLiveLayer();
      onToast?.('Cut freeform selection');
    };

    const handleCopyLasso = () => {
      const sel = floatingSelectionRef.current;
      if (!sel) return;
      onSetLassoClipboard({
        width: sel.width,
        height: sel.height,
        relativePolygon: sel.polygon.map((p) => ({ x: p.x - sel.x, y: p.y - sel.y })),
        src: sel.src,
        sourceX: sel.x,
        sourceY: sel.y,
      });
      onToast?.('Copied freeform selection');
    };

    const handleDeleteLasso = () => {
      const sel = floatingSelectionRef.current;
      if (!sel) return;
      floatingSelectionRef.current = null;
      setFloatingSelection(null);

      if (sel.sourcePolygon) {
        const nextElements: CanvasElement[] = [
          ...sel.baselineElements,
          {
            id: `mask-${sel.id}`,
            kind: 'polygon-mask',
            points: sel.sourcePolygon,
          },
        ];
        workingElementsRef.current = nextElements;
        onReplaceElements(nextElements, true, sel.baselineElements);
      } else {
        workingElementsRef.current = sel.baselineElements;
        redrawInkLayer(sel.baselineElements);
      }
      redrawLiveLayer();
      onToast?.('Deleted selection — tap Undo to restore');
    };

    // Start resize on any of the 4 corners of the selected image (Select mode)
    const startImageResize = (
      e: React.PointerEvent,
      img: ImageItem,
      corner: ResizeCorner
    ) => {
      e.stopPropagation();
      const sc = getScreenCoords(e.clientX, e.clientY);
      const pos = screenToWorld(sc.x, sc.y);
      containerRef.current?.setPointerCapture(e.pointerId);
      elementsSnapshotRef.current = elements;
      itemDragRef.current = {
        id: img.id,
        pointerId: e.pointerId,
        mode: 'resize',
        corner,
        startX: pos.x,
        startY: pos.y,
        origX: img.x,
        origY: img.y,
        origW: img.width,
        origH: img.height,
        aspect: img.width / Math.max(1, img.height),
        moved: false,
      };
    };

    const [rotatingImageId, setRotatingImageId] = useState<string | null>(null);

    const handleRotateImage = async (imgItem: ImageItem) => {
      if (rotatingImageId) return;
      setRotatingImageId(imgItem.id);
      try {
        const rotated = await rotateImageDataUrl90(imgItem.src);
        const cx = imgItem.x + imgItem.width / 2;
        const cy = imgItem.y + imgItem.height / 2;
        const nextW = imgItem.height;
        const nextH = imgItem.width;
        const nextX = Math.round(cx - nextW / 2);
        const nextY = Math.round(cy - nextH / 2);
        onUpdateElement(
          imgItem.id,
          {
            src: rotated.dataUrl,
            x: nextX,
            y: nextY,
            width: nextW,
            height: nextH,
          },
          true
        );
      } catch {
        // ignore if image fails to rotate
      } finally {
        setRotatingImageId(null);
      }
    };

    const selectedImage =
      settings.tool === 'select' && selectedImageId
        ? elements.find((el): el is ImageItem => el.kind === 'image' && el.id === selectedImageId)
        : undefined;

    const floatingPolyBounds = floatingSelection
      ? getPolygonBounds(floatingSelection.polygon)
      : null;

    const dark = isDarkBackground(background);
    const zoomPct = Math.round(view.scale * 100);
    const isTransformed =
      Math.abs(view.scale - 1) > 0.005 || Math.abs(view.x) > 1 || Math.abs(view.y) > 1;

    const cursorClass = isPanning
      ? 'cursor-grabbing'
      : isDraggingSelection
      ? 'cursor-grabbing'
      : spacePressed
      ? 'cursor-grab'
      : settings.tool === 'select'
      ? 'cursor-default'
      : settings.tool === 'text'
      ? 'cursor-text'
      : settings.tool === 'eraser' || sPenEraserActive
      ? 'cursor-none'
      : 'cursor-crosshair';

    return (
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onPointerLeave={handlePointerLeave}
        onContextMenu={(e) => e.preventDefault()}
        onAuxClick={(e) => {
          if (e.button === 1 || e.button === 2 || e.button === 5) {
            e.preventDefault();
          }
        }}
        style={{ touchAction: 'none' }}
        className={`relative h-full w-full overflow-hidden select-none ${cursorClass}`}
      >
        {/* Layer 1: Background & Full-Resolution Placed Base Images */}
        <canvas
          ref={bgCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Layer 2: Committed Ink, Shapes, Text, Clipped Cutouts & Polygon Masks */}
        <canvas
          ref={inkCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Layer 3: Active Stroke, Shape Preview, Freeform Polygon Selection, Laser Trails, Eraser Ring */}
        <canvas
          ref={liveCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Compact Floating 5-Button Action Bar near the Freeform Polygon Selection (NO rectangular selection box!) */}
        {floatingSelection && floatingPolyBounds && !isDraggingSelection && (() => {
          const boxLeft = floatingPolyBounds.minX * view.scale + view.x;
          const boxTop = floatingPolyBounds.minY * view.scale + view.y;
          const boxWidth = Math.max(
            24,
            (floatingPolyBounds.maxX - floatingPolyBounds.minX) * view.scale
          );
          const boxHeight = Math.max(
            24,
            (floatingPolyBounds.maxY - floatingPolyBounds.minY) * view.scale
          );
          const barEstimatedW = Math.min(365, Math.max(220, size.width - 24));
          const maxBarLeft = Math.max(12, size.width - barEstimatedW - 12);
          const clampedBarLeft = Math.max(
            12,
            Math.min(maxBarLeft, boxLeft + boxWidth / 2 - barEstimatedW / 2)
          );
          const showBarBelow = boxTop < 68;
          const maxBarTop = Math.max(10, size.height - bottomInset - 54);
          const rawBarTop = showBarBelow ? boxTop + boxHeight + 12 : boxTop - 54;
          const barTop = Math.max(10, Math.min(maxBarTop, rawBarTop));

          return (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                left: clampedBarLeft,
                top: barTop,
                zIndex: 9985,
              }}
              className="no-scrollbar absolute z-[9985] flex max-w-[calc(100%-24px)] items-center gap-1 overflow-x-auto rounded-2xl border border-white/15 bg-[#0B132B]/96 p-1.5 text-white shadow-2xl backdrop-blur-xl"
            >
              <button
                type="button"
                onPointerDown={(e) => startFloatingLassoDrag(e, true)}
                title="Drag to move freeform selection (or drag directly inside the dashed loop)"
                className="flex h-9 shrink-0 cursor-grab items-center gap-1.5 rounded-xl bg-sky-500/20 px-2.5 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/30 active:cursor-grabbing whitespace-nowrap"
              >
                <Move className="h-3.5 w-3.5 shrink-0" />
                <span>Move</span>
              </button>

              <button
                type="button"
                onClick={handleCutLasso}
                title="Cut freeform region to board clipboard"
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 active:scale-95 whitespace-nowrap"
              >
                <Scissors className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span>Cut</span>
              </button>

              <button
                type="button"
                onClick={handleCopyLasso}
                title="Copy freeform region to board clipboard"
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 active:scale-95 whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                <span>Copy</span>
              </button>

              <button
                type="button"
                disabled={!lassoClipboard}
                onClick={() => {
                  if (lassoClipboard) {
                    pasteLassoClipboard(lassoClipboard);
                  }
                }}
                title="Paste copied or cut freeform region"
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-white/20 active:scale-95 disabled:opacity-35 whitespace-nowrap"
              >
                <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
                <span>Paste</span>
              </button>

              <button
                type="button"
                onClick={handleDeleteLasso}
                title="Delete selected freeform region (Undo restores)"
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-rose-500/20 px-2.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/35 hover:text-white active:scale-95 whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>Delete</span>
              </button>
            </div>
          );
        })()}

        {/* Selected Image Manipulation Overlay (4-corner resize + Rotate 90° in Select mode) */}
        {selectedImage && (
          <div
            style={{
              left: selectedImage.x * view.scale + view.x,
              top: selectedImage.y * view.scale + view.y,
              width: selectedImage.width * view.scale,
              height: selectedImage.height * view.scale,
            }}
            className="pointer-events-none absolute z-10 rounded-sm ring-2 ring-sky-500"
          >
            {/* Top floating action bar for selected image */}
            <div className="pointer-events-auto absolute -top-10 left-0 flex items-center gap-1 rounded-lg bg-slate-900/90 px-2 py-1 text-xs font-medium text-white shadow-lg backdrop-blur whitespace-nowrap">
              <Move className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span className="max-w-[120px] truncate">
                {selectedImage.label || 'Image'}
              </span>
              <button
                type="button"
                disabled={rotatingImageId === selectedImage.id}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleRotateImage(selectedImage);
                }}
                className="ml-1 inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
                title="Rotate image 90° clockwise"
                aria-label="Rotate 90 degrees"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>Rotate 90°</span>
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteElement(selectedImage.id);
                  onSelectImageId(null);
                }}
                className="rounded p-1 text-rose-400 hover:bg-white/10 hover:text-rose-300"
                title="Delete image"
                aria-label="Delete image"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 4 Aspect-Preserving Corner Resize Handles */}
            <button
              type="button"
              onPointerDown={(e) => startImageResize(e, selectedImage, 'nw')}
              title="Drag to resize"
              aria-label="Resize image top-left"
              className="pointer-events-auto absolute -left-3 -top-3 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-1.5 w-1.5 rounded-xs bg-white" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => startImageResize(e, selectedImage, 'ne')}
              title="Drag to resize"
              aria-label="Resize image top-right"
              className="pointer-events-auto absolute -right-3 -top-3 flex h-6 w-6 cursor-nesw-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-1.5 w-1.5 rounded-xs bg-white" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => startImageResize(e, selectedImage, 'sw')}
              title="Drag to resize"
              aria-label="Resize image bottom-left"
              className="pointer-events-auto absolute -bottom-3 -left-3 flex h-6 w-6 cursor-nesw-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-1.5 w-1.5 rounded-xs bg-white" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => startImageResize(e, selectedImage, 'se')}
              title="Drag to resize"
              aria-label="Resize image bottom-right"
              className="pointer-events-auto absolute -bottom-3 -right-3 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-1.5 w-1.5 rounded-xs bg-white" />
            </button>
          </div>
        )}

        {/* Quick Floating Paste Selection Pill (reachable whenever lasso clipboard is non-empty) */}
        {lassoClipboard && !floatingSelection && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              pasteLassoClipboard(lassoClipboard);
            }}
            style={{ bottom: bottomInset }}
            title="Paste copied or cut freeform selection onto this page"
            className="absolute left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-emerald-400/40 bg-[#0B132B]/92 px-3.5 py-2 text-xs font-bold text-emerald-300 shadow-xl backdrop-blur-md transition-all hover:bg-[#0B132B] hover:text-white active:scale-95 whitespace-nowrap"
          >
            <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
            <span>Paste Selection</span>
          </button>
        )}

        {/* Inline Text Input Box (positioned accurately at current zoom/pan) */}
        {textDraft && (
          <div
            style={{
              left: textDraft.x * view.scale + view.x,
              top: textDraft.y * view.scale + view.y,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute z-20"
          >
            <textarea
              ref={textareaRef}
              value={textDraft.value}
              onChange={(e) =>
                setTextDraft({ ...textDraft, value: e.target.value })
              }
              onBlur={commitTextDraft}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setTextDraft(null);
                } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  commitTextDraft();
                }
              }}
              placeholder="Type note..."
              rows={2}
              style={{
                color: settings.textColor,
                fontSize: `${Math.round(settings.textSize * view.scale)}px`,
                lineHeight: 1.35,
              }}
              className={`min-w-[180px] resize rounded-lg border-2 border-sky-500 px-2.5 py-1.5 font-semibold outline-none shadow-lg ${
                dark
                  ? 'bg-slate-900/75 placeholder:text-slate-400'
                  : 'bg-white/85 placeholder:text-slate-400'
              }`}
            />
          </div>
        )}

        {/* Tiny 1-Tap Zoom Percentage Indicator in Corner (sits cleanly above Bottom Taskbar) */}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            resetViewport();
          }}
          style={{ bottom: bottomInset }}
          title="Tap to reset board zoom & position to 100% (2-finger pinch or Ctrl+Wheel to zoom, Space+Drag to pan)"
          aria-label={`Canvas zoom ${zoomPct}%. Tap to reset to 100%`}
          className={`font-mono-tabular absolute left-3 z-20 rounded-lg px-2 py-1 text-[11px] font-semibold backdrop-blur transition-all ${
            isTransformed
              ? 'bg-sky-600/90 text-white shadow-md hover:bg-sky-500'
              : dark
              ? 'bg-slate-900/55 text-slate-200/80 hover:bg-slate-900/80 hover:text-white'
              : 'bg-white/75 text-slate-600 shadow-xs ring-1 ring-slate-200/80 hover:bg-white hover:text-slate-900'
          }`}
        >
          {zoomPct}%
        </button>

        {/* Tiny Non-Intrusive S-Pen Eraser Badge */}
        {sPenEraserActive && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-rose-400/40 bg-[#0B132B]/90 px-3 py-1 text-[11px] font-semibold tracking-tight text-white shadow-lg backdrop-blur-md"
          >
            <Eraser className="h-3.5 w-3.5 text-rose-400" />
            <span>S-Pen Eraser</span>
          </div>
        )}

        {/* Interactive Maths Ruler Overlay */}
        <MathsRuler
          ruler={ruler}
          onChange={onRulerChange}
          onClose={() => onRulerChange({ ...ruler, visible: false })}
          isDark={dark}
        />
      </div>
    );
  }
);
