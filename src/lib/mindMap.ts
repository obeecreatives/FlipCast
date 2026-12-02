import {
  createId,
  MindMapElement,
  MindMapNode,
  PaperBackground,
} from '../types/whiteboard';

export interface LaidOutMindMapNode {
  node: MindMapNode;
  nodeId: string;
  parentId: string | null;
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
  lines: string[];
  hasChildren: boolean;
  collapsed: boolean;
  toggleCenter: { x: number; y: number } | null;
}

export interface MindMapEdge {
  fromX: number;
  fromY: number;
  cp1X: number;
  cp1Y: number;
  cp2X: number;
  cp2Y: number;
  toX: number;
  toY: number;
  depth: number;
}

export interface MindMapLayout {
  nodes: LaidOutMindMapNode[];
  edges: MindMapEdge[];
  bounds: { x: number; y: number; width: number; height: number };
}

export interface MindMapHitResult {
  kind: 'toggle' | 'node';
  nodeId: string;
  laidOut: LaidOutMindMapNode;
}

const FONT_FAMILY = "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif";
const NODE_FONT_SIZE = 15;
const ROOT_FONT_SIZE = 16;
const LINE_HEIGHT = 20;
const PAD_X = 18;
const PAD_Y = 10;
const MAX_NODE_WIDTH = 270;
const MIN_NODE_WIDTH = 104;
const TOGGLE_GAP = 14;
const TOGGLE_RADIUS = 11;
const H_GAP = 64;
const V_GAP = 14;

interface DepthPalette {
  fill: string;
  border: string;
  text: string;
}

const DARK_DEPTH_PALETTE: DepthPalette[] = [
  { fill: '#474A6E', border: '#6A6E9E', text: '#F8FAFC' },
  { fill: '#323E52', border: '#4B5B76', text: '#F1F5F9' },
  { fill: '#1F3B3E', border: '#2F5C60', text: '#E6FFFA' },
  { fill: '#1E4635', border: '#2F6D52', text: '#DCFCE7' },
];

const LIGHT_DEPTH_PALETTE: DepthPalette[] = [
  { fill: '#3730A3', border: '#4F46E5', text: '#FFFFFF' },
  { fill: '#0F294A', border: '#1E40AF', text: '#FFFFFF' },
  { fill: '#0F766E', border: '#14B8A6', text: '#FFFFFF' },
  { fill: '#166534', border: '#22C55E', text: '#FFFFFF' },
];

function wrapNodeText(
  text: string,
  maxTextWidth: number,
  fontSize: number,
  ctx: CanvasRenderingContext2D | null
): { lines: string[]; maxLineWidth: number } {
  const cleaned = (text || 'Topik').replace(/\s+/g, ' ').trim() || 'Topik';
  const words = cleaned.split(' ');

  const measure = (s: string) => {
    if (ctx) {
      ctx.font = `600 ${fontSize}px ${FONT_FAMILY}`;
      return ctx.measureText(s).width;
    }
    return s.length * fontSize * 0.56;
  };

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= maxTextWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);

  const clampedLines = lines.slice(0, 4);
  let maxLineWidth = 0;
  for (const line of clampedLines) {
    maxLineWidth = Math.max(maxLineWidth, measure(line));
  }
  return { lines: clampedLines, maxLineWidth };
}

interface MeasuredTree {
  node: MindMapNode;
  parentId: string | null;
  depth: number;
  width: number;
  height: number;
  lines: string[];
  hasChildren: boolean;
  collapsed: boolean;
  visibleChildren: MeasuredTree[];
  subtreeHeight: number;
}

