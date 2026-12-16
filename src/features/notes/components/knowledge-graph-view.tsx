"use client";

import { useState, useMemo, useRef } from "react";
import { NoteWithDetails, NotebookWithNotesCount } from "@/types/database.types";
import {
  buildKnowledgeGraphData,
  GraphNode,
  normalizeVietnameseText,
} from "../utils/second-brain-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Search,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Hash,
  Eye,
  ArrowUpRight,
  Network,
  Pin,
  X,
} from "lucide-react";

interface KnowledgeGraphViewProps {
  notes: NoteWithDetails[];
  notebooks: NotebookWithNotesCount[];
  activeNoteId: string | null;
  onOpenNoteInStudio: (noteId: string) => void;
  onSelectTagFilter?: (tag: string) => void;
}

const VIEWBOX_W = 800;
const VIEWBOX_H = 560;

export function KnowledgeGraphView({
  notes,
  notebooks,
  activeNoteId,
  onOpenNoteInStudio,
  onSelectTagFilter,
}: KnowledgeGraphViewProps) {
  const [includeTags, setIncludeTags] = useState(true);
  const [includeOrphans, setIncludeOrphans] = useState(true);
  const [filterText, setFilterText] = useState("");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Local position overrides when dragging nodes
  const [positionOverrides, setPositionOverrides] = useState<
    Record<string, { x: number; y: number }>
  >({});

  // Pan & Zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragStateRef = useRef<
    | { type: "node"; nodeId: string; startClientX: number; startClientY: number; origX: number; origY: number }
    | { type: "pan"; startClientX: number; startClientY: number; origPanX: number; origPanY: number }
    | null
  >(null);
  const didPanRef = useRef(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const graph = useMemo(
    () => buildKnowledgeGraphData(notes, notebooks, { includeTags, includeOrphans }),
    [notes, notebooks, includeTags, includeOrphans]
  );

  const positionedNodes = useMemo(() => {
    return graph.nodes.map((n) => {
      const ov = positionOverrides[n.id];
      return ov ? { ...n, x: ov.x, y: ov.y } : n;
    });
  }, [graph.nodes, positionOverrides]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, GraphNode>();
    for (const n of positionedNodes) m.set(n.id, n);
    return m;
  }, [positionedNodes]);

  const matchingNodeIds = useMemo(() => {
    const clean = normalizeVietnameseText(filterText.trim());
    if (!clean) return null;
    const set = new Set<string>();
    for (const n of positionedNodes) {
      if (normalizeVietnameseText(n.label).includes(clean)) {
        set.add(n.id);
      }
    }
    return set;
  }, [positionedNodes, filterText]);

  const focusId = hoveredId || selectedNodeId;
  const connectedIds = useMemo(() => {
    if (!focusId) return null;
    const set = new Set<string>([focusId]);
    for (const e of graph.edges) {
      if (e.source === focusId) set.add(e.target);
      if (e.target === focusId) set.add(e.source);
    }
    return set;
  }, [focusId, graph.edges]);

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) || null : null;
  const selectedNote =
    selectedNode?.noteId ? notes.find((n) => n.id === selectedNode.noteId) || null : null;

  const clientDeltaToSvg = (dx: number, dy: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return { sx: dx / zoom, sy: dy / zoom };
    }
    const scaleX = VIEWBOX_W / zoom / rect.width;
    const scaleY = VIEWBOX_H / zoom / rect.height;
    return { sx: dx * scaleX, sy: dy * scaleY };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragStateRef.current;
    if (!d) return;
    const { sx, sy } = clientDeltaToSvg(
      e.clientX - d.startClientX,
      e.clientY - d.startClientY
    );
    if (d.type === "node") {
      setPositionOverrides((prev) => ({
        ...prev,
        [d.nodeId]: {
          x: Math.max(30, Math.min(VIEWBOX_W - 30, d.origX + sx)),
          y: Math.max(30, Math.min(VIEWBOX_H - 30, d.origY + sy)),
        },
      }));
    } else {
      if (
        Math.abs(e.clientX - d.startClientX) > 4 ||
        Math.abs(e.clientY - d.startClientY) > 4
      ) {
        didPanRef.current = true;
      }
      setPan({ x: d.origPanX + sx, y: d.origPanY + sy });
    }
  };

  const handlePointerUp = () => {
    dragStateRef.current = null;
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPositionOverrides({});
    setSelectedNodeId(null);
  };

  const viewBoxStr = `${-pan.x + (VIEWBOX_W - VIEWBOX_W / zoom) / 2} ${
    -pan.y + (VIEWBOX_H - VIEWBOX_H / zoom) / 2
  } ${VIEWBOX_W / zoom} ${VIEWBOX_H / zoom}`;

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden bg-background relative">
      {/* Graph Toolbar */}
      <div className="px-3 sm:px-4 py-2.5 border-b bg-card/50 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative w-44 sm:w-56">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Lọc node trên bản đồ..."
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              className="pl-8 h-8 text-xs bg-muted/40"
            />
          </div>

          <Button
            type="button"
            variant={includeTags ? "default" : "outline"}
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() => setIncludeTags((v) => !v)}
          >
            <Hash className="h-3.5 w-3.5" />
            <span>#Tags</span>
          </Button>

          <Button
            type="button"
            variant={includeOrphans ? "default" : "outline"}
            size="sm"
            className="h-8 text-xs gap-1"
            onClick={() => setIncludeOrphans((v) => !v)}
          >
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Node độc lập</span>
            <span className="sm:hidden">Độc lập</span>
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground hidden sm:inline mr-1">
            {positionedNodes.length} nút • {graph.edges.length} liên kết
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.25).toFixed(2))))}
            title="Phóng to"
            aria-label="Phóng to bản đồ"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.25).toFixed(2))))}
            title="Thu nhỏ"
            aria-label="Thu nhỏ bản đồ"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={handleResetView}
            title="Đặt lại bố cục"
            aria-label="Đặt lại bố cục bản đồ"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Graph Canvas */}
      <div className="flex-1 relative overflow-hidden bg-[radial-gradient(circle_at_center,rgba(99,102,241,0.06),transparent_70%)]">
        {positionedNodes.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center text-muted-foreground space-y-2">
            <Network className="h-10 w-10 opacity-35" />
            <p className="text-sm font-medium text-foreground">
              Chưa có đủ nút hoặc liên kết để vẽ bản đồ
            </p>
            <p className="text-xs max-w-md">
              Thử bật &ldquo;Node độc lập&rdquo; hoặc kết nối các ghi chú bằng cú pháp{" "}
              <code className="bg-muted px-1 rounded">[[Tên ghi chú]]</code> và{" "}
              <code className="bg-muted px-1 rounded">#tag</code>.
            </p>
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={viewBoxStr}
            className="w-full h-full select-none touch-none cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => {
              const target = e.target as Element | null;
              if (e.target === svgRef.current || target?.getAttribute?.("data-graph-bg") === "true") {
                didPanRef.current = false;
                dragStateRef.current = {
                  type: "pan",
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origPanX: pan.x,
                  origPanY: pan.y,
                };
              }
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            {/* Subtle background grid */}
            <defs>
              <pattern id="sb-graph-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <circle cx="1" cy="1" r="0.8" fill="currentColor" className="text-border/50" />
              </pattern>
            </defs>
            <rect
              data-graph-bg="true"
              x={-1000}
              y={-1000}
              width={2800}
              height={2600}
              fill="url(#sb-graph-grid)"
              onClick={() => {
                if (didPanRef.current) {
                  didPanRef.current = false;
                  return;
                }
                setSelectedNodeId(null);
              }}
            />

            {/* Edges */}
            <g>
              {graph.edges.map((edge, idx) => {
                const s = nodeMap.get(edge.source);
                const t = nodeMap.get(edge.target);
                if (!s || !t) return null;

                const isHighlighted =
                  connectedIds &&
                  connectedIds.has(edge.source) &&
                  connectedIds.has(edge.target);
                const isDimmed =
                  (connectedIds && !isHighlighted) ||
                  (matchingNodeIds &&
                    !matchingNodeIds.has(edge.source) &&
                    !matchingNodeIds.has(edge.target));

                const strokeColor =
                  edge.kind === "wikilink"
                    ? "#6366f1"
                    : edge.kind === "tag"
                    ? "#8b5cf6"
                    : "#94a3b8";

                return (
                  <line
                    key={`${edge.source}-${edge.target}-${idx}`}
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                    stroke={strokeColor}
                    strokeWidth={
                      edge.kind === "wikilink" ? (isHighlighted ? 2.4 : 1.7) : isHighlighted ? 1.8 : 1
                    }
                    strokeDasharray={edge.kind === "notebook" ? "4 3" : undefined}
                    opacity={isDimmed ? 0.14 : isHighlighted ? 0.95 : edge.kind === "wikilink" ? 0.72 : 0.42}
                  />
                );
              })}
            </g>

            {/* Nodes */}
            <g>
              {positionedNodes.map((node) => {
                const isActive = node.noteId && node.noteId === activeNoteId;
                const isSelected = node.id === selectedNodeId;
                const isDimmed =
                  (connectedIds && !connectedIds.has(node.id)) ||
                  (matchingNodeIds && !matchingNodeIds.has(node.id));
                const radius =
                  node.kind === "tag"
                    ? 6 + Math.min(5, node.degree)
                    : 8 + Math.min(8, node.degree * 1.4);

                const shortLabel =
                  node.label.length > 26 ? `${node.label.slice(0, 24)}…` : node.label;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={isDimmed ? 0.2 : 1}
                    className="cursor-pointer"
                    onPointerEnter={() => setHoveredId(node.id)}
                    onPointerLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragStateRef.current = {
                        type: "node",
                        nodeId: node.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: node.x,
                        origY: node.y,
                      };
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (node.noteId) onOpenNoteInStudio(node.noteId);
                    }}
                  >
                    {(isSelected || isActive) && (
                      <circle
                        r={radius + 5}
                        fill="none"
                        stroke={isSelected ? "#f59e0b" : "#3b82f6"}
                        strokeWidth={2}
                        strokeDasharray={isActive && !isSelected ? "3 2" : undefined}
                      />
                    )}
                    <circle
                      r={radius}
                      fill={node.color}
                      stroke="white"
                      strokeWidth={1.5}
                      className="transition-transform"
                    />
                    <text
                      y={radius + 13}
                      textAnchor="middle"
                      fontSize={node.kind === "tag" ? 9.5 : 10.5}
                      fontWeight={isSelected || isActive || hoveredId === node.id ? 700 : 500}
                      fill="currentColor"
                      className="text-foreground pointer-events-none"
                    >
                      {shortLabel}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}

        {/* Legend pill */}
        <div className="absolute bottom-3 left-3 hidden sm:flex items-center gap-3 px-3 py-1.5 rounded-full border bg-card/85 backdrop-blur-md text-[11px] text-muted-foreground shadow-xs">
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> Ghi chú
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-500" /> #Tag
          </span>
          <span className="flex items-center gap-1">
            <span className="h-0.5 w-4 bg-indigo-500" /> [[Wiki-link]]
          </span>
          <span className="opacity-75">Kéo node • Nhấp đúp để mở</span>
        </div>

        {/* Floating Preview Card on Node Click */}
        {selectedNode && (
          <div className="absolute bottom-3 right-3 w-72 sm:w-80 rounded-xl border bg-card/95 backdrop-blur-md p-3.5 shadow-lg space-y-2.5 animate-in fade-in-50 duration-150">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: selectedNode.color }}
                />
                <h4 className="font-bold text-xs text-foreground line-clamp-2">
                  {selectedNode.label}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="p-0.5 rounded text-muted-foreground hover:text-foreground shrink-0"
                aria-label="Đóng thẻ xem trước"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {selectedNote ? (
              <>
                <p className="text-[11px] text-muted-foreground line-clamp-3 leading-relaxed">
                  {selectedNote.excerpt || selectedNote.content.slice(0, 140)}
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  {selectedNote.is_pinned && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500">
                      <Pin className="h-2.5 w-2.5" /> Ghim
                    </span>
                  )}
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                    {selectedNode.degree} kết nối
                  </span>
                  {selectedNote.tags.slice(0, 3).map((t) => (
                    <span
                      key={t}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
                <Button
                  size="sm"
                  className="w-full h-8 text-xs gap-1"
                  onClick={() => onOpenNoteInStudio(selectedNote.id)}
                >
                  <span>Mở trong trình viết</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              </>
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] text-muted-foreground">
                  Chủ đề nhãn đang kết nối {selectedNode.degree} ghi chú trong kho tri thức.
                </p>
                {onSelectTagFilter && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full h-8 text-xs gap-1"
                    onClick={() => onSelectTagFilter(selectedNode.label.replace(/^#/, ""))}
                  >
                    <span>Lọc tất cả ghi chú gắn {selectedNode.label}</span>
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
