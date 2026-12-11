import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Move, Trash2 } from 'lucide-react';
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
} from '../utils/canvasRender';
import { MathsRuler } from './MathsRuler';

export interface WhiteboardCanvasHandle {
  getCompositeCanvases: () => {
    bg: HTMLCanvasElement | null;
    ink: HTMLCanvasElement | null;
    live: HTMLCanvasElement | null;
    width: number;
    height: number;
  };
  getSize: () => { width: number; height: number };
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
}

interface TextDraft {
  x: number;
  y: number;
  value: string;
}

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

    // Cache loaded HTMLImageElements by src for zero-flicker rendering
    const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const [imageVersion, setImageVersion] = useState(0);

    // Live interactive drawing refs (no React re-renders during active strokes!)
    const activePointerIdRef = useRef<number | null>(null);
    const activeStrokeRef = useRef<StrokeItem | null>(null);
    const activeShapeRef = useRef<ShapeItem | null>(null);
    const isStrokeErasingRef = useRef<boolean>(false);
    const erasedAnyInDragRef = useRef<boolean>(false);
    const elementsSnapshotRef = useRef<CanvasElement[]>(elements);
    const workingElementsRef = useRef<CanvasElement[]>(elements);
    const cursorPosRef = useRef<{ x: number; y: number } | null>(null);

    // Fading laser trails
    const laserTrailsRef = useRef<LaserStroke[]>([]);
    const activeLaserRef = useRef<LaserStroke | null>(null);
    const laserRafRef = useRef<number | null>(null);

    // Drag/Resize state for placed images/text in Select mode
    const itemDragRef = useRef<{
      id: string;
      mode: 'move' | 'resize';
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
      }),
      [size]
    );

    // Observe container resize accurately (handles split-screen divider drags & mobile rotation!)
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const updateSize = () => {
        const rect = el.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width));
        const h = Math.max(1, Math.round(rect.height));
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      };
      updateSize();
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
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

    // 1. Render Background + Images Layer
    useEffect(() => {
      const ctx = syncCanvasBacking(bgCanvasRef.current);
      if (!ctx) return;

      drawBoardBackground(ctx, size.width, size.height, background, settings.showGridOverlay);

      for (const el of elements) {
        if (el.kind === 'image') {
          const img = imageCacheRef.current.get(el.src);
          if (img) {
            ctx.drawImage(img, el.x, el.y, el.width, el.height);
          }
        }
      }
    }, [background, elements, imageVersion, settings.showGridOverlay, size, syncCanvasBacking]);

    // 2. Render Committed Ink, Shapes & Text Layer
    const redrawInkLayer = useCallback(
      (list: CanvasElement[]) => {
        const ctx = syncCanvasBacking(inkCanvasRef.current);
        if (!ctx) return;
        ctx.clearRect(0, 0, size.width, size.height);

        for (const el of list) {
          if (el.kind === 'stroke') {
            drawSmoothStroke(ctx, el);
          } else if (el.kind === 'shape') {
            drawShape(ctx, el);
          } else if (el.kind === 'text') {
            drawTextItem(ctx, el);
          }
        }
      },
      [size, syncCanvasBacking]
    );

    useEffect(() => {
      redrawInkLayer(elements);
    }, [elements, redrawInkLayer]);

    // 3. Render Live Layer (active stroke, shape preview, laser trails, eraser cursor)
    const redrawLiveLayer = useCallback(() => {
      const ctx = syncCanvasBacking(liveCanvasRef.current);
      if (!ctx) return;
      ctx.clearRect(0, 0, size.width, size.height);

      if (activeStrokeRef.current) {
        if (activeStrokeRef.current.tool === 'area-eraser') {
          // For area-eraser, apply directly onto inkCanvas preview while also showing cursor ring
          const inkCtx = syncCanvasBacking(inkCanvasRef.current);
          if (inkCtx) {
            drawSmoothStroke(inkCtx, activeStrokeRef.current);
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
        (settings.tool === 'eraser' || isStrokeErasingRef.current) &&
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
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.restore();
      }
    }, [background, settings.eraserMode, settings.eraserSize, settings.tool, size, syncCanvasBacking]);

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

    const getLocalCoords = (clientX: number, clientY: number) => {
      const rect = containerRef.current!.getBoundingClientRect();
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
      };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      // Only primary button or S-Pen barrel eraser (button 5 / buttons 32)
      const isBarrelEraser = e.pointerType === 'pen' && (e.buttons === 32 || e.button === 5);
      if (e.button !== 0 && !isBarrelEraser) return;

      // Palm rejection for S-Pen: ignore touch input if palmRejection is active
      if (settings.palmRejection && e.pointerType === 'touch' && settings.tool !== 'select') {
        return;
      }

      if (textDraft) {
        commitTextDraft();
        return;
      }

      const pos = getLocalCoords(e.clientX, e.clientY);

      if (settings.tool === 'select' && !isBarrelEraser) {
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
            if (pos.x >= el.x - 6 && pos.x <= el.x + w + 6 && pos.y >= el.y - 6 && pos.y <= el.y + h + 6) {
              onSelectId(el.id);
              e.currentTarget.setPointerCapture(e.pointerId);
              itemDragRef.current = {
                id: el.id,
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

      if (settings.tool === 'text' && !isBarrelEraser) {
        setTextDraft({ x: pos.x, y: pos.y, value: '' });
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
      cursorPosRef.current = pos;

      const effectiveTool = isBarrelEraser ? 'eraser' : settings.tool;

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
            ? snapPointToRuler(pt, ruler)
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
      const pos = getLocalCoords(e.clientX, e.clientY);
      cursorPosRef.current = pos;

      // Handle image/text drag or resize
      if (itemDragRef.current) {
        const drag = itemDragRef.current;
        const dx = pos.x - drag.startX;
        const dy = pos.y - drag.startY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          drag.moved = true;
        }
        if (drag.mode === 'move') {
          onUpdateElement(
            drag.id,
            { x: drag.origX + dx, y: drag.origY + dy },
            false
          );
        } else {
          const nextW = Math.max(48, drag.origW + dx);
          const nextH = Math.max(36, nextW / drag.aspect);
          onUpdateElement(drag.id, { width: nextW, height: nextH }, false);
        }
        return;
      }

      if (activePointerIdRef.current !== e.pointerId) {
        if (settings.tool === 'eraser') {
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

        for (const ev of list) {
          const local = getLocalCoords(ev.clientX, ev.clientY);
          const pts = activeStrokeRef.current.points;
          const prev = pts[pts.length - 1];
          const distSq = (local.x - prev.x) ** 2 + (local.y - prev.y) ** 2;
          if (distSq < 1.5) continue;

          const rawPt: InkPoint = {
            x: local.x,
            y: local.y,
            pressure: e.pointerType === 'pen' ? ev.pressure : 0.5,
          };
          const finalPt =
            activeStrokeRef.current.tool === 'pen' || activeStrokeRef.current.tool === 'pencil'
              ? snapPointToRuler(rawPt, ruler)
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
      if (itemDragRef.current) {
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

      if (activePointerIdRef.current !== e.pointerId) return;
      activePointerIdRef.current = null;

      if (activeLaserRef.current) {
        activeLaserRef.current = null;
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
        redrawLiveLayer();
        return;
      }

      if (activeStrokeRef.current) {
        const committed = activeStrokeRef.current;
        activeStrokeRef.current = null;
        onAddElement(committed);
        redrawLiveLayer();
        return;
      }

      if (activeShapeRef.current) {
        const committed = activeShapeRef.current;
        activeShapeRef.current = null;
        const dist = Math.hypot(committed.x2 - committed.x1, committed.y2 - committed.y1);
        if (dist >= 3) {
          onAddElement(committed);
        }
        redrawLiveLayer();
      }
    };

    const handlePointerLeave = () => {
      if (activePointerIdRef.current === null) {
        cursorPosRef.current = null;
        redrawLiveLayer();
      }
    };

    // Start resize on selected image corner
    const startImageResize = (e: React.PointerEvent, img: ImageItem) => {
      e.stopPropagation();
      const pos = getLocalCoords(e.clientX, e.clientY);
      containerRef.current?.setPointerCapture(e.pointerId);
      elementsSnapshotRef.current = elements;
      itemDragRef.current = {
        id: img.id,
        mode: 'resize',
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

    const selectedElement = elements.find((el) => el.id === selectedId);
    const dark = isDarkBackground(background);

    const cursorClass =
      settings.tool === 'select'
        ? 'cursor-default'
        : settings.tool === 'text'
        ? 'cursor-text'
        : settings.tool === 'eraser'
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
        style={{ touchAction: 'none' }}
        className={`relative h-full w-full overflow-hidden select-none ${cursorClass}`}
      >
        {/* Layer 1: Background & Placed Images */}
        <canvas
          ref={bgCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Layer 2: Committed Ink, Shapes & Text */}
        <canvas
          ref={inkCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Layer 3: Active Stroke, Shape Preview, Fading Laser Trails, Eraser Cursor */}
        <canvas
          ref={liveCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Selected Image / Text Manipulation Overlay */}
        {selectedElement && selectedElement.kind === 'image' && (
          <div
            style={{
              left: selectedElement.x,
              top: selectedElement.y,
              width: selectedElement.width,
              height: selectedElement.height,
            }}
            className="pointer-events-none absolute z-10 rounded-sm ring-2 ring-sky-500"
          >
            {/* Top floating action bar for selected image */}
            <div className="pointer-events-auto absolute -top-10 left-0 flex items-center gap-1 rounded-lg bg-slate-900/90 px-2 py-1 text-xs font-medium text-white shadow-lg backdrop-blur">
              <Move className="h-3.5 w-3.5 text-sky-400" />
              <span className="max-w-[140px] truncate">
                {selectedElement.label || 'Image'}
              </span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteElement(selectedElement.id);
                  onSelectId(null);
                }}
                className="ml-1 rounded p-1 text-rose-400 hover:bg-white/10 hover:text-rose-300"
                title="Delete image"
                aria-label="Delete image"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Bottom-right aspect-preserving resize handle */}
            <button
              type="button"
              onPointerDown={(e) => startImageResize(e, selectedElement)}
              title="Drag to resize"
              aria-label="Resize image"
              className="pointer-events-auto absolute -bottom-3 -right-3 flex h-7 w-7 cursor-nwse-resize items-center justify-center rounded-full border-2 border-white bg-sky-600 shadow-md hover:bg-sky-500"
            >
              <span className="h-2 w-2 rounded-xs bg-white" />
            </button>
          </div>
        )}

        {selectedElement && selectedElement.kind === 'text' && (
          <div
            style={{
              left: selectedElement.x - 6,
              top: selectedElement.y - 6,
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

        {/* Inline Text Input Box */}
        {textDraft && (
          <div
            style={{ left: textDraft.x, top: textDraft.y }}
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
                fontSize: `${settings.textSize}px`,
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
