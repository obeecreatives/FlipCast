import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  GitBranch,
  ImagePlus,
  Maximize,
  Minus,
  Move,
  Pencil,
  Plus,
  RotateCcw,
  Shapes,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeElementsBoundingBox,
  findHitElementId,
  getElementBounds,
  LaserTrailPoint,
  renderBoardCanvas,
  subscribeImageCacheReady,
  translateElement,
} from '../lib/canvasRenderer';
import { createImageElementFromBlob } from '../lib/imageUtils';
import {
  addMindMapChildNode,
  addMindMapSiblingNode,
  computeMindMapLayout,
  deleteMindMapNode,
  findMindMapNode,
  hasMindMapCustomOffsets,
  hitTestMindMap,
  offsetMindMapNode,
  resetMindMapOffsets,
  toggleMindMapNodeCollapse,
  updateMindMapNodeText,
} from '../lib/mindMap';
import { detectAndSnapShape, snapLineEndpointAngle } from '../lib/shapeSnap';
import {
  appendFreehandPoint,
  finalizeFreehandPoints,
  roundCoord,
} from '../lib/strokeSmoothing';
import {
  CanvasElement,
  createId,
  DEFAULT_INFINITE_VIEWPORT,
  FontSizeKey,
  ImageElement,
  InfiniteViewport,
  LaserElement,
  MindMapElement,
  PaperBackground,
  ShapeElement,
  STICKY_COLORS,
  StickyNoteElement,
  STROKE_WIDTHS,
  StrokeElement,
  StrokeSizeKey,
  TEXT_SIZES,
  TextElement,
  ToolType,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
} from '../types/whiteboard';

interface WhiteboardCanvasProps {
  background: PaperBackground;
  elements: CanvasElement[];
  remoteLiveElement: CanvasElement | null;
  activeTool: ToolType;
  color: string;
  stickyColor?: string;
  strokeSize: StrokeSizeKey;
  fontSize: FontSizeKey;
  smoothWriting?: boolean;
  shapeSnap?: boolean;
  readOnly: boolean;
  infiniteMode?: boolean;
  viewport?: InfiniteViewport;
  onViewportChange?: (vp: InfiniteViewport, forceSync?: boolean) => void;
  allowLocalPanZoom?: boolean;
  onAddElement: (el: CanvasElement) => void;
  onUpdateElement: (el: CanvasElement) => void;
  onRemoveElement: (id: string) => void;
  onEmitLiveStroke: (el: CanvasElement | null, force?: boolean) => void;
  onNotice?: (msg: string) => void;
}

interface FloatingTextEditorState {
  id: string | null;
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

interface FloatingStickyEditorState {
  id: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  bgColor: string;
  fontSize: number;
}

interface FloatingMindMapNodeEditorState {
  elementId: string;
  nodeId: string;
  text: string;
  wx: number;
  wy: number;
  width: number;
}

const DEFAULT_STICKY_WIDTH = 240;
const DEFAULT_STICKY_HEIGHT = 172;
const MIN_INFINITE_ZOOM = 0.25;
const MAX_INFINITE_ZOOM = 3.0;

function clampZoom(z: number): number {
  return Math.max(MIN_INFINITE_ZOOM, Math.min(MAX_INFINITE_ZOOM, Math.round(z * 1000) / 1000));
}

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  background,
  elements,
  remoteLiveElement,
  activeTool,
  color,
  stickyColor = STICKY_COLORS[0].bg,
  strokeSize,
  fontSize,
  smoothWriting = true,
  shapeSnap = true,
  readOnly,
  infiniteMode = false,
  viewport = DEFAULT_INFINITE_VIEWPORT,
  onViewportChange,
  allowLocalPanZoom = false,
  onAddElement,
  onUpdateElement,
  onRemoveElement,
  onEmitLiveStroke,
  onNotice,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const stickyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mindMapInputRef = useRef<HTMLInputElement | null>(null);

