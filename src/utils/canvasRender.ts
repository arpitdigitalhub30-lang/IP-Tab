import type {
  BoardBackground,
  CanvasElement,
  CutoutItem,
  ImageItem,
  InkPoint,
  LaserStroke,
  PolygonMaskItem,
  RulerState,
  ShapeItem,
  StrokeItem,
  TextItem,
} from '../types/board';

export function isDarkBackground(bg: BoardBackground): boolean {
  return bg === 'blackboard' || bg === 'chalkboard';
}

export interface CanvasViewport {
  scale: number;
  x: number;
  y: number;
}

export function drawBoardBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  background: BoardBackground,
  showGridOverlay = false,
  viewport?: CanvasViewport
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  // Fill base background color across full viewport in screen coordinates
  if (background === 'white') {
    ctx.fillStyle = '#FFFFFF';
  } else if (background === 'blackboard') {
    ctx.fillStyle = '#121518';
  } else if (background === 'chalkboard') {
    ctx.fillStyle = '#14452F';
  } else if (background === 'grid') {
    ctx.fillStyle = '#FFFFFF';
  } else if (background === 'ruled') {
    ctx.fillStyle = '#FFFFFF';
  }
  ctx.fillRect(0, 0, width, height);

  const scale = viewport?.scale ?? 1;
  const vx = viewport?.x ?? 0;
  const vy = viewport?.y ?? 0;

  if (viewport) {
    ctx.translate(vx, vy);
    ctx.scale(scale, scale);
  }

  const worldMinX = -vx / scale;
  const worldMinY = -vy / scale;
  const worldMaxX = (width - vx) / scale;
  const worldMaxY = (height - vy) / scale;
  const hairline = Math.max(0.5, 1 / scale);
  const majorLine = Math.max(0.75, 1.25 / scale);

  if (background === 'grid') {
    const minor = 24;
    const major = 120;
    const startX = Math.floor(worldMinX / minor) * minor;
    const startY = Math.floor(worldMinY / minor) * minor;

    ctx.beginPath();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = hairline;
    for (let x = startX; x <= worldMaxX; x += minor) {
      if (Math.round(x) % major === 0) continue;
      ctx.moveTo(x + 0.5, worldMinY);
      ctx.lineTo(x + 0.5, worldMaxY);
    }
    for (let y = startY; y <= worldMaxY; y += minor) {
      if (Math.round(y) % major === 0) continue;
      ctx.moveTo(worldMinX, y + 0.5);
      ctx.lineTo(worldMaxX, y + 0.5);
    }
    ctx.stroke();

    const startMajorX = Math.floor(worldMinX / major) * major;
    const startMajorY = Math.floor(worldMinY / major) * major;
    ctx.beginPath();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = majorLine;
    for (let x = startMajorX; x <= worldMaxX; x += major) {
      ctx.moveTo(x + 0.5, worldMinY);
      ctx.lineTo(x + 0.5, worldMaxY);
    }
    for (let y = startMajorY; y <= worldMaxY; y += major) {
      ctx.moveTo(worldMinX, y + 0.5);
      ctx.lineTo(worldMaxX, y + 0.5);
    }
    ctx.stroke();
  } else if (background === 'ruled') {
    const lineGap = 36;
    const startY = Math.max(72, Math.floor(worldMinY / lineGap) * lineGap);
    ctx.beginPath();
    ctx.strokeStyle = '#DBEAFE';
    ctx.lineWidth = hairline;
    for (let y = startY; y <= worldMaxY; y += lineGap) {
      ctx.moveTo(worldMinX, y + 0.5);
      ctx.lineTo(worldMaxX, y + 0.5);
    }
    ctx.stroke();

    // Margin line
    ctx.beginPath();
    ctx.strokeStyle = '#FCA5A5';
    ctx.lineWidth = majorLine;
    ctx.moveTo(64.5, worldMinY);
    ctx.lineTo(64.5, worldMaxY);
    ctx.stroke();
  }

  // Optional toggleable maths grid overlay on top of any board
  if (showGridOverlay && background !== 'grid') {
    const step = 32;
    const majorStep = 160;
    const dark = isDarkBackground(background);
    const startX = Math.floor(worldMinX / step) * step;
    const startY = Math.floor(worldMinY / step) * step;

    ctx.beginPath();
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
    ctx.lineWidth = hairline;
    for (let x = startX; x <= worldMaxX; x += step) {
      ctx.moveTo(x + 0.5, worldMinY);
      ctx.lineTo(x + 0.5, worldMaxY);
    }
    for (let y = startY; y <= worldMaxY; y += step) {
      ctx.moveTo(worldMinX, y + 0.5);
      ctx.lineTo(worldMaxX, y + 0.5);
    }
    ctx.stroke();

    const startMajorX = Math.floor(worldMinX / majorStep) * majorStep;
    const startMajorY = Math.floor(worldMinY / majorStep) * majorStep;
    ctx.beginPath();
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.15)';
    ctx.lineWidth = majorLine;
    for (let x = startMajorX; x <= worldMaxX; x += majorStep) {
      ctx.moveTo(x + 0.5, worldMinY);
      ctx.lineTo(x + 0.5, worldMaxY);
    }
    for (let y = startMajorY; y <= worldMaxY; y += majorStep) {
      ctx.moveTo(worldMinX, y + 0.5);
      ctx.lineTo(worldMaxX, y + 0.5);
    }
    ctx.stroke();
  }

  ctx.restore();
}

