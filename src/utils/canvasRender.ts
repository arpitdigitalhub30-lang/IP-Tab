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
    ctx.fillStyle = '#111827';
  } else if (background === 'chalkboard') {
    ctx.fillStyle = '#143B2B';
  } else if (background === 'grid') {
    ctx.fillStyle = '#F8FAFC';
  } else if (background === 'ruled') {
    ctx.fillStyle = '#FFFDF7';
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

  // 3. Ink/shapes/text on separate layer so area-eraser does not erase background/images
  const inkCanvas = document.createElement('canvas');
  inkCanvas.width = out.width;
  inkCanvas.height = out.height;
  const inkCtx = inkCanvas.getContext('2d')!;
  inkCtx.scale(pixelRatio, pixelRatio);

  for (const el of elements) {
    if (el.kind === 'stroke') {
      drawSmoothStroke(inkCtx, el);
    } else if (el.kind === 'shape') {
      drawShape(inkCtx, el);
    } else if (el.kind === 'text') {
      drawTextItem(inkCtx, el);
    }
  }

  ctx.drawImage(inkCanvas, 0, 0, width, height);
  return out;
}
