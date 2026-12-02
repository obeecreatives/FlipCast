import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  Infinity as InfinityIcon,
  Layers,
  Maximize2,
  Minimize2,
  Monitor,
  MonitorUp,
  Network,
  PanelTopClose,
  PanelTopOpen,
  QrCode,
  Radio,
  Redo2,
  RotateCw,
  Send,
  Smartphone,
  Undo2,
  Users,
} from 'lucide-react';
import { ConnectModal } from './components/ConnectModal';
import { DrawingToolbar } from './components/DrawingToolbar';
import { FlipchartBar } from './components/FlipchartBar';
import { FullscreenFloatingDock } from './components/FullscreenFloatingDock';
import { MindMapModal } from './components/MindMapModal';
import { OfflineIndicator, PWAInstallModal } from './components/PWAWidgets';
import { TemplateDrawer } from './components/TemplateDrawer';
import { WhiteboardCanvas } from './components/WhiteboardCanvas';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useWhiteboardSync } from './hooks/useWhiteboardSync';
import { exportAllPagesAsPDF, exportPageAsPNG } from './lib/exportUtils';
import { createImageElementFromBlob } from './lib/imageUtils';
import { createMindMapElement } from './lib/mindMap';
import {
  DEFAULT_INFINITE_VIEWPORT,
  FontSizeKey,
  InfiniteViewport,
  MindMapNode,
  STICKY_COLORS,
  StrokeSizeKey,
  ToolType,
} from './types/whiteboard';

const SMOOTH_WRITING_STORAGE_KEY = 'flipcast_smooth_writing_v1';
const SHAPE_SNAP_STORAGE_KEY = 'flipchart_shape_snap_v1';

