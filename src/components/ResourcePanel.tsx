import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  FileSpreadsheet,
  FileText,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Layers,
  PenTool,
  Presentation,
  Scissors,
  SendToBack,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ImportedResource, StrokeItem } from '../types/board';
import { drawSmoothStroke } from '../utils/canvasRender';
import { pdfjsLib } from '../utils/fileParsers';

type ViewerMode = 'scroll' | 'pen' | 'highlighter' | 'eraser' | 'snip';

interface ResourcePanelProps {
  resource: ImportedResource | null;
  onImportFiles: (files: FileList | File[]) => void;
  onSnipToBoard: (dataUrl: string, width: number, height: number, label: string) => void;
  onToast: (message: string) => void;
  isLoading: boolean;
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
  onSnipToBoard,
  onToast,
  isLoading,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const slideImagesInputRef = useRef<HTMLInputElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const contentStageRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const imgElementRef = useRef<HTMLImageElement>(null);
  const annotationCanvasRef = useRef<HTMLCanvasElement>(null);

  const [mode, setMode] = useState<ViewerMode>('scroll');
  const [zoom, setZoom] = useState<number>(1);
  const [pageNum, setPageNum] = useState<number>(1);
  const [sheetIdx, setSheetIdx] = useState<number>(0);
  const [penColor, setPenColor] = useState<string>('#DC2626');
  const [pdfRendering, setPdfRendering] = useState<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 600, h: 800 });

  // Annotations keyed by page/sheet key (e.g. "pdf-1", "sheet-0", "slide-2")
  const [annotationsByKey, setAnnotationsByKey] = useState<Record<string, StrokeItem[]>>({});
  const activeStrokeRef = useRef<StrokeItem | null>(null);
  const drawingPointerIdRef = useRef<number | null>(null);

  // Snip marquee state (in scrollArea client coordinates relative to scrollArea)
  const [snipRect, setSnipRect] = useState<SnipRect | null>(null);
  const snipStartRef = useRef<{ x: number; y: number } | null>(null);

  // Reset pagination & zoom when resource changes
  useEffect(() => {
    setPageNum(1);
    setSheetIdx(0);
    setZoom(1);
    setAnnotationsByKey({});
    setMode('scroll');
  }, [resource]);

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

  // Render PDF page whenever resource, pageNum, or zoom changes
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
        const containerW = Math.max(320, (scrollAreaRef.current?.clientWidth || 600) - 32);
        const fitScale = (containerW / baseViewport.width) * zoom;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: fitScale * dpr });

        const canvas = pdfCanvasRef.current;
        if (canvas && !cancelled) {
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const cssW = Math.round(viewport.width / dpr);
          const cssH = Math.round(viewport.height / dpr);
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
  }, [resource, pageNum, zoom]);

  // Track contentStageRef size for non-PDF documents so annotation canvas always matches document bounds
  useEffect(() => {
    const el = contentStageRef.current;
    if (!el) return;
    const sync = () => {
      const w = Math.max(1, Math.round(el.scrollWidth));
      const h = Math.max(1, Math.round(el.scrollHeight));
      setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [resource, pageNum, sheetIdx, zoom]);

  // Redraw annotation overlay canvas
  const redrawAnnotations = useCallback(
    (extraStroke?: StrokeItem | null) => {
      const canvas = annotationCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(stageSize.w * dpr);
      const targetH = Math.round(stageSize.h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, stageSize.w, stageSize.h);

      // Scale normalized (zoom=1) annotations to current stage dimensions?
      // Store annotations in stage normalized coordinates (0..1) so they stay aligned across zooms!
      const drawNormalized = (stroke: StrokeItem) => {
        const denorm: StrokeItem = {
          ...stroke,
          size: stroke.size * zoom,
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
    [currentAnnotations, stageSize.h, stageSize.w, zoom]
  );

  useEffect(() => {
    redrawAnnotations(null);
  }, [redrawAnnotations]);

  // Handle annotation pointer drawing over the resource
  const handleAnnotateDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'pen' && mode !== 'highlighter' && mode !== 'eraser') return;
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingPointerIdRef.current = e.pointerId;

    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);

    const stroke: StrokeItem = {
      id: `res-str-${Date.now()}`,
      kind: 'stroke',
      tool:
        mode === 'eraser'
          ? 'area-eraser'
          : mode === 'highlighter'
          ? 'highlighter'
          : 'pen',
      color: mode === 'highlighter' ? '#FDE047' : penColor,
      size: mode === 'eraser' ? 22 : mode === 'highlighter' ? 22 : 3.5,
      points: [{ x: nx, y: ny, pressure: e.pointerType === 'pen' ? e.pressure : 0.5 }],
    };
    activeStrokeRef.current = stroke;
    redrawAnnotations(stroke);
  };

  const handleAnnotateMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawingPointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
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
    if (drawingPointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    drawingPointerIdRef.current = null;
    const committed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setAnnotationsByKey((prev) => ({
      ...prev,
      [currentPageKey]: [...(prev[currentPageKey] || []), committed],
    }));
  };

  // Capture a cropped snip region cleanly from PDF, Image, or DOM (Word/Excel/PPT)
  const executeSnip = async (rectInScrollViewport: SnipRect) => {
    if (!resource || !scrollAreaRef.current || !contentStageRef.current) return;
    if (rectInScrollViewport.w < 16 || rectInScrollViewport.h < 16) return;

    const scrollRect = scrollAreaRef.current.getBoundingClientRect();
    const stageRect = contentStageRef.current.getBoundingClientRect();

    // Selection in client coordinates
    const selLeft = scrollRect.left + rectInScrollViewport.x;
    const selTop = scrollRect.top + rectInScrollViewport.y;
    const selW = rectInScrollViewport.w;
    const selH = rectInScrollViewport.h;

    const dpr = 2;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.round(selW * dpr);
    outCanvas.height = Math.round(selH * dpr);
    const outCtx = outCanvas.getContext('2d')!;
    outCtx.scale(dpr, dpr);
    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillRect(0, 0, selW, selH);

    // Case 1: PDF Canvas direct high-res crop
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
    }
    // Case 2: Image / Image-Deck direct high-res crop
    else if (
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
    }
    // Case 3: Word / Excel / PowerPoint DOM -> crisp SVG foreignObject rasterizer with structured fallback
    else {
      const offsetX = selLeft - stageRect.left;
      const offsetY = selTop - stageRect.top;
      let rasterized = false;

      try {
        const clone = contentStageRef.current.cloneNode(true) as HTMLElement;
        // Strip annotation canvas from clone so we composite it cleanly afterwards
        clone.querySelectorAll('canvas').forEach((c) => c.remove());

        const wrapperHtml = new XMLSerializer().serializeToString(clone);
        const svgMarkup = `
          <svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(selW)}" height="${Math.round(selH)}">
            <foreignObject x="${Math.round(-offsetX)}" y="${Math.round(-offsetY)}" width="${Math.round(stageRect.width)}" height="${Math.round(stageRect.height)}">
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
        // Fallback: extract text content from elements overlapping the selection box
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
    const rect = scrollAreaRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    snipStartRef.current = { x, y };
    setSnipRect({ x, y, w: 0, h: 0 });
  };

  const handleSnipMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!snipStartRef.current || !scrollAreaRef.current) return;
    const rect = scrollAreaRef.current.getBoundingClientRect();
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

  // Send whole current image or PDF page directly to whiteboard
  const handleSendWholeToBoard = () => {
    if (!resource) return;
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
    }
  };

  const totalPages =
    resource?.type === 'pdf'
      ? resource.numPages
      : resource?.type === 'pptx'
      ? resource.slides.length
      : resource?.type === 'image-deck'
      ? resource.slides.length
      : 1;

  const isAnnotating = mode === 'pen' || mode === 'highlighter' || mode === 'eraser';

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
        accept=".pdf,.docx,.xlsx,.xls,.csv,.pptx,image/*"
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
        accept=".pdf,image/*"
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
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            title="Import PDF, Image, Word, Excel, or PowerPoint"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Open File</span>
          </button>

          {resource && (
            <span
              className="hidden truncate text-xs font-medium text-slate-600 sm:inline max-w-[140px]"
              title={resource.name}
            >
              {resource.name}
            </span>
          )}
        </div>

        {/* Viewer Tools (only when a document is loaded) */}
        {resource && (
          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
            {/* Scroll vs Annotate vs Snip */}
            <div className="flex items-center rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setMode('scroll')}
                title="Scroll & Navigate Document"
                aria-label="Scroll document"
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
                title="Draw directly on document"
                aria-label="Draw on document"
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
                title="Highlight directly on document"
                aria-label="Highlight on document"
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
                title="Erase document annotations"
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

            {/* Quick Pen Color dots when pen active */}
            {mode === 'pen' && (
              <div className="hidden items-center gap-1 px-1 md:flex">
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

            <div className="mx-0.5 h-5 w-px bg-slate-200" />

            {/* Snip to Board Tool */}
            <button
              type="button"
              onClick={() => setMode(mode === 'snip' ? 'scroll' : 'snip')}
              title="Snip any question or area directly onto the whiteboard"
              className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'snip'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'bg-sky-50 text-sky-700 hover:bg-sky-100'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" />
              <span>Snip</span>
            </button>

            {(resource.type === 'image' ||
              resource.type === 'pdf' ||
              resource.type === 'image-deck') && (
              <button
                type="button"
                onClick={handleSendWholeToBoard}
                title="Place full page/image onto whiteboard"
                aria-label="Place on board"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200 hover:text-slate-900"
              >
                <SendToBack className="h-4 w-4" />
              </button>
            )}

            <div className="mx-0.5 h-5 w-px bg-slate-200" />

            {/* Zoom */}
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
              title="Zoom out"
              aria-label="Zoom out"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="font-mono-tabular w-10 text-center text-[11px] font-semibold text-slate-600">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
              title="Zoom in"
              aria-label="Zoom in"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
            >
              <ZoomIn className="h-4 w-4" />
            </button>

            {/* Page Navigation (PDF / PPTX / Image Deck) */}
            {totalPages > 1 && (
              <>
                <div className="mx-0.5 h-5 w-px bg-slate-200" />
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={pageNum <= 1}
                    onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                    title="Previous page"
                    aria-label="Previous page"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-200 disabled:opacity-35"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-mono-tabular px-1 text-xs font-semibold text-slate-700 whitespace-nowrap">
                    {pageNum}/{totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={pageNum >= totalPages}
                    onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))}
                    title="Next page"
                    aria-label="Next page"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-200 disabled:opacity-35"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Main Scrollable Resource Viewport */}
      <div className="relative flex-1 overflow-hidden">
        <div
          ref={scrollAreaRef}
          className={`h-full w-full overflow-auto p-4 ${
            isAnnotating || mode === 'snip' ? 'touch-none' : 'touch-pan-x touch-pan-y'
          }`}
        >
          {isLoading ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-500">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600" />
              <p className="text-sm font-medium">Loading document...</p>
            </div>
          ) : !resource ? (
            /* Clean Empty Dropzone */
            <div className="flex h-full items-center justify-center p-4">
              <div className="w-full max-w-md rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                  <Upload className="h-6 w-6" />
                </div>
                <h2 className="text-base font-bold text-slate-900">
                  Import Study Material or Test Paper
                </h2>
                <p className="mt-1.5 text-sm text-slate-500">
                  View, annotate directly on top, or snip individual questions onto the blank whiteboard.
                </p>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                >
                  <Upload className="h-4 w-4" />
                  <span>Choose File from Device</span>
                </button>

                <div className="mt-6 grid grid-cols-2 gap-2 text-left text-xs text-slate-600 sm:grid-cols-3">
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <FileText className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                    <span>PDF Papers</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <ImageIcon className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                    <span>JPG / PNG</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <FileText className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                    <span>Word .docx</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>Excel .xlsx</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <Presentation className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>PPT .pptx</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-2">
                    <Layers className="h-3.5 w-3.5 text-violet-600 shrink-0" />
                    <span>Multi-Slides</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Loaded Resource Stage + Direct Annotation Overlay */
            <div className="flex min-h-full items-start justify-center">
              <div
                ref={contentStageRef}
                className="relative inline-block rounded-lg bg-white shadow-sm ring-1 ring-slate-200"
              >
                {/* 1. PDF Renderer */}
                {resource.type === 'pdf' && (
                  <div className="relative">
                    <canvas ref={pdfCanvasRef} className="block rounded-lg" />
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
                      width: `${Math.round(Math.min(resource.naturalWidth, 720) * zoom)}px`,
                    }}
                    className="block h-auto max-w-none select-none rounded-lg"
                  />
                )}

                {/* 3. Multi-Image Slide Deck */}
                {resource.type === 'image-deck' && resource.slides[pageNum - 1] && (
                  <img
                    ref={imgElementRef}
                    src={resource.slides[pageNum - 1].src}
                    alt={resource.slides[pageNum - 1].name}
                    draggable={false}
                    style={{ width: `${Math.round(640 * zoom)}px` }}
                    className="block h-auto max-w-none select-none rounded-lg"
                  />
                )}

                {/* 4. Word (.docx) Sanitized Document Renderer */}
                {resource.type === 'docx' && (
                  <div
                    style={{
                      width: `${Math.round(640 * zoom)}px`,
                      fontSize: `${Math.round(15 * zoom)}px`,
                    }}
                    className="doc-prose p-7"
                    dangerouslySetInnerHTML={{ __html: resource.sanitizedHtml }}
                  />
                )}

                {/* 5. Excel (.xlsx / .csv) Structured Table Renderer */}
                {resource.type === 'xlsx' && resource.sheets[sheetIdx] && (
                  <div
                    style={{
                      fontSize: `${Math.round(13 * zoom)}px`,
                    }}
                    className="min-w-[520px] p-4"
                  >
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

                {/* 6. PowerPoint (.pptx) Slide Renderer */}
                {resource.type === 'pptx' && resource.slides[pageNum - 1] && (
                  <div
                    style={{ width: `${Math.round(640 * zoom)}px` }}
                    className="flex min-h-[380px] flex-col justify-between p-7"
                  >
                    <div>
                      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 text-xs text-slate-500">
                        <span>Slide {pageNum} of {resource.slides.length}</span>
                        <button
                          type="button"
                          onClick={() => slideImagesInputRef.current?.click()}
                          className="font-medium text-sky-600 hover:underline"
                        >
                          Import as PDF / Slide Images
                        </button>
                      </div>
                      <h2
                        style={{ fontSize: `${Math.round(22 * zoom)}px` }}
                        className="font-bold leading-snug text-slate-900"
                      >
                        {resource.slides[pageNum - 1].title}
                      </h2>

                      {resource.slides[pageNum - 1].bullets.length > 0 && (
                        <ul
                          style={{ fontSize: `${Math.round(15 * zoom)}px` }}
                          className="mt-4 list-disc space-y-2 pl-5 text-slate-700"
                        >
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

                {/* Direct Annotation Layer on top of Document */}
                <canvas
                  ref={annotationCanvasRef}
                  onPointerDown={handleAnnotateDown}
                  onPointerMove={handleAnnotateMove}
                  onPointerUp={handleAnnotateUp}
                  onPointerCancel={handleAnnotateUp}
                  style={{
                    width: stageSize.w,
                    height: stageSize.h,
                    touchAction: isAnnotating ? 'none' : 'auto',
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
        </div>

        {/* Snip-to-Board Full Overlay Marquee */}
        {mode === 'snip' && resource && (
          <div
            onPointerDown={handleSnipDown}
            onPointerMove={handleSnipMove}
            onPointerUp={handleSnipUp}
            onPointerCancel={handleSnipUp}
            style={{ touchAction: 'none' }}
            className="absolute inset-0 z-20 cursor-crosshair bg-slate-950/20"
          >
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-lg bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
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
    </div>
  );
};
