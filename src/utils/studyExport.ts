import { jsPDF } from 'jspdf';
import type { AiStudyResult, MindMapNode, MindMapResult } from '../types/aiStudy';

export const BRANCH_PALETTE = [
  { stroke: '#0284C7', bg: '#F0F9FF', border: '#7DD3FC', text: '#0C4A6E' }, // Azure
  { stroke: '#059669', bg: '#ECFDF5', border: '#6EE7B7', text: '#064E3B' }, // Emerald
  { stroke: '#D97706', bg: '#FFFBEB', border: '#FCD34D', text: '#78350F' }, // Amber
  { stroke: '#7C3AED', bg: '#F5F3FF', border: '#C4B5FD', text: '#4C1D95' }, // Violet
  { stroke: '#E11D48', bg: '#FFF1F2', border: '#FDA4AF', text: '#881337' }, // Rose
  { stroke: '#0D9488', bg: '#F0FDFA', border: '#5EEAD4', text: '#134E4A' }, // Teal
] as const;

export interface LayoutNode {
  node: MindMapNode;
  depth: number;
  branchIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  hasChildren: boolean;
  isCollapsed: boolean;
}

export interface LayoutEdge {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
}

export interface MindMapLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

function estimateNodeSize(node: MindMapNode, depth: number): { w: number; h: number } {
  const maxWidth = depth === 0 ? 230 : depth === 1 ? 215 : 235;
  const charPerLine = depth === 0 ? 18 : depth === 1 ? 22 : 26;
  const labelLines = Math.max(1, Math.ceil(node.label.length / charPerLine));
  const detailLines =
    node.detail && depth > 0 ? Math.min(3, Math.ceil(node.detail.length / 30)) : 0;

  const w = Math.min(
    maxWidth,
    Math.max(depth === 0 ? 175 : 148, Math.min(node.label.length, charPerLine) * 8.4 + 42)
  );
  const h =
    (depth === 0 ? 34 : 26) +
    labelLines * (depth === 0 ? 22 : 19) +
    (detailLines > 0 ? detailLines * 15 + 6 : 0);
  return { w: Math.round(w), h: Math.round(h) };
}

export function computeMindMapLayout(
  root: MindMapNode,
  collapsedIds: Set<string> = new Set()
): MindMapLayout {
  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];
  const colGap = 68;
  const rowGap = 18;
  const padX = 48;
  const padY = 48;

  // Measure subtree heights bottom-up
  const sizeMap = new Map<string, { w: number; h: number; subH: number }>();

  const measure = (node: MindMapNode, depth: number): number => {
    const { w, h } = estimateNodeSize(node, depth);
    const children = node.children || [];
    const collapsed = collapsedIds.has(node.id);
    if (children.length === 0 || collapsed) {
      sizeMap.set(node.id, { w, h, subH: h });
      return h;
    }
    let childrenH = 0;
    children.forEach((child, idx) => {
      childrenH += measure(child, depth + 1);
      if (idx > 0) childrenH += rowGap;
    });
    const subH = Math.max(h, childrenH);
    sizeMap.set(node.id, { w, h, subH });
    return subH;
  };

  const totalH = measure(root, 0);
  let maxX = 0;
  let maxY = 0;

  const place = (
    node: MindMapNode,
    depth: number,
    branchIndex: number,
    x: number,
    topY: number
  ) => {
    const dims = sizeMap.get(node.id)!;
    const nodeY = topY + (dims.subH - dims.h) / 2;
    const children = node.children || [];
    const isCollapsed = collapsedIds.has(node.id);

    nodes.push({
      node,
      depth,
      branchIndex,
      x,
      y: nodeY,
      width: dims.w,
      height: dims.h,
      hasChildren: children.length > 0,
      isCollapsed,
    });

    maxX = Math.max(maxX, x + dims.w);
    maxY = Math.max(maxY, nodeY + dims.h);

    if (children.length === 0 || isCollapsed) return;

    let childrenTotal = 0;
    children.forEach((c, idx) => {
      childrenTotal += sizeMap.get(c.id)!.subH;
      if (idx > 0) childrenTotal += rowGap;
    });

    let cursorY = topY + (dims.subH - childrenTotal) / 2;
    const childX = x + dims.w + colGap;

    children.forEach((child, idx) => {
      const childBranch = depth === 0 ? idx % BRANCH_PALETTE.length : branchIndex;
      const childDims = sizeMap.get(child.id)!;
      const childNodeY = cursorY + (childDims.subH - childDims.h) / 2;

      edges.push({
        fromX: x + dims.w,
        fromY: nodeY + dims.h / 2,
        toX: childX,
        toY: childNodeY + childDims.h / 2,
        color: BRANCH_PALETTE[childBranch].stroke,
      });

      place(child, depth + 1, childBranch, childX, cursorY);
      cursorY += childDims.subH + rowGap;
    });
  };

  place(root, 0, 0, padX, padY);

  return {
    nodes,
    edges,
    width: Math.max(760, Math.round(maxX + padX)),
    height: Math.max(460, Math.round(Math.max(totalH + padY * 2, maxY + padY))),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${line} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
      } else {
        lines.push(line);
        line = words[i];
      }
    }
    lines.push(line);
  }
  return lines;
}

