import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Eraser, Move, RotateCw, Trash2 } from 'lucide-react';
import type {
  BoardBackground,
  CanvasElement,
  ImageItem,
  InkPoint,
  LaserStroke,
  RulerState,
  ShapeItem,
  StrokeItem,
  TextItem,
  ToolSettings,
  ToolType,
} from '../types/board';
import {
  drawBoardBackground,
  drawLaserTrails,
  drawShape,
  drawSmoothStroke,
  drawTextItem,
  hitTestErasableElement,
  isDarkBackground,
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
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onToolChange?: (tool: ToolType) => void;
  onZoomChange?: (zoomPct: number) => void;
  bottomInset?: number;
}

function isStylusPointerType(pointerType: string): boolean {
  return pointerType === 'pen' || pointerType === 'eraser';
}

function hasSPenBarrelButtonBits(e: React.PointerEvent): boolean {
  return (
    e.buttons === 32 ||
    e.buttons === 2 ||
    (e.buttons & 32) !== 0 ||
    (e.buttons & 2) !== 0
  );
}

function isSPenEraserEvent(
  e: React.PointerEvent,
  includeButtonProp: boolean
): boolean {
  const ptrType = e.pointerType as string;
  if (ptrType === 'eraser') return true;
  if (ptrType !== 'pen') return false;
  if (hasSPenBarrelButtonBits(e)) return true;
  if (includeButtonProp && (e.button === 5 || e.button === 2)) return true;
  return false;
}

interface TextDraft {
  x: number;
  y: number;
  value: string;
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
      selectedId,
      onSelectId,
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
    const isStrokeErasingRef = useRef<boolean>(false);
    const erasedAnyInDragRef = useRef<boolean>(false);
    const elementsSnapshotRef = useRef<CanvasElement[]>(elements);
    const workingElementsRef = useRef<CanvasElement[]>(elements);
    const cursorPosRef = useRef<{ x: number; y: number } | null>(null);

    // Samsung S-Pen side-button (barrel) automatic Eraser switching state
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