export default function App() {
  const wb = useWhiteboardSync();
  const pwa = usePWAInstall();

  const [activeTool, setActiveTool] = useState<ToolType>('pen');
  const [color, setColor] = useState<string>('#0F294A');
  const [stickyColor, setStickyColor] = useState<string>(STICKY_COLORS[0].bg);
  const [strokeSize, setStrokeSize] = useState<StrokeSizeKey>('thin');
  const [fontSize, setFontSize] = useState<FontSizeKey>('md');
  const [smoothWriting, setSmoothWriting] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem(SMOOTH_WRITING_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [shapeSnap, setShapeSnap] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem(SHAPE_SNAP_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const handleToggleSmoothWriting = useCallback(() => {
    setSmoothWriting((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SMOOTH_WRITING_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage quota / privacy mode errors
      }
      return next;
    });
  }, []);

  const handleToggleShapeSnap = useCallback(() => {
    setShapeSnap((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SHAPE_SNAP_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage quota / privacy mode errors
      }
      return next;
    });
  }, []);

  const [isConnectOpen, setIsConnectOpen] = useState(false);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [isMindMapModalOpen, setIsMindMapModalOpen] = useState(false);
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLandscapeLocked, setIsLandscapeLocked] = useState(false);
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [chromeCollapsed, setChromeCollapsed] = useState(false);
  const [leftFloatOpen, setLeftFloatOpen] = useState(false);
  const [bottomFloatOpen, setBottomFloatOpen] = useState(false);
  const [leftFloatPinned, setLeftFloatPinned] = useState(false);
  const [bottomFloatPinned, setBottomFloatPinned] = useState(false);
  const [bottomPopoverOpen, setBottomPopoverOpen] = useState(false);
  const [isTouchPrimary, setIsTouchPrimary] = useState<boolean>(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches)
  );
  const [extendControlsVisible, setExtendControlsVisible] = useState(false);
  const [viewerFollowPresenter, setViewerFollowPresenter] = useState(true);
  const [viewerManualPageId, setViewerManualPageId] = useState<string | null>(null);
  const [viewerFollowCamera, setViewerFollowCamera] = useState(true);
  const [viewerLocalViewport, setViewerLocalViewport] = useState<InfiniteViewport>(
    DEFAULT_INFINITE_VIEWPORT
  );
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  const rootRef = useRef<HTMLDivElement | null>(null);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const isPointerDrawingRef = useRef(false);
  const leftHoverInsideRef = useRef(false);
  const bottomHoverInsideRef = useRef(false);
  const extendHoverInsideRef = useRef(false);
  const leftHideTimerRef = useRef<number | null>(null);
  const bottomHideTimerRef = useRef<number | null>(null);
  const extendHideTimerRef = useRef<number | null>(null);
  const prevImmersiveRef = useRef(false);
  const isLandscape = viewport.width > viewport.height;
  const isShortLandscape = isLandscape && viewport.height <= 560;

  // Close unified Connect/Install dropdown on outside click or Escape
  useEffect(() => {
    if (!isActionMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (actionMenuRef.current && !actionMenuRef.current.contains(e.target as Node)) {
        setIsActionMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsActionMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isActionMenuOpen]);

  const handleInstallAppClick = async () => {
    setIsActionMenuOpen(false);
    if (pwa.isInstallable) {
      const accepted = await pwa.install();
      if (accepted) return;
    }
    setIsInstallModalOpen(true);
  };

  // Track device auto-rotation & viewport changes reliably across Android & iOS
  useEffect(() => {
    let settleTimer: number | null = null;
    const syncViewport = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    const handleRotate = () => {
      syncViewport();
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(syncViewport, 160);
    };

    window.addEventListener('resize', syncViewport, { passive: true });
    window.addEventListener('orientationchange', handleRotate, { passive: true });
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener?.('change', handleRotate);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', handleRotate);
      screenOrientation?.removeEventListener?.('change', handleRotate);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, []);

  const unlockOrientationSafe = useCallback(() => {
    try {
      const ori = window.screen?.orientation as
        | (ScreenOrientation & { unlock?: () => void })
        | undefined;
      ori?.unlock?.();
    } catch {
      // Ignore unsupported browsers (e.g. iOS Safari)
    }
    setIsLandscapeLocked(false);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        const el = rootRef.current || document.documentElement;
        await el.requestFullscreen();
      } else {
        unlockOrientationSafe();
        await document.exitFullscreen();
      }
    } catch {
      // Fallback visual fullscreen toggle when blocked by iframe or iOS Safari
      setIsFullscreen((prev) => {
        const next = !prev;
        setChromeCollapsed(next);
        return next;
      });
    }
  }, [unlockOrientationSafe]);

  // 1-tap Rotate to Landscape + Fullscreen for Phone/Tablet Remote mode
  const toggleLandscapeMode = useCallback(async () => {
    const ori = window.screen?.orientation as
      | (ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
          unlock?: () => void;
        })
      | undefined;

    if (isLandscapeLocked || document.fullscreenElement) {
      unlockOrientationSafe();
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore
      }
      setIsFullscreen(false);
      return;
    }

    let locked = false;
    try {
      const el = rootRef.current || document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) {
        await el.requestFullscreen();
      }
      if (ori?.lock) {
        await ori.lock('landscape');
        locked = true;
        setIsLandscapeLocked(true);
      }
    } catch {
      // iOS Safari or desktop browsers without orientation.lock support
    }

    if (!locked) {
      if (window.innerWidth <= window.innerHeight) {
        setExportNotice('Putar HP/Tablet ke posisi mendatar (Landscape) — pastikan Auto-Rotate aktif');
        setTimeout(() => setExportNotice(null), 3200);
      } else {
        setChromeCollapsed((prev) => !prev);
      }
    }
  }, [isLandscapeLocked, unlockOrientationSafe]);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        unlockOrientationSafe();
        setChromeCollapsed(false);
      } else if (wb.viewMode !== 'tablet') {
        setChromeCollapsed(true);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [wb.viewMode, unlockOrientationSafe]);

  // Reset Hand tool back to Pen automatically when switching from Kanvas Bebas back to Flipchart
  useEffect(() => {
    if (wb.boardMode === 'flipchart' && activeTool === 'hand') {
      setActiveTool('pen');
    }
  }, [wb.boardMode, activeTool]);

  // Global keyboard shortcuts (F = Fullscreen, L = Laser, H = Hand Pan, Ctrl+Z = Undo, Ctrl+Y = Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isTyping) return;

      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }

      if (wb.viewMode === 'viewer' || wb.viewMode === 'extend') return;

      if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (wb.viewMode === 'tablet' || wb.laptopCanEdit) {
          e.preventDefault();
          setActiveTool((prev) => (prev === 'laser' ? 'pen' : 'laser'));
        }
        return;
      }

      if (
        (e.key === 'h' || e.key === 'H') &&
        wb.boardMode === 'infinite' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        if (wb.viewMode === 'tablet' || wb.laptopCanEdit) {
          e.preventDefault();
          setActiveTool((prev) => (prev === 'hand' ? 'pen' : 'hand'));
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          wb.redo();
        } else {
          wb.undo();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        wb.redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen, wb]);

  const showToast = useCallback((msg: string) => {
    setExportNotice(msg);
    setTimeout(() => setExportNotice(null), 2800);
  }, []);

  const handleInsertImageBlob = useCallback(
    async (blob: Blob) => {
      try {
        const isInfinite = wb.boardMode === 'infinite';
        const imgEl = await createImageElementFromBlob(
          blob,
          isInfinite
            ? {
                centerX: wb.infiniteViewport.cx,
                centerY: wb.infiniteViewport.cy,
                infiniteMode: true,
              }
            : undefined
        );
        wb.addElement(imgEl);
        showToast('Gambar disisipkan — coret langsung di atasnya atau pilih untuk geser/ubah ukuran');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal menyisipkan gambar');
      }
    },
    [wb, showToast]
  );

  const handleCreateMindMap = useCallback(
    (root: MindMapNode) => {
      const isInfinite = wb.boardMode === 'infinite';
      const anchorX = isInfinite ? wb.infiniteViewport.cx - 340 : 80;
      const anchorY = isInfinite ? wb.infiniteViewport.cy : 360;
      const mm = createMindMapElement(root, anchorX, anchorY);
      wb.addElement(mm);
      setActiveTool('select');
      setIsMindMapModalOpen(false);
      showToast(
        'Peta Konsep ditambahkan — klik tombol < / > untuk buka-tutup cabang atau klik node untuk ubah'
      );
    },
    [wb, showToast]
  );

  // Global Clipboard Paste (Ctrl+V / Cmd+V) for instant problem screenshots & slides
  useEffect(() => {
    const canEditNow =
      wb.viewMode === 'tablet' || (wb.viewMode === 'projector' && wb.laptopCanEdit);
    if (!canEditNow) return;

    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((item) => item.type.startsWith('image/'));
      if (!imgItem) return;
      const blob = imgItem.getAsFile();
      if (!blob) return;
      e.preventDefault();
      void handleInsertImageBlob(blob);
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [wb.viewMode, wb.laptopCanEdit, handleInsertImageBlob]);

  // Track coarse pointer (touch devices) so subtle edge handles only appear on touchscreens
  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse)');
    if (!mq) return;
    const update = () => setIsTouchPrimary(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  // Fullscreen / Focus auto-hide floating overlays (Left Edge = Tools, Bottom Edge = Quick Dock) + Drawing Guard
  const clearLeftHideTimer = useCallback(() => {
    if (leftHideTimerRef.current !== null) {
      window.clearTimeout(leftHideTimerRef.current);
      leftHideTimerRef.current = null;
    }
  }, []);

  const clearBottomHideTimer = useCallback(() => {
    if (bottomHideTimerRef.current !== null) {
      window.clearTimeout(bottomHideTimerRef.current);
      bottomHideTimerRef.current = null;
    }
  }, []);

  const scheduleLeftHide = useCallback(() => {
    clearLeftHideTimer();
    if (leftFloatPinned || leftHoverInsideRef.current || isTemplatesOpen) return;
    leftHideTimerRef.current = window.setTimeout(() => {
      if (!leftHoverInsideRef.current) {
        setLeftFloatOpen(false);
      }
    }, 380);
  }, [clearLeftHideTimer, leftFloatPinned, isTemplatesOpen]);

  const scheduleBottomHide = useCallback(() => {
    clearBottomHideTimer();
    if (bottomFloatPinned || bottomHoverInsideRef.current || bottomPopoverOpen || isConnectOpen) {
      return;
    }
    bottomHideTimerRef.current = window.setTimeout(() => {
      if (!bottomHoverInsideRef.current && !bottomPopoverOpen) {
        setBottomFloatOpen(false);
      }
    }, 380);
  }, [clearBottomHideTimer, bottomFloatPinned, bottomPopoverOpen, isConnectOpen]);

  // Reset floating overlays & show brief discoverability hint when entering Fullscreen/Focus mode
  useEffect(() => {
    if (chromeCollapsed && !prevImmersiveRef.current) {
      setLeftFloatOpen(false);
      setBottomFloatOpen(false);
      showToast(
        isTouchPrimary
          ? 'Mode Layar Penuh — Ketuk garis tipis di tepi kiri (alat) atau bawah (menu)'
          : 'Mode Fullscreen — Arahkan kursor ke tepi kiri (alat) atau bawah (menu), tekan F/Esc untuk keluar'
      );
    } else if (!chromeCollapsed && prevImmersiveRef.current) {
      clearLeftHideTimer();
      clearBottomHideTimer();
      setLeftFloatOpen(false);
      setBottomFloatOpen(false);
      setLeftFloatPinned(false);
      setBottomFloatPinned(false);
      setBottomPopoverOpen(false);
    }
    prevImmersiveRef.current = chromeCollapsed;
  }, [chromeCollapsed, isTouchPrimary, showToast, clearLeftHideTimer, clearBottomHideTimer]);

  useEffect(() => {
    if (!chromeCollapsed) return;

    const canShowLeftTools = wb.viewMode === 'tablet' || wb.laptopCanEdit;

    const onPointerDown = (e: PointerEvent) => {
      isPointerDrawingRef.current = true;
      const target = e.target as HTMLElement | null;
      const insideOverlay = Boolean(target?.closest('[data-floating-overlay]'));
      if (!insideOverlay && !isConnectOpen && !isTemplatesOpen) {
        if (!leftFloatPinned) {
          clearLeftHideTimer();
          setLeftFloatOpen(false);
        }
        if (!bottomFloatPinned && !bottomPopoverOpen) {
          clearBottomHideTimer();
          setBottomFloatOpen(false);
        }
      }
    };

    const onPointerUpOrCancel = () => {
      isPointerDrawingRef.current = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      // Drawing Guard: never trigger edge menus while actively drawing/dragging
      if (isPointerDrawingRef.current || e.buttons > 0) return;
      if (e.pointerType === 'touch') return;

      const x = e.clientX;
      const y = e.clientY;
      const vh = window.innerHeight;

      if (canShowLeftTools) {
        if (x <= 22) {
          clearLeftHideTimer();
          setLeftFloatOpen(true);
        } else if (x > 148 && !leftHoverInsideRef.current && !leftFloatPinned) {
          scheduleLeftHide();
        }
      }

      if (y >= vh - 24) {
        clearBottomHideTimer();
        setBottomFloatOpen(true);
      } else if (y < vh - 112 && !bottomHoverInsideRef.current && !bottomFloatPinned && !bottomPopoverOpen) {
        scheduleBottomHide();
      }
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerUpOrCancel, true);
    window.addEventListener('pointercancel', onPointerUpOrCancel, true);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUpOrCancel, true);
      window.removeEventListener('pointercancel', onPointerUpOrCancel, true);
      window.removeEventListener('pointermove', onPointerMove);
      clearLeftHideTimer();
      clearBottomHideTimer();
    };
  }, [
    chromeCollapsed,
    wb.viewMode,
    wb.laptopCanEdit,
    leftFloatPinned,
    bottomFloatPinned,
    bottomPopoverOpen,
    isConnectOpen,
    isTemplatesOpen,
    clearLeftHideTimer,
    clearBottomHideTimer,
    scheduleLeftHide,
    scheduleBottomHide,
  ]);

  // Extend Projector Mode (?view=extend): keep board 100% clean, reveal top-right bar ONLY on top-right corner hover
  useEffect(() => {
    if (wb.viewMode !== 'extend') {
      setExtendControlsVisible(false);
      return;
    }

    const clearExtendTimer = () => {
      if (extendHideTimerRef.current !== null) {
        window.clearTimeout(extendHideTimerRef.current);
        extendHideTimerRef.current = null;
      }
    };

    const scheduleExtendHide = (delayMs = 450) => {
      clearExtendTimer();
      if (extendHoverInsideRef.current) return;
      extendHideTimerRef.current = window.setTimeout(() => {
        if (!extendHoverInsideRef.current) {
          setExtendControlsVisible(false);
        }
      }, delayMs);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const inTopRightHotspot = e.clientX >= window.innerWidth - 260 && e.clientY <= 84;
      if (inTopRightHotspot) {
        clearExtendTimer();
        setExtendControlsVisible(true);
      } else if (!extendHoverInsideRef.current) {
        scheduleExtendHide(350);
      }
    };

    const onWindowLeave = () => {
      extendHoverInsideRef.current = false;
      scheduleExtendHide(250);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onWindowLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onWindowLeave);
      clearExtendTimer();
    };
  }, [wb.viewMode]);

  // Notify immediately when Tablet/HP receives active board state from PC/Laptop Host
  useEffect(() => {
    if (wb.lastHostSyncedAt > 0) {
      showToast(`Terhubung ke papan aktif PC/Laptop (${wb.roomId})`);
    }
  }, [wb.lastHostSyncedAt, wb.roomId, showToast]);

  const handleExportPNG = async () => {
    if (!wb.activePage) return;
    await exportPageAsPNG(wb.activePage, wb.roomId);
    showToast(
      wb.boardMode === 'infinite'
        ? 'Kanvas Bebas diunduh sebagai PNG'
        : `Halaman "${wb.activePage.name}" diunduh sebagai PNG`
    );
  };

  const handleExportPDF = async () => {
    if (wb.boardMode === 'infinite') {
      if (!wb.activePage) return;
      await exportAllPagesAsPDF([wb.activePage], `${wb.roomTitle} — Kanvas Bebas`, wb.roomId);
      showToast('Kanvas Bebas diekspor ke PDF');
      return;
    }
    if (wb.flipchartPages.length === 0) return;
    await exportAllPagesAsPDF(wb.flipchartPages, wb.roomTitle, wb.roomId);
    showToast(`Flipchart (${wb.flipchartPages.length} lembar) diekspor ke PDF`);
  };

  // --- VIEW 1: EXTEND PROJECTOR WINDOW (?view=extend) ---
  if (wb.viewMode === 'extend') {
    const isExtendInfinite = wb.boardMode === 'infinite';
    return (
      <div
        ref={rootRef}
        onClick={(e) => {
          // On touch devices (no mouse hover), tap toggles controls with auto-hide; on mouse click, hide cleanly
          if (isTouchPrimary) {
            setExtendControlsVisible((prev) => {
              const next = !prev;
              if (extendHideTimerRef.current !== null) {
                window.clearTimeout(extendHideTimerRef.current);
                extendHideTimerRef.current = null;
              }
              if (next) {
                extendHideTimerRef.current = window.setTimeout(() => {
                  setExtendControlsVisible(false);
                }, 3500);
              }
              return next;
            });
          } else if (e.target === e.currentTarget || extendControlsVisible) {
            setExtendControlsVisible(false);
          }
        }}
        className="h-[100dvh] w-screen bg-slate-950 flex items-center justify-center p-2 sm:p-4 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] relative overflow-hidden"
      >
        {isExtendInfinite ? (
          <div className="w-full h-full min-h-0 flex items-center justify-center">
            <WhiteboardCanvas
              background={wb.activePage?.background || 'white'}
              elements={wb.activePage?.elements || []}
              remoteLiveElement={wb.remoteLiveElement}
              activeTool="pen"
              color={color}
              strokeSize={strokeSize}
              fontSize={fontSize}
              readOnly={true}
              infiniteMode={true}
              viewport={wb.infiniteViewport}
              onAddElement={() => {}}
              onUpdateElement={() => {}}
              onRemoveElement={() => {}}
              onEmitLiveStroke={() => {}}
            />
          </div>
        ) : (
          <div className="w-full h-full min-h-0 flex items-center justify-center [container-type:size]">
            <div
              className="flex items-center justify-center"
              style={{
                width: 'min(100cqw, calc(100cqh * 16 / 9))',
                height: 'min(100cqh, calc(100cqw * 9 / 16))',
              }}
            >
              <WhiteboardCanvas
                background={wb.activePage?.background || 'white'}
                elements={wb.activePage?.elements || []}
                remoteLiveElement={wb.remoteLiveElement}
                activeTool="pen"
                color={color}
                strokeSize={strokeSize}
                fontSize={fontSize}
                readOnly={true}
                onAddElement={() => {}}
                onUpdateElement={() => {}}
                onRemoveElement={() => {}}
                onEmitLiveStroke={() => {}}
              />
            </div>
          </div>
        )}

        {/* Auto-hide Floating Controls: 100% hidden until cursor hovers top-right corner (or touch tap) */}
        <div
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => {
            extendHoverInsideRef.current = true;
            if (extendHideTimerRef.current !== null) {
              window.clearTimeout(extendHideTimerRef.current);
              extendHideTimerRef.current = null;
            }
            setExtendControlsVisible(true);
          }}
          onMouseLeave={() => {
            extendHoverInsideRef.current = false;
            if (extendHideTimerRef.current !== null) {
              window.clearTimeout(extendHideTimerRef.current);
            }
            extendHideTimerRef.current = window.setTimeout(() => {
              if (!extendHoverInsideRef.current) {
                setExtendControlsVisible(false);
              }
            }, 350);
          }}
          className={`fixed top-3 right-3 z-30 flex items-center gap-2 transition-all duration-200 ease-out bg-slate-900/95 sm:backdrop-blur-md text-white px-3 py-2 rounded-xl border border-slate-700 shadow-2xl ${
            extendControlsVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-3 pointer-events-none'
          }`}
        >
          <span className="text-xs font-mono text-slate-300 hidden sm:inline">
            {wb.roomId} · {wb.activePage?.name}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              extendHoverInsideRef.current = false;
              setExtendControlsVisible(false);
              void toggleFullscreen();
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            {isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen (F)'}
          </button>
          <button
            type="button"
            onClick={() => wb.setViewMode('projector')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            Mode Utama
          </button>
        </div>

        <OfflineIndicator />
      </div>
    );
  }

  // --- VIEW 4: AUDIENCE READ-ONLY VIEWER (?view=viewer&room=OBEE-XXXX) ---
  if (wb.viewMode === 'viewer') {
    const isViewerInfinite = wb.boardMode === 'infinite';
    const viewerPages = wb.flipchartPages;
    const displayedPage = isViewerInfinite
      ? wb.activePage
      : viewerFollowPresenter || !viewerManualPageId
      ? wb.activePage
      : viewerPages.find((p) => p.pageId === viewerManualPageId) || wb.activePage;
    const displayedIndex = Math.max(
      0,
      viewerPages.findIndex((p) => p.pageId === displayedPage?.pageId)
    );
    const presenterIndex = Math.max(
      0,
      viewerPages.findIndex((p) => p.pageId === wb.activePage?.pageId)
    );
    const isViewingPresenterPage = isViewerInfinite || displayedPage?.pageId === wb.activePage?.pageId;

    const stepViewerPage = (delta: number) => {
      const nextIdx = displayedIndex + delta;
      if (nextIdx < 0 || nextIdx >= viewerPages.length) return;
      const targetPage = viewerPages[nextIdx];
      if (!targetPage) return;
      if (targetPage.pageId === wb.activePage?.pageId) {
        setViewerFollowPresenter(true);
        setViewerManualPageId(null);
      } else {
        setViewerFollowPresenter(false);
        setViewerManualPageId(targetPage.pageId);
      }
    };

    return (
      <div
        ref={rootRef}
        className={`h-[100dvh] w-screen flex flex-col overflow-hidden ${
          isFullscreen ? 'bg-slate-950' : 'bg-slate-100'
        }`}
      >
        {/* Minimal Read-Only Audience Top Bar */}
        {!isFullscreen && (
          <header className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 py-2 flex items-center justify-between gap-2 z-20">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
                obeecreatives
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold whitespace-nowrap">
                <Users className="w-3 h-3 shrink-0" />
                <span>Mode Peserta</span>
              </span>
              <span className="hidden md:inline-flex items-center gap-1.5 text-xs text-slate-600 font-mono">
                <span
                  className={`w-2 h-2 rounded-full ${
                    wb.p2pState === 'connected'
                      ? 'bg-emerald-500'
                      : wb.p2pState === 'not-found'
                      ? 'bg-amber-500'
                      : 'bg-slate-400 animate-pulse'
                  }`}
                />
                {wb.roomId}
                <span className="font-sans text-[11px] font-medium text-slate-500">
                  ·{' '}
                  {wb.p2pState === 'connected'
                    ? 'Tersambung Live'
                    : wb.p2pState === 'not-found'
                    ? 'Menunggu Pemateri...'
                    : 'Menyambung...'}
                </span>
              </span>
            </div>

            {/* Center: Local Page Stepper (Flipchart) OR Camera Sync Status (Kanvas Bebas) */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isViewerInfinite ? (
                <>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 whitespace-nowrap">
                    <InfinityIcon className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    <span>Kanvas Bebas</span>
                  </span>
                  {!viewerFollowCamera && (
                    <button
                      type="button"
                      onClick={() => setViewerFollowCamera(true)}
                      className="min-h-[36px] px-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5 animate-pulse shrink-0" />
                      <span className="hidden sm:inline">Ikuti Kamera Pemateri</span>
                      <span className="sm:hidden">Live</span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  <div className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-xl p-0.5">
                    <button
                      type="button"
                      onClick={() => stepViewerPage(-1)}
                      disabled={displayedIndex <= 0}
                      title="Lihat lembar sebelumnya"
                      aria-label="Lembar sebelumnya"
                      className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-700 hover:bg-white disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-2 text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {displayedPage?.name || `Lembar ${displayedIndex + 1}`}
                      <span className="text-slate-400 font-normal"> / {viewerPages.length}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => stepViewerPage(1)}
                      disabled={displayedIndex >= viewerPages.length - 1}
                      title="Lihat lembar berikutnya"
                      aria-label="Lembar berikutnya"
                      className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-700 hover:bg-white disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {!isViewingPresenterPage && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewerFollowPresenter(true);
                        setViewerManualPageId(null);
                      }}
                      className="min-h-[36px] px-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5 animate-pulse shrink-0" />
                      <span className="hidden sm:inline">
                        Ikuti Pemateri (Lembar {presenterIndex + 1})
                      </span>
                      <span className="sm:hidden">Live</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Right: Download PDF Handout + Fullscreen */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleExportPDF()}
                title="Unduh materi sebagai PDF"
                className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-4 h-4 text-teal-700 shrink-0" />
                <span className="hidden sm:inline">Unduh PDF</span>
              </button>
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                title="Layar Penuh (F)"
                className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Maximize2 className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">Fullscreen</span>
              </button>
            </div>
          </header>
        )}

        {/* Read-Only Stage (Full-bleed Infinite Canvas OR Exact 16:9 Flipchart) */}
        <main className="flex-1 min-h-0 w-full flex items-center justify-center p-2 sm:p-4 relative">
          {isViewerInfinite ? (
            <div className="w-full h-full min-h-0 flex items-center justify-center">
              <WhiteboardCanvas
                background={displayedPage?.background || 'white'}
                elements={displayedPage?.elements || []}
                remoteLiveElement={wb.remoteLiveElement}
                activeTool="hand"
                color={color}
                strokeSize={strokeSize}
                fontSize={fontSize}
                readOnly={true}
                infiniteMode={true}
                allowLocalPanZoom={true}
                viewport={viewerFollowCamera ? wb.infiniteViewport : viewerLocalViewport}
                onViewportChange={(nextVp) => {
                  setViewerFollowCamera(false);
                  setViewerLocalViewport(nextVp);
                }}
                onAddElement={() => {}}
                onUpdateElement={() => {}}
                onRemoveElement={() => {}}
                onEmitLiveStroke={() => {}}
              />
            </div>
          ) : (
            <div className="w-full h-full min-h-0 flex items-center justify-center [container-type:size]">
              <div
                className="flex items-center justify-center"
                style={{
                  width: 'min(100cqw, calc(100cqh * 16 / 9))',
                  height: 'min(100cqh, calc(100cqw * 9 / 16))',
                }}
              >
                <WhiteboardCanvas
                  background={displayedPage?.background || 'white'}
                  elements={displayedPage?.elements || []}
                  remoteLiveElement={isViewingPresenterPage ? wb.remoteLiveElement : null}
                  activeTool="pen"
                  color={color}
                  strokeSize={strokeSize}
                  fontSize={fontSize}
                  readOnly={true}
                  onAddElement={() => {}}
                  onUpdateElement={() => {}}
                  onRemoveElement={() => {}}
                  onEmitLiveStroke={() => {}}
                />
              </div>
            </div>
          )}

          {isFullscreen && (
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="fixed top-3 right-3 z-30 opacity-25 hover:opacity-100 focus:opacity-100 transition-opacity inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900/90 text-white text-xs font-semibold border border-slate-700 shadow-lg cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" />
              Keluar Fullscreen
            </button>
          )}

          {exportNotice && (
            <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] text-center bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg">
              {exportNotice}
            </div>
          )}
        </main>

        <OfflineIndicator />
      </div>
    );
  }

  const isTabletMode = wb.viewMode === 'tablet';
  const isCanvasReadOnly = !isTabletMode && !wb.laptopCanEdit;
  const extendWindowUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?view=extend&room=${encodeURIComponent(wb.roomId)}`
      : `/?view=extend&room=${encodeURIComponent(wb.roomId)}`;

  // --- VIEW 2 & 3: PROJECTOR / MAIN LAPTOP MODE & TABLET / HP REMOTE MODE ---
  return (
    <div
      ref={rootRef}
      className={`h-[100dvh] w-screen flex flex-col overflow-hidden ${
        isFullscreen ? 'bg-slate-950' : 'bg-slate-100'
      }`}
    >
      {/* TOP BAR (Collapsible for ultra-clean whiteboard view on PC, Laptop, Tablet & HP) */}
      {!chromeCollapsed && !headerCollapsed && (
        <header
          className={`shrink-0 bg-white border-b border-slate-200 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 ${
            isShortLandscape ? 'py-1' : 'py-2'
          } flex items-center justify-between gap-2 sm:gap-3 z-20`}
        >
          {/* Brand & Room Context */}
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              obeecreatives
            </span>
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">
              /
            </span>
            <div className="flex items-center gap-1.5 text-xs text-slate-600 min-w-0">
              <button
                type="button"
                onClick={() => setIsConnectOpen(true)}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 sm:bg-transparent hover:bg-slate-100 border border-slate-200/80 sm:border-transparent transition-colors min-w-0"
                title="Klik untuk masukkan kode ruang PC/Laptop atau lihat QR Code"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    wb.p2pState === 'connected'
                      ? 'bg-emerald-500'
                      : wb.cloudState === 'synced' || wb.p2pState === 'ready'
                      ? 'bg-teal-500'
                      : wb.p2pState === 'connecting' || wb.p2pState === 'initializing'
                      ? 'bg-slate-400 animate-pulse'
                      : 'bg-amber-500'
                  }`}
                />
                <span className="font-mono font-semibold text-slate-800 whitespace-nowrap">
                  {wb.roomId}
                </span>
                <span aria-hidden="true" className="hidden lg:inline text-slate-300">
                  ·
                </span>
                <span
                  className={`hidden lg:inline truncate max-w-[145px] font-medium ${
                    wb.p2pState === 'connected'
                      ? 'text-emerald-700'
                      : wb.cloudState === 'synced' || wb.p2pState === 'ready'
                      ? 'text-teal-700'
                      : wb.p2pState === 'not-found'
                      ? 'text-amber-700'
                      : 'text-slate-500'
                  }`}
                >
                  {wb.p2pState === 'connected'
                    ? isTabletMode
                      ? 'Terhubung ke PC'
                      : `Terhubung (${wb.p2pPeerCount})`
                    : wb.cloudState === 'synced'
                    ? 'Cloud Real-Time'
                    : wb.p2pState === 'ready'
                    ? 'Siap Remote'
                    : wb.p2pState === 'not-found'
                    ? 'Menunggu PC...'
                    : 'Menyambung...'}
                </span>
              </button>
              {!isTabletMode && (wb.isRemoteTransmitting || wb.p2pState === 'connected') && (
                <span className="hidden xl:inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                  <Radio className="w-3 h-3 animate-pulse" />
                  Remote Aktif
                </span>
              )}
            </div>
          </div>

          {/* Center Controls: Dual Canvas Mode Switcher (Flipchart | Kanvas Bebas) + Mode-Specific Controls */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {/* Dual Canvas Mode Segmented Switcher */}
            <div
              role="group"
              aria-label="Pilih Mode Papan Tulis"
              className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 shrink-0"
            >
              <button
                type="button"
                onClick={() => void wb.switchBoardMode('flipchart')}
                title="Mode Flipchart 16:9 per lembar (Lembar 1, 2, 3...)"
                className={`min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  wb.boardMode === 'flipchart'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Flipchart</span>
              </button>
              <button
                type="button"
                onClick={() => void wb.switchBoardMode('infinite')}
                title="Mode Kanvas Bebas tak terbatas (geser, zoom & Peta Konsep ala NotebookLM)"
                className={`min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  wb.boardMode === 'infinite'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <InfinityIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Kanvas Bebas</span>
              </button>
            </div>

            {/* Quick "+ Peta Konsep" Button when in Infinite Canvas & Editable */}
            {wb.boardMode === 'infinite' && !isCanvasReadOnly && (
              <button
                type="button"
                onClick={() => setIsMindMapModalOpen(true)}
                title="Buat Peta Konsep interaktif (Mind Map buka-tutup ala NotebookLM)"
                className="min-h-[42px] px-2.5 rounded-xl border border-teal-200 bg-teal-50/80 hover:bg-teal-100 text-teal-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Network className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">+ Peta Konsep</span>
              </button>
            )}

            {isTabletMode ? (
              /* TABLET / HP REMOTE: Live Broadcast ON/OFF Quick Switch */
              <>
                <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 shrink-0">
                  <button
                    type="button"
                    onClick={() => void wb.toggleLiveBroadcast(true)}
                    className={`min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                      wb.isLiveBroadcast
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5 shrink-0" />
                    <span>Live</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void wb.toggleLiveBroadcast(false)}
                    className={`min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      !wb.isLiveBroadcast
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Draft</span>
                  </button>
                </div>

                {!wb.isLiveBroadcast && (
                  <button
                    type="button"
                    onClick={async () => {
                      await wb.publishDraftNow();
                      showToast('Coretan draft dikirim ke layar Proyektor');
                    }}
                    className="min-h-[42px] px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Kirim ke Proyektor</span>
                  </button>
                )}
              </>
            ) : (
              /* LAPTOP / PROJECTOR: Mirror vs Edit Switch + Exports + Extend + Fullscreen */
              <>
                {/* Laptop Mirror vs Direct Edit segmented switch */}
                <div className="hidden xl:flex items-center bg-slate-100 p-1 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => wb.setLaptopCanEdit(false)}
                    className={`min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      !wb.laptopCanEdit
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Tampilkan coretan dari Tablet tanpa risiko tercoret mouse Laptop"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Mirror
                  </button>
                  <button
                    type="button"
                    onClick={() => wb.setLaptopCanEdit(true)}
                    className={`min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      wb.laptopCanEdit
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Ikut menulis langsung di Laptop selain menerima dari Tablet"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>

                {/* Export PNG & PDF */}
                <button
                  type="button"
                  onClick={handleExportPNG}
                  title="Unduh papan aktif sebagai gambar PNG resolusi tinggi"
                  className="min-h-[42px] min-w-[42px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span className="hidden 2xl:inline">PNG</span>
                </button>

              <button
                type="button"
                onClick={handleExportPDF}
                title="Unduh seluruh lembar flipchart menjadi 1 file PDF landscape"
                className="min-h-[42px] min-w-[42px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4 text-teal-700 shrink-0" />
                <span className="hidden xl:inline">Ekspor PDF</span>
                <span className="hidden sm:inline xl:hidden">PDF</span>
              </button>

              <a
                href={extendWindowUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Buka Jendela Extend (Monitor ke-2 / Proyektor Bersih tanpa toolbar)"
                className="min-h-[42px] min-w-[42px] px-2.5 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100/80 text-teal-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <MonitorUp className="w-4 h-4 shrink-0" />
                <span className="hidden 2xl:inline">Extend Layar ke-2</span>
                <span className="hidden lg:inline 2xl:hidden">Extend</span>
              </a>

              <button
                type="button"
                onClick={toggleFullscreen}
                title="Fullscreen Proyektor (Shortcut: F)"
                className="min-h-[42px] min-w-[42px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4 shrink-0" />
                ) : (
                  <Maximize2 className="w-4 h-4 shrink-0" />
                )}
                <span className="hidden 2xl:inline">Proyektor (F)</span>
              </button>
              </>
            )}
          </div>

          {/* Right Action Zone: Icon-only Undo/Redo + Unified Dynamic Connect/Install Dropdown + Collapse Header */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Compact Icon-Only Undo / Redo Group (Always visible in Header when editing) */}
            {!isCanvasReadOnly && (
              <div
                role="group"
                aria-label="Riwayat Coretan Undo dan Redo"
                className="inline-flex items-center bg-slate-50 border border-slate-200 rounded-xl p-0.5 shrink-0"
              >
                <button
                  type="button"
                  onClick={wb.undo}
                  disabled={!wb.canUndo}
                  title="Urungkan (Ctrl+Z)"
                  aria-label="Undo"
                  className="w-[38px] h-[38px] rounded-lg inline-flex items-center justify-center text-slate-700 hover:bg-white hover:text-slate-900 hover:shadow-xs active:scale-95 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:shadow-none disabled:active:scale-100 transition-all cursor-pointer disabled:cursor-not-allowed"
                >
                  <Undo2 className="w-4 h-4" />
                </button>
                <span className="w-px h-4 bg-slate-200/90" aria-hidden="true" />
                <button
                  type="button"
                  onClick={wb.redo}
                  disabled={!wb.canRedo}
                  title="Ulangi (Ctrl+Y / Ctrl+Shift+Z)"
                  aria-label="Redo"
                  className="w-[38px] h-[38px] rounded-lg inline-flex items-center justify-center text-slate-700 hover:bg-white hover:text-slate-900 hover:shadow-xs active:scale-95 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:shadow-none disabled:active:scale-100 transition-all cursor-pointer disabled:cursor-not-allowed"
                >
                  <Redo2 className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Tablet-specific quick controls */}
            {isTabletMode && (
              <>
                <button
                  type="button"
                  onClick={() => void toggleLandscapeMode()}
                  title={
                    isLandscapeLocked || isFullscreen
                      ? 'Keluar Mode Landscape / Layar Penuh'
                      : 'Putar ke Landscape / Layar Penuh'
                  }
                  aria-label="Putar ke Landscape"
                  className={`min-w-[42px] min-h-[42px] px-2 rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isLandscapeLocked || isFullscreen
                      ? 'border-teal-600 bg-teal-50 text-teal-800'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isLandscapeLocked || isFullscreen ? (
                    <Minimize2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <RotateCw className="w-4 h-4 shrink-0" />
                  )}
                  <span className="hidden lg:inline">
                    {isLandscapeLocked || isFullscreen ? 'Normal' : 'Landscape'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setChromeCollapsed(true)}
                  title="Sembunyikan toolbar agar kanvas tulis maksimal"
                  aria-label="Fokus Kanvas"
                  className="min-w-[42px] min-h-[42px] rounded-xl border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 shrink-0"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleExportPDF}
                  title="Unduh semua lembar ke PDF"
                  aria-label="Unduh PDF"
                  className="hidden sm:flex min-w-[42px] min-h-[42px] rounded-xl border border-slate-200 items-center justify-center text-slate-700 hover:bg-slate-50 shrink-0"
                >
                  <FileText className="w-4 h-4" />
                </button>
              </>
            )}

            {/* Unified Dynamic Action Button: Hubungkan Tablet/HP (QR) + Pasang Aplikasi */}
            <div ref={actionMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (pwa.isInstalled) {
                    setIsConnectOpen(true);
                  } else {
                    setIsActionMenuOpen((prev) => !prev);
                  }
                }}
                aria-haspopup={!pwa.isInstalled ? 'menu' : undefined}
                aria-expanded={!pwa.isInstalled ? isActionMenuOpen : undefined}
                title={
                  pwa.isInstalled
                    ? 'Hubungkan Tablet / HP (QR & Kode Ruang)'
                    : 'Hubungkan Tablet / HP (QR) atau Pasang Aplikasi'
                }
                className={`min-h-[42px] px-3 sm:px-3.5 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap cursor-pointer ${
                  isTabletMode
                    ? 'bg-slate-900 hover:bg-slate-800'
                    : 'bg-teal-600 hover:bg-teal-700'
                }`}
              >
                <QrCode className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">
                  {isTabletMode ? 'Koneksi' : 'Hubungkan'}
                </span>
                {!pwa.isInstalled && (
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-90 transition-transform duration-150 ${
                      isActionMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                )}
              </button>

              {/* Dynamic Dropdown Menu (Shown when app is not yet installed as standalone PWA) */}
              {!pwa.isInstalled && isActionMenuOpen && (
                <div
                  role="menu"
                  aria-label="Menu Koneksi dan Pasang Aplikasi"
                  className="absolute right-0 top-full mt-2 w-[280px] rounded-2xl bg-white border border-slate-200/90 shadow-xl p-1.5 z-50"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      setIsConnectOpen(true);
                    }}
                    className="w-full flex items-center gap-3 p-2.5 rounded-xl text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 border border-teal-100 flex items-center justify-center shrink-0">
                      <QrCode className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 leading-tight">
                        Hubungkan Tablet / HP (QR)
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {wb.p2pState === 'connected'
                          ? isTabletMode
                            ? `Terhubung ke PC (${wb.roomId})`
                            : `${wb.p2pPeerCount} Remote aktif · ${wb.roomId}`
                          : `Scan QR / kode ruang ${wb.roomId}`}
                      </div>
                    </div>
                  </button>

                  <div className="h-px bg-slate-100 my-1 mx-2" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleInstallAppClick()}
                    className="w-full flex items-center gap-3 p-2.5 rounded-xl text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                      <Download className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 leading-tight flex items-center gap-1.5">
                        <span>Pasang Aplikasi</span>
                        <Smartphone className="w-3 h-3 text-slate-400 shrink-0" />
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {pwa.isInstallable
                          ? 'Instal langsung di perangkat ini'
                          : 'Buka cepat layar penuh & mode offline'}
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Independent Collapse Header Trigger */}
            <button
              type="button"
              onClick={() => {
                setIsActionMenuOpen(false);
                setHeaderCollapsed(true);
              }}
              title="Ciutkan menu header agar papan tulis lebih bersih"
              aria-label="Ciutkan Header"
              className="min-w-[42px] min-h-[42px] rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
            >
              <PanelTopClose className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Floating Top-Left Slim Dock when Header is Collapsed & Left Sidebar is Collapsed/Hidden (0% canvas overlap) */}
      {!chromeCollapsed && headerCollapsed && (sidebarCollapsed || isCanvasReadOnly) && (
        <div
          role="group"
          aria-label="Kontrol Header dan Undo Redo"
          className="fixed top-[max(0.625rem,env(safe-area-inset-top))] left-[max(0.5rem,env(safe-area-inset-left))] z-30 min-w-[44px] py-2 px-1.5 rounded-2xl bg-white/95 sm:backdrop-blur-md border border-slate-200/90 shadow-lg flex flex-col items-center gap-1"
        >
          <button
            type="button"
            onClick={() => setHeaderCollapsed(false)}
            title={`Tampilkan menu header (obeecreatives · ${wb.roomId})`}
            aria-label="Tampilkan Header"
            className="w-[34px] h-[34px] rounded-xl inline-flex items-center justify-center text-teal-600 hover:bg-teal-50 transition-all active:scale-95"
          >
            <PanelTopOpen className="w-4 h-4 shrink-0" />
          </button>

          {!isCanvasReadOnly && (
            <>
              <span className="w-5 h-px bg-slate-200 my-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={wb.undo}
                disabled={!wb.canUndo}
                title="Urungkan (Ctrl+Z)"
                aria-label="Undo"
                className="w-[34px] h-[34px] rounded-xl inline-flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={wb.redo}
                disabled={!wb.canRedo}
                title="Ulangi (Ctrl+Y)"
                aria-label="Redo"
                className="w-[34px] h-[34px] rounded-xl inline-flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      )}

      {/* MAIN WORKSPACE: Left Drawing Mini-Sidebar + Full-Height 16:9 Canvas Stage + Right Flipchart Mini-Sidebar */}
      <main
        className={`flex-1 min-h-0 w-full flex flex-row items-stretch gap-2 sm:gap-3 ${
          chromeCollapsed
            ? 'p-1.5 sm:p-3 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))]'
            : isShortLandscape
            ? 'px-2 py-1 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.375rem,env(safe-area-inset-bottom))]'
            : 'px-2.5 py-2 sm:px-4 sm:py-3 pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] pb-[max(0.625rem,env(safe-area-inset-bottom))]'
        } relative`}
      >
        {/* Left Collapsible Mini-Sidebar for Drawing Tools (+ Integrated Top Expand/Undo Bar when Header is Collapsed & Sidebar Expanded) */}
        {!chromeCollapsed && !isCanvasReadOnly && (
          sidebarCollapsed ? (
            <DrawingToolbar
              activeTool={activeTool}
              onSelectTool={setActiveTool}
              boardMode={wb.boardMode}
              color={color}
              onSelectColor={setColor}
              stickyColor={stickyColor}
              onSelectStickyColor={setStickyColor}
              strokeSize={strokeSize}
              onSelectStrokeSize={setStrokeSize}
              fontSize={fontSize}
              onSelectFontSize={setFontSize}
              background={wb.activePage?.background || 'white'}
              onSelectBackground={(bg) => void wb.setActivePageBackground(bg)}
              smoothWriting={smoothWriting}
              onToggleSmoothWriting={handleToggleSmoothWriting}
              shapeSnap={shapeSnap}
              onToggleShapeSnap={handleToggleShapeSnap}
              onClearPage={wb.clearActivePage}
              onOpenTemplates={() => setIsTemplatesOpen(true)}
              onInsertImageClick={() => imageFileInputRef.current?.click()}
              onOpenMindMap={() => setIsMindMapModalOpen(true)}
              collapsed={sidebarCollapsed}
              onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
              compact={isTabletMode}
            />
          ) : (
            <div className="shrink-0 flex flex-col gap-1.5 h-full max-h-full z-20">
              {headerCollapsed && (
                <div
                  role="group"
                  aria-label="Tampilkan Header dan Undo Redo"
                  className="shrink-0 w-[100px] sm:w-[110px] bg-white border border-slate-200/90 rounded-2xl shadow-sm p-1 flex items-center justify-between"
                >
                  <button
                    type="button"
                    onClick={() => setHeaderCollapsed(false)}
                    title={`Tampilkan menu header (obeecreatives · ${wb.roomId})`}
                    aria-label="Tampilkan Header"
                    className="w-[30px] sm:w-[32px] h-[34px] rounded-xl inline-flex items-center justify-center text-teal-600 hover:bg-teal-50 transition-colors"
                  >
                    <PanelTopOpen className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={wb.undo}
                    disabled={!wb.canUndo}
                    title="Urungkan (Ctrl+Z)"
                    aria-label="Undo"
                    className="w-[30px] sm:w-[32px] h-[34px] rounded-xl inline-flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={wb.redo}
                    disabled={!wb.canRedo}
                    title="Ulangi (Ctrl+Y)"
                    aria-label="Redo"
                    className="w-[30px] sm:w-[32px] h-[34px] rounded-xl inline-flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
                  >
                    <Redo2 className="w-4 h-4" />
                  </button>
                </div>
              )}
              <div className="flex-1 min-h-0 flex">
                <DrawingToolbar
                  activeTool={activeTool}
                  onSelectTool={setActiveTool}
                  boardMode={wb.boardMode}
                  color={color}
                  onSelectColor={setColor}
                  stickyColor={stickyColor}
                  onSelectStickyColor={setStickyColor}
                  strokeSize={strokeSize}
                  onSelectStrokeSize={setStrokeSize}
                  fontSize={fontSize}
                  onSelectFontSize={setFontSize}
                  background={wb.activePage?.background || 'white'}
                  onSelectBackground={(bg) => void wb.setActivePageBackground(bg)}
                  smoothWriting={smoothWriting}
                  onToggleSmoothWriting={handleToggleSmoothWriting}
                  shapeSnap={shapeSnap}
                  onToggleShapeSnap={handleToggleShapeSnap}
                  onClearPage={wb.clearActivePage}
                  onOpenTemplates={() => setIsTemplatesOpen(true)}
                  onInsertImageClick={() => imageFileInputRef.current?.click()}
                  onOpenMindMap={() => setIsMindMapModalOpen(true)}
                  collapsed={sidebarCollapsed}
                  onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
                  compact={isTabletMode}
                />
              </div>
            </div>
          )
        )}

        {/* Center Stage Column: Optional Mirror Bar + Precision 16:9 Flipchart OR Full-Bleed Kanvas Bebas */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center relative">
          {/* Subtle informational bar on Mirror mode */}
          {!chromeCollapsed && isCanvasReadOnly && (
            <div className="mb-1.5 w-full max-w-[1280px] flex items-center justify-between text-xs text-slate-600 px-1">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Monitor className="w-3.5 h-3.5 text-teal-600" />
                Mode Mirror Aktif — Layar menerima coretan live dari Tablet/HP secara otomatis.
              </span>
              <button
                type="button"
                onClick={() => wb.setLaptopCanEdit(true)}
                className="text-teal-700 font-semibold hover:underline"
              >
                Aktifkan Edit di Laptop
              </button>
            </div>
          )}

          {wb.boardMode === 'infinite' ? (
            /* Full-Bleed Infinite Canvas Stage (Kanvas Bebas) */
            <div className="flex-1 w-full h-full min-h-0 flex items-center justify-center">
              <WhiteboardCanvas
                background={wb.activePage?.background || 'white'}
                elements={wb.activePage?.elements || []}
                remoteLiveElement={wb.remoteLiveElement}
                activeTool={activeTool}
                color={color}
                stickyColor={stickyColor}
                strokeSize={strokeSize}
                fontSize={fontSize}
                smoothWriting={smoothWriting}
                shapeSnap={shapeSnap}
                readOnly={isCanvasReadOnly}
                infiniteMode={true}
                viewport={wb.infiniteViewport}
                onViewportChange={wb.updateInfiniteViewport}
                onAddElement={wb.addElement}
                onUpdateElement={wb.updateElement}
                onRemoveElement={wb.removeElementById}
                onEmitLiveStroke={wb.emitLiveStroke}
                onNotice={showToast}
              />
            </div>
          ) : (
            /* Mathematically exact 16:9 Container-Query Stage (auto-expands when header or sidebars collapse!) */
            <div className="flex-1 w-full h-full min-h-0 flex items-center justify-center [container-type:size]">
              <div
                className="flex items-center justify-center"
                style={{
                  width: 'min(100cqw, calc(100cqh * 16 / 9))',
                  height: 'min(100cqh, calc(100cqw * 9 / 16))',
                }}
              >
                <WhiteboardCanvas
                  background={wb.activePage?.background || 'white'}
                  elements={wb.activePage?.elements || []}
                  remoteLiveElement={wb.remoteLiveElement}
                  activeTool={activeTool}
                  color={color}
                  stickyColor={stickyColor}
                  strokeSize={strokeSize}
                  fontSize={fontSize}
                  smoothWriting={smoothWriting}
                  shapeSnap={shapeSnap}
                  readOnly={isCanvasReadOnly}
                  onAddElement={wb.addElement}
                  onUpdateElement={wb.updateElement}
                  onRemoveElement={wb.removeElementById}
                  onEmitLiveStroke={wb.emitLiveStroke}
                  onNotice={showToast}
                />
              </div>
            </div>
          )}
        </div>

        {/* Right Collapsible Mini-Sidebar for Flipchart Pages & Mode Switcher (Flipchart Mode Only) */}
        {!chromeCollapsed && wb.boardMode === 'flipchart' && (
          <FlipchartBar
            pages={wb.flipchartPages}
            activePageId={wb.activePageId}
            readOnly={isCanvasReadOnly}
            collapsed={rightSidebarCollapsed}
            onToggleCollapse={() => setRightSidebarCollapsed((v) => !v)}
            isTabletMode={isTabletMode}
            onToggleViewMode={() => wb.setViewMode(isTabletMode ? 'projector' : 'tablet')}
            onSelectPage={(id) => void wb.selectPage(id)}
            onAddPage={() => void wb.addPage()}
            onRenamePage={(id, name) => void wb.renamePage(id, name)}
            onDeletePage={(id) => void wb.deletePage(id)}
          />
        )}

        {/* FULLSCREEN / FOCUS MODE: Auto-Hide Edge-Hover Floating Overlays (0% permanent canvas overlap!) */}
        {chromeCollapsed && (
          <>
            {/* Left Floating Drawing Toolbar (Revealed on Left-Edge Hover, Pinned, or Touch Edge Tap) */}
            {!isCanvasReadOnly && (
              <div
                data-floating-overlay="left"
                onMouseEnter={() => {
                  leftHoverInsideRef.current = true;
                  clearLeftHideTimer();
                  setLeftFloatOpen(true);
                }}
                onMouseLeave={() => {
                  leftHoverInsideRef.current = false;
                  scheduleLeftHide();
                }}
                className={`fixed left-[max(0.75rem,env(safe-area-inset-left))] top-1/2 -translate-y-1/2 z-40 h-[min(640px,calc(100dvh-2rem))] flex transition-all duration-200 ease-out ${
                  leftFloatOpen || leftFloatPinned
                    ? 'translate-x-0 opacity-100 pointer-events-auto'
                    : '-translate-x-[130%] opacity-0 pointer-events-none'
                }`}
              >
                <DrawingToolbar
                  activeTool={activeTool}
                  onSelectTool={setActiveTool}
                  boardMode={wb.boardMode}
                  color={color}
                  onSelectColor={setColor}
                  stickyColor={stickyColor}
                  onSelectStickyColor={setStickyColor}
                  strokeSize={strokeSize}
                  onSelectStrokeSize={setStrokeSize}
                  fontSize={fontSize}
                  onSelectFontSize={setFontSize}
                  background={wb.activePage?.background || 'white'}
                  onSelectBackground={(bg) => void wb.setActivePageBackground(bg)}
                  smoothWriting={smoothWriting}
                  onToggleSmoothWriting={handleToggleSmoothWriting}
                  shapeSnap={shapeSnap}
                  onToggleShapeSnap={handleToggleShapeSnap}
                  onClearPage={wb.clearActivePage}
                  onOpenTemplates={() => setIsTemplatesOpen(true)}
                  onInsertImageClick={() => imageFileInputRef.current?.click()}
                  onOpenMindMap={() => setIsMindMapModalOpen(true)}
                  collapsed={false}
                  onToggleCollapse={() => setLeftFloatOpen(false)}
                  compact={isTabletMode}
                  floatingMode={true}
                  pinned={leftFloatPinned}
                  onTogglePin={() => setLeftFloatPinned((p) => !p)}
                />
              </div>
            )}

            {/* Bottom Floating Quick Dock (Undo/Redo + Smoothing + Shape Snap + Flipchart + QR + PDF + Pin + Exit) */}
            <FullscreenFloatingDock
              visible={bottomFloatOpen || bottomFloatPinned || bottomPopoverOpen}
              pinned={bottomFloatPinned}
              isFullscreen={isFullscreen}
              readOnly={isCanvasReadOnly}
              roomId={wb.roomId}
              pages={wb.flipchartPages}
              activePageId={wb.activePageId}
              canUndo={wb.canUndo}
              canRedo={wb.canRedo}
              smoothWriting={smoothWriting}
              onToggleSmoothWriting={handleToggleSmoothWriting}
              shapeSnap={shapeSnap}
              onToggleShapeSnap={handleToggleShapeSnap}
              onUndo={wb.undo}
              onRedo={wb.redo}
              onSelectPage={(id) => void wb.selectPage(id)}
              onAddPage={() => void wb.addPage()}
              onOpenConnect={() => setIsConnectOpen(true)}
              onExportPDF={handleExportPDF}
              onTogglePin={() => setBottomFloatPinned((p) => !p)}
              onExit={() => {
                if (isFullscreen) {
                  void toggleFullscreen();
                } else {
                  setChromeCollapsed(false);
                }
              }}
              onPointerEnter={() => {
                bottomHoverInsideRef.current = true;
                clearBottomHideTimer();
                setBottomFloatOpen(true);
              }}
              onPointerLeave={() => {
                bottomHoverInsideRef.current = false;
                scheduleBottomHide();
              }}
              onPopoverOpenChange={setBottomPopoverOpen}
            />

            {/* Subtle Edge Tap Handles ONLY for Touchscreens (Tablet/HP without mouse hover) */}
            {isTouchPrimary && !isCanvasReadOnly && !(leftFloatOpen || leftFloatPinned) && (
              <button
                type="button"
                data-floating-overlay="left-handle"
                onClick={() => setLeftFloatOpen(true)}
                aria-label="Tampilkan Alat Tulis"
                className="fixed left-0 top-1/2 -translate-y-1/2 z-30 pl-1 pr-3 py-6 flex items-center justify-center"
              >
                <span className="w-1 h-14 rounded-full bg-slate-400/55 shadow-xs" />
              </button>
            )}

            {isTouchPrimary && !(bottomFloatOpen || bottomFloatPinned || bottomPopoverOpen) && (
              <button
                type="button"
                data-floating-overlay="bottom-handle"
                onClick={() => setBottomFloatOpen(true)}
                aria-label="Tampilkan Dock Kontrol"
                className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 pb-1 pt-3 px-6 flex items-center justify-center"
              >
                <span className="h-1 w-16 rounded-full bg-slate-400/55 shadow-xs" />
              </button>
            )}
          </>
        )}

        {/* Export / Draft / Rotation / Room Confirmation Toast */}
        {exportNotice && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] text-center bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg">
            {exportNotice}
          </div>
        )}
      </main>

      {/* Modals & Overlays */}
      <ConnectModal
        isOpen={isConnectOpen}
        onClose={() => setIsConnectOpen(false)}
        viewMode={wb.viewMode}
        roomId={wb.roomId}
        user={wb.user}
        authError={wb.authError}
        anonymousProviderDisabled={wb.anonymousProviderDisabled}
        cloudState={wb.cloudState}
        cloudMessage={wb.cloudMessage}
        p2pState={wb.p2pState}
        p2pPeerCount={wb.p2pPeerCount}
        p2pMessage={wb.p2pMessage}
        onSwitchRoom={wb.switchRoom}
        onCreateNewRoom={wb.createNewRoom}
        onRetryConnect={wb.retryCloudConnect}
        onSignIn={wb.handleGoogleSignIn}
        onSignOut={wb.handleGoogleSignOut}
        onSwitchToExtendHere={() => wb.setViewMode('extend')}
        onSwitchToTabletHere={() => wb.setViewMode('tablet')}
        onRoomSwitched={(code, isRemote) =>
          showToast(
            isRemote
              ? `Menghubungkan Remote ke papan PC (${code})...`
              : `Ruang aktif: ${code}`
          )
        }
      />

      <PWAInstallModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        isInstallable={pwa.isInstallable}
        platform={pwa.platform}
        isInIframe={pwa.isInIframe}
        onInstall={pwa.install}
      />

      <TemplateDrawer
        isOpen={isTemplatesOpen}
        onClose={() => setIsTemplatesOpen(false)}
        templates={wb.allTemplates}
        onApply={(tpl, mode) => void wb.applyTemplateToActivePage(tpl, mode)}
        onSaveCurrentAsTemplate={wb.saveActivePageAsTemplate}
        onDeleteCustom={wb.deleteCustomTemplate}
      />

      <MindMapModal
        isOpen={isMindMapModalOpen}
        onClose={() => setIsMindMapModalOpen(false)}
        onCreateMindMap={handleCreateMindMap}
      />

      {/* Hidden File Input for Toolbar "Sisipkan Gambar" Button */}
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            void handleInsertImageBlob(file);
          }
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