function measureTree(
  node: MindMapNode,
  parentId: string | null,
  depth: number,
  ctx: CanvasRenderingContext2D | null
): MeasuredTree {
  const fontSize = depth === 0 ? ROOT_FONT_SIZE : NODE_FONT_SIZE;
  const { lines, maxLineWidth } = wrapNodeText(
    node.text,
    MAX_NODE_WIDTH - PAD_X * 2,
    fontSize,
    ctx
  );
  const width = Math.max(MIN_NODE_WIDTH, Math.min(MAX_NODE_WIDTH, Math.ceil(maxLineWidth + PAD_X * 2)));
  const height = Math.max(38, lines.length * LINE_HEIGHT + PAD_Y * 2);

  const children = Array.isArray(node.children) ? node.children : [];
  const hasChildren = children.length > 0;
  const collapsed = Boolean(node.collapsed);

  const visibleChildren: MeasuredTree[] =
    hasChildren && !collapsed
      ? children.map((child) => measureTree(child, node.id, depth + 1, ctx))
      : [];

  let childrenTotalHeight = 0;
  if (visibleChildren.length > 0) {
    for (let i = 0; i < visibleChildren.length; i++) {
      childrenTotalHeight += visibleChildren[i].subtreeHeight;
      if (i > 0) childrenTotalHeight += V_GAP;
    }
  }

  const subtreeHeight = Math.max(height, childrenTotalHeight);

  return {
    node,
    parentId,
    depth,
    width,
    height,
    lines,
    hasChildren,
    collapsed,
    visibleChildren,
    subtreeHeight,
  };
}

/**
 * Computes a crisp left-to-right NotebookLM-style hierarchical Mind Map layout.
 * Anchor `(el.x, el.y)` keeps the root node steady whenever branches expand/collapse.
 */