export function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeItem
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.tool === 'area-eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.globalAlpha = 1;
    ctx.lineWidth = stroke.size;
  } else if (stroke.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = stroke.size;
  } else if (stroke.tool === 'pencil') {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = stroke.size;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.globalAlpha = 1;
    ctx.lineWidth = stroke.size;
  }

  // Single tap dot
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, Math.max(0.75, stroke.size / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const tracePath = (offsetX = 0, offsetY = 0) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x + offsetX, pts[0].y + offsetY);
    if (pts.length === 2) {
      ctx.lineTo(pts[1].x + offsetX, pts[1].y + offsetY);
    } else {
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) / 2 + offsetX;
        const midY = (pts[i].y + pts[i + 1].y) / 2 + offsetY;
        ctx.quadraticCurveTo(pts[i].x + offsetX, pts[i].y + offsetY, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x + offsetX, last.y + offsetY);
    }
    ctx.stroke();
  };

  // Check if stylus provided meaningful varying pressure (e.g., Samsung S-Pen)
  const hasPressure =
    (stroke.tool === 'pen' || stroke.tool === 'pencil') &&
    pts.length > 3 &&
    pts.some((p) => p.pressure !== undefined && p.pressure > 0 && p.pressure !== 0.5);

  if (hasPressure) {
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const next = pts[i + 1] ?? curr;
      const mid1x = (prev.x + curr.x) / 2;
      const mid1y = (prev.y + curr.y) / 2;
      const mid2x = (curr.x + next.x) / 2;
      const mid2y = (curr.y + next.y) / 2;
      const p = curr.pressure ?? 0.5;
      const pressureScale =
        stroke.tool === 'pencil'
          ? 0.5 + Math.min(1, Math.max(0.05, p)) * 0.85
          : 0.65 + Math.min(1, Math.max(0.05, p)) * 0.7;

      ctx.beginPath();
      ctx.lineWidth = Math.max(0.9, stroke.size * pressureScale);
      if (stroke.tool === 'pencil') {
        ctx.globalAlpha = 0.45 + Math.min(1, Math.max(0.1, p)) * 0.42;
      }
      if (i === 1) {
        ctx.moveTo(prev.x, prev.y);
        ctx.quadraticCurveTo(curr.x, curr.y, mid2x, mid2y);
      } else {
        ctx.moveTo(mid1x, mid1y);
        ctx.quadraticCurveTo(curr.x, curr.y, mid2x, mid2y);
      }
      ctx.stroke();
    }
    if (stroke.tool === 'pencil') {
      ctx.globalAlpha = 0.34;
      ctx.lineWidth = Math.max(0.75, stroke.size * 0.55);
      ctx.setLineDash([Math.max(1.5, stroke.size * 0.8), Math.max(0.8, stroke.size * 0.32)]);
      tracePath(0.45, 0.35);
      ctx.setLineDash([]);
    }
  } else if (stroke.tool === 'pencil') {
    // Graphite/chalk texture: soft base + fine grainy core pass
    tracePath(0, 0);
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = Math.max(0.8, stroke.size * 0.58);
    ctx.setLineDash([Math.max(1.5, stroke.size * 0.85), Math.max(0.8, stroke.size * 0.3)]);
    tracePath(0.4, 0.35);
    ctx.setLineDash([]);
  } else {
    tracePath(0, 0);
  }

  ctx.restore();
}