  const [displaySize, setDisplaySize] = useState({ width: 960, height: 540 });
  const [liveElement, setLiveElement] = useState<CanvasElement | null>(null);
  const [hoveredEraseId, setHoveredEraseId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedMindMapNodeId, setSelectedMindMapNodeId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [textEditor, setTextEditor] = useState<FloatingTextEditorState | null>(null);
  const [stickyEditor, setStickyEditor] = useState<FloatingStickyEditorState | null>(null);
  const [mindMapNodeEditor, setMindMapNodeEditor] =
    useState<FloatingMindMapNodeEditorState | null>(null);
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [imageRenderTick, setImageRenderTick] = useState(0);
  const [laserFrameTick, setLaserFrameTick] = useState(0);
  const [isDragOverImage, setIsDragOverImage] = useState(false);
  const [snapBanner, setSnapBanner] = useState<{
    elementId: string;
    label: string;
    originalStroke: StrokeElement;
  } | null>(null);

  const canPanZoom = infiniteMode && (!readOnly || allowLocalPanZoom);
  const viewportRef = useRef<InfiniteViewport>(viewport);
  viewportRef.current = viewport;
  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;
  const isSpacePanningRef = useRef(false);

  // Refs for low-latency pointer tracking without re-creating handlers
  const isDrawingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const draftElementRef = useRef<CanvasElement | null>(null);
  const panStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCx: number;
    startCy: number;
  } | null>(null);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    startDist: number;
    startMidX: number;
    startMidY: number;
    startViewport: InfiniteViewport;
  } | null>(null);
  const draggingObjectRef = useRef<{
    original: CanvasElement;
    startX: number;
    startY: number;
    moved: boolean;
    wasAlreadySelected: boolean;
    openEditorOnTap: boolean;
    mindMapNodeId?: string;
  } | null>(null);
  const erasedInDragRef = useRef<Set<string>>(new Set());

  // Smart Shape Snap refs (0 ms latency Hold-to-Snap & Quick-Snap)
  const shapeSnapRef = useRef(shapeSnap);
  shapeSnapRef.current = shapeSnap;
  const smoothWritingRef = useRef(smoothWriting);
  smoothWritingRef.current = smoothWriting;
  const holdSnapTimerRef = useRef<number | null>(null);
  const holdSnappedModeRef = useRef<'none' | 'line' | 'shape'>('none');
  const holdSnappedLabelRef = useRef<string | null>(null);
  const rawPointsBeforeSnapRef = useRef<number[] | null>(null);
  const originalStrokeMetaRef = useRef<{
    type: 'pen' | 'highlighter';
    color: string;
    size: number;
    opacity: number;
  } | null>(null);
  const snapBannerTimerRef = useRef<number | null>(null);

  // Ephemeral Laser Pointer trail refs (0 CPU when idle; fades over 1.4s)
  const localLaserTrailRef = useRef<LaserTrailPoint[]>([]);
  const remoteLaserTrailRef = useRef<LaserTrailPoint[]>([]);
  const laserRafRef = useRef<number | null>(null);
  const lastRemoteLaserSigRef = useRef<string>('');
  const lastRemoteLaserIdRef = useRef<string>('');

  const ensureLaserLoop = useCallback(() => {
    if (laserRafRef.current !== null) return;
    const step = () => {
      const now = performance.now();
      const maxAge = 1450;
      if (localLaserTrailRef.current.length > 0) {
        localLaserTrailRef.current = localLaserTrailRef.current.filter((p) => now - p.t <= maxAge);
      }
      if (remoteLaserTrailRef.current.length > 0) {
        remoteLaserTrailRef.current = remoteLaserTrailRef.current.filter((p) => now - p.t <= maxAge);
      }
      setLaserFrameTick((t) => (t + 1) % 1_000_000);
      if (localLaserTrailRef.current.length > 0 || remoteLaserTrailRef.current.length > 0) {
        laserRafRef.current = window.requestAnimationFrame(step);
      } else {
        laserRafRef.current = null;
      }
    };
    laserRafRef.current = window.requestAnimationFrame(step);
  }, []);

  // Redraw automatically when any pasted/inserted image finishes decoding
  useEffect(() => {
    return subscribeImageCacheReady(() => {
      setImageRenderTick((t) => t + 1);
    });
  }, []);

  // Feed incoming remote Laser Pointer packets into the smooth fading trail
  useEffect(() => {
    if (!remoteLiveElement || remoteLiveElement.type !== 'laser') return;
    const pts = remoteLiveElement.points;
    if (!Array.isArray(pts) || pts.length < 2) return;

    const sig = `${remoteLiveElement.id}:${remoteLiveElement.updatedAtMs || 0}:${pts.length}:${pts[pts.length - 2]},${pts[pts.length - 1]}`;
    if (sig === lastRemoteLaserSigRef.current) return;
    lastRemoteLaserSigRef.current = sig;

    const now = performance.now();
    if (remoteLiveElement.id !== lastRemoteLaserIdRef.current) {
      lastRemoteLaserIdRef.current = remoteLiveElement.id;
      remoteLaserTrailRef.current = [];
    }

    const trail = remoteLaserTrailRef.current;
    const totalPairs = Math.floor(pts.length / 2);
    const startPair = Math.max(0, totalPairs - 12);
    for (let i = startPair; i < totalPairs; i++) {
      const x = pts[i * 2];
      const y = pts[i * 2 + 1];
      const last = trail[trail.length - 1];
      if (!last || Math.hypot(x - last.x, y - last.y) >= 1.5) {
        const ageOffset = (totalPairs - 1 - i) * 14;
        trail.push({ x, y, t: now - ageOffset });
      }
    }
    if (trail.length > 72) {
      remoteLaserTrailRef.current = trail.slice(-72);
    }
    ensureLaserLoop();
  }, [remoteLiveElement, ensureLaserLoop]);

  const clearHoldSnapTimer = useCallback(() => {
    if (holdSnapTimerRef.current !== null) {
      window.clearTimeout(holdSnapTimerRef.current);
      holdSnapTimerRef.current = null;
    }
  }, []);

  const dismissSnapBanner = useCallback(() => {
    if (snapBannerTimerRef.current !== null) {
      window.clearTimeout(snapBannerTimerRef.current);
      snapBannerTimerRef.current = null;
    }
    setSnapBanner(null);
  }, []);

  const showSnapBanner = useCallback(
    (elementId: string, label: string, originalStroke: StrokeElement) => {
      if (snapBannerTimerRef.current !== null) {
        window.clearTimeout(snapBannerTimerRef.current);
      }
      setSnapBanner({ elementId, label, originalStroke });
      snapBannerTimerRef.current = window.setTimeout(() => {
        snapBannerTimerRef.current = null;
        setSnapBanner(null);
      }, 3500);
    },
    []
  );

  // Clean up hold-snap, laser rAF & banner timers on unmount
  useEffect(() => {
    return () => {
      clearHoldSnapTimer();
      if (snapBannerTimerRef.current !== null) {
        window.clearTimeout(snapBannerTimerRef.current);
      }
      if (laserRafRef.current !== null) {
        window.cancelAnimationFrame(laserRafRef.current);
      }
    };
  }, [clearHoldSnapTimer]);

  // Dismiss "Kembalikan Asli" banner automatically if the snapped element was undone or erased
  useEffect(() => {
    if (snapBanner && !elements.some((el) => el.id === snapBanner.elementId)) {
      dismissSnapBanner();
    }
  }, [elements, snapBanner, dismissSnapBanner]);

  // Clear selection when leaving Select tool or becoming readOnly
  useEffect(() => {
    if (activeTool !== 'select' || readOnly) {
      setSelectedId(null);
      setSelectedMindMapNodeId(null);
      setMindMapNodeEditor(null);
    }
  }, [activeTool, readOnly]);

  // Clear selection if the selected element was deleted remotely or via Undo
  useEffect(() => {
    if (selectedId && !elements.some((el) => el.id === selectedId)) {
      setSelectedId(null);
      setSelectedMindMapNodeId(null);
      setMindMapNodeEditor(null);
    }
  }, [elements, selectedId]);

  // Spacebar hold temporary panning in Infinite Canvas mode
  useEffect(() => {
    if (!canPanZoom) {
      isSpacePanningRef.current = false;
      setIsSpacePanning(false);
      return;
    }

    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !isTypingTarget(e.target)) {
        if (textEditor || stickyEditor || mindMapNodeEditor) return;
        e.preventDefault();
        isSpacePanningRef.current = true;
        setIsSpacePanning(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        isSpacePanningRef.current = false;
        setIsSpacePanning(false);
      }
    };
    const onBlur = () => {
      isSpacePanningRef.current = false;
      setIsSpacePanning(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [canPanZoom, textEditor, stickyEditor, mindMapNodeEditor]);

  // Wheel Pan & Ctrl+Wheel Cursor-Anchored Zoom in Infinite Canvas mode
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !canPanZoom) return;

    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
        return;
      }
      e.preventDefault();
      const vp = viewportRef.current;
      const emit = onViewportChangeRef.current;
      if (!emit) return;

      if (e.ctrlKey || e.metaKey) {
        const rect = container.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const worldX = vp.cx + (sx - rect.width / 2) / vp.zoom;
        const worldY = vp.cy + (sy - rect.height / 2) / vp.zoom;
        const nextZoom = clampZoom(vp.zoom * Math.exp(-e.deltaY * 0.0025));
        const nextCx = worldX - (sx - rect.width / 2) / nextZoom;
        const nextCy = worldY - (sy - rect.height / 2) / nextZoom;
        emit({ cx: Math.round(nextCx), cy: Math.round(nextCy), zoom: nextZoom });
      } else {
        const dx = e.shiftKey && Math.abs(e.deltaX) < 0.5 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && Math.abs(e.deltaX) < 0.5 ? 0 : e.deltaY;
        emit({
          cx: Math.round(vp.cx + dx / vp.zoom),
          cy: Math.round(vp.cy + dy / vp.zoom),
          zoom: vp.zoom,
        });
      }
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [canPanZoom]);

  // Keyboard Delete/Backspace removes the selected object (or selected Mind Map node) when not typing
  useEffect(() => {
    if (!selectedId || readOnly || textEditor || stickyEditor || mindMapNodeEditor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const currentEl = elements.find((el) => el.id === selectedId);
        if (currentEl?.type === 'mindmap' && selectedMindMapNodeId && selectedMindMapNodeId !== currentEl.root.id) {
          const nextRoot = deleteMindMapNode(currentEl.root, selectedMindMapNodeId);
          if (nextRoot) {
            onUpdateElement({ ...currentEl, root: nextRoot });
            setSelectedMindMapNodeId(nextRoot.id);
            return;
          }
        }
        onRemoveElement(selectedId);
        setSelectedId(null);
        setSelectedMindMapNodeId(null);
      } else if (e.key === 'Escape') {
        setSelectedId(null);
        setSelectedMindMapNodeId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedId,
    selectedMindMapNodeId,
    elements,
    readOnly,
    textEditor,
    stickyEditor,
    mindMapNodeEditor,
    onRemoveElement,
    onUpdateElement,
  ]);

  // Keep canvas pixel resolution sharp and strictly 16:9 across resizes & device auto-rotations
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let settleTimer: number | null = null;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setDisplaySize((prev) =>
          Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
            ? prev
            : { width: rect.width, height: rect.height }
        );
      }
    };

    const handleOrientationShift = () => {
      updateSize();
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(updateSize, 150);
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);
    window.addEventListener('resize', updateSize, { passive: true });
    window.addEventListener('orientationchange', handleOrientationShift, { passive: true });
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener?.('change', handleOrientationShift);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('orientationchange', handleOrientationShift);
      screenOrientation?.removeEventListener?.('change', handleOrientationShift);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, []);

  // Re-render canvas whenever visual state changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(320, Math.round(displaySize.width * dpr));
    const targetH = Math.max(180, Math.round(displaySize.height * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    if (infiniteMode) {
      const { cx, cy, zoom } = viewport;
      const scaleXRatio = targetW / Math.max(1, displaySize.width);
      const scaleYRatio = targetH / Math.max(1, displaySize.height);
      ctx.setTransform(
        scaleXRatio * zoom,
        0,
        0,
        scaleYRatio * zoom,
        scaleXRatio * (displaySize.width / 2 - cx * zoom),
        scaleYRatio * (displaySize.height / 2 - cy * zoom)
      );

      const halfW = displaySize.width / (2 * zoom) + 64;
      const halfH = displaySize.height / (2 * zoom) + 64;

      renderBoardCanvas(ctx, background, elements, {
        liveElement,
        remoteLiveElement,
        localLaserTrail: localLaserTrailRef.current,
        remoteLaserTrail: remoteLaserTrailRef.current,
        laserNow: performance.now(),
        hoveredEraseId: activeTool === 'eraser' ? hoveredEraseId : null,
        editingTextId: textEditor?.id ?? stickyEditor?.id ?? null,
        selectedElementId: !readOnly && activeTool === 'select' ? selectedId : null,
        selectedMindMapNodeId: !readOnly && activeTool === 'select' ? selectedMindMapNodeId : null,
        hiddenElementId: draggingId,
        showTextFrames: !readOnly && activeTool === 'text',
        infiniteWorldRect: {
          minX: cx - halfW,
          maxX: cx + halfW,
          minY: cy - halfH,
          maxY: cy + halfH,
        },
      });
    } else {
      ctx.setTransform(targetW / VIRTUAL_WIDTH, 0, 0, targetH / VIRTUAL_HEIGHT, 0, 0);
      renderBoardCanvas(ctx, background, elements, {
        liveElement,
        remoteLiveElement,
        localLaserTrail: localLaserTrailRef.current,
        remoteLaserTrail: remoteLaserTrailRef.current,
        laserNow: performance.now(),
        hoveredEraseId: activeTool === 'eraser' ? hoveredEraseId : null,
        editingTextId: textEditor?.id ?? stickyEditor?.id ?? null,
        selectedElementId: !readOnly && activeTool === 'select' ? selectedId : null,
        selectedMindMapNodeId: !readOnly && activeTool === 'select' ? selectedMindMapNodeId : null,
        hiddenElementId: draggingId,
        showTextFrames: !readOnly && activeTool === 'text',
      });
    }
    ctx.restore();
  }, [
    background,
    elements,
    liveElement,
    remoteLiveElement,
    hoveredEraseId,
    textEditor?.id,
    stickyEditor?.id,
    selectedId,
    selectedMindMapNodeId,
    draggingId,
    activeTool,
    readOnly,
    infiniteMode,
    viewport,
    displaySize,
    imageRenderTick,
    laserFrameTick,
  ]);

  // Focus textarea when opening text editor
  useEffect(() => {
    if (textEditor && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [textEditor?.id, textEditor?.x, textEditor?.y]);

  // Focus textarea when opening sticky note editor
  useEffect(() => {
    if (stickyEditor && stickyTextareaRef.current) {
      stickyTextareaRef.current.focus();
      const len = stickyTextareaRef.current.value.length;
      stickyTextareaRef.current.setSelectionRange(len, len);
    }
  }, [stickyEditor?.id, stickyEditor?.x, stickyEditor?.y]);

  // Focus input when opening inline Mind Map node editor
  useEffect(() => {
    if (mindMapNodeEditor && mindMapInputRef.current) {
      mindMapInputRef.current.focus();
      mindMapInputRef.current.select();
    }
  }, [mindMapNodeEditor?.elementId, mindMapNodeEditor?.nodeId]);

  const toVirtualCoords = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      if (infiniteMode) {
        const vp = viewportRef.current;
        const sx = clientX - rect.left;
        const sy = clientY - rect.top;
        return {
          x: vp.cx + (sx - rect.width / 2) / vp.zoom,
          y: vp.cy + (sy - rect.height / 2) / vp.zoom,
        };
      }
      const x = ((clientX - rect.left) / rect.width) * VIRTUAL_WIDTH;
      const y = ((clientY - rect.top) / rect.height) * VIRTUAL_HEIGHT;
      return {
        x: Math.max(0, Math.min(VIRTUAL_WIDTH, x)),
        y: Math.max(0, Math.min(VIRTUAL_HEIGHT, y)),
      };
    },
    [infiniteMode]
  );

  const worldToScreenPx = useCallback(
    (wx: number, wy: number) => {
      if (infiniteMode) {
        return {
          x: (wx - viewport.cx) * viewport.zoom + displaySize.width / 2,
          y: (wy - viewport.cy) * viewport.zoom + displaySize.height / 2,
        };
      }
      return {
        x: (wx / VIRTUAL_WIDTH) * displaySize.width,
        y: (wy / VIRTUAL_HEIGHT) * displaySize.height,
      };
    },
    [infiniteMode, viewport, displaySize]
  );

  const commitTextEditor = useCallback(() => {
    if (!textEditor) return;
    const trimmed = textEditor.text.trim();
    if (trimmed) {
      const payload: TextElement = {
        id: textEditor.id || createId('txt'),
        type: 'text',
        x: Math.round(textEditor.x),
        y: Math.round(textEditor.y),
        text: trimmed.slice(0, 1000),
        fontSize: textEditor.fontSize,
        color: textEditor.color,
        size: 4,
        opacity: 1,
      };
      if (textEditor.id) {
        onUpdateElement(payload);
      } else {
        onAddElement(payload);
      }
    } else if (textEditor.id) {
      onRemoveElement(textEditor.id);
    }
    setTextEditor(null);
  }, [onAddElement, onRemoveElement, onUpdateElement, textEditor]);

  const commitStickyEditor = useCallback(() => {
    if (!stickyEditor) return;
    const trimmed = stickyEditor.text.trim();
    if (trimmed) {
      const palette = STICKY_COLORS.find(
        (c) => c.bg.toLowerCase() === stickyEditor.bgColor.toLowerCase()
      );
      const payload: StickyNoteElement = {
        id: stickyEditor.id || createId('stk'),
        type: 'sticky',
        x: Math.round(stickyEditor.x),
        y: Math.round(stickyEditor.y),
        width: stickyEditor.width,
        height: stickyEditor.height,
        text: trimmed.slice(0, 600),
        bgColor: stickyEditor.bgColor,
        color: palette?.text || '#0F172A',
        fontSize: stickyEditor.fontSize,
        size: 2,
        opacity: 1,
      };
      if (stickyEditor.id) {
        onUpdateElement(payload);
      } else {
        onAddElement(payload);
      }
    } else if (stickyEditor.id) {
      onRemoveElement(stickyEditor.id);
    }
    setStickyEditor(null);
  }, [onAddElement, onRemoveElement, onUpdateElement, stickyEditor]);

  const commitMindMapNodeEditor = useCallback(() => {
    if (!mindMapNodeEditor) return;
    const targetEl = elements.find(
      (el): el is MindMapElement => el.id === mindMapNodeEditor.elementId && el.type === 'mindmap'
    );
    if (targetEl) {
      const nextRoot = updateMindMapNodeText(
        targetEl.root,
        mindMapNodeEditor.nodeId,
        mindMapNodeEditor.text
      );
      onUpdateElement({ ...targetEl, root: nextRoot });
    }
    setMindMapNodeEditor(null);
  }, [elements, mindMapNodeEditor, onUpdateElement]);

  const openMindMapNodeEditor = useCallback((mm: MindMapElement, nodeId: string) => {
    const ctx = canvasRef.current?.getContext('2d') || null;
    const layout = computeMindMapLayout(mm, ctx);
    const laidOut = layout.nodes.find((n) => n.nodeId === nodeId);
    const targetNode = findMindMapNode(mm.root, nodeId);
    if (!laidOut || !targetNode) return;
    setMindMapNodeEditor({
      elementId: mm.id,
      nodeId,
      text: targetNode.text,
      wx: laidOut.x,
      wy: laidOut.y,
      width: Math.max(180, laidOut.width),
    });
  }, []);

  const openEditorForElement = useCallback(
    (el: CanvasElement, mindMapNodeId?: string) => {
      if (el.type === 'text') {
        setTextEditor({
          id: el.id,
          x: el.x,
          y: el.y,
          text: el.text,
          color: el.color,
          fontSize: el.fontSize,
        });
      } else if (el.type === 'sticky') {
        setStickyEditor({
          id: el.id,
          x: el.x,
          y: el.y,
          width: el.width,
          height: el.height,
          text: el.text,
          bgColor: el.bgColor,
          fontSize: el.fontSize,
        });
      } else if (el.type === 'mindmap') {
        openMindMapNodeEditor(el, mindMapNodeId || el.root.id);
      }
    },
    [openMindMapNodeEditor]
  );

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedId) return;
    const found = elements.find((el) => el.id === selectedId);
    if (!found) return;
    const ctx = canvasRef.current?.getContext('2d') || null;
    const offset = found.type === 'mindmap' ? 42 : 28;
    const moved = translateElement(found, offset, offset, ctx, infiniteMode);
    const clone: CanvasElement = {
      ...moved,
      id: createId(
        found.type === 'sticky'
          ? 'stk'
          : found.type === 'text'
          ? 'txt'
          : found.type === 'mindmap'
          ? 'mm'
          : 'el'
      ),
    };
    onAddElement(clone);
    setSelectedId(clone.id);
    if (clone.type === 'mindmap') {
      setSelectedMindMapNodeId(clone.root.id);
    }
  }, [elements, infiniteMode, onAddElement, selectedId]);

  const handleRecolorSelectedSticky = useCallback(
    (bg: string) => {
      if (!selectedId) return;
      const found = elements.find(
        (el): el is StickyNoteElement => el.id === selectedId && el.type === 'sticky'
      );
      if (!found) return;
      const palette = STICKY_COLORS.find((c) => c.bg.toLowerCase() === bg.toLowerCase());
      onUpdateElement({
        ...found,
        bgColor: bg,
        color: palette?.text || '#0F172A',
      });
    },
    [elements, onUpdateElement, selectedId]
  );

  const handleResizeSelectedImage = useCallback(
    (scaleFactor: number) => {
      if (!selectedId) return;
      const found = elements.find(
        (el): el is ImageElement => el.id === selectedId && el.type === 'image'
      );
      if (!found) return;
      const aspect =
        found.naturalWidth && found.naturalHeight
          ? found.naturalWidth / found.naturalHeight
          : found.width / Math.max(1, found.height);
      const maxW = infiniteMode ? 1960 : VIRTUAL_WIDTH - 32;
      const maxH = infiniteMode ? 1960 : VIRTUAL_HEIGHT - 32;
      let nextW = Math.round(found.width * scaleFactor);
      let nextH = Math.round(nextW / Math.max(0.1, aspect));

      if (nextW > maxW) {
        nextW = maxW;
        nextH = Math.round(nextW / Math.max(0.1, aspect));
      }
      if (nextH > maxH) {
        nextH = maxH;
        nextW = Math.round(nextH * Math.max(0.1, aspect));
      }
      if (nextW < 120) {
        nextW = 120;
        nextH = Math.max(60, Math.round(nextW / Math.max(0.1, aspect)));
      }
      if (nextH < 80) {
        nextH = 80;
        nextW = Math.max(100, Math.round(nextH * Math.max(0.1, aspect)));
      }

      const cx = found.x + found.width / 2;
      const cy = found.y + found.height / 2;
      const nextX = infiniteMode
        ? Math.round(cx - nextW / 2)
        : Math.max(16, Math.min(VIRTUAL_WIDTH - nextW - 16, Math.round(cx - nextW / 2)));
      const nextY = infiniteMode
        ? Math.round(cy - nextH / 2)
        : Math.max(16, Math.min(VIRTUAL_HEIGHT - nextH - 16, Math.round(cy - nextH / 2)));

      onUpdateElement({
        ...found,
        x: nextX,
        y: nextY,
        width: nextW,
        height: nextH,
      });
    },
    [elements, infiniteMode, onUpdateElement, selectedId]
  );

  // Zoom / Fit helpers for NotebookLM-style bottom-right controls
  const handleZoomByFactor = useCallback((factor: number) => {
    const emit = onViewportChangeRef.current;
    if (!emit) return;
    const vp = viewportRef.current;
    const nextZoom = clampZoom(vp.zoom * factor);
    emit({ ...vp, zoom: nextZoom }, true);
  }, []);

  const handleFitAllInfinite = useCallback(() => {
    const emit = onViewportChangeRef.current;
    if (!emit) return;
    const ctx = canvasRef.current?.getContext('2d') || null;
    const bbox = computeElementsBoundingBox(elements, ctx);
    if (!bbox) {
      emit({ ...DEFAULT_INFINITE_VIEWPORT }, true);
      return;
    }
    const pad = 96;
    const availW = Math.max(200, displaySize.width - pad);
    const availH = Math.max(160, displaySize.height - pad);
    const fitZoom = clampZoom(
      Math.min(1.25, Math.max(0.28, Math.min(availW / bbox.width, availH / bbox.height)))
    );
    emit(
      {
        cx: Math.round(bbox.x + bbox.width / 2),
        cy: Math.round(bbox.y + bbox.height / 2),
        zoom: fitZoom,
      },
      true
    );
  }, [displaySize.height, displaySize.width, elements]);

  const handleResetZoom100 = useCallback(() => {
    const emit = onViewportChangeRef.current;
    if (!emit) return;
    const vp = viewportRef.current;
    if (Math.abs(vp.zoom - 1) < 0.03) {
      handleFitAllInfinite();
    } else {
      emit({ ...vp, zoom: 1 }, true);
    }
  }, [handleFitAllInfinite]);

  const handleDragOverCanvas = (e: React.DragEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const hasFiles = Array.from(e.dataTransfer?.types || []).includes('Files');
    if (!hasFiles) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragOverImage) setIsDragOverImage(true);
  };

  const handleDragLeaveCanvas = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragOverImage(false);
  };

  const handleDropOnCanvas = async (e: React.DragEvent<HTMLDivElement>) => {
    if (readOnly) return;
    e.preventDefault();
    setIsDragOverImage(false);
    const files = Array.from(e.dataTransfer?.files || []);
    const imgFile = files.find((f) => f.type.startsWith('image/'));
    if (!imgFile) return;

    try {
      const dropPt = toVirtualCoords(e.clientX, e.clientY);
      const imgEl = await createImageElementFromBlob(imgFile, {
        centerX: dropPt.x,
        centerY: dropPt.y,
        infiniteMode,
      });
      onAddElement(imgEl);
      onNotice?.('Gambar disisipkan — coret langsung di atasnya atau pilih untuk geser/ubah ukuran');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Gagal memuat gambar');
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // 2-Finger Touch Pinch-Zoom & Pan on Tablet / HP in Infinite Canvas
    if (canPanZoom && e.pointerType === 'touch') {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        // Cancel any in-progress 1-finger stroke/drag cleanly before pinching
        isDrawingRef.current = false;
        draftElementRef.current = null;
        draggingObjectRef.current = null;
        panStateRef.current = null;
        clearHoldSnapTimer();
        setLiveElement(null);
        setDraggingId(null);
        onEmitLiveStroke(null, true);

        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        pinchStateRef.current = {
          startDist: dist,
          startMidX: (pts[0].x + pts[1].x) / 2,
          startMidY: (pts[0].y + pts[1].y) / 2,
          startViewport: { ...viewportRef.current },
        };
        setIsPanning(true);
        return;
      }
    }

    // Audience Viewer local pan in Infinite Canvas
    if (readOnly) {
      if (canPanZoom && (e.button === 0 || e.button === 1 || e.pointerType !== 'mouse')) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        panStateRef.current = {
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startCx: viewportRef.current.cx,
          startCy: viewportRef.current.cy,
        };
        setIsPanning(true);
      }
      return;
    }

    // Middle mouse button pan in Infinite Canvas (works in any tool!)
    if (canPanZoom && e.button === 1 && e.pointerType === 'mouse') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      panStateRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCx: viewportRef.current.cx,
        startCy: viewportRef.current.cy,
      };
      setIsPanning(true);
      return;
    }

    if (e.button !== 0 && e.pointerType === 'mouse') return;

    // Commit any active floating editors before starting a new interaction
    if (textEditor) {
      commitTextEditor();
    }
    if (stickyEditor) {
      commitStickyEditor();
    }
    if (mindMapNodeEditor) {
      commitMindMapNodeEditor();
    }

    const pt = toVirtualCoords(e.clientX, e.clientY);
    const ctx = canvasRef.current?.getContext('2d') || null;
    const hitTolerance = infiniteMode
      ? Math.max(12, Math.round(18 / viewportRef.current.zoom))
      : 18;

    // Interactive Mind Map `<` / `>` Collapse/Expand Chevron Click (works in Select & Hand tools!)
    if ((activeTool === 'select' || activeTool === 'hand') && !isSpacePanningRef.current) {
      for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (el.type !== 'mindmap') continue;
        const mmHit = hitTestMindMap(el, pt.x, pt.y, ctx);
        if (mmHit?.kind === 'toggle') {
          const nextRoot = toggleMindMapNodeCollapse(el.root, mmHit.nodeId);
          onUpdateElement({ ...el, root: nextRoot });
          return;
        }
      }
    }

    // HAND TOOL or SPACEBAR HOLD: Smooth Infinite Canvas Pan
    if (canPanZoom && (activeTool === 'hand' || isSpacePanningRef.current)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      panStateRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCx: viewportRef.current.cx,
        startCy: viewportRef.current.cy,
      };
      setIsPanning(true);
      return;
    }

    if (activeTool === 'hand') {
      return;
    }

    // SELECT / MOVE TOOL: grab and drag any object (stroke, shape, ellipse, text, sticky, image, mindmap)
    if (activeTool === 'select') {
      const hitId = findHitElementId(elements, pt.x, pt.y, ctx, hitTolerance, undefined, true);
      if (!hitId) {
        setSelectedId(null);
        setSelectedMindMapNodeId(null);
        return;
      }
      const found = elements.find((el) => el.id === hitId);
      if (!found) return;

      const wasAlreadySelected = selectedId === found.id;
      let hitMindMapNodeId: string | undefined;
      let sameMindMapNode = false;

      if (found.type === 'mindmap') {
        const mmHit = hitTestMindMap(found, pt.x, pt.y, ctx);
        hitMindMapNodeId = mmHit?.nodeId || found.root.id;
        sameMindMapNode = wasAlreadySelected && selectedMindMapNodeId === hitMindMapNodeId;
        setSelectedMindMapNodeId(hitMindMapNodeId);
      } else {
        setSelectedMindMapNodeId(null);
      }

      setSelectedId(found.id);
      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
      draggingObjectRef.current = {
        original: found,
        startX: pt.x,
        startY: pt.y,
        moved: false,
        wasAlreadySelected,
        openEditorOnTap:
          found.type === 'mindmap'
            ? sameMindMapNode
            : wasAlreadySelected && (found.type === 'text' || found.type === 'sticky'),
        mindMapNodeId: hitMindMapNodeId,
      };
      return;
    }

    // TEXT TOOL
    if (activeTool === 'text') {
      const hitTextId = findHitElementId(elements, pt.x, pt.y, ctx, 14, 'text');
      if (hitTextId) {
        const found = elements.find(
          (el): el is TextElement => el.id === hitTextId && el.type === 'text'
        );
        if (found) {
          e.currentTarget.setPointerCapture(e.pointerId);
          activePointerIdRef.current = e.pointerId;
          draggingObjectRef.current = {
            original: found,
            startX: pt.x,
            startY: pt.y,
            moved: false,
            wasAlreadySelected: true,
            openEditorOnTap: true,
          };
          return;
        }
      }

      setTextEditor({
        id: null,
        x: infiniteMode ? Math.round(pt.x) : Math.max(16, Math.min(pt.x, VIRTUAL_WIDTH - 240)),
        y: infiniteMode ? Math.round(pt.y) : Math.max(16, Math.min(pt.y, VIRTUAL_HEIGHT - 80)),
        text: '',
        color,
        fontSize: TEXT_SIZES[fontSize].px,
      });
      return;
    }

    // STICKY NOTE TOOL
    if (activeTool === 'sticky') {
      const hitStickyId = findHitElementId(elements, pt.x, pt.y, ctx, 12, 'sticky');
      if (hitStickyId) {
        const found = elements.find(
          (el): el is StickyNoteElement => el.id === hitStickyId && el.type === 'sticky'
        );
        if (found) {
          e.currentTarget.setPointerCapture(e.pointerId);
          activePointerIdRef.current = e.pointerId;
          draggingObjectRef.current = {
            original: found,
            startX: pt.x,
            startY: pt.y,
            moved: false,
            wasAlreadySelected: true,
            openEditorOnTap: true,
          };
          return;
        }
      }

      const sx = infiniteMode
        ? pt.x - DEFAULT_STICKY_WIDTH / 2
        : Math.max(
            16,
            Math.min(pt.x - DEFAULT_STICKY_WIDTH / 2, VIRTUAL_WIDTH - DEFAULT_STICKY_WIDTH - 16)
          );
      const sy = infiniteMode
        ? pt.y - DEFAULT_STICKY_HEIGHT / 2
        : Math.max(
            16,
            Math.min(pt.y - DEFAULT_STICKY_HEIGHT / 2, VIRTUAL_HEIGHT - DEFAULT_STICKY_HEIGHT - 16)
          );
      setStickyEditor({
        id: null,
        x: Math.round(sx),
        y: Math.round(sy),
        width: DEFAULT_STICKY_WIDTH,
        height: DEFAULT_STICKY_HEIGHT,
        text: '',
        bgColor: stickyColor,
        fontSize: 22,
      });
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerIdRef.current = e.pointerId;
    isDrawingRef.current = true;

    if (activeTool === 'eraser') {
      erasedInDragRef.current.clear();
      const hitId = findHitElementId(elements, pt.x, pt.y, ctx, hitTolerance + 2);
      if (hitId) {
        erasedInDragRef.current.add(hitId);
        onRemoveElement(hitId);
      }
      return;
    }

    if (activeTool === 'laser') {
      const now = performance.now();
      const sx = roundCoord(pt.x);
      const sy = roundCoord(pt.y);
      localLaserTrailRef.current = [{ x: sx, y: sy, t: now }];
      const laserEl: LaserElement = {
        id: createId('lsr'),
        type: 'laser',
        color: '#EF4444',
        size: 10,
        opacity: 1,
        points: [sx, sy],
        updatedAtMs: Date.now(),
      };
      draftElementRef.current = laserEl;
      ensureLaserLoop();
      onEmitLiveStroke(laserEl, true);
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      clearHoldSnapTimer();
      dismissSnapBanner();
      holdSnappedModeRef.current = 'none';
      holdSnappedLabelRef.current = null;
      rawPointsBeforeSnapRef.current = null;

      const widthCfg = STROKE_WIDTHS[strokeSize];
      const strokeSizePx = activeTool === 'pen' ? widthCfg.pen : widthCfg.highlighter;
      const strokeOpacity = activeTool === 'highlighter' ? 0.32 : 1;
      originalStrokeMetaRef.current = {
        type: activeTool,
        color,
        size: strokeSizePx,
        opacity: strokeOpacity,
      };

      const stroke: StrokeElement = {
        id: createId(activeTool === 'pen' ? 'pen' : 'hl'),
        type: activeTool,
        color,
        size: strokeSizePx,
        opacity: strokeOpacity,
        points: [roundCoord(pt.x), roundCoord(pt.y)],
      };
      draftElementRef.current = stroke;
      setLiveElement(stroke);
      onEmitLiveStroke(stroke, true);
      return;
    }

    if (
      activeTool !== 'line' &&
      activeTool !== 'arrow' &&
      activeTool !== 'rect' &&
      activeTool !== 'ellipse'
    ) {
      return;
    }

    // Vector Shapes: line, arrow, rect, ellipse
    const shape: ShapeElement = {
      id: createId('shp'),
      type: activeTool,
      color,
      size: STROKE_WIDTHS[strokeSize].pen + 1,
      opacity: 1,
      x1: Math.round(pt.x),
      y1: Math.round(pt.y),
      x2: Math.round(pt.x),
      y2: Math.round(pt.y),
    };
    draftElementRef.current = shape;
    setLiveElement(shape);
    onEmitLiveStroke(shape, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // 2-Finger Touch Pinch-Zoom & Pan in Infinite Canvas
    if (canPanZoom && e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinchStateRef.current && activeTouchesRef.current.size >= 2) {
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const pinch = pinchStateRef.current;
        const nextZoom = clampZoom(pinch.startViewport.zoom * (dist / pinch.startDist));
        const dxScreen = midX - pinch.startMidX;
        const dyScreen = midY - pinch.startMidY;
        const emit = onViewportChangeRef.current;
        if (emit) {
          emit({
            cx: Math.round(pinch.startViewport.cx - dxScreen / nextZoom),
            cy: Math.round(pinch.startViewport.cy - dyScreen / nextZoom),
            zoom: nextZoom,
          });
        }
        return;
      }
    }

    // Active Canvas Pan (Hand Tool / Space+Drag / Middle Mouse / Viewer Pan)
    if (panStateRef.current && panStateRef.current.pointerId === e.pointerId) {
      const pan = panStateRef.current;
      const zoom = viewportRef.current.zoom;
      const dx = e.clientX - pan.startClientX;
      const dy = e.clientY - pan.startClientY;
      onViewportChangeRef.current?.({
        cx: Math.round(pan.startCx - dx / zoom),
        cy: Math.round(pan.startCy - dy / zoom),
        zoom,
      });
      return;
    }

    if (readOnly) return;

    const pt = toVirtualCoords(e.clientX, e.clientY);
    const ctx = canvasRef.current?.getContext('2d') || null;
    const hitTolerance = infiniteMode
      ? Math.max(12, Math.round(18 / viewportRef.current.zoom))
      : 18;

    // Hover feedback for Eraser when not pressing
    if (!isDrawingRef.current && !draggingObjectRef.current) {
      if (activeTool === 'eraser') {
        const hitId = findHitElementId(elements, pt.x, pt.y, ctx, hitTolerance);
        setHoveredEraseId(hitId);
      } else if (hoveredEraseId) {
        setHoveredEraseId(null);
      }
      return;
    }

    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
      return;
    }

    // Dragging an existing object (Select, Text, Sticky, or MindMap)
    if (draggingObjectRef.current) {
      const drag = draggingObjectRef.current;
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 4.5) {
        drag.moved = true;
        setDraggingId(drag.original.id);
      }
      if (drag.moved) {
        let movedObj: CanvasElement;
        if (
          drag.original.type === 'mindmap' &&
          drag.mindMapNodeId &&
          drag.mindMapNodeId !== drag.original.root.id
        ) {
          // Dragging any branch/leaf card moves that card/branch dynamically while parent & siblings stay put
          // (Hold Alt while dragging a branch card to move ONLY that single card without its children)
          const nextRoot = offsetMindMapNode(
            drag.original.root,
            drag.mindMapNodeId,
            dx,
            dy,
            e.altKey
          );
          movedObj = { ...drag.original, root: nextRoot };
        } else {
          // Dragging Root node (or any other element) moves the whole object
          movedObj = translateElement(drag.original, dx, dy, ctx, infiniteMode);
        }
        draftElementRef.current = movedObj;
        setLiveElement(movedObj);
        onEmitLiveStroke(movedObj);
      }
      return;
    }

    if (activeTool === 'eraser') {
      const hitId = findHitElementId(elements, pt.x, pt.y, ctx, hitTolerance + 2);
      setHoveredEraseId(hitId);
      if (hitId && !erasedInDragRef.current.has(hitId)) {
        erasedInDragRef.current.add(hitId);
        onRemoveElement(hitId);
      }
      return;
    }

    const draft = draftElementRef.current;
    if (!draft) return;

    // Ephemeral Glowing Laser Pointer (streams live, fades smoothly, never saved to board)
    if (draft.type === 'laser') {
      const nativeEvt = e.nativeEvent as PointerEvent;
      const rawCoalesced =
        typeof nativeEvt.getCoalescedEvents === 'function'
          ? nativeEvt.getCoalescedEvents()
          : null;
      const events = rawCoalesced && rawCoalesced.length > 0 ? rawCoalesced : [nativeEvt];
      const now = performance.now();
      const trail = localLaserTrailRef.current;
      let added = false;

      for (const ce of events) {
        const cPt = toVirtualCoords(ce.clientX, ce.clientY);
        const rx = roundCoord(cPt.x);
        const ry = roundCoord(cPt.y);
        const last = trail[trail.length - 1];
        if (!last || Math.hypot(rx - last.x, ry - last.y) >= 2) {
          trail.push({ x: rx, y: ry, t: now });
          added = true;
        }
      }

      if (!added) return;
      if (trail.length > 72) {
        localLaserTrailRef.current = trail.slice(-72);
      }
      ensureLaserLoop();

      const recentSlice = localLaserTrailRef.current.slice(-18);
      const flatPts: number[] = [];
      for (const p of recentSlice) {
        flatPts.push(p.x, p.y);
      }
      const updatedLaser: LaserElement = {
        ...draft,
        points: flatPts,
        updatedAtMs: Date.now(),
      };
      draftElementRef.current = updatedLaser;
      onEmitLiveStroke(updatedLaser);
      return;
    }

    // Hold-to-Snap active modes: live line endpoint steering or locked closed shape
    if (holdSnappedModeRef.current === 'line' && draft.type === 'line') {
      const snappedEnd = snapLineEndpointAngle({ x: draft.x1, y: draft.y1 }, pt);
      const updated: ShapeElement = {
        ...draft,
        x2: snappedEnd.x,
        y2: snappedEnd.y,
      };
      draftElementRef.current = updated;
      setLiveElement(updated);
      onEmitLiveStroke(updated);
      return;
    }

    if (holdSnappedModeRef.current === 'shape') {
      // Keep snapped circle/ellipse/rect steady until pointer is lifted
      return;
    }

    if (draft.type === 'pen' || draft.type === 'highlighter') {
      const nativeEvt = e.nativeEvent as PointerEvent;
      const rawCoalesced =
        typeof nativeEvt.getCoalescedEvents === 'function'
          ? nativeEvt.getCoalescedEvents()
          : null;
      const events = rawCoalesced && rawCoalesced.length > 0 ? rawCoalesced : [nativeEvt];
      const nextPts = [...draft.points];
      let added = false;

      for (const ce of events) {
        const cPt = toVirtualCoords(ce.clientX, ce.clientY);
        if (appendFreehandPoint(nextPts, cPt.x, cPt.y, smoothWriting)) {
          added = true;
        }
      }

      if (!added) return;

      const updated: StrokeElement = { ...draft, points: nextPts };
      draftElementRef.current = updated;
      setLiveElement(updated);
      onEmitLiveStroke(updated);

      // Hold-to-Snap: reset 380ms stillness timer on movement when shapeSnap is active
      if (shapeSnapRef.current) {
        clearHoldSnapTimer();
        holdSnapTimerRef.current = window.setTimeout(() => {
          holdSnapTimerRef.current = null;
          if (!isDrawingRef.current || holdSnappedModeRef.current !== 'none') return;
          const current = draftElementRef.current;
          if (!current || (current.type !== 'pen' && current.type !== 'highlighter')) return;

          const detected = detectAndSnapShape(current.points, true);
          if (!detected) return;

          rawPointsBeforeSnapRef.current = current.points.slice();
          const isHl = current.type === 'highlighter';
          const snappedShape: ShapeElement = {
            id: current.id,
            type: detected.type,
            color: current.color,
            size: current.size,
            opacity: isHl ? 0.32 : current.opacity,
            ...(isHl ? { isHighlight: true } : {}),
            x1: detected.x1,
            y1: detected.y1,
            x2: detected.x2,
            y2: detected.y2,
            ...(typeof detected.x3 === 'number' && typeof detected.y3 === 'number'
              ? { x3: detected.x3, y3: detected.y3 }
              : {}),
          };

          holdSnappedModeRef.current = detected.type === 'line' ? 'line' : 'shape';
          holdSnappedLabelRef.current = detected.label;
          draftElementRef.current = snappedShape;
          setLiveElement(snappedShape);
          onEmitLiveStroke(snappedShape, true);
        }, 380);
      }
      return;
    }

    if (
      draft.type === 'line' ||
      draft.type === 'arrow' ||
      draft.type === 'rect' ||
      draft.type === 'ellipse'
    ) {
      let x2 = roundCoord(pt.x);
      let y2 = roundCoord(pt.y);

      // Manual line tool: auto-lock horizontal/vertical within ±7.5° when length >= 16px
      if (draft.type === 'line') {
        const snappedEnd = snapLineEndpointAngle({ x: draft.x1, y: draft.y1 }, pt);
        x2 = snappedEnd.x;
        y2 = snappedEnd.y;
      }

      // Shift-constrain: perfect circle/square for ellipse/rect
      if (e.shiftKey && (draft.type === 'rect' || draft.type === 'ellipse')) {
        const dx = x2 - draft.x1;
        const dy = y2 - draft.y1;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        const rawX2 = draft.x1 + Math.sign(dx || 1) * side;
        const rawY2 = draft.y1 + Math.sign(dy || 1) * side;
        x2 = infiniteMode ? roundCoord(rawX2) : roundCoord(Math.max(0, Math.min(VIRTUAL_WIDTH, rawX2)));
        y2 = infiniteMode ? roundCoord(rawY2) : roundCoord(Math.max(0, Math.min(VIRTUAL_HEIGHT, rawY2)));
      }

      const updated: ShapeElement = {
        ...draft,
        x2,
        y2,
      };
      draftElementRef.current = updated;
      setLiveElement(updated);
      onEmitLiveStroke(updated);
    }
  };

  const finishInteraction = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Release touch tracking & pinch-zoom cleanly
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
      if (pinchStateRef.current && activeTouchesRef.current.size < 2) {
        pinchStateRef.current = null;
        setIsPanning(false);
        onViewportChangeRef.current?.({ ...viewportRef.current }, true);
      }
    }

    // Finish active pan
    if (panStateRef.current && panStateRef.current.pointerId === e.pointerId) {
      panStateRef.current = null;
      setIsPanning(false);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      onViewportChangeRef.current?.({ ...viewportRef.current }, true);
      return;
    }

    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
      return;
    }

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    // Finish object drag OR open inline editor on tap
    if (draggingObjectRef.current) {
      const drag = draggingObjectRef.current;
      draggingObjectRef.current = null;
      activePointerIdRef.current = null;
      setDraggingId(null);

      if (drag.moved && draftElementRef.current) {
        const moved = draftElementRef.current;
        draftElementRef.current = null;
        setLiveElement(null);
        onEmitLiveStroke(null, true);
        onUpdateElement(moved);
      } else if (drag.openEditorOnTap) {
        openEditorForElement(drag.original, drag.mindMapNodeId);
      }
      return;
    }

    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    activePointerIdRef.current = null;
    clearHoldSnapTimer();

    const snappedMode = holdSnappedModeRef.current;
    const snappedLabel = holdSnappedLabelRef.current;
    const rawBeforeSnap = rawPointsBeforeSnapRef.current;
    const origMeta = originalStrokeMetaRef.current;

    holdSnappedModeRef.current = 'none';
    holdSnappedLabelRef.current = null;
    rawPointsBeforeSnapRef.current = null;
    originalStrokeMetaRef.current = null;

    const draft = draftElementRef.current;
    draftElementRef.current = null;
    setLiveElement(null);
    onEmitLiveStroke(null, true);

    if (!draft) return;

    // 0. Ephemeral Laser Pointer: never commit to board elements or Undo history
    if (draft.type === 'laser') {
      return;
    }

    // 1. If already snapped via Hold-to-Snap, commit snapped shape & offer "Kembalikan Asli"
    if (snappedMode !== 'none') {
      onAddElement(draft);
      if (rawBeforeSnap && origMeta && snappedLabel) {
        const restoredPts = finalizeFreehandPoints(
          rawBeforeSnap,
          null,
          null,
          smoothWritingRef.current
        );
        const originalStroke: StrokeElement = {
          id: draft.id,
          type: origMeta.type,
          color: origMeta.color,
          size: origMeta.size,
          opacity: origMeta.opacity,
          points: restoredPts,
        };
        showSnapBanner(draft.id, snappedLabel, originalStroke);
      }
      return;
    }

    // 2. Freehand stroke (pen / highlighter): try Quick-Snap on pointerUp, else normal Opsi 1 smoothing
    if (draft.type === 'pen' || draft.type === 'highlighter') {
      const captureEnd = e.type === 'pointerup';
      const endPt = captureEnd ? toVirtualCoords(e.clientX, e.clientY) : null;
      const finalPoints = finalizeFreehandPoints(
        draft.points,
        endPt ? endPt.x : null,
        endPt ? endPt.y : null,
        smoothWriting
      );

      if (shapeSnapRef.current && captureEnd) {
        const quickDetected = detectAndSnapShape(finalPoints, false);
        if (quickDetected) {
          const isHl = draft.type === 'highlighter';
          const snappedShape: ShapeElement = {
            id: draft.id,
            type: quickDetected.type,
            color: draft.color,
            size: draft.size,
            opacity: isHl ? 0.32 : draft.opacity,
            ...(isHl ? { isHighlight: true } : {}),
            x1: quickDetected.x1,
            y1: quickDetected.y1,
            x2: quickDetected.x2,
            y2: quickDetected.y2,
            ...(typeof quickDetected.x3 === 'number' && typeof quickDetected.y3 === 'number'
              ? { x3: quickDetected.x3, y3: quickDetected.y3 }
              : {}),
          };
          const originalStroke: StrokeElement = {
            ...draft,
            points: finalPoints,
          };
          onAddElement(snappedShape);
          showSnapBanner(snappedShape.id, quickDetected.label, originalStroke);
          return;
        }
      }

      onAddElement({
        ...draft,
        points: finalPoints,
      });
      return;
    }

    if (
      draft.type === 'line' ||
      draft.type === 'arrow' ||
      draft.type === 'rect' ||
      draft.type === 'ellipse'
    ) {
      if (Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) < 6) {
        return; // Ignore accidental micro-clicks on shapes
      }
    }

    onAddElement(draft);
  };

  const selectedElement = useMemo(() => {
    if (!selectedId || activeTool !== 'select' || readOnly || draggingId) return null;
    return elements.find((el) => el.id === selectedId) || null;
  }, [selectedId, activeTool, readOnly, draggingId, elements]);

  const selectedMindMapNodeInfo = useMemo(() => {
    if (!selectedElement || selectedElement.type !== 'mindmap') return null;
    const ctx = canvasRef.current?.getContext('2d') || null;
    const layout = computeMindMapLayout(selectedElement, ctx);
    const targetNodeId = selectedMindMapNodeId || selectedElement.root.id;
    const laidOut = layout.nodes.find((n) => n.nodeId === targetNodeId) || layout.nodes[0];
    if (!laidOut) return null;
    return {
      element: selectedElement,
      laidOut,
      isRoot: laidOut.nodeId === selectedElement.root.id,
      hasCustomOffsets: hasMindMapCustomOffsets(selectedElement.root),
    };
  }, [selectedElement, selectedMindMapNodeId]);

  const selectedBounds = useMemo(() => {
    if (!selectedElement) return null;
    if (selectedMindMapNodeInfo) {
      const n = selectedMindMapNodeInfo.laidOut;
      return { x: n.x, y: n.y, width: n.width, height: n.height };
    }
    const ctx = canvasRef.current?.getContext('2d') || null;
    return getElementBounds(selectedElement, ctx);
  }, [selectedElement, selectedMindMapNodeInfo]);

  const cursorClass = isPanning
    ? 'cursor-grabbing'
    : canPanZoom && (readOnly || activeTool === 'hand' || isSpacePanning)
    ? 'cursor-grab'
    : readOnly
    ? 'cursor-default'
    : activeTool === 'select'
    ? draggingId
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : activeTool === 'text'
    ? 'cursor-text'
    : activeTool === 'sticky' || activeTool === 'eraser'
    ? 'cursor-pointer'
    : 'cursor-crosshair';

  const scaleX = displaySize.width / VIRTUAL_WIDTH;
  const scaleY = displaySize.height / VIRTUAL_HEIGHT;
  const effectiveScale = infiniteMode ? viewport.zoom : Math.min(scaleX, scaleY);

  // Position floating action toolbar cleanly above (or below if near top) of selected element/node
  const selectionBarPos = useMemo(() => {
    if (!selectedBounds) return null;
    const topCenter = worldToScreenPx(
      selectedBounds.x + selectedBounds.width / 2,
      selectedBounds.y
    );
    const bottomCenter = worldToScreenPx(
      selectedBounds.x + selectedBounds.width / 2,
      selectedBounds.y + selectedBounds.height
    );
    const clampedLeft = Math.max(
      140,
      Math.min(displaySize.width - 140, Math.round(topCenter.x))
    );
    const placeBelow = topCenter.y < 64;
    const rawTop = placeBelow ? bottomCenter.y + 12 : topCenter.y - 12;
    const clampedTop = Math.max(12, Math.min(displaySize.height - 54, Math.round(rawTop)));
    return { left: `${clampedLeft}px`, top: `${clampedTop}px`, placeBelow };
  }, [selectedBounds, worldToScreenPx, displaySize.width, displaySize.height]);

  // Mind Map node action handlers
  const handleAddMindMapChild = () => {
    if (!selectedMindMapNodeInfo) return;
    const { element, laidOut } = selectedMindMapNodeInfo;
    const { root: nextRoot, newNodeId } = addMindMapChildNode(
      element.root,
      laidOut.nodeId,
      'Subtopik Baru'
    );
    const updatedEl: MindMapElement = { ...element, root: nextRoot };
    onUpdateElement(updatedEl);
    setSelectedMindMapNodeId(newNodeId);
    openMindMapNodeEditor(updatedEl, newNodeId);
  };

  const handleAddMindMapSibling = () => {
    if (!selectedMindMapNodeInfo || selectedMindMapNodeInfo.isRoot) return;
    const { element, laidOut } = selectedMindMapNodeInfo;
    const { root: nextRoot, newNodeId } = addMindMapSiblingNode(
      element.root,
      laidOut.nodeId,
      'Topik Baru'
    );
    if (!newNodeId) return;
    const updatedEl: MindMapElement = { ...element, root: nextRoot };
    onUpdateElement(updatedEl);
    setSelectedMindMapNodeId(newNodeId);
    openMindMapNodeEditor(updatedEl, newNodeId);
  };

  const handleToggleMindMapSelectedCollapse = () => {
    if (!selectedMindMapNodeInfo) return;
    const { element, laidOut } = selectedMindMapNodeInfo;
    const nextRoot = toggleMindMapNodeCollapse(element.root, laidOut.nodeId);
    onUpdateElement({ ...element, root: nextRoot });
  };

  const handleDeleteSelectedObjectOrNode = () => {
    if (!selectedElement) return;
    if (selectedMindMapNodeInfo && !selectedMindMapNodeInfo.isRoot) {
      const { element, laidOut } = selectedMindMapNodeInfo;
      const nextRoot = deleteMindMapNode(element.root, laidOut.nodeId);
      if (nextRoot) {
        onUpdateElement({ ...element, root: nextRoot });
        setSelectedMindMapNodeId(laidOut.parentId || nextRoot.id);
        return;
      }
    }
    onRemoveElement(selectedElement.id);
    setSelectedId(null);
    setSelectedMindMapNodeId(null);
  };

  const textEditorScreenPos = useMemo(() => {
    if (!textEditor) return null;
    const pos = worldToScreenPx(textEditor.x, textEditor.y);
    return {
      left: Math.max(12, Math.min(displaySize.width - 230, Math.round(pos.x))),
      top: Math.max(12, Math.min(displaySize.height - 120, Math.round(pos.y))),
    };
  }, [textEditor, worldToScreenPx, displaySize.width, displaySize.height]);

  const stickyEditorScreenPos = useMemo(() => {
    if (!stickyEditor) return null;
    const pos = worldToScreenPx(stickyEditor.x, stickyEditor.y);
    return {
      left: Math.max(12, Math.min(displaySize.width - 230, Math.round(pos.x))),
      top: Math.max(12, Math.min(displaySize.height - 170, Math.round(pos.y))),
    };
  }, [stickyEditor, worldToScreenPx, displaySize.width, displaySize.height]);

  const mindMapEditorScreenPos = useMemo(() => {
    if (!mindMapNodeEditor) return null;
    const pos = worldToScreenPx(mindMapNodeEditor.wx, mindMapNodeEditor.wy);
    return {
      left: Math.max(12, Math.min(displaySize.width - 270, Math.round(pos.x))),
      top: Math.max(12, Math.min(displaySize.height - 96, Math.round(pos.y))),
    };
  }, [mindMapNodeEditor, worldToScreenPx, displaySize.width, displaySize.height]);

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOverCanvas}
      onDragLeave={handleDragLeaveCanvas}
      onDrop={(e) => void handleDropOnCanvas(e)}
      className={
        infiniteMode
          ? 'relative w-full h-full rounded-xl overflow-hidden shadow-md border border-slate-300/80 bg-white select-none'
          : 'relative w-full aspect-[16/9] max-h-full rounded-xl overflow-hidden shadow-md border border-slate-300/80 bg-white select-none'
      }
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishInteraction}
        onPointerCancel={finishInteraction}
        className={`block w-full h-full board-touch-surface ${cursorClass}`}
      />

      {/* Drag-and-Drop Image Overlay */}
      {isDragOverImage && !readOnly && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-teal-950/35 backdrop-blur-[2px] border-4 border-dashed border-teal-400 rounded-xl">
          <div className="flex items-center gap-2.5 rounded-2xl bg-slate-900/95 text-white px-5 py-3 shadow-2xl border border-teal-400/50">
            <ImagePlus className="w-5 h-5 text-teal-400 shrink-0" />
            <span className="text-sm font-bold">
              Lepaskan gambar di sini untuk disisipkan ke papan
            </span>
          </div>
        </div>
      )}

      {/* NotebookLM-style Bottom-Right Zoom & Fit Floating Controls (Infinite Canvas) */}
      {canPanZoom && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 right-3 z-20 flex flex-col items-center gap-1 rounded-2xl bg-slate-900/90 text-white p-1.5 shadow-xl border border-slate-700/80 backdrop-blur-md"
        >
          <button
            type="button"
            onClick={handleFitAllInfinite}
            title="Fokus & muat semua materi ke layar"
            aria-label="Fokus Semua Materi"
            className="w-8 h-8 rounded-xl hover:bg-slate-800 inline-flex items-center justify-center text-teal-300 transition-colors cursor-pointer"
          >
            <Maximize className="w-4 h-4" />
          </button>
          <span className="w-5 h-px bg-slate-700/80" aria-hidden="true" />
          <button
            type="button"
            onClick={() => handleZoomByFactor(1.2)}
            title="Perbesar kanvas (+)"
            aria-label="Perbesar"
            className="w-8 h-8 rounded-xl hover:bg-slate-800 inline-flex items-center justify-center text-slate-100 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleResetZoom100}
            title="Klik untuk reset zoom ke 100%"
            className="px-1 py-0.5 rounded-md hover:bg-slate-800 text-[10px] font-mono font-bold text-slate-200 transition-colors cursor-pointer"
          >
            {Math.round(viewport.zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => handleZoomByFactor(1 / 1.2)}
            title="Perkecil kanvas (-)"
            aria-label="Perkecil"
            className="w-8 h-8 rounded-xl hover:bg-slate-800 inline-flex items-center justify-center text-slate-100 transition-colors cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Contextual Floating Action Bar for Selected Object / Mind Map Node (Select/Move Mode) */}
      {selectedElement && selectionBarPos && !textEditor && !stickyEditor && !mindMapNodeEditor && (
        <div
          style={{
            left: selectionBarPos.left,
            top: selectionBarPos.top,
            transform: selectionBarPos.placeBelow
              ? 'translate(-50%, 0)'
              : 'translate(-50%, -100%)',
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute z-20 flex items-center gap-1 rounded-xl bg-slate-900/95 text-white px-2 py-1.5 shadow-xl border border-slate-700 max-w-[94%]"
        >
          {(selectedElement.type === 'text' || selectedElement.type === 'sticky') && (
            <button
              type="button"
              onClick={() => openEditorForElement(selectedElement)}
              title="Ubah isi teks"
              className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <Pencil className="w-3.5 h-3.5 text-teal-400" />
              <span>Edit</span>
            </button>
          )}

          {selectedMindMapNodeInfo && (
            <>
              <button
                type="button"
                onClick={() =>
                  openMindMapNodeEditor(
                    selectedMindMapNodeInfo.element,
                    selectedMindMapNodeInfo.laidOut.nodeId
                  )
                }
                title="Ubah judul node ini"
                className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-teal-400" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                onClick={handleAddMindMapChild}
                title="Tambah sub-cabang baru dari node ini"
                className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
              >
                <GitBranch className="w-3.5 h-3.5 text-emerald-400" />
                <span>+ Cabang</span>
              </button>

              {!selectedMindMapNodeInfo.isRoot && (
                <button
                  type="button"
                  onClick={handleAddMindMapSibling}
                  title="Tambah node sejajar di bawah node ini"
                  className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-sky-400" />
                  <span className="hidden sm:inline">+ Saudara</span>
                </button>
              )}

              {selectedMindMapNodeInfo.laidOut.hasChildren && (
                <button
                  type="button"
                  onClick={handleToggleMindMapSelectedCollapse}
                  title={
                    selectedMindMapNodeInfo.laidOut.collapsed
                      ? 'Buka sub-cabang node ini'
                      : 'Lipat sub-cabang node ini'
                  }
                  className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {selectedMindMapNodeInfo.laidOut.collapsed ? (
                    <>
                      <ChevronRight className="w-3.5 h-3.5 text-teal-300" />
                      <span className="hidden sm:inline">Buka</span>
                    </>
                  ) : (
                    <>
                      <ChevronLeft className="w-3.5 h-3.5 text-amber-300" />
                      <span className="hidden sm:inline">Lipat</span>
                    </>
                  )}
                </button>
              )}

              {selectedMindMapNodeInfo.hasCustomOffsets && (
                <button
                  type="button"
                  onClick={() => {
                    const { element } = selectedMindMapNodeInfo;
                    onUpdateElement({
                      ...element,
                      root: resetMindMapOffsets(element.root),
                    });
                  }}
                  title="Kembalikan susunan semua kartu ke posisi rapi otomatis"
                  className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-teal-300" />
                  <span className="hidden sm:inline">Rapikan</span>
                </button>
              )}

              <span className="w-px h-4 bg-slate-700 mx-0.5" aria-hidden="true" />
            </>
          )}

          {selectedElement.type === 'sticky' && (
            <div className="flex items-center gap-1 px-1 border-x border-slate-700">
              {STICKY_COLORS.map((swatch) => {
                const active =
                  selectedElement.bgColor.toLowerCase() === swatch.bg.toLowerCase();
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => handleRecolorSelectedSticky(swatch.bg)}
                    title={`Ganti warna ${swatch.label}`}
                    aria-label={`Warna sticky ${swatch.label}`}
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                      active ? 'ring-2 ring-white scale-105' : 'hover:scale-105'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full block border border-black/15"
                      style={{ backgroundColor: swatch.bg }}
                    />
                  </button>
                );
              })}
            </div>
          )}

          {selectedElement.type === 'image' && (
            <div className="flex items-center gap-0.5 pr-1 border-r border-slate-700">
              <button
                type="button"
                onClick={() => handleResizeSelectedImage(0.84)}
                title="Perkecil gambar"
                className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap"
              >
                <ZoomOut className="w-3.5 h-3.5 text-teal-400" />
                <span className="hidden sm:inline">Kecilkan</span>
              </button>
              <button
                type="button"
                onClick={() => handleResizeSelectedImage(1.18)}
                title="Perbesar gambar"
                className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap"
              >
                <ZoomIn className="w-3.5 h-3.5 text-teal-400" />
                <span className="hidden sm:inline">Besarkan</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleDuplicateSelected}
            title="Duplikat objek"
            className="min-h-[34px] px-2 rounded-lg hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Duplikat</span>
          </button>

          <button
            type="button"
            onClick={handleDeleteSelectedObjectOrNode}
            title={
              selectedMindMapNodeInfo && !selectedMindMapNodeInfo.isRoot
                ? 'Hapus node ini (Del)'
                : 'Hapus objek (Del)'
            }
            className="min-h-[34px] px-2 rounded-lg hover:bg-red-600/20 text-red-400 hover:text-red-300 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Hapus</span>
          </button>
        </div>
      )}

      {/* Floating Inline Mind Map Node Editor */}
      {mindMapNodeEditor && mindMapEditorScreenPos && !readOnly && (
        <div
          style={{
            left: `${mindMapEditorScreenPos.left}px`,
            top: `${mindMapEditorScreenPos.top}px`,
            width: `${Math.min(280, Math.max(200, Math.round(mindMapNodeEditor.width * effectiveScale)))}px`,
          }}
          className="absolute z-30"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="rounded-xl border-2 border-teal-500 bg-slate-900 text-white shadow-2xl p-2 flex items-center gap-1.5">
            <input
              ref={mindMapInputRef}
              type="text"
              value={mindMapNodeEditor.text}
              maxLength={140}
              onChange={(e) =>
                setMindMapNodeEditor((prev) => (prev ? { ...prev, text: e.target.value } : null))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitMindMapNodeEditor();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setMindMapNodeEditor(null);
                }
              }}
              placeholder="Tulis judul node..."
              className="flex-1 min-w-0 bg-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:ring-2 focus:ring-teal-400"
            />
            <button
              type="button"
              onClick={commitMindMapNodeEditor}
              title="Simpan (Enter)"
              className="w-8 h-8 rounded-lg bg-teal-600 hover:bg-teal-500 text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Check className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMindMapNodeEditor(null)}
              title="Batal (Esc)"
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Inline Text Editor */}
      {textEditor && textEditorScreenPos && !readOnly && (
        <div
          style={{
            left: `${textEditorScreenPos.left}px`,
            top: `${textEditorScreenPos.top}px`,
          }}
          className="absolute z-20 min-w-[200px] max-w-[80%]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="rounded-lg border-2 border-teal-500 bg-white shadow-lg p-2">
            <textarea
              ref={textareaRef}
              value={textEditor.text}
              onChange={(e) =>
                setTextEditor((prev) => (prev ? { ...prev, text: e.target.value } : null))
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setTextEditor(null);
                } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  commitTextEditor();
                }
              }}
              placeholder="Ketik catatan di sini..."
              rows={2}
              style={{
                color:
                  background === 'chalkboard' && textEditor.color === '#F8FAFC'
                    ? '#0F172A'
                    : textEditor.color,
                fontSize: `${Math.max(16, Math.round(textEditor.fontSize * effectiveScale))}px`,
                lineHeight: 1.25,
              }}
              className="w-full min-w-[180px] resize bg-transparent font-display font-semibold outline-none placeholder:text-slate-400"
            />
            <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-slate-200 pt-1.5">
              <span className="text-[11px] text-slate-500 flex items-center gap-1">
                <Move className="w-3 h-3" />
                Ketuk teks lagi untuk pindah / ubah
              </span>
              <div className="flex items-center gap-1">
                {textEditor.id && (
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveElement(textEditor.id!);
                      setTextEditor(null);
                    }}
                    className="p-1.5 rounded-md text-red-600 hover:bg-red-50 transition-colors"
                    title="Hapus Teks"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTextEditor(null)}
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 transition-colors"
                  title="Batal"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={commitTextEditor}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-teal-600 text-white text-xs font-medium hover:bg-teal-700 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  Tempel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Inline Sticky Note Editor */}
      {stickyEditor && stickyEditorScreenPos && !readOnly && (
        <div
          style={{
            left: `${stickyEditorScreenPos.left}px`,
            top: `${stickyEditorScreenPos.top}px`,
            width: `${Math.max(210, Math.round(stickyEditor.width * effectiveScale))}px`,
          }}
          className="absolute z-20 max-w-[88%]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            style={{ backgroundColor: stickyEditor.bgColor }}
            className="rounded-xl border-2 border-slate-900/25 shadow-xl p-2.5"
          >
            {/* Quick Sticky Color Row */}
            <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-black/10">
              <div className="flex items-center gap-1">
                {STICKY_COLORS.map((swatch) => {
                  const active =
                    stickyEditor.bgColor.toLowerCase() === swatch.bg.toLowerCase();
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() =>
                        setStickyEditor((prev) => (prev ? { ...prev, bgColor: swatch.bg } : null))
                      }
                      title={swatch.label}
                      className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                        active ? 'ring-2 ring-slate-900 scale-105' : 'hover:scale-105'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full block border border-black/20"
                        style={{ backgroundColor: swatch.bg }}
                      />
                    </button>
                  );
                })}
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-700/75">
                Catatan
              </span>
            </div>

            <textarea
              ref={stickyTextareaRef}
              value={stickyEditor.text}
              onChange={(e) =>
                setStickyEditor((prev) => (prev ? { ...prev, text: e.target.value } : null))
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setStickyEditor(null);
                } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  commitStickyEditor();
                }
              }}
              placeholder="Tulis poin sticky note..."
              rows={3}
              className="w-full resize-none bg-transparent font-display text-base sm:text-sm font-semibold text-slate-900 outline-none placeholder:text-slate-600/70 leading-snug"
            />

            <div className="mt-1.5 flex items-center justify-end gap-1 border-t border-black/10 pt-1.5">
              {stickyEditor.id && (
                <button
                  type="button"
                  onClick={() => {
                    onRemoveElement(stickyEditor.id!);
                    setStickyEditor(null);
                  }}
                  className="p-1.5 rounded-md text-red-700 hover:bg-red-500/15 transition-colors mr-auto"
                  title="Hapus Sticky Note"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setStickyEditor(null)}
                className="p-1.5 rounded-md text-slate-700 hover:bg-black/10 transition-colors"
                title="Batal"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={commitStickyEditor}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                Tempel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating 3.5s Smart Shape Snap Banner with 1-Click "Kembalikan Asli" */}
      {snapBanner && !readOnly && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          role="status"
          aria-live="polite"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 max-w-[92%] flex items-center gap-2 rounded-xl bg-slate-900/95 text-white pl-3 pr-2 py-1.5 shadow-xl border border-slate-700/90"
        >
          <Shapes className="w-3.5 h-3.5 text-teal-400 shrink-0" />
          <span className="text-xs font-medium whitespace-nowrap">
            Dirapikan ke <strong className="font-bold text-teal-200">{snapBanner.label}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              const orig = snapBanner.originalStroke;
              dismissSnapBanner();
              onUpdateElement(orig);
            }}
            className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 shrink-0" />
            <span>Kembalikan Asli</span>
          </button>
        </div>
      )}
    </div>
  );
};