export function computeMindMapLayout(
  el: MindMapElement,
  ctx: CanvasRenderingContext2D | null
): MindMapLayout {
  const measured = measureTree(el.root, null, 0, ctx);
  const nodes: LaidOutMindMapNode[] = [];
  const edges: MindMapEdge[] = [];

  // Keep root center pinned to (el.x, el.y) so expanding branches flows cleanly above & below root
  const rootTopY = el.y - measured.subtreeHeight / 2;

  const place = (
    tree: MeasuredTree,
    baseX: number,
    bandTopY: number,
    accDx: number,
    accDy: number
  ): { x: number; y: number; width: number; height: number } => {
    const ownDx =
      typeof tree.node.offsetX === 'number' && Number.isFinite(tree.node.offsetX)
        ? tree.node.offsetX
        : 0;
    const ownDy =
      typeof tree.node.offsetY === 'number' && Number.isFinite(tree.node.offsetY)
        ? tree.node.offsetY
        : 0;
    const totalDx = accDx + ownDx;
    const totalDy = accDy + ownDy;

    const nodeX = baseX + totalDx;
    const nodeY = bandTopY + (tree.subtreeHeight - tree.height) / 2 + totalDy;
    const toggleCenter = tree.hasChildren
      ? {
          x: nodeX + tree.width + TOGGLE_GAP,
          y: nodeY + tree.height / 2,
        }
      : null;

    nodes.push({
      node: tree.node,
      nodeId: tree.node.id,
      parentId: tree.parentId,
      depth: tree.depth,
      x: nodeX,
      y: nodeY,
      width: tree.width,
      height: tree.height,
      lines: tree.lines,
      hasChildren: tree.hasChildren,
      collapsed: tree.collapsed,
      toggleCenter,
    });

    if (tree.visibleChildren.length > 0) {
      let childrenTotalHeight = 0;
      for (let i = 0; i < tree.visibleChildren.length; i++) {
        childrenTotalHeight += tree.visibleChildren[i].subtreeHeight;
        if (i > 0) childrenTotalHeight += V_GAP;
      }

      let cursorY = bandTopY + (tree.subtreeHeight - childrenTotalHeight) / 2;
      const childBaseX = baseX + tree.width + H_GAP;
      const parentRightX = toggleCenter ? toggleCenter.x + TOGGLE_RADIUS : nodeX + tree.width;
      const parentCenterY = nodeY + tree.height / 2;

      for (const child of tree.visibleChildren) {
        const childBox = place(child, childBaseX, cursorY, totalDx, totalDy);
        const childCenterY = childBox.y + childBox.height / 2;

        // Adaptive S-curve connector: stays smooth even if a card is dragged above, below, or left of its parent
        let fromX = parentRightX;
        const fromY = parentCenterY;
        let toX = childBox.x;
        const toY = childCenterY;
        let cp1X: number;
        let cp2X: number;

        if (childBox.x >= parentRightX - 14) {
          const span = Math.max(32, (toX - fromX) * 0.52);
          cp1X = fromX + span;
          cp2X = toX - span;
        } else if (childBox.x + childBox.width <= nodeX + 14) {
          fromX = nodeX;
          toX = childBox.x + childBox.width;
          const span = Math.max(32, (fromX - toX) * 0.52);
          cp1X = fromX - span;
          cp2X = toX + span;
        } else {
          cp1X = fromX + 46;
          cp2X = toX - 46;
        }

        edges.push({
          fromX,
          fromY,
          cp1X,
          cp1Y: fromY,
          cp2X,
          cp2Y: toY,
          toX,
          toY,
          depth: child.depth,
        });
        cursorY += child.subtreeHeight + V_GAP;
      }
    }

    return { x: nodeX, y: nodeY, width: tree.width, height: tree.height };
  };

  place(measured, el.x, rootTopY, 0, 0);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    const rightEdge = n.toggleCenter ? n.toggleCenter.x + TOGGLE_RADIUS : n.x + n.width;
    maxX = Math.max(maxX, rightEdge);
    maxY = Math.max(maxY, n.y + n.height);
  }

  if (!Number.isFinite(minX)) {
    minX = el.x;
    minY = el.y;
    maxX = el.x + 160;
    maxY = el.y + 48;
  }

  return {
    nodes,
    edges,
    bounds: {
      x: minX,
      y: minY,
      width: Math.max(40, maxX - minX),
      height: Math.max(36, maxY - minY),
    },
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function drawMindMapElement(
  ctx: CanvasRenderingContext2D,
  el: MindMapElement,
  background: PaperBackground,
  isHighlighted: boolean,
  selectedNodeId?: string | null
) {
  const layout = computeMindMapLayout(el, ctx);
  const isDark = background === 'chalkboard';
  const palette = isDark ? DARK_DEPTH_PALETTE : LIGHT_DEPTH_PALETTE;

  ctx.save();

  // 1. Draw smooth S-curve cubic Bezier connectors
  ctx.lineCap = 'round';
  ctx.lineWidth = isHighlighted ? 2.6 : 1.9;
  ctx.strokeStyle = isHighlighted
    ? 'rgba(239, 68, 68, 0.7)'
    : isDark
    ? 'rgba(148, 163, 184, 0.52)'
    : 'rgba(100, 116, 139, 0.45)';

  for (const edge of layout.edges) {
    ctx.beginPath();
    ctx.moveTo(edge.fromX, edge.fromY);
    ctx.bezierCurveTo(edge.cp1X, edge.cp1Y, edge.cp2X, edge.cp2Y, edge.toX, edge.toY);
    ctx.stroke();
  }

  // 2. Draw node cards + collapse/expand chevron circles
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  for (const item of layout.nodes) {
    const style = palette[Math.min(item.depth, palette.length - 1)];
    const isSelectedNode = selectedNodeId === item.nodeId;

    // Subtle elevation shadow
    ctx.save();
    ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.32)' : 'rgba(15, 23, 42, 0.12)';
    ctx.shadowBlur = isSelectedNode ? 14 : 8;
    ctx.shadowOffsetY = 3;

    drawRoundedRectPath(ctx, item.x, item.y, item.width, item.height, 10);
    ctx.fillStyle = style.fill;
    ctx.fill();
    ctx.restore();

    // Node border (highlighted in teal if individually selected, or red if hovered by eraser)
    drawRoundedRectPath(ctx, item.x, item.y, item.width, item.height, 10);
    ctx.lineWidth = isSelectedNode ? 2.5 : isHighlighted ? 2.2 : 1.25;
    ctx.strokeStyle = isHighlighted
      ? '#EF4444'
      : isSelectedNode
      ? '#14B8A6'
      : style.border;
    ctx.stroke();

    // Node text lines
    const fontSize = item.depth === 0 ? ROOT_FONT_SIZE : NODE_FONT_SIZE;
    ctx.font = `600 ${fontSize}px ${FONT_FAMILY}`;
    ctx.fillStyle = style.text;
    const blockHeight = item.lines.length * LINE_HEIGHT;
    const firstLineY = item.y + (item.height - blockHeight) / 2 + LINE_HEIGHT / 2;
    item.lines.forEach((line, idx) => {
      ctx.fillText(line, item.x + PAD_X, firstLineY + idx * LINE_HEIGHT);
    });

    // Interactive Collapse / Expand Circle Badge (< when expanded, > when collapsed)
    if (item.toggleCenter) {
      const { x: cx, y: cy } = item.toggleCenter;
      // Tiny horizontal stem from node right edge to badge
      ctx.beginPath();
      ctx.moveTo(item.x + item.width, cy);
      ctx.lineTo(cx - TOGGLE_RADIUS, cy);
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.5)' : 'rgba(100, 116, 139, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, TOGGLE_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = item.collapsed
        ? isDark
          ? '#0F766E'
          : '#0D9488'
        : isDark
        ? '#334155'
        : '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = item.collapsed
        ? isDark
          ? '#2DD4BF'
          : '#0F766E'
        : isDark
        ? '#64748B'
        : '#CBD5E1';
      ctx.stroke();

      // Draw crisp chevron (< when expanded to collapse, > when collapsed to expand)
      ctx.beginPath();
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = item.collapsed
        ? '#FFFFFF'
        : isDark
        ? '#E2E8F0'
        : '#334155';
      if (item.collapsed) {
        // '>' expand chevron
        ctx.moveTo(cx - 2.2, cy - 3.6);
        ctx.lineTo(cx + 2.4, cy);
        ctx.lineTo(cx - 2.2, cy + 3.6);
      } else {
        // '<' collapse chevron
        ctx.moveTo(cx + 2.2, cy - 3.6);
        ctx.lineTo(cx - 2.4, cy);
        ctx.lineTo(cx + 2.2, cy + 3.6);
      }
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function hitTestMindMap(
  el: MindMapElement,
  wx: number,
  wy: number,
  ctx: CanvasRenderingContext2D | null
): MindMapHitResult | null {
  const layout = computeMindMapLayout(el, ctx);

  // Check toggle buttons first with a generous touch-friendly radius
  for (let i = layout.nodes.length - 1; i >= 0; i--) {
    const item = layout.nodes[i];
    if (item.toggleCenter) {
      const dist = Math.hypot(wx - item.toggleCenter.x, wy - item.toggleCenter.y);
      if (dist <= TOGGLE_RADIUS + 8) {
        return { kind: 'toggle', nodeId: item.nodeId, laidOut: item };
      }
    }
  }

  // Check node card bodies
  for (let i = layout.nodes.length - 1; i >= 0; i--) {
    const item = layout.nodes[i];
    if (
      wx >= item.x - 4 &&
      wx <= item.x + item.width + 4 &&
      wy >= item.y - 4 &&
      wy <= item.y + item.height + 4
    ) {
      return { kind: 'node', nodeId: item.nodeId, laidOut: item };
    }
  }

  return null;
}

// --- Pure Immutable Tree Operations ---

export function toggleMindMapNodeCollapse(
  root: MindMapNode,
  targetId: string
): MindMapNode {
  if (root.id === targetId) {
    return { ...root, collapsed: !root.collapsed };
  }
  if (!root.children || root.children.length === 0) return root;
  return {
    ...root,
    children: root.children.map((c) => toggleMindMapNodeCollapse(c, targetId)),
  };
}

export function setAllMindMapCollapsed(
  root: MindMapNode,
  collapsed: boolean,
  depth = 0
): MindMapNode {
  const children = root.children
    ? root.children.map((c) => setAllMindMapCollapsed(c, collapsed, depth + 1))
    : undefined;
  return {
    ...root,
    // Keep root expanded when collapsing all sub-branches so Level 1 topics stay visible
    collapsed: depth === 0 ? false : Boolean(children && children.length > 0 && collapsed),
    ...(children ? { children } : {}),
  };
}

export function updateMindMapNodeText(
  root: MindMapNode,
  targetId: string,
  nextText: string
): MindMapNode {
  if (root.id === targetId) {
    return { ...root, text: nextText.trim().slice(0, 140) || 'Topik' };
  }
  if (!root.children || root.children.length === 0) return root;
  return {
    ...root,
    children: root.children.map((c) => updateMindMapNodeText(c, targetId, nextText)),
  };
}

export function addMindMapChildNode(
  root: MindMapNode,
  parentId: string,
  text = 'Subtopik Baru'
): { root: MindMapNode; newNodeId: string } {
  const newNodeId = createId('mn');
  const walk = (node: MindMapNode): MindMapNode => {
    if (node.id === parentId) {
      const nextChildren = [...(node.children || []), { id: newNodeId, text }];
      return { ...node, collapsed: false, children: nextChildren };
    }
    if (!node.children || node.children.length === 0) return node;
    return { ...node, children: node.children.map(walk) };
  };
  return { root: walk(root), newNodeId };
}

export function addMindMapSiblingNode(
  root: MindMapNode,
  siblingId: string,
  text = 'Topik Baru'
): { root: MindMapNode; newNodeId: string | null } {
  if (root.id === siblingId) {
    return { root, newNodeId: null };
  }
  const newNodeId = createId('mn');
  let inserted = false;

  const walk = (node: MindMapNode): MindMapNode => {
    if (!node.children || node.children.length === 0) return node;
    const idx = node.children.findIndex((c) => c.id === siblingId);
    if (idx !== -1) {
      inserted = true;
      const next = [...node.children];
      next.splice(idx + 1, 0, { id: newNodeId, text });
      return { ...node, children: next };
    }
    return { ...node, children: node.children.map(walk) };
  };

  const nextRoot = walk(root);
  return { root: nextRoot, newNodeId: inserted ? newNodeId : null };
}

export function deleteMindMapNode(
  root: MindMapNode,
  targetId: string
): MindMapNode | null {
  if (root.id === targetId) return null;
  if (!root.children || root.children.length === 0) return root;
  const filtered = root.children
    .filter((c) => c.id !== targetId)
    .map((c) => deleteMindMapNode(c, targetId))
    .filter((c): c is MindMapNode => Boolean(c));
  return {
    ...root,
    children: filtered,
  };
}

export function findMindMapNode(root: MindMapNode, targetId: string): MindMapNode | null {
  if (root.id === targetId) return root;
  for (const child of root.children || []) {
    const found = findMindMapNode(child, targetId);
    if (found) return found;
  }
  return null;
}

export function countMindMapNodes(root: MindMapNode): number {
  let count = 1;
  for (const child of root.children || []) {
    count += countMindMapNodes(child);
  }
  return count;
}

/**
 * Dynamically offsets a single Mind Map card (or its branch) relative to auto-layout.
 * When `detachChildren` is true (Alt+Drag), counter-offsets direct children so ONLY that
 * single card moves while its children remain pinned in place.
 */
export function offsetMindMapNode(
  root: MindMapNode,
  targetId: string,
  dx: number,
  dy: number,
  detachChildren = false
): MindMapNode {
  const rdx = Math.round(dx);
  const rdy = Math.round(dy);
  if (rdx === 0 && rdy === 0) return root;

  const walk = (node: MindMapNode): MindMapNode => {
    if (node.id === targetId) {
      const nextOx = Math.round((node.offsetX || 0) + rdx);
      const nextOy = Math.round((node.offsetY || 0) + rdy);
      const nextChildren =
        detachChildren && node.children && node.children.length > 0
          ? node.children.map((ch) => ({
              ...ch,
              offsetX: Math.round((ch.offsetX || 0) - rdx),
              offsetY: Math.round((ch.offsetY || 0) - rdy),
            }))
          : node.children;
      return {
        ...node,
        offsetX: nextOx,
        offsetY: nextOy,
        ...(nextChildren ? { children: nextChildren } : {}),
      };
    }
    if (!node.children || node.children.length === 0) return node;
    return {
      ...node,
      children: node.children.map(walk),
    };
  };

  return walk(root);
}

export function hasMindMapCustomOffsets(root: MindMapNode): boolean {
  if ((root.offsetX && root.offsetX !== 0) || (root.offsetY && root.offsetY !== 0)) {
    return true;
  }
  for (const child of root.children || []) {
    if (hasMindMapCustomOffsets(child)) return true;
  }
  return false;
}

export function resetMindMapOffsets(root: MindMapNode): MindMapNode {
  const { offsetX: _ox, offsetY: _oy, ...rest } = root;
  void _ox;
  void _oy;
  return {
    ...rest,
    ...(root.children ? { children: root.children.map(resetMindMapOffsets) } : {}),
  };
}

/**
 * Parses an indented plain-text outline (2 spaces / tab / bullet dashes) into a MindMapNode tree.
 */
export function parseOutlineToMindMapRoot(
  outlineText: string,
  startCollapsed = false
): MindMapNode {
  const rawLines = outlineText
    .split(/\r?\n/)
    .map((line) => line.replace(/\t/g, '  '))
    .filter((line) => line.trim().length > 0);

  if (rawLines.length === 0) {
    return {
      id: createId('mn'),
      text: 'Topik Utama',
      children: [
        { id: createId('mn'), text: 'Cabang 1' },
        { id: createId('mn'), text: 'Cabang 2' },
      ],
    };
  }

  const parsed = rawLines.slice(0, 60).map((line) => {
    const indentMatch = line.match(/^(\s*)/);
    const spaces = indentMatch ? indentMatch[1].length : 0;
    const text = line.trim().replace(/^[-*•]+\s*/, '').slice(0, 140) || 'Topik';
    return { level: Math.floor(spaces / 2), text };
  });

  const root: MindMapNode = {
    id: createId('mn'),
    text: parsed[0].text,
    children: [],
  };

  const stack: { level: number; node: MindMapNode }[] = [{ level: parsed[0].level, node: root }];

  for (let i = 1; i < parsed.length; i++) {
    const item = parsed[i];
    const effectiveLevel = Math.max(parsed[0].level + 1, item.level);
    while (stack.length > 1 && stack[stack.length - 1].level >= effectiveLevel) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].node;
    const child: MindMapNode = {
      id: createId('mn'),
      text: item.text,
      children: [],
    };
    parent.children = [...(parent.children || []), child];
    stack.push({ level: effectiveLevel, node: child });
  }

  const cleanEmptyChildren = (n: MindMapNode, depth: number): MindMapNode => {
    if (!n.children || n.children.length === 0) {
      return { id: n.id, text: n.text };
    }
    return {
      id: n.id,
      text: n.text,
      ...(startCollapsed && depth >= 1 ? { collapsed: true } : {}),
      children: n.children.map((c) => cleanEmptyChildren(c, depth + 1)),
    };
  };

  return cleanEmptyChildren(root, 0);
}

export interface MindMapPreset {
  id: string;
  label: string;
  description: string;
  outline: string;
}

export const MINDMAP_PRESETS: MindMapPreset[] = [
  {
    id: 'preset-studi-kasus',
    label: 'Struktur Studi Kasus',
    description: 'Pohon 3 tingkat ala NotebookLM (siap buka-tutup per cabang)',
    outline: [
      'Penyelesaian Studi Kasus Materi',
      '  Konsep Dasar & Pengantar',
      '    Definisi Utama',
      '    Contoh Sehari-hari',
      '  Studi Kasus 1: Analisis Masalah',
      '    Metode Penyelesaian',
      '      Langkah Deskriptif',
      '      Diagram Alur (Flowchart)',
      '      Implementasi Praktis',
      '    Kriteria Evaluasi',
      '      Indikator Keberhasilan',
      '      Kesalahan Umum',
      '  Studi Kasus 2: Penerapan Lanjutan',
      '    Skenario Lapangan',
      '    Tindak Lanjut & Latihan',
      '  Kesimpulan & Rangkuman',
    ].join('\n'),
  },
  {
    id: 'preset-materi',
    label: 'Peta Konsep Pelatihan',
    description: 'Kerangka 4 pilar materi untuk presentasi interaktif',
    outline: [
      'Judul Materi Pelatihan',
      '  1. Latar Belakang',
      '    Mengapa Ini Penting',
      '    Target Pembelajaran',
      '  2. Konsep Inti',
      '    Poin Kunci A',
      '    Poin Kunci B',
      '  3. Praktik & Demo',
      '    Langkah Kerja',
      '    Tips & Trik',
      '  4. Tanya Jawab & Aksi',
      '    Rencana Tindak Lanjut',
    ].join('\n'),
  },
  {
    id: 'preset-ringkas',
    label: 'Peta Kosong Ringkas',
    description: '1 topik utama + 3 cabang awal untuk diisi saat mengajar',
    outline: [
      'Topik Utama',
      '  Cabang 1',
      '  Cabang 2',
      '  Cabang 3',
    ].join('\n'),
  },
];

export function createMindMapElement(
  root: MindMapNode,
  anchorX: number,
  anchorY: number
): MindMapElement {
  return {
    id: createId('mm'),
    type: 'mindmap',
    x: Math.round(anchorX),
    y: Math.round(anchorY),
    color: '#0D9488',
    size: 2,
    opacity: 1,
    root,
  };
}