function renderMindMapToCanvas(
  result: MindMapResult,
  collapsedIds: Set<string> = new Set()
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const layout = computeMindMapLayout(result.root, collapsedIds);
  const headerH = 74;
  const footerH = 38;
  const totalW = layout.width;
  const totalH = layout.height + headerH + footerH;
  const dpr = 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(totalW * dpr);
  canvas.height = Math.round(totalH * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  // Clean paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, totalW, totalH);

  // Subtle dot grid
  ctx.fillStyle = '#E2E8F0';
  for (let gx = 24; gx < totalW; gx += 28) {
    for (let gy = headerH + 16; gy < totalH - footerH; gy += 28) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  // Header band
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, totalW, headerH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 22px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(result.title, 32, result.subtitle ? 29 : headerH / 2);

  if (result.subtitle) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 13px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText(result.subtitle, 32, 54);
  }

  ctx.fillStyle = '#38BDF8';
  ctx.font = '600 12px "Plus Jakarta Sans", -apple-system, sans-serif';
  const badge = `SanviBoard Mind Map · ${result.language}`;
  const badgeW = ctx.measureText(badge).width;
  ctx.fillText(badge, totalW - badgeW - 32, headerH / 2);

  // Draw curved Bezier connectors
  ctx.save();
  ctx.translate(0, headerH);
  for (const edge of layout.edges) {
    const midX = (edge.fromX + edge.toX) / 2;
    ctx.beginPath();
    ctx.moveTo(edge.fromX, edge.fromY);
    ctx.bezierCurveTo(midX, edge.fromY, midX, edge.toY, edge.toX, edge.toY);
    ctx.strokeStyle = edge.color;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  // Draw nodes
  for (const item of layout.nodes) {
    const pal = BRANCH_PALETTE[item.branchIndex % BRANCH_PALETTE.length];
    const isRoot = item.depth === 0;
    const isBranch = item.depth === 1;

    drawRoundedRect(ctx, item.x, item.y, item.width, item.height, isRoot ? 14 : 10);
    if (isRoot) {
      ctx.fillStyle = '#0F172A';
      ctx.fill();
    } else if (isBranch) {
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.strokeStyle = pal.stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Label text
    ctx.fillStyle = isRoot ? '#FFFFFF' : isBranch ? pal.text : '#0F172A';
    ctx.font = isRoot
      ? '700 15px "Plus Jakarta Sans", -apple-system, sans-serif'
      : isBranch
      ? '700 13.5px "Plus Jakarta Sans", -apple-system, sans-serif'
      : '600 12.5px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.textBaseline = 'top';

    const textPadX = 14;
    const maxTextW = item.width - textPadX * 2;
    const labelLines = wrapTextLines(ctx, item.node.label, maxTextW);
    let cy = item.y + (isRoot ? 14 : 11);
    for (const line of labelLines) {
      ctx.fillText(line, item.x + textPadX, cy);
      cy += isRoot ? 20 : 17;
    }

    if (item.node.detail && !isRoot) {
      ctx.fillStyle = '#475569';
      ctx.font = '400 11px "Plus Jakarta Sans", -apple-system, sans-serif';
      const detailLines = wrapTextLines(ctx, item.node.detail, maxTextW).slice(0, 3);
      cy += 3;
      for (const dLine of detailLines) {
        ctx.fillText(dLine, item.x + textPadX, cy);
        cy += 14;
      }
    }
  }
  ctx.restore();

  // Footer
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, totalH - footerH, totalW, footerH);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, totalH - footerH + 0.5);
  ctx.lineTo(totalW, totalH - footerH + 0.5);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = '500 11.5px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Source: ${result.sourceName}`, 32, totalH - footerH / 2);

  return { canvas, width: totalW, height: totalH };
}

interface TextBlock {
  kind: 'heading' | 'paragraph' | 'bullet' | 'definition' | 'mcq' | 'table';
  title?: string;
  text?: string;
  term?: string;
  meaning?: string;
  index?: number;
  options?: string[];
  answer?: string;
  explanation?: string;
  headers?: string[];
  rows?: string[][];
}

function buildDocumentBlocks(result: AiStudyResult, includeMcqAnswers: boolean): TextBlock[] {
  const blocks: TextBlock[] = [];

  if (result.task === 'summary') {
    if (result.overview) {
      blocks.push({ kind: 'heading', title: 'Overview' });
      blocks.push({ kind: 'paragraph', text: result.overview });
    }
    for (const sec of result.sections) {
      blocks.push({ kind: 'heading', title: sec.heading });
      for (const b of sec.bullets) {
        blocks.push({ kind: 'bullet', text: b });
      }
    }
    if (result.keyDefinitions.length > 0) {
      blocks.push({ kind: 'heading', title: 'Key Definitions' });
      for (const d of result.keyDefinitions) {
        blocks.push({ kind: 'definition', term: d.term, meaning: d.meaning });
      }
    }
    if (result.formulasAndFacts.length > 0) {
      blocks.push({ kind: 'heading', title: 'Important Formulas, Dates & Exam Facts' });
      for (const f of result.formulasAndFacts) {
        blocks.push({ kind: 'bullet', text: f });
      }
    }
  } else if (result.task === 'mcqs') {
    result.questions.forEach((q, idx) => {
      const letter = ['A', 'B', 'C', 'D'][q.correctIndex] || 'A';
      blocks.push({
        kind: 'mcq',
        index: idx + 1,
        text: q.question,
        options: q.options,
        answer: includeMcqAnswers ? `${letter}. ${q.options[q.correctIndex] || ''}` : undefined,
        explanation: includeMcqAnswers ? q.explanation : undefined,
      });
    });
  } else if (result.task === 'oneliners') {
    result.points.forEach((p, idx) => {
      blocks.push({
        kind: 'bullet',
        text: p.category ? `${idx + 1}. [${p.category}] ${p.fact}` : `${idx + 1}. ${p.fact}`,
      });
    });
  } else if (result.task === 'custom') {
    for (const sec of result.sections) {
      blocks.push({ kind: 'heading', title: sec.heading });
      if (sec.body) {
        blocks.push({ kind: 'paragraph', text: sec.body });
      }
      if (sec.bullets) {
        for (const b of sec.bullets) {
          blocks.push({ kind: 'bullet', text: b });
        }
      }
      if (sec.table) {
        blocks.push({
          kind: 'table',
          headers: sec.table.headers,
          rows: sec.table.rows,
        });
      }
    }
  }

  return blocks;
}

function renderDocumentToCanvas(
  result: AiStudyResult,
  includeMcqAnswers = true
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const width = 960;
  const padX = 48;
  const contentW = width - padX * 2;
  const headerH = 88;
  const footerH = 42;
  const blocks = buildDocumentBlocks(result, includeMcqAnswers);

  // Measure pass
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  let y = headerH + 28;

  for (const b of blocks) {
    if (b.kind === 'heading') {
      y += 14;
      mCtx.font = '700 18px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(mCtx, b.title || '', contentW);
      y += lines.length * 24 + 8;
    } else if (b.kind === 'paragraph') {
      mCtx.font = '400 15px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(mCtx, b.text || '', contentW);
      y += lines.length * 22 + 10;
    } else if (b.kind === 'bullet') {
      mCtx.font = '400 14.5px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(mCtx, b.text || '', contentW - 22);
      y += lines.length * 21 + 7;
    } else if (b.kind === 'definition') {
      mCtx.font = '400 14.5px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(mCtx, `${b.term}: ${b.meaning}`, contentW - 24);
      y += lines.length * 21 + 16;
    } else if (b.kind === 'mcq') {
      mCtx.font = '600 15px "Plus Jakarta Sans", -apple-system, sans-serif';
      const qLines = wrapTextLines(mCtx, `Q${b.index}. ${b.text}`, contentW - 28);
      let boxH = 16 + qLines.length * 22 + 8;
      mCtx.font = '400 14px "Plus Jakarta Sans", -apple-system, sans-serif';
      for (const opt of b.options || []) {
        const oLines = wrapTextLines(mCtx, `A) ${opt}`, contentW - 44);
        boxH += oLines.length * 20 + 4;
      }
      if (b.answer) {
        const aLines = wrapTextLines(
          mCtx,
          `Answer: ${b.answer}${b.explanation ? ` — ${b.explanation}` : ''}`,
          contentW - 40
        );
        boxH += aLines.length * 19 + 14;
      }
      y += boxH + 14;
    } else if (b.kind === 'table' && b.headers && b.rows) {
      const colCount = Math.max(1, b.headers.length);
      const colW = contentW / colCount - 16;
      mCtx.font = '400 13px "Plus Jakarta Sans", -apple-system, sans-serif';
      y += 34;
      for (const row of b.rows) {
        let maxLines = 1;
        row.forEach((cell) => {
          maxLines = Math.max(maxLines, wrapTextLines(mCtx, cell, colW).length);
        });
        y += maxLines * 18 + 14;
      }
      y += 14;
    }
  }

  const totalH = Math.max(540, Math.min(4600, Math.round(y + footerH + 24)));
  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(totalH * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  // Paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalH);

  // Header band
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 23px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(result.title.slice(0, 68), padX, 20);

  const taskLabel =
    result.task === 'summary'
      ? 'Smart Revision Notes'
      : result.task === 'mcqs'
      ? 'Practice MCQs & Quiz'
      : result.task === 'oneliners'
      ? 'Key One-Liners'
      : 'Custom Study Sheet';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 13px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText(
    `SanviBoard · ${taskLabel} · ${result.language} · Source: ${result.sourceName}`,
    padX,
    54
  );

  // Content render
  let cy = headerH + 28;
  for (const b of blocks) {
    if (cy > totalH - footerH - 24) break;

    if (b.kind === 'heading') {
      cy += 14;
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 18px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(ctx, b.title || '', contentW);
      for (const l of lines) {
        ctx.fillText(l, padX, cy);
        cy += 24;
      }
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, cy + 1);
      ctx.lineTo(width - padX, cy + 1);
      ctx.stroke();
      cy += 8;
    } else if (b.kind === 'paragraph') {
      ctx.fillStyle = '#334155';
      ctx.font = '400 15px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(ctx, b.text || '', contentW);
      for (const l of lines) {
        ctx.fillText(l, padX, cy);
        cy += 22;
      }
      cy += 10;
    } else if (b.kind === 'bullet') {
      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.arc(padX + 6, cy + 9, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1E293B';
      ctx.font = '400 14.5px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(ctx, b.text || '', contentW - 22);
      for (const l of lines) {
        ctx.fillText(l, padX + 20, cy);
        cy += 21;
      }
      cy += 7;
    } else if (b.kind === 'definition') {
      ctx.font = '400 14.5px "Plus Jakarta Sans", -apple-system, sans-serif';
      const lines = wrapTextLines(ctx, `${b.term}: ${b.meaning}`, contentW - 24);
      const boxH = lines.length * 21 + 12;
      drawRoundedRect(ctx, padX, cy, contentW, boxH, 8);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      let ly = cy + 7;
      lines.forEach((l, idx) => {
        ctx.font =
          idx === 0
            ? '600 14.5px "Plus Jakarta Sans", -apple-system, sans-serif'
            : '400 14.5px "Plus Jakarta Sans", -apple-system, sans-serif';
        ctx.fillText(l, padX + 12, ly);
        ly += 21;
      });
      cy += boxH + 6;
    } else if (b.kind === 'mcq') {
      ctx.font = '600 15px "Plus Jakarta Sans", -apple-system, sans-serif';
      const qLines = wrapTextLines(ctx, `Q${b.index}. ${b.text}`, contentW - 28);
      let boxH = 16 + qLines.length * 22 + 8;
      ctx.font = '400 14px "Plus Jakarta Sans", -apple-system, sans-serif';
      const optRendered: string[][] = [];
      (b.options || []).forEach((opt, oIdx) => {
        const letter = ['A', 'B', 'C', 'D'][oIdx] || String(oIdx + 1);
        const lines = wrapTextLines(ctx, `${letter}) ${opt}`, contentW - 44);
        optRendered.push(lines);
        boxH += lines.length * 20 + 4;
      });
      let ansLines: string[] = [];
      if (b.answer) {
        ansLines = wrapTextLines(
          ctx,
          `Answer: ${b.answer}${b.explanation ? ` — ${b.explanation}` : ''}`,
          contentW - 40
        );
        boxH += ansLines.length * 19 + 14;
      }

      drawRoundedRect(ctx, padX, cy, contentW, boxH, 10);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.stroke();

      let ly = cy + 12;
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 15px "Plus Jakarta Sans", -apple-system, sans-serif';
      for (const l of qLines) {
        ctx.fillText(l, padX + 14, ly);
        ly += 22;
      }
      ly += 4;
      ctx.fillStyle = '#334155';
      ctx.font = '400 14px "Plus Jakarta Sans", -apple-system, sans-serif';
      for (const lines of optRendered) {
        for (const l of lines) {
          ctx.fillText(l, padX + 24, ly);
          ly += 20;
        }
        ly += 4;
      }
      if (ansLines.length > 0) {
        ly += 4;
        ctx.fillStyle = '#047857';
        ctx.font = '600 13.5px "Plus Jakarta Sans", -apple-system, sans-serif';
        for (const l of ansLines) {
          ctx.fillText(l, padX + 14, ly);
          ly += 19;
        }
      }
      cy += boxH + 14;
    } else if (b.kind === 'table' && b.headers && b.rows) {
      const colCount = Math.max(1, b.headers.length);
      const colW = contentW / colCount;
      // Header row
      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(padX, cy, contentW, 32);
      ctx.strokeStyle = '#CBD5E1';
      ctx.strokeRect(padX, cy, contentW, 32);
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 13px "Plus Jakarta Sans", -apple-system, sans-serif';
      b.headers.forEach((h, i) => {
        ctx.fillText(h.slice(0, 28), padX + i * colW + 8, cy + 9);
      });
      cy += 32;

      ctx.font = '400 13px "Plus Jakarta Sans", -apple-system, sans-serif';
      for (const row of b.rows) {
        let maxLines = 1;
        const wrappedCells = row.map((cell) => {
          const lines = wrapTextLines(ctx, cell, colW - 16);
          maxLines = Math.max(maxLines, lines.length);
          return lines;
        });
        const rowH = maxLines * 18 + 12;
        ctx.strokeStyle = '#E2E8F0';
        ctx.strokeRect(padX, cy, contentW, rowH);
        ctx.fillStyle = '#334155';
        wrappedCells.forEach((lines, cIdx) => {
          lines.forEach((l, lIdx) => {
            ctx.fillText(l, padX + cIdx * colW + 8, cy + 7 + lIdx * 18);
          });
        });
        cy += rowH;
      }
      cy += 14;
    }
  }

  // Footer
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, totalH - footerH, width, footerH);
  ctx.fillStyle = '#64748B';
  ctx.font = '500 11.5px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('Generated with SanviBoard Study Analyzer', padX, totalH - footerH / 2);

  return { canvas, width, height: totalH };
}

export function renderStudyResultToImage(
  result: AiStudyResult,
  options?: { collapsedIds?: Set<string>; includeMcqAnswers?: boolean }
): { dataUrl: string; width: number; height: number } {
  const rendered =
    result.task === 'mindmap'
      ? renderMindMapToCanvas(result, options?.collapsedIds)
      : renderDocumentToCanvas(result, options?.includeMcqAnswers ?? true);
  return {
    dataUrl: rendered.canvas.toDataURL('image/png'),
    width: rendered.width,
    height: rendered.height,
  };
}

function safeFileSlug(text: string): string {
  return (
    text
      .replace(/[^a-zA-Z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 40) || 'Study'
  );
}

export function exportStudyResultAsPNG(
  result: AiStudyResult,
  options?: { collapsedIds?: Set<string>; includeMcqAnswers?: boolean }
): void {
  const { dataUrl } = renderStudyResultToImage(result, options);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `SanviBoard-${result.task}-${safeFileSlug(result.title)}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function exportStudyResultAsPDF(
  result: AiStudyResult,
  options?: { collapsedIds?: Set<string>; includeMcqAnswers?: boolean }
): void {
  const rendered =
    result.task === 'mindmap'
      ? renderMindMapToCanvas(result, options?.collapsedIds)
      : renderDocumentToCanvas(result, options?.includeMcqAnswers ?? true);

  if (result.task === 'mindmap') {
    const orientation = rendered.width >= rendered.height ? 'landscape' : 'portrait';
    const pdf = new jsPDF({
      orientation,
      unit: 'px',
      format: [rendered.width, rendered.height],
      hotfixes: ['px_scaling'],
    });
    const imgData = rendered.canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, rendered.width, rendered.height);
    pdf.save(`SanviBoard-MindMap-${safeFileSlug(result.title)}.pdf`);
    return;
  }

  // Paginate tall notes cleanly into A4 portrait PDF pages
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 24;
  const usableW = pageW - margin * 2;
  const usableH = pageH - margin * 2;

  const fullCanvas = rendered.canvas;
  const scaleToPdf = usableW / fullCanvas.width;
  const slicePxHeight = Math.floor(usableH / scaleToPdf);

  let offsetY = 0;
  let pageIndex = 0;

  while (offsetY < fullCanvas.height) {
    const h = Math.min(slicePxHeight, fullCanvas.height - offsetY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = fullCanvas.width;
    sliceCanvas.height = h;
    const sCtx = sliceCanvas.getContext('2d')!;
    sCtx.fillStyle = '#FFFFFF';
    sCtx.fillRect(0, 0, sliceCanvas.width, h);
    sCtx.drawImage(fullCanvas, 0, offsetY, fullCanvas.width, h, 0, 0, fullCanvas.width, h);

    if (pageIndex > 0) pdf.addPage();
    pdf.addImage(
      sliceCanvas.toDataURL('image/jpeg', 0.94),
      'JPEG',
      margin,
      margin,
      usableW,
      h * scaleToPdf
    );

    offsetY += h;
    pageIndex++;
  }

  pdf.save(`SanviBoard-${result.task}-${safeFileSlug(result.title)}.pdf`);
}