export function drawShape(ctx: CanvasRenderingContext2D, shape: ShapeItem): void {
  const { x1, y1, x2, y2 } = shape;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.lineWidth = shape.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();

  if (shape.shape === 'line') {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (shape.shape === 'arrow') {
    const headLen = Math.max(12, shape.size * 3.8);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.7);
    const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.7);

    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - Math.PI / 6),
      y2 - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + Math.PI / 6),
      y2 - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  } else if (shape.shape === 'rect') {
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);
    ctx.strokeRect(rx, ry, rw, rh);
  } else if (shape.shape === 'circle') {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.abs(x2 - x1) / 2;
    const ry = Math.abs(y2 - y1) / 2;
    if (rx > 0.5 && ry > 0.5) {
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (shape.shape === 'triangle') {
    const topX = (x1 + x2) / 2;
    const topY = Math.min(y1, y2);
    const bottomY = Math.max(y1, y2);
    const leftX = Math.min(x1, x2);
    const rightX = Math.max(x1, x2);
    ctx.moveTo(topX, topY);
    ctx.lineTo(rightX, bottomY);
    ctx.lineTo(leftX, bottomY);
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawTextItem(ctx: CanvasRenderingContext2D, item: TextItem): void {
  if (!item.text.trim()) return;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = item.color;
  ctx.font = `600 ${item.fontSize}px "Plus Jakarta Sans", -apple-system, sans-serif`;
  ctx.textBaseline = 'top';
  const lines = item.text.split('\n');
  const lineHeight = item.fontSize * 1.35;
  lines.forEach((line, idx) => {
    ctx.fillText(line, item.x, item.y + idx * lineHeight);
  });
  ctx.restore();
}

export function drawPolygonMask(
  ctx: CanvasRenderingContext2D,
  mask: PolygonMaskItem
): void {
  const pts = mask.points;
  if (pts.length < 3) return;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawCutoutItem(
  ctx: CanvasRenderingContext2D,
  item: CutoutItem,
  imageCache?: Map<string, HTMLImageElement>
): void {
  const img = imageCache?.get(item.src);
  if (!img) return;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, item.x, item.y, item.width, item.height);
  ctx.restore();
}

export function drawInkElement(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  imageCache?: Map<string, HTMLImageElement>
): void {
  if (el.kind === 'stroke') {
    drawSmoothStroke(ctx, el);
  } else if (el.kind === 'shape') {
    drawShape(ctx, el);
  } else if (el.kind === 'text') {
    drawTextItem(ctx, el);
  } else if (el.kind === 'cutout') {
    drawCutoutItem(ctx, el, imageCache);
  } else if (el.kind === 'polygon-mask') {
    drawPolygonMask(ctx, el);
  }
}

export function drawLaserTrails(
  ctx: CanvasRenderingContext2D,
  trails: LaserStroke[],
  now: number,
  durationMs = 2000
): boolean {
  let hasActive = false;

  for (const trail of trails) {
    const pts = trail.points;
    if (pts.length === 0) continue;

    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const age = now - p1.timestamp;
      if (age >= durationMs) continue;

      hasActive = true;
      const life = Math.max(0, 1 - age / durationMs);

      // Outer glow
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = trail.color;
      ctx.globalAlpha = life * 0.35;
      ctx.lineWidth = 10 * life + 3;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      // Inner bright core
      ctx.strokeStyle = '#FFFFFF';
      ctx.globalAlpha = life * 0.9;
      ctx.lineWidth = 3.5 * life + 1;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      ctx.restore();
    }

    // Glowing tip dot if fresh
    const tip = pts[pts.length - 1];
    const tipAge = now - tip.timestamp;
    if (tipAge < 350) {
      hasActive = true;
      const tipAlpha = Math.max(0, 1 - tipAge / 350);
      ctx.save();
      ctx.globalAlpha = tipAlpha;
      ctx.fillStyle = trail.color;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  return hasActive;
}

function distToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  }
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

export function hitTestErasableElement(
  el: CanvasElement,
  x: number,
  y: number,
  radius: number
): boolean {
  if (el.kind === 'image') return false; // Protect images from accidental stroke erasing (delete via Select tool)

  if (el.kind === 'stroke') {
    if (el.tool === 'area-eraser') return false;
    const hitDist = radius + el.size / 2;
    const hitDistSq = hitDist * hitDist;
    const pts = el.points;
    if (pts.length === 1) {
      const dx = x - pts[0].x;
      const dy = y - pts[0].y;
      return dx * dx + dy * dy <= hitDistSq;
    }
    for (let i = 1; i < pts.length; i++) {
      if (distToSegmentSq(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= hitDistSq) {
        return true;
      }
    }
    return false;
  }

  if (el.kind === 'shape') {
    const hitDist = radius + el.size / 2 + 4;
    const hitDistSq = hitDist * hitDist;
    const { x1, y1, x2, y2 } = el;
    if (el.shape === 'line' || el.shape === 'arrow') {
      return distToSegmentSq(x, y, x1, y1, x2, y2) <= hitDistSq;
    }
    if (el.shape === 'rect') {
      const l = Math.min(x1, x2);
      const r = Math.max(x1, x2);
      const t = Math.min(y1, y2);
      const b = Math.max(y1, y2);
      return (
        distToSegmentSq(x, y, l, t, r, t) <= hitDistSq ||
        distToSegmentSq(x, y, r, t, r, b) <= hitDistSq ||
        distToSegmentSq(x, y, r, b, l, b) <= hitDistSq ||
        distToSegmentSq(x, y, l, b, l, t) <= hitDistSq
      );
    }
    if (el.shape === 'triangle') {
      const topX = (x1 + x2) / 2;
      const topY = Math.min(y1, y2);
      const bottomY = Math.max(y1, y2);
      const leftX = Math.min(x1, x2);
      const rightX = Math.max(x1, x2);
      return (
        distToSegmentSq(x, y, topX, topY, rightX, bottomY) <= hitDistSq ||
        distToSegmentSq(x, y, rightX, bottomY, leftX, bottomY) <= hitDistSq ||
        distToSegmentSq(x, y, leftX, bottomY, topX, topY) <= hitDistSq
      );
    }
    if (el.shape === 'circle') {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.max(1, Math.abs(x2 - x1) / 2);
      const ry = Math.max(1, Math.abs(y2 - y1) / 2);
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      const d = Math.sqrt(nx * nx + ny * ny);
      const tol = hitDist / Math.min(rx, ry);
      return Math.abs(d - 1) <= Math.max(0.15, tol);
    }
  }

  if (el.kind === 'text') {
    const lines = el.text.split('\n');
    const maxChars = Math.max(...lines.map((l) => l.length), 1);
    const estW = maxChars * el.fontSize * 0.62;
    const estH = lines.length * el.fontSize * 1.35;
    return (
      x >= el.x - 8 &&
      x <= el.x + estW + 8 &&
      y >= el.y - 8 &&
      y <= el.y + estH + 8
    );
  }

  if (el.kind === 'cutout') {
    return isPointNearPolygon(x, y, el.polygon, radius);
  }

  return false;
}

export function snapPointToRuler(point: InkPoint, ruler: RulerState): InkPoint {
  if (!ruler.visible) return point;

  const rad = (ruler.angle * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  // Perpendicular vector pointing "up" from ruler center
  const nx = -uy;
  const ny = ux;

  // Ruler thickness is 68px, so top edge is -34px along normal, bottom edge is +34px
  const halfLen = ruler.length / 2;
  const dx = point.x - ruler.x;
  const dy = point.y - ruler.y;

  const projAlong = dx * ux + dy * uy;
  const projPerp = dx * nx + dy * ny;

  if (projAlong < -halfLen - 16 || projAlong > halfLen + 16) {
    return point;
  }

  const snapBand = 18;
  const topEdge = -34;
  const bottomEdge = 34;

  if (Math.abs(projPerp - topEdge) <= snapBand) {
    const clampedAlong = Math.max(-halfLen, Math.min(halfLen, projAlong));
    return {
      ...point,
      x: ruler.x + clampedAlong * ux + (topEdge - 2) * nx,
      y: ruler.y + clampedAlong * uy + (topEdge - 2) * ny,
    };
  }

  if (Math.abs(projPerp - bottomEdge) <= snapBand) {
    const clampedAlong = Math.max(-halfLen, Math.min(halfLen, projAlong));
    return {
      ...point,
      x: ruler.x + clampedAlong * ux + (bottomEdge + 2) * nx,
      y: ruler.y + clampedAlong * uy + (bottomEdge + 2) * ny,
    };
  }

  return point;
}

export function loadImageAsync(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export async function renderPageToOffscreenCanvas(
  width: number,
  height: number,
  background: BoardBackground,
  elements: CanvasElement[],
  showGridOverlay = false,
  pixelRatio = 2
): Promise<HTMLCanvasElement> {
  const out = document.createElement('canvas');
  out.width = Math.round(width * pixelRatio);
  out.height = Math.round(height * pixelRatio);
  const ctx = out.getContext('2d')!;
  ctx.scale(pixelRatio, pixelRatio);

  // 1. Background
  drawBoardBackground(ctx, width, height, background, showGridOverlay);

  // 2. Images
  const images = elements.filter((e): e is ImageItem => e.kind === 'image');
  for (const imgItem of images) {
    try {
      const img = await loadImageAsync(imgItem.src);
      ctx.drawImage(img, imgItem.x, imgItem.y, imgItem.width, imgItem.height);
    } catch {
      // Skip unreadable image gracefully
    }
  }

  // 3. Ink/shapes/text/cutouts/polygon-masks on separate layer so area-eraser & polygon-mask do not erase background/images
  const cutoutImages = new Map<string, HTMLImageElement>();
  for (const el of elements) {
    if (el.kind === 'cutout' && !cutoutImages.has(el.src)) {
      try {
        const img = await loadImageAsync(el.src);
        cutoutImages.set(el.src, img);
      } catch {
        // Skip unreadable cutout gracefully
      }
    }
  }

  const inkCanvas = document.createElement('canvas');
  inkCanvas.width = out.width;
  inkCanvas.height = out.height;
  const inkCtx = inkCanvas.getContext('2d')!;
  inkCtx.scale(pixelRatio, pixelRatio);

  for (const el of elements) {
    drawInkElement(inkCtx, el, cutoutImages);
  }

  ctx.drawImage(inkCanvas, 0, 0, width, height);
  return out;
}

export interface WorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function pointInPolygon(
  px: number,
  py: number,
  polygon: Array<{ x: number; y: number }>
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getPolygonBounds(
  polygon: Array<{ x: number; y: number }>
): WorldRect | null {
  if (polygon.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function isPointNearPolygon(
  px: number,
  py: number,
  polygon: Array<{ x: number; y: number }>,
  tolerance = 0
): boolean {
  if (polygon.length < 3) return false;
  if (pointInPolygon(px, py, polygon)) return true;
  if (tolerance <= 0) return false;
  const tolSq = tolerance * tolerance;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    if (
      distToSegmentSq(px, py, polygon[j].x, polygon[j].y, polygon[i].x, polygon[i].y) <=
      tolSq
    ) {
      return true;
    }
  }
  return false;
}

export interface CapturedPolygonCutout {
  x: number;
  y: number;
  width: number;
  height: number;
  relativePolygon: Array<{ x: number; y: number }>;
  src: string;
}

/**
 * Exact 2D canvas polygon clipping strictly from the ink layer
 * (strokes, shapes, text, cutouts, polygon masks).
 * Never touches or lifts the background board or base ImageItems.
 */
export async function capturePolygonCutoutFromInkLayer(
  polygon: Array<{ x: number; y: number }>,
  elements: CanvasElement[],
  imageCache: Map<string, HTMLImageElement>
): Promise<CapturedPolygonCutout | null> {
  if (polygon.length < 3) return null;
  const bounds = getPolygonBounds(polygon);
  if (!bounds) return null;

  const x = bounds.minX;
  const y = bounds.minY;
  const width = Math.max(2, bounds.maxX - bounds.minX);
  const height = Math.max(2, bounds.maxY - bounds.minY);
  if (width < 2 || height < 2) return null;

  // Ensure any existing CutoutItem images are loaded before clipping
  for (const el of elements) {
    if (el.kind === 'cutout' && !imageCache.has(el.src)) {
      try {
        const img = await loadImageAsync(el.src);
        imageCache.set(el.src, img);
      } catch {
        // ignore broken cutout src
      }
    }
  }

  const rawDpr = Math.min(2.5, Math.max(2, window.devicePixelRatio || 2));
  const maxDim = Math.max(width, height);
  const pixelRatio = maxDim * rawDpr > 2048 ? 2048 / maxDim : rawDpr;
  const pxW = Math.max(2, Math.round(width * pixelRatio));
  const pxH = Math.max(2, Math.round(height * pixelRatio));

  const off = document.createElement('canvas');
  off.width = pxW;
  off.height = pxH;
  const ctx = off.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.scale(pxW / width, pxH / height);
  ctx.translate(-x, -y);

  // Exact freeform polygon clipping path
  ctx.beginPath();
  ctx.moveTo(polygon[0].x, polygon[0].y);
  for (let i = 1; i < polygon.length; i++) {
    ctx.lineTo(polygon[i].x, polygon[i].y);
  }
  ctx.closePath();
  ctx.clip();

  for (const el of elements) {
    drawInkElement(ctx, el, imageCache);
  }
  ctx.restore();

  // Check if any ink pixels actually exist inside the clipped polygon
  const imgData = ctx.getImageData(0, 0, pxW, pxH).data;
  let hasInk = false;
  for (let i = 3; i < imgData.length; i += 4) {
    if (imgData[i] > 6) {
      hasInk = true;
      break;
    }
  }
  if (!hasInk) return null;

  const src = off.toDataURL('image/png');
  const relativePolygon = polygon.map((p) => ({ x: p.x - x, y: p.y - y }));
  return { x, y, width, height, relativePolygon, src };
}

export function getElementBounds(el: CanvasElement): WorldRect | null {
  if (el.kind === 'stroke') {
    if (el.tool === 'area-eraser' || el.points.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(2, el.size / 2);
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    };
  }

  if (el.kind === 'shape') {
    const pad = Math.max(3, el.size / 2);
    return {
      minX: Math.min(el.x1, el.x2) - pad,
      minY: Math.min(el.y1, el.y2) - pad,
      maxX: Math.max(el.x1, el.x2) + pad,
      maxY: Math.max(el.y1, el.y2) + pad,
    };
  }

  if (el.kind === 'text') {
    const lines = el.text.split('\n');
    const maxChars = Math.max(...lines.map((l) => l.length), 1);
    const estW = Math.max(28, maxChars * el.fontSize * 0.62);
    const estH = Math.max(el.fontSize * 1.35, lines.length * el.fontSize * 1.35);
    return {
      minX: el.x,
      minY: el.y,
      maxX: el.x + estW,
      maxY: el.y + estH,
    };
  }

  if (el.kind === 'image' || el.kind === 'cutout') {
    return {
      minX: el.x,
      minY: el.y,
      maxX: el.x + el.width,
      maxY: el.y + el.height,
    };
  }

  return null;
}

export function getSelectionBounds(
  elements: CanvasElement[],
  selectedIds: string[]
): WorldRect | null {
  if (selectedIds.length === 0) return null;
  const idSet = new Set(selectedIds);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;

  for (const el of elements) {
    if (!idSet.has(el.id)) continue;
    const b = getElementBounds(el);
    if (!b) continue;
    found = true;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  if (!found) return null;
  return { minX, minY, maxX, maxY };
}

export function elementIntersectsLasso(
  el: CanvasElement,
  polygon: Array<{ x: number; y: number }>
): boolean {
  if (polygon.length < 3) return false;
  if (el.kind === 'polygon-mask') return false;
  if (el.kind === 'stroke' && el.tool === 'area-eraser') return false;

  const bounds = getElementBounds(el);
  if (!bounds) return false;

  // Quick bounding-box reject against lasso polygon bounds
  let pMinX = Infinity;
  let pMinY = Infinity;
  let pMaxX = -Infinity;
  let pMaxY = -Infinity;
  for (const pt of polygon) {
    if (pt.x < pMinX) pMinX = pt.x;
    if (pt.y < pMinY) pMinY = pt.y;
    if (pt.x > pMaxX) pMaxX = pt.x;
    if (pt.y > pMaxY) pMaxY = pt.y;
  }
  if (
    bounds.maxX < pMinX ||
    bounds.minX > pMaxX ||
    bounds.maxY < pMinY ||
    bounds.minY > pMaxY
  ) {
    return false;
  }

  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  if (pointInPolygon(cx, cy, polygon)) return true;

  if (el.kind === 'stroke') {
    const step = el.points.length > 60 ? 2 : 1;
    for (let i = 0; i < el.points.length; i += step) {
      if (pointInPolygon(el.points[i].x, el.points[i].y, polygon)) {
        return true;
      }
    }
    const last = el.points[el.points.length - 1];
    return pointInPolygon(last.x, last.y, polygon);
  }

  if (el.kind === 'shape') {
    const samplePoints: Array<{ x: number; y: number }> = [];
    if (el.shape === 'line' || el.shape === 'arrow') {
      const steps = 8;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        samplePoints.push({
          x: el.x1 + (el.x2 - el.x1) * t,
          y: el.y1 + (el.y2 - el.y1) * t,
        });
      }
    } else {
      const l = Math.min(el.x1, el.x2);
      const r = Math.max(el.x1, el.x2);
      const t = Math.min(el.y1, el.y2);
      const b = Math.max(el.y1, el.y2);
      const mx = (l + r) / 2;
      const my = (t + b) / 2;
      samplePoints.push(
        { x: l, y: t },
        { x: r, y: t },
        { x: r, y: b },
        { x: l, y: b },
        { x: mx, y: t },
        { x: mx, y: b },
        { x: l, y: my },
        { x: r, y: my }
      );
    }
    return samplePoints.some((pt) => pointInPolygon(pt.x, pt.y, polygon));
  }

  const mx = (bounds.minX + bounds.maxX) / 2;
  const my = (bounds.minY + bounds.maxY) / 2;
  const boxSamples = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
    { x: mx, y: bounds.minY },
    { x: mx, y: bounds.maxY },
    { x: bounds.minX, y: my },
    { x: bounds.maxX, y: my },
  ];
  if (boxSamples.some((pt) => pointInPolygon(pt.x, pt.y, polygon))) {
    return true;
  }
  return polygon.some(
    (pt) =>
      pt.x >= bounds.minX &&
      pt.x <= bounds.maxX &&
      pt.y >= bounds.minY &&
      pt.y <= bounds.maxY
  );
}

export function translateCanvasElement(
  el: CanvasElement,
  dx: number,
  dy: number
): CanvasElement {
  if (el.kind === 'stroke') {
    return {
      ...el,
      points: el.points.map((p) => ({
        ...p,
        x: p.x + dx,
        y: p.y + dy,
      })),
    };
  }
  if (el.kind === 'shape') {
    return {
      ...el,
      x1: el.x1 + dx,
      y1: el.y1 + dy,
      x2: el.x2 + dx,
      y2: el.y2 + dy,
    };
  }
  if (el.kind === 'cutout') {
    return {
      ...el,
      x: el.x + dx,
      y: el.y + dy,
      polygon: el.polygon.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    };
  }
  if (el.kind === 'polygon-mask') {
    return {
      ...el,
      points: el.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    };
  }
  if (el.kind === 'text') {
    return {
      ...el,
      x: el.x + dx,
      y: el.y + dy,
    };
  }
  return {
    ...el,
    x: el.x + dx,
    y: el.y + dy,
  };
}

export function cloneCanvasElementsWithOffset(
  items: CanvasElement[],
  offsetX = 28,
  offsetY = 28
): CanvasElement[] {
  const stamp = Date.now();
  return items.map((el, idx) => {
    const moved = translateCanvasElement(el, offsetX, offsetY);
    return {
      ...moved,
      id: `${el.kind}-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    };
  });
}

