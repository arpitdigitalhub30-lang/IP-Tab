import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Minus,
  Plus,
  UnfoldHorizontal,
  FoldHorizontal,
} from 'lucide-react';
import type { MindMapNode, MindMapResult } from '../types/aiStudy';
import { BRANCH_PALETTE, computeMindMapLayout } from '../utils/studyExport';

interface InteractiveMindMapProps {
  result: MindMapResult;
  collapsedIds?: Set<string>;
  onCollapsedIdsChange?: (next: Set<string>) => void;
  compact?: boolean;
}

function collectCollapsibleIds(node: MindMapNode, depth = 0, out: string[] = []): string[] {
  if (depth >= 1 && node.children && node.children.length > 0) {
    out.push(node.id);
  }
  for (const child of node.children || []) {
    collectCollapsibleIds(child, depth + 1, out);
  }
  return out;
}

export const InteractiveMindMap: React.FC<InteractiveMindMapProps> = ({
  result,
  collapsedIds: controlledCollapsed,
  onCollapsedIdsChange,
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [internalCollapsed, setInternalCollapsed] = useState<Set<string>>(() => new Set());
  const collapsedIds = controlledCollapsed ?? internalCollapsed;

  const setCollapsed = useCallback(
    (updater: (prev: Set<string>) => Set<string>) => {
      const next = updater(collapsedIds);
      if (onCollapsedIdsChange) {
        onCollapsedIdsChange(next);
      } else {
        setInternalCollapsed(next);
      }
    },
    [collapsedIds, onCollapsedIdsChange]
  );

  const [selectedNode, setSelectedNode] = useState<MindMapNode | null>(null);
  const [view, setView] = useState<{ scale: number; x: number; y: number }>({
    scale: 1,
    x: 20,
    y: 20,
  });
  const viewRef = useRef(view);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const touchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
    anchorX: number;
    anchorY: number;
  } | null>(null);

  const applyView = useCallback((next: { scale: number; x: number; y: number }) => {
    const clamped = {
      scale: Math.max(0.35, Math.min(2.5, next.scale)),
      x: next.x,
      y: next.y,
    };
    viewRef.current = clamped;
    setView(clamped);
  }, []);

  const layout = useMemo(
    () => computeMindMapLayout(result.root, collapsedIds),
    [collapsedIds, result.root]
  );

  const fitToContainer = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    const scaleX = (rect.width - 28) / Math.max(1, layout.width);
    const scaleY = (rect.height - 28) / Math.max(1, layout.height);
    const fitScale = Math.max(0.4, Math.min(1.05, Math.min(scaleX, scaleY)));
    const x = Math.round((rect.width - layout.width * fitScale) / 2);
    const y = Math.round((rect.height - layout.height * fitScale) / 2);
    applyView({ scale: fitScale, x, y });
  }, [applyView, layout.height, layout.width]);

  // Fit cleanly on initial mount / new mind map
  useEffect(() => {
    const id = window.requestAnimationFrame(fitToContainer);
    return () => window.cancelAnimationFrame(id);
  }, [fitToContainer, result]);

  // Non-passive wheel zoom/pan
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const curr = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.0045);
        const nextScale = Math.max(0.35, Math.min(2.5, curr.scale * factor));
        const wx = (sx - curr.x) / curr.scale;
        const wy = (sy - curr.y) / curr.scale;
        applyView({
          scale: nextScale,
          x: sx - wx * nextScale,
          y: sy - wy * nextScale,
        });
      } else {
        applyView({
          scale: curr.scale,
          x: curr.x - e.deltaX,
          y: curr.y - e.deltaY,
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyView]);

  const toggleNodeCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;

    const rect = containerRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.pointerType === 'touch') {
      touchesRef.current.set(e.pointerId, { x: sx, y: sy });
      if (touchesRef.current.size === 2) {
        dragRef.current = null;
        const [p1, p2] = Array.from(touchesRef.current.values());
        const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const curr = viewRef.current;
        pinchRef.current = {
          startDist: dist,
          startScale: curr.scale,
          anchorX: (midX - curr.x) / curr.scale,
          anchorY: (midY - curr.y) / curr.scale,
        };
        return;
      }
    }

    if (e.button !== 0 && e.button !== 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: sx,
      startY: sy,
      origX: viewRef.current.x,
      origY: viewRef.current.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.pointerType === 'touch' && touchesRef.current.has(e.pointerId)) {
      touchesRef.current.set(e.pointerId, { x: sx, y: sy });
      if (touchesRef.current.size >= 2 && pinchRef.current) {
        const [p1, p2] = Array.from(touchesRef.current.values());
        const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const p = pinchRef.current;
        const nextScale = Math.max(0.35, Math.min(2.5, p.startScale * (dist / p.startDist)));
        applyView({
          scale: nextScale,
          x: midX - p.anchorX * nextScale,
          y: midY - p.anchorY * nextScale,
        });
        return;
      }
    }

    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      applyView({
        scale: viewRef.current.scale,
        x: dragRef.current.origX + (sx - dragRef.current.startX),
        y: dragRef.current.origY + (sy - dragRef.current.startY),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touchesRef.current.delete(e.pointerId);
      if (touchesRef.current.size < 2) {
        pinchRef.current = null;
      }
    }
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const allCollapsible = useMemo(() => collectCollapsibleIds(result.root), [result.root]);

  return (
    <div
      style={compact ? undefined : { height: 'calc(var(--app-height, 100vh) * 0.52)' }}
      className={`relative flex w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 ${
        compact ? 'h-[420px]' : 'min-h-[360px]'
      }`}
    >
      {/* Top Floating Mind Map Controls */}
      <div className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900">{result.title}</div>
          {result.subtitle && (
            <div className="truncate text-xs text-slate-500">{result.subtitle}</div>
          )}
        </div>

        <div className="flex items-center gap-1">
          {allCollapsible.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setCollapsed(() => new Set())}
                title="Expand all branches"
                className="flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 whitespace-nowrap"
              >
                <UnfoldHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Expand All</span>
              </button>
              <button
                type="button"
                onClick={() => setCollapsed(() => new Set(allCollapsible))}
                title="Collapse sub-branches"
                className="flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 whitespace-nowrap"
              >
                <FoldHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Collapse</span>
              </button>
              <div className="mx-0.5 h-4 w-px bg-slate-200" />
            </>
          )}

          <button
            type="button"
            onClick={() => applyView({ ...viewRef.current, scale: viewRef.current.scale - 0.15 })}
            aria-label="Zoom out mind map"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fitToContainer}
            title="Fit mind map to view"
            className="font-mono-tabular flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 whitespace-nowrap"
          >
            <Maximize2 className="h-3 w-3" />
            <span>{Math.round(view.scale * 100)}%</span>
          </button>
          <button
            type="button"
            onClick={() => applyView({ ...viewRef.current, scale: viewRef.current.scale + 0.15 })}
            aria-label="Zoom in mind map"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Zoomable & Pannable Mind Map Stage */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ touchAction: 'none' }}
        className="relative flex-1 cursor-grab overflow-hidden bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:22px_22px] active:cursor-grabbing"
      >
        <div
          style={{
            width: layout.width,
            height: layout.height,
            transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
            transformOrigin: '0 0',
          }}
          className="relative"
        >
          {/* Smooth Bezier Branch Connectors */}
          <svg
            width={layout.width}
            height={layout.height}
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            {layout.edges.map((edge, idx) => {
              const midX = (edge.fromX + edge.toX) / 2;
              return (
                <path
                  key={idx}
                  d={`M ${edge.fromX} ${edge.fromY} C ${midX} ${edge.fromY}, ${midX} ${edge.toY}, ${edge.toX} ${edge.toY}`}
                  fill="none"
                  stroke={edge.color}
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  opacity={0.85}
                />
              );
            })}
          </svg>

          {/* Interactive Mind Map Nodes */}
          {layout.nodes.map((item) => {
            const pal = BRANCH_PALETTE[item.branchIndex % BRANCH_PALETTE.length];
            const isRoot = item.depth === 0;
            const isBranch = item.depth === 1;
            const isSelected = selectedNode?.id === item.node.id;

            return (
              <div
                key={item.node.id}
                onClick={() => setSelectedNode(item.node)}
                style={{
                  left: item.x,
                  top: item.y,
                  width: item.width,
                  minHeight: item.height,
                  backgroundColor: isRoot ? '#0F172A' : isBranch ? pal.bg : '#FFFFFF',
                  borderColor: isRoot ? '#0F172A' : isBranch ? pal.stroke : pal.border,
                  color: isRoot ? '#FFFFFF' : isBranch ? pal.text : '#0F172A',
                }}
                className={`absolute flex flex-col justify-center rounded-xl border px-3.5 py-2.5 shadow-xs transition-shadow ${
                  isRoot ? 'border-2 shadow-md' : isBranch ? 'border-2' : 'border'
                } ${isSelected ? 'ring-2 ring-sky-500 ring-offset-1' : ''}`}
              >
                <div
                  className={
                    isRoot
                      ? 'text-[14px] font-bold leading-snug'
                      : isBranch
                      ? 'text-[13px] font-bold leading-snug'
                      : 'text-[12.5px] font-semibold leading-snug'
                  }
                >
                  {item.node.label}
                </div>

                {item.node.detail && !isRoot && (
                  <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-600">
                    {item.node.detail}
                  </p>
                )}

                {/* Expand / Collapse Branch Toggle Button */}
                {item.hasChildren && !isRoot && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleNodeCollapse(item.node.id);
                    }}
                    title={item.isCollapsed ? 'Expand branch' : 'Collapse branch'}
                    aria-label={item.isCollapsed ? 'Expand branch' : 'Collapse branch'}
                    style={{ borderColor: pal.stroke, color: pal.stroke }}
                    className="absolute -right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border bg-white text-xs font-bold shadow-xs transition-transform hover:scale-110"
                  >
                    {item.isCollapsed ? '+' : '−'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Node Detail Bar (if a node with deeper explanation is tapped) */}
      {selectedNode?.detail && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-white px-3.5 py-2 text-xs">
          <div className="min-w-0">
            <span className="font-bold text-slate-900">{selectedNode.label}: </span>
            <span className="text-slate-600">{selectedNode.detail}</span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedNode(null)}
            className="shrink-0 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
};