    // Fading laser trails
    const laserTrailsRef = useRef<LaserStroke[]>([]);
    const activeLaserRef = useRef<LaserStroke | null>(null);
    const laserRafRef = useRef<number | null>(null);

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
      }),
      [resetViewport, size]
    );

    // Track Spacebar for Laptop Space + Drag panning
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.code !== 'Space') return;
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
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
          // Smooth exponential zoom centered on mouse cursor / trackpad pinch focal point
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
          // Smooth trackpad / wheel pan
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

    // Observe container resize accurately (handles split-screen divider drags, mobile rotation, TV/panel resolution & fullscreen switches!)
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      let rafId = 0;
      const updateSize = () => {
        const rect = el.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width));
        const h = Math.max(1, Math.round(rect.height));
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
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

    // Preload any new ImageItem sources
    useEffect(() => {
      const imageItems = elements.filter((e): e is ImageItem => e.kind === 'image');
      let cancelled = false;
      for (const item of imageItems) {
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

    // 1. Render Background + Full-Resolution Images Layer (crisp at any zoom!)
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

    // 2. Render Committed Ink, Shapes & Text Layer (vector-crisp at 50%–400%)
    const redrawInkLayer = useCallback(
      (list: CanvasElement[], vp: CanvasViewport = viewRef.current) => {
        const ctx = syncCanvasBacking(inkCanvasRef.current);
        if (!ctx) return;
        ctx.clearRect(0, 0, size.width, size.height);

        ctx.save();
        applyWorldTransform(ctx, vp);
        for (const el of list) {
          if (el.kind === 'stroke') {
            drawSmoothStroke(ctx, el);
          } else if (el.kind === 'shape') {
            drawShape(ctx, el);
          } else if (el.kind === 'text') {
            drawTextItem(ctx, el);
          }
        }
        ctx.restore();
      },
      [applyWorldTransform, size, syncCanvasBacking]
    );

    useEffect(() => {
      redrawInkLayer(elements, view);
    }, [elements, redrawInkLayer, view]);

    // 3. Render Live Layer (active stroke, shape preview, laser trails, eraser cursor)
    const redrawLiveLayer = useCallback(() => {
      const ctx = syncCanvasBacking(liveCanvasRef.current);
      if (!ctx) return;
      ctx.clearRect(0, 0, size.width, size.height);

      const vp = viewRef.current;
      ctx.save();
      applyWorldTransform(ctx, vp);

      if (activeStrokeRef.current) {
        if (activeStrokeRef.current.tool === 'area-eraser') {
          // For area-eraser, apply directly onto inkCanvas preview while also showing cursor ring
          const inkCtx = syncCanvasBacking(inkCanvasRef.current);
          if (inkCtx) {
            inkCtx.save();
            applyWorldTransform(inkCtx, vp);
            drawSmoothStroke(inkCtx, activeStrokeRef.current);
            inkCtx.restore();
          }
        } else {
          drawSmoothStroke(ctx, activeStrokeRef.current);
        }
      }

      if (activeShapeRef.current) {
        drawShape(ctx, activeShapeRef.current);
      }

      // Draw fading laser trails
      const now = performance.now();
      if (laserTrailsRef.current.length > 0) {
        const stillActive = drawLaserTrails(ctx, laserTrailsRef.current, now, 2000);
        if (!stillActive) {
          laserTrailsRef.current = [];
        }
      }

      // Draw eraser ring cursor sized accurately to settings.eraserSize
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
          ? 'rgba(248,250,252,0.85)'
          : 'rgba(15,23,42,0.75)';
        ctx.lineWidth = Math.max(0.75, 1.5 / vp.scale);
        ctx.setLineDash([4 / vp.scale, 3 / vp.scale]);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }, [
      applyWorldTransform,
      background,
      settings.eraserMode,
      settings.eraserSize,
      settings.tool,
      size,
      syncCanvasBacking,
    ]);

    useEffect(() => {
      redrawLiveLayer();
    }, [redrawLiveLayer, view]);

    // Laser animation loop
    const startLaserLoop = useCallback(() => {
      if (laserRafRef.current !== null) return;
      const tick = () => {
        redrawLiveLayer();
        const now = performance.now();
        laserTrailsRef.current = laserTrailsRef.current.filter((trail) =>
          trail.points.some((p) => now - p.timestamp < 2050)
        );
        if (laserTrailsRef.current.length > 0 || activeLaserRef.current) {
          laserRafRef.current = requestAnimationFrame(tick);
        } else {
          laserRafRef.current = null;
          redrawLiveLayer();
        }
      };
      laserRafRef.current = requestAnimationFrame(tick);
    }, [redrawLiveLayer]);

    useEffect(() => {
      return () => {
        if (laserRafRef.current !== null) {
          cancelAnimationFrame(laserRafRef.current);
        }
      };
    }, []);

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

      // Priority 1: currently selected image if midpoint or either finger touches it
      if (selectedId) {
        const sel = workingElementsRef.current.find(
          (el): el is ImageItem => el.kind === 'image' && el.id === selectedId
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

      // Priority 2: any image directly pinched with both fingers (or midpoint in select mode)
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

      // Cancel any stray 1-finger touch stroke that started right before 2nd finger landed
      if (activePointerTypeRef.current === 'touch' || itemDragRef.current) {
        cancelActiveTouchAction();
      }
      suppressTouchUntilAllUpRef.current = true;

      const targetImage = findPinchedImage(p1, p2);
      if (targetImage) {
        boardPinchRef.current = null;
        onSelectId(targetImage.id);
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

      // S-Pen side-button / barrel eraser detection (pointerType 'pen' or 'eraser')
      const isStylus = isStylusPointerType(e.pointerType);
      const isBarrelEraser = isSPenEraserEvent(e, true);
      let restoredTool: ToolType | null = null;

      if (isBarrelEraser) {
        e.preventDefault();
        activateSPenEraser();
      } else if (isStylus && sPenBarrelActiveRef.current) {
        // S-Pen touched down without side button: ensure previous tool is restored immediately
        restoredTool = restoreToolAfterSPenEraser();
      }

      // Only primary button or S-Pen barrel eraser (button 5 / 2 or buttons 32 / 2 or eraser tip)
      if (e.button !== 0 && !isBarrelEraser) return;

      // Palm rejection for S-Pen: ignore 1-finger touch drawing if palmRejection is active
      const activeToolForDown: ToolType = isBarrelEraser
        ? 'eraser'
        : restoredTool ?? settings.tool;

      if (settings.palmRejection && e.pointerType === 'touch' && activeToolForDown !== 'select') {
        return;
      }

      if (textDraft) {
        commitTextDraft();
        return;
      }

      const pos = screenToWorld(screenPos.x, screenPos.y);

      if (activeToolForDown === 'select') {
        // Check if clicking an image or text element (top-most first)
        for (let i = elements.length - 1; i >= 0; i--) {
          const el = elements[i];
          if (el.kind === 'image') {
            if (
              pos.x >= el.x &&
              pos.x <= el.x + el.width &&
              pos.y >= el.y &&
              pos.y <= el.y + el.height
            ) {
              onSelectId(el.id);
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
              onSelectId(el.id);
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
        onSelectId(null);
        return;
      }

      onSelectId(null);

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
        startLaserLoop();
        return;
      }

      if (effectiveTool === 'eraser') {
        if (settings.eraserMode === 'stroke') {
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
          // Area eraser stroke on ink layer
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
      const barrelHeld = isSPenEraserEvent(e, false);

      if (activePointerIdRef.current !== e.pointerId) {
        // S-Pen hover side-button detection (switch immediately on press & restore on release)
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

      // If S-Pen side button is pressed mid-stroke, commit current stroke and switch smoothly to Eraser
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
        activateSPenEraser();
        if (settings.eraserMode === 'stroke') {
          isStrokeErasingRef.current = true;
          erasedAnyInDragRef.current = false;
          elementsSnapshotRef.current = workingElementsRef.current;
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

      // If S-Pen side button is released mid-drag while erasing, commit erase & restore saved tool immediately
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

    const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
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
        // Restore saved tool immediately when the S-Pen erase stroke ends (pointerup / pointercancel)
        restoreToolAfterSPenEraser();
      };

      if (activePointerIdRef.current !== e.pointerId) {
        maybeRestoreSPenTool();
        return;
      }
      activePointerIdRef.current = null;
      activePointerTypeRef.current = '';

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

    // Start resize on any of the 4 corners of the selected image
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

    const selectedElement = elements.find((el) => el.id === selectedId);
    const dark = isDarkBackground(background);
    const zoomPct = Math.round(view.scale * 100);
    const isTransformed =
      Math.abs(view.scale - 1) > 0.005 || Math.abs(view.x) > 1 || Math.abs(view.y) > 1;

    const cursorClass = isPanning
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
        {/* Layer 1: Background & Full-Resolution Placed Images */}
        <canvas
          ref={bgCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Layer 2: Committed Vector Ink, Shapes & Text */}
        <canvas
          ref={inkCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Layer 3: Active Stroke, Shape Preview, Fading Laser Trails, Eraser Cursor */}
        <canvas
          ref={liveCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Selected Image Manipulation Overlay (4-corner resize + 2-finger pinch) */}
        {selectedElement && selectedElement.kind === 'image' && (
          <div
            style={{
              left: selectedElement.x * view.scale + view.x,
              top: selectedElement.y * view.scale + view.y,
              width: selectedElement.width * view.scale,
              height: selectedElement.height * view.scale,
            }}
            className="pointer-events-none absolute z-10 rounded-sm ring-2 ring-sky-500"
          >
            {/* Top floating action bar for selected image */}
            <div className="pointer-events-auto absolute -top-10 left-0 flex items-center gap-1 rounded-lg bg-slate-900/90 px-2 py-1 text-xs font-medium text-white shadow-lg backdrop-blur whitespace-nowrap">
              <Move className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span className="max-w-[120px] truncate">
                {selectedElement.label || 'Image'}
              </span>
              <button
                type="button"
                disabled={rotatingImageId === selectedElement.id}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleRotateImage(selectedElement);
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
                  onDeleteElement(selectedElement.id);
                  onSelectId(null);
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
              onPointerDown={(e) => startImageResize(e, selectedElement, 'nw')}
              title="Drag to resize"
              aria-label="Resize image top-left"
              className="pointer-events-auto absolute -left-3 -top-3 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-1.5 w-1.5 rounded-xs bg-white" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => startImageResize(e, selectedElement, 'ne')}
              title="Drag to resize"
              aria-label="Resize image top-right"
              className="pointer-events-auto absolute -right-3 -top-3 flex h-6 w-6 cursor-nesw-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-1.5 w-1.5 rounded-xs bg-white" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => startImageResize(e, selectedElement, 'sw')}
              title="Drag to resize"
              aria-label="Resize image bottom-left"
              className="pointer-events-auto absolute -bottom-3 -left-3 flex h-6 w-6 cursor-nesw-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-1.5 w-1.5 rounded-xs bg-white" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => startImageResize(e, selectedElement, 'se')}
              title="Drag to resize"
              aria-label="Resize image bottom-right"
              className="pointer-events-auto absolute -bottom-3 -right-3 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-1.5 w-1.5 rounded-xs bg-white" />
            </button>
          </div>
        )}

        {selectedElement && selectedElement.kind === 'text' && (
          <div
            style={{
              left: (selectedElement.x - 6) * view.scale + view.x,
              top: (selectedElement.y - 6) * view.scale + view.y,
            }}
            className="pointer-events-none absolute z-10"
          >
            <div className="pointer-events-auto absolute -top-9 left-0 flex items-center gap-1 rounded-lg bg-slate-900/90 px-2 py-1 text-xs font-medium text-white shadow-lg">
              <Move className="h-3.5 w-3.5 text-sky-400" />
              <span>Drag text</span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteElement(selectedElement.id);
                  onSelectId(null);
                }}
                className="ml-1 rounded p-1 text-rose-400 hover:bg-white/10"
                title="Delete text"
                aria-label="Delete text"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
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

        {/* Subtle Non-Intrusive S-Pen Barrel Eraser Indicator */}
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
