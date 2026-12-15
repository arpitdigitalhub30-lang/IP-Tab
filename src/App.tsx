import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  GripHorizontal,
  GripVertical,
  Radio,
  RefreshCw,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { FloatingToolbar } from './components/FloatingToolbar';
import { RecordingModal } from './components/RecordingModal';
import { ResourcePanel } from './components/ResourcePanel';
import { StudyImportModal } from './components/StudyImportModal';
import { WebcamPiP } from './components/WebcamPiP';
import { SanviLogoMark, WelcomeSplash } from './components/WelcomeSplash';
import {
  WhiteboardCanvas,
  type WhiteboardCanvasHandle,
} from './components/WhiteboardCanvas';
import { usePWAInstall } from './hooks/usePWAInstall';
import type { AiStudyResult } from './types/aiStudy';
import {
  createBlankPage,
  type BoardBackground,
  type BoardPage,
  type CanvasElement,
  type ImageItem,
  type ImportedResource,
  type LassoClipboardData,
  type RecordingConfig,
  type RulerState,
  type SetupModalMode,
  type TextItem,
  type ToolSettings,
  type VoiceFilterId,
} from './types/board';
import { buildMicConstraints, VoiceAudioProcessor } from './utils/audioProcessor';
import { isDarkBackground } from './utils/canvasRender';
import { exportAllPagesAsPDF, exportCurrentPageAsPNG } from './utils/exportBoard';
import { parseImportedFiles, parseYouTubeUrl } from './utils/fileParsers';
import {
  isHeicFile,
  isSupportedImageFile,
  processImportedImage,
} from './utils/imageProcessor';

function pickSupportedMimeType(hasVideo: boolean): { mimeType: string; ext: string } {
  const videoCandidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  const audioCandidates = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/mp4', ext: 'mp4' },
  ];
  const list = hasVideo ? videoCandidates : audioCandidates;
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    for (const c of list) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        return c;
      }
    }
  }
  return hasVideo ? { mimeType: 'video/webm', ext: 'webm' } : { mimeType: 'audio/webm', ext: 'webm' };
}

export default function App() {
  const boardRef = useRef<WhiteboardCanvasHandle>(null);
  const globalFileInputRef = useRef<HTMLInputElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);

  // Multi-page whiteboard state
  const [pages, setPages] = useState<BoardPage[]>(() => [createBlankPage(1, 'white')]);
  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [lassoClipboard, setLassoClipboard] = useState<LassoClipboardData | null>(null);

  // Active tool & drawing settings (restore persisted Only Pen Mode preference)
  const [settings, setSettings] = useState<ToolSettings>(() => {
    let savedOnlyPen = false;
    try {
      savedOnlyPen = window.localStorage.getItem('sanviboard_only_pen_mode') === 'true';
    } catch {
      savedOnlyPen = false;
    }
    return {
      tool: 'pen',
      penColor: '#0F172A',
      penSize: 5,
      pencilColor: '#334155',
      pencilSize: 3,
      highlighterColor: '#FDE047',
      highlighterSize: 24,
      laserColor: '#EF4444',
      eraserMode: 'stroke',
      eraserSize: 26,
      shapeColor: '#0F172A',
      shapeSize: 3.5,
      textColor: '#0F172A',
      textSize: 24,
      palmRejection: savedOnlyPen,
      showGridOverlay: false,
    };
  });

  const { isInstallable, isInstalled, isIOS, isOnline, install } = usePWAInstall();

  // On-screen interactive Maths Ruler
  const [ruler, setRuler] = useState<RulerState>({
    visible: false,
    x: 420,
    y: 300,
    angle: 0,
    length: 420,
  });

  // Double Window (Split-Screen) state
  const [splitScreen, setSplitScreen] = useState<boolean>(false);
  const [splitRatio, setSplitRatio] = useState<number>(48); // percent for left/top resource panel
  const [isPortraitMobile, setIsPortraitMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 && window.innerHeight > window.innerWidth : false
  );
  const dividerDraggingRef = useRef<boolean>(false);

  // Resource viewer & AI Universal Study Import state
  const [resource, setResource] = useState<ImportedResource | null>(null);
  const [isLoadingResource, setIsLoadingResource] = useState<boolean>(false);
  const [resourceLoadingMessage, setResourceLoadingMessage] = useState<string>(
    'Loading study resource...'
  );
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [importModalOpen, setImportModalOpen] = useState<boolean>(false);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [taskbarCollapsed, setTaskbarCollapsed] = useState<boolean>(false);
  const [showWelcomeSplash, setShowWelcomeSplash] = useState<boolean>(true);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const dragCounterRef = useRef<number>(0);
  const resourcePanelWrapperRef = useRef<HTMLDivElement>(null);

  // Transient toast message
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  }, []);

  // Smart Lecture Recording state
  const supportsDisplayMedia =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';

  const [recordingModalOpen, setRecordingModalOpen] = useState<boolean>(false);
  const [setupModalMode, setSetupModalMode] = useState<SetupModalMode>('record');
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [recordingConfig, setRecordingConfig] = useState<RecordingConfig>({
    recordBoard: true,
    recordAudio: true,
    includeWebcam: false,
    captureSource: 'canvas',
    aspectRatio: '16:9',
    micDeviceId: '',
    micGroup: 'builtin',
    micLabel: 'Phone Mic',
    noiseReduction: true,
    echoCancellation: true,
    voiceClarityBoost: true,
    voiceFilter: 'original',
  });
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [webcamStream, setWebcamStream] = useState<MediaStream | null>(null);
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);

  // YouTube Live Clean Full-Screen Mode & Standalone Face-Cam PiP state
  const [liveMode, setLiveMode] = useState<boolean>(false);
  const [liveBannerVisible, setLiveBannerVisible] = useState<boolean>(false);
  const liveBannerTimerRef = useRef<number | null>(null);
  const [liveWebcamStream, setLiveWebcamStream] = useState<MediaStream | null>(null);
  const [cameraErrorModal, setCameraErrorModal] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [isRetryingCamera, setIsRetryingCamera] = useState<boolean>(false);
  const liveWebcamRef = useRef<MediaStream | null>(null);
  const enteredNativeFullscreenRef = useRef<boolean>(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const activeStreamsRef = useRef<MediaStream[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioProcessorRef = useRef<VoiceAudioProcessor | null>(null);
  const displayVideoRef = useRef<HTMLVideoElement | null>(null);
  const compositeRafRef = useRef<number | null>(null);
  const recordExtRef = useRef<string>('webm');
  const recordMimeRef = useRef<string>('video/webm');

  // Permanent Edge-to-Edge Full-Screen Sync (--app-height / --app-width for Android 11 WA65C & all devices)
  useEffect(() => {
    const root = document.documentElement;
    const syncViewportVars = () => {
      const w = Math.max(1, Math.round(window.innerWidth));
      const h = Math.max(1, Math.round(window.innerHeight));
      root.style.setProperty('--app-width', `${w}px`);
      root.style.setProperty('--app-height', `${h}px`);
      setIsPortraitMobile(w < 768 && h > w);
    };

    syncViewportVars();
    const ro = new ResizeObserver(syncViewportVars);
    ro.observe(root);
    window.addEventListener('resize', syncViewportVars);
    window.addEventListener('orientationchange', syncViewportVars);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewportVars);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncViewportVars);
      window.removeEventListener('orientationchange', syncViewportVars);
      vv?.removeEventListener('resize', syncViewportVars);
    };
  }, []);

  // Sync Live Mode if user exits native browser fullscreen via Esc key
  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement) {
        enteredNativeFullscreenRef.current = true;
      } else if (enteredNativeFullscreenRef.current) {
        enteredNativeFullscreenRef.current = false;
        setLiveMode(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Cleanup standalone live webcam and timers on unmount
  useEffect(() => {
    return () => {
      liveWebcamRef.current?.getTracks().forEach((t) => t.stop());
      if (liveBannerTimerRef.current) {
        window.clearTimeout(liveBannerTimerRef.current);
      }
    };
  }, []);

  const dismissLiveBanner = useCallback(() => {
    setLiveBannerVisible(false);
    if (liveBannerTimerRef.current) {
      window.clearTimeout(liveBannerTimerRef.current);
      liveBannerTimerRef.current = null;
    }
  }, []);

  // Enter YouTube Live Clean Full-Screen Mode (called after user confirms Setup Modal)
  const enterLiveMode = useCallback(async () => {
    setRecordingModalOpen(false);
    boardRef.current?.commitFloatingSelection();
    setLiveMode(true);
    setSelectedImageId(null);
    setLiveBannerVisible(true);
    if (liveBannerTimerRef.current) {
      window.clearTimeout(liveBannerTimerRef.current);
    }
    liveBannerTimerRef.current = window.setTimeout(() => {
      setLiveBannerVisible(false);
      liveBannerTimerRef.current = null;
    }, 3000);

    try {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // Still keep clean Live Mode active even if fullscreen is restricted in an iframe
    }
  }, []);

  // Toggle Live Mode: opens Pre-Live Setup Modal before entering, or exits cleanly if already ON
  const handleToggleLiveMode = useCallback(async () => {
    if (!liveMode) {
      setSetupModalMode('live');
      setRecordingError(null);
      setRecordingModalOpen(true);
    } else {
      setLiveMode(false);
      dismissLiveBanner();
      enteredNativeFullscreenRef.current = false;
      try {
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          await document.exitFullscreen();
        }
      } catch {
        // ignore exitFullscreen errors
      }
    }
  }, [dismissLiveBanner, liveMode]);

  // Request mobile-friendly front camera stream for Face-Cam PiP
  const startFaceCamStream = useCallback(async () => {
    setIsRetryingCamera(true);
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraErrorModal({
          title: 'Camera Unavailable',
          message:
            'Camera permission blocked or running inside an embedded preview. Open in a direct browser tab or allow Camera in App/Site Settings.',
        });
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 320 },
          height: { ideal: 320 },
        },
        audio: false,
      });
      liveWebcamRef.current = stream;
      setLiveWebcamStream(stream);
      setCameraErrorModal(null);
    } catch (err) {
      const errName = (err as { name?: string })?.name || '';
      const isNoCamera = errName === 'NotFoundError' || errName === 'DevicesNotFoundError';
      const isBusy = errName === 'NotReadableError' || errName === 'TrackStartError';
      setCameraErrorModal({
        title: isNoCamera
          ? 'No Front Camera Detected'
          : isBusy
          ? 'Camera Is Busy'
          : 'Camera Access Blocked',
        message: isNoCamera
          ? 'No front camera was found on this device. Connect a webcam or check App/Site Settings, then try again.'
          : isBusy
          ? 'Another app is currently using the camera. Close the other camera app and tap Retry Camera.'
          : 'Camera permission blocked or running inside an embedded preview. Open in a direct browser tab or allow Camera in App/Site Settings.',
      });
    } finally {
      setIsRetryingCamera(false);
    }
  }, []);

  // Toggle draggable Face-Cam (Webcam PiP) independently for YouTube Live classes
  const handleToggleFaceCam = useCallback(async () => {
    if (liveWebcamRef.current) {
      liveWebcamRef.current.getTracks().forEach((t) => t.stop());
      liveWebcamRef.current = null;
      setLiveWebcamStream(null);
      if (!liveMode) showToast('Face-Cam turned off');
      return;
    }

    if (webcamStream) {
      // If recording webcam is active, keep recording stream intact
      return;
    }

    await startFaceCamStream();
  }, [liveMode, showToast, startFaceCamStream, webcamStream]);

  // Recording timer
  useEffect(() => {
    if (!isRecording || isPaused) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording, isPaused]);

  const activePage = pages[activePageIndex] || pages[0];
  const activeBgRef = useRef<BoardBackground>(activePage.background);
  useEffect(() => {
    activeBgRef.current = activePage.background;
  }, [activePage.background]);

  // Page mutation helpers
  const mutateActivePage = useCallback(
    (updater: (page: BoardPage) => BoardPage) => {
      setPages((prev) =>
        prev.map((p, idx) => (idx === activePageIndex ? updater(p) : p))
      );
    },
    [activePageIndex]
  );

  const MAX_HISTORY_STEPS = 60;

  const handleAddElement = useCallback(
    (el: CanvasElement) => {
      mutateActivePage((page) => ({
        ...page,
        undoStack: [...page.undoStack.slice(-(MAX_HISTORY_STEPS - 1)), page.elements],
        redoStack: [],
        elements: [...page.elements, el],
      }));
    },
    [mutateActivePage]
  );

  const handleReplaceElements = useCallback(
    (next: CanvasElement[], pushUndo = true, undoBaseline?: CanvasElement[]) => {
      mutateActivePage((page) => ({
        ...page,
        undoStack: pushUndo
          ? [...page.undoStack.slice(-(MAX_HISTORY_STEPS - 1)), undoBaseline ?? page.elements]
          : page.undoStack,
        redoStack: pushUndo ? [] : page.redoStack,
        elements: next,
      }));
    },
    [mutateActivePage]
  );

  const handleUpdateElement = useCallback(
    (id: string, patch: Partial<CanvasElement>, pushUndo = false) => {
      mutateActivePage((page) => ({
        ...page,
        undoStack: pushUndo
          ? [...page.undoStack.slice(-(MAX_HISTORY_STEPS - 1)), page.elements]
          : page.undoStack,
        redoStack: pushUndo ? [] : page.redoStack,
        elements: page.elements.map((el) =>
          el.id === id ? ({ ...el, ...patch } as CanvasElement) : el
        ),
      }));
    },
    [mutateActivePage]
  );

  const handleDeleteElement = useCallback(
    (id: string) => {
      mutateActivePage((page) => ({
        ...page,
        undoStack: [...page.undoStack.slice(-(MAX_HISTORY_STEPS - 1)), page.elements],
        redoStack: [],
        elements: page.elements.filter((el) => el.id !== id),
      }));
    },
    [mutateActivePage]
  );

  const handleUndo = useCallback(() => {
    setSelectedImageId(null);
    if (boardRef.current?.discardFloatingSelection()) {
      return;
    }
    mutateActivePage((page) => {
      if (page.undoStack.length === 0) return page;
      const previous = page.undoStack[page.undoStack.length - 1];
      return {
        ...page,
        elements: previous,
        undoStack: page.undoStack.slice(0, -1),
        redoStack: [...page.redoStack.slice(-(MAX_HISTORY_STEPS - 1)), page.elements],
      };
    });
  }, [mutateActivePage]);

  const handleRedo = useCallback(() => {
    boardRef.current?.commitFloatingSelection();
    setSelectedImageId(null);
    mutateActivePage((page) => {
      if (page.redoStack.length === 0) return page;
      const next = page.redoStack[page.redoStack.length - 1];
      return {
        ...page,
        elements: next,
        undoStack: [...page.undoStack.slice(-(MAX_HISTORY_STEPS - 1)), page.elements],
        redoStack: page.redoStack.slice(0, -1),
      };
    });
  }, [mutateActivePage]);

  // One-Click Undo-Safe Clear Board: clears ONLY the whiteboard ink layer (preserves placed photos, PDFs & Split-Screen)
  const handleClearPage = useCallback(() => {
    const clearedFloating = boardRef.current?.discardFloatingSelection() ?? false;
    setSelectedImageId(null);
    const hasInkToClear = activePage.elements.some((el) => el.kind !== 'image');
    if (!hasInkToClear) {
      showToast(clearedFloating ? 'Board ink cleared' : 'Board is already clear');
      return;
    }
    mutateActivePage((page) => {
      const preservedImages = page.elements.filter((el) => el.kind === 'image');
      if (preservedImages.length === page.elements.length) {
        return page;
      }
      return {
        ...page,
        undoStack: [...page.undoStack.slice(-(MAX_HISTORY_STEPS - 1)), page.elements],
        redoStack: [],
        elements: preservedImages,
      };
    });
    showToast('Board ink cleared — tap Undo to restore');
  }, [activePage.elements, mutateActivePage, showToast]);

  const handleChangeBackground = useCallback(
    (bg: BoardBackground) => {
      const targetDark = isDarkBackground(bg);
      mutateActivePage((page) => ({ ...page, background: bg }));

      // Smart Auto Ink Contrast when switching between dark (Blackboard/Greenboard) & light boards
      setSettings((prev) => {
        const isLightInk = (c: string) => {
          const u = c.toUpperCase();
          return u === '#FFFFFF' || u === '#F8FAFC' || u === '#FEF08A';
        };
        const isDarkInk = (c: string) => {
          const u = c.toUpperCase();
          return (
            u === '#0F172A' ||
            u === '#000000' ||
            u === '#1E293B' ||
            u === '#334155' ||
            u === '#1D4ED8'
          );
        };
        if (targetDark) {
          return {
            ...prev,
            penColor: isDarkInk(prev.penColor) ? '#FFFFFF' : prev.penColor,
            pencilColor: isDarkInk(prev.pencilColor) ? '#FFFFFF' : prev.pencilColor,
            shapeColor: isDarkInk(prev.shapeColor) ? '#FFFFFF' : prev.shapeColor,
            textColor: isDarkInk(prev.textColor) ? '#FFFFFF' : prev.textColor,
          };
        }
        return {
          ...prev,
          penColor: isLightInk(prev.penColor) ? '#0F172A' : prev.penColor,
          pencilColor: isLightInk(prev.pencilColor) ? '#334155' : prev.pencilColor,
          shapeColor: isLightInk(prev.shapeColor) ? '#0F172A' : prev.shapeColor,
          textColor: isLightInk(prev.textColor) ? '#0F172A' : prev.textColor,
        };
      });
    },
    [mutateActivePage]
  );

  // Page management
  const handleAddPage = useCallback(() => {
    boardRef.current?.commitFloatingSelection();
    setSelectedImageId(null);
    const nextIdx = pages.length;
    const newPage = createBlankPage(nextIdx + 1, activePage.background);
    setPages((prev) => [...prev, newPage]);
    setActivePageIndex(nextIdx);
  }, [activePage.background, pages.length]);

  const handleDuplicatePage = useCallback(() => {
    const committed = boardRef.current?.commitFloatingSelection();
    setSelectedImageId(null);
    const sourceElements = committed ?? activePage.elements;
    const copy: BoardPage = {
      ...createBlankPage(pages.length + 1, activePage.background),
      elements: sourceElements.map((el) => ({
        ...el,
        id: `${el.id}-copy-${Math.random().toString(36).slice(2, 5)}`,
      })),
    };
    setPages((prev) => {
      const next = [...prev];
      next.splice(activePageIndex + 1, 0, copy);
      return next;
    });
    setActivePageIndex(activePageIndex + 1);
    showToast('Page duplicated');
  }, [activePage, activePageIndex, pages.length, showToast]);

  const handleDeletePage = useCallback(
    (idx: number) => {
      if (pages.length <= 1) return;
      boardRef.current?.discardFloatingSelection();
      setSelectedImageId(null);
      setPages((prev) => prev.filter((_, i) => i !== idx));
      setActivePageIndex((curr) => {
        if (idx < curr) return curr - 1;
        if (idx === curr) return Math.max(0, curr - 1);
        return curr;
      });
    },
    [pages.length]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedImageId) {
        e.preventDefault();
        handleDeleteElement(selectedImageId);
        setSelectedImageId(null);
      } else if (e.key === 'Escape') {
        setSelectedImageId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDeleteElement, handleRedo, handleUndo, selectedImageId]);

  // Place image or snipped region onto whiteboard (at optional drop coordinates or inside current view)
  const placeImageOnBoard = useCallback(
    (
      src: string,
      rawW: number,
      rawH: number,
      label: string,
      dropPos?: { clientX: number; clientY: number }
    ) => {
      const boardSize = boardRef.current?.getSize() || { width: 800, height: 600 };
      const boardRect = boardRef.current?.getRect();
      const vp = boardRef.current?.getViewport() || { scale: 1, x: 0, y: 0 };
      const maxW = Math.max(220, Math.min(540, boardSize.width * 0.62));
      const maxH = Math.max(160, Math.min(420, boardSize.height * 0.45));
      const scale = Math.min(1, maxW / Math.max(1, rawW), maxH / Math.max(1, rawH));
      const width = Math.round(Math.max(80, (rawW * scale) / vp.scale));
      const height = Math.round(Math.max(60, (rawH * scale) / vp.scale));

      let worldX = Math.round((28 - vp.x) / vp.scale);
      let worldY = Math.round((28 - vp.y) / vp.scale);
      if (dropPos && boardRect) {
        const localX = dropPos.clientX - boardRect.left;
        const localY = dropPos.clientY - boardRect.top;
        worldX = Math.round((localX - vp.x) / vp.scale - width / 2);
        worldY = Math.round((localY - vp.y) / vp.scale - height / 2);
      }

      const item: ImageItem = {
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'image',
        x: worldX,
        y: worldY,
        width,
        height,
        src,
        label,
      };
      handleAddElement(item);
      setSelectedImageId(item.id);
      setSettings((prev) => ({ ...prev, tool: 'select' }));
      showToast('Added to board — drag or 2-finger pinch to resize');
    },
    [handleAddElement, showToast]
  );

  // Place pasted or dropped text card directly onto the active whiteboard canvas
  const placeTextOnBoard = useCallback(
    (rawText: string, dropPos?: { clientX: number; clientY: number }) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;
      const boardSize = boardRef.current?.getSize() || { width: 800, height: 600 };
      const boardRect = boardRef.current?.getRect();
      const vp = boardRef.current?.getViewport() || { scale: 1, x: 0, y: 0 };

      let worldX = Math.round((Math.min(80, boardSize.width * 0.12) - vp.x) / vp.scale);
      let worldY = Math.round((Math.min(80, boardSize.height * 0.15) - vp.y) / vp.scale);
      if (dropPos && boardRect) {
        const localX = dropPos.clientX - boardRect.left;
        const localY = dropPos.clientY - boardRect.top;
        worldX = Math.round((localX - vp.x) / vp.scale);
        worldY = Math.round((localY - vp.y) / vp.scale);
      }

      const dark = isDarkBackground(activeBgRef.current);
      const item: TextItem = {
        id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'text',
        x: worldX,
        y: worldY,
        text: trimmed.slice(0, 1200),
        color: dark ? '#F8FAFC' : '#0F172A',
        fontSize: Math.max(18, Math.min(36, settings.textSize)),
      };
      handleAddElement(item);
      setSelectedImageId(null);
      setSettings((prev) => ({ ...prev, tool: 'select' }));
      showToast('Text added to board — drag to move');
    },
    [handleAddElement, settings.textSize, showToast]
  );

  // Process any pasted or dropped image File/Blob (with automatic .heic conversion & downscale)
  const placeImageFileOnBoard = useCallback(
    async (
      fileOrBlob: File | Blob,
      label: string,
      dropPos?: { clientX: number; clientY: number }
    ) => {
      const file =
        fileOrBlob instanceof File
          ? fileOrBlob
          : new File([fileOrBlob], label || 'pasted-image.png', {
              type: fileOrBlob.type || 'image/png',
            });
      setResourceLoadingMessage(isHeicFile(file) ? 'Converting photo...' : 'Loading image...');
      setIsLoadingResource(true);
      try {
        const processed = await processImportedImage(file, {
          onStatus: (msg) => setResourceLoadingMessage(msg),
        });
        placeImageOnBoard(processed.dataUrl, processed.width, processed.height, label, dropPos);
      } catch (err) {
        showToast((err as Error)?.message || 'Could not load image');
      } finally {
        setIsLoadingResource(false);
        setResourceLoadingMessage('Loading study resource...');
      }
    },
    [placeImageOnBoard, showToast]
  );

  const revokeResourceUrls = useCallback((res: ImportedResource | null) => {
    if (!res) return;
    if (res.type === 'video' && res.src.startsWith('blob:')) {
      URL.revokeObjectURL(res.src);
    } else if (res.type === 'pptx') {
      res.slides.forEach((s) =>
        s.images.forEach((u) => {
          if (u.startsWith('blob:')) URL.revokeObjectURL(u);
        })
      );
    }
  }, []);

  const resourceRef = useRef<ImportedResource | null>(null);
  useEffect(() => {
    resourceRef.current = resource;
  }, [resource]);

  useEffect(() => {
    return () => {
      revokeResourceUrls(resourceRef.current);
    };
  }, [revokeResourceUrls]);

  // Universal file import handler (PDF, Word, Excel, PPT, Images including HEIC/HEIF, Local Videos)
  const handleImportFiles = useCallback(
    async (files: FileList | File[]) => {
      const fileArr = Array.from(files);
      const hasHeic = fileArr.some((f) => isHeicFile(f));
      setResourceLoadingMessage(hasHeic ? 'Converting photo...' : 'Loading study resource...');
      setIsLoadingResource(true);
      try {
        const parsed = await parseImportedFiles(fileArr, (msg) =>
          setResourceLoadingMessage(msg)
        );
        // If importing a single image while in Single Board Mode, place directly on canvas!
        if (parsed.type === 'image' && !splitScreen) {
          placeImageOnBoard(parsed.src, parsed.naturalWidth, parsed.naturalHeight, parsed.name);
          setSettings((prev) => ({ ...prev, tool: 'select' }));
        } else {
          revokeResourceUrls(resourceRef.current);
          setResource(parsed);
          setSplitScreen(true);
          showToast(`Loaded ${parsed.name}`);
        }
      } catch (err) {
        showToast((err as Error)?.message || 'Failed to import file');
      } finally {
        setIsLoadingResource(false);
        setResourceLoadingMessage('Loading study resource...');
      }
    },
    [placeImageOnBoard, revokeResourceUrls, showToast, splitScreen]
  );

  // YouTube link loader for Split-Screen Resource Panel
  const handleLoadYouTubeUrl = useCallback(
    (url: string) => {
      try {
        const parsed = parseYouTubeUrl(url);
        revokeResourceUrls(resourceRef.current);
        setResource(parsed);
        setSplitScreen(true);
        showToast('YouTube video loaded');
      } catch (err) {
        showToast((err as Error)?.message || 'Invalid YouTube link');
      }
    },
    [revokeResourceUrls, showToast]
  );

  // Open AI Study Analyzer result interactively inside Split-Screen Resource Panel
  const handleOpenAiResultInSplitScreen = useCallback(
    (result: AiStudyResult) => {
      revokeResourceUrls(resourceRef.current);
      setResource({
        type: 'ai-study',
        name: result.title,
        result,
      });
      setSplitScreen(true);
      showToast('Opened AI study sheet in Split-Screen — write or highlight over it');
    },
    [revokeResourceUrls, showToast]
  );

  // Touch-friendly Clipboard Paste Button (uses navigator.clipboard.read() with clean text fallback)
  const handlePasteFromClipboard = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      showToast('Use Ctrl+V to paste copied images or text');
      return;
    }

    try {
      if (typeof navigator.clipboard.read === 'function') {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            await placeImageFileOnBoard(blob, 'Pasted image');
            return;
          }
        }
        for (const item of items) {
          if (item.types.includes('text/plain')) {
            const blob = await item.getType('text/plain');
            const text = await blob.text();
            if (text.trim()) {
              placeTextOnBoard(text);
              return;
            }
          }
        }
      }

      if (typeof navigator.clipboard.readText === 'function') {
        const text = await navigator.clipboard.readText();
        if (text.trim()) {
          placeTextOnBoard(text);
          return;
        }
      }

      showToast('Clipboard is empty — copy an image or text first');
    } catch {
      // Fallback to readText if rich clipboard read permission is denied
      try {
        if (typeof navigator.clipboard.readText === 'function') {
          const text = await navigator.clipboard.readText();
          if (text.trim()) {
            placeTextOnBoard(text);
            return;
          }
        }
      } catch {
        // ignore fallback error
      }
      showToast('Clipboard blocked — press Ctrl+V or allow Clipboard access');
    }
  }, [placeImageFileOnBoard, placeTextOnBoard, showToast]);

  // Global Ctrl+V / System Paste Listener (images, screenshots, study files, or text)
  useEffect(() => {
    const onGlobalPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) {
        return;
      }

      const dt = e.clipboardData;
      if (!dt) return;

      // 1. Check pasted image items first (screenshots, Chrome/WhatsApp/Gallery photos)
      const items = Array.from(dt.items || []);
      for (const item of items) {
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file && isSupportedImageFile(file)) {
            e.preventDefault();
            await placeImageFileOnBoard(file, file.name || 'Pasted image');
            return;
          }
        }
      }

      // 2. Check other pasted files (PDF, Word, Excel, PPT, etc.)
      const files = Array.from(dt.files || []);
      if (files.length > 0) {
        e.preventDefault();
        if (files.length === 1 && isSupportedImageFile(files[0])) {
          await placeImageFileOnBoard(files[0], files[0].name || 'Pasted image');
        } else {
          await handleImportFiles(files);
        }
        return;
      }

      // 3. Check plain text
      const text = dt.getData('text/plain');
      if (text && text.trim()) {
        e.preventDefault();
        placeTextOnBoard(text);
        return;
      }

      // 4. Fallback to internal Lasso board selection clipboard if available
      if (lassoClipboard) {
        e.preventDefault();
        boardRef.current?.pasteLassoClipboard(lassoClipboard);
      }
    };

    window.addEventListener('paste', onGlobalPaste);
    return () => window.removeEventListener('paste', onGlobalPaste);
  }, [
    handleImportFiles,
    lassoClipboard,
    placeImageFileOnBoard,
    placeTextOnBoard,
  ]);

  // Load dragged web image URL cleanly into whiteboard (with text fallback if CORS blocks)
  const handleDropWebImageUrl = useCallback(
    async (
      url: string,
      dropPos?: { clientX: number; clientY: number }
    ): Promise<boolean> => {
      const trimmed = url.trim();
      if (!trimmed) return false;
      try {
        if (trimmed.startsWith('data:image/')) {
          const img = new Image();
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('Invalid image'));
            img.src = trimmed;
          });
          placeImageOnBoard(trimmed, img.naturalWidth, img.naturalHeight, 'Dropped image', dropPos);
          return true;
        }
        if (/^https?:\/\//i.test(trimmed)) {
          const resp = await fetch(trimmed);
          if (resp.ok) {
            const contentType = resp.headers.get('content-type') || '';
            if (contentType.startsWith('image/')) {
              const blob = await resp.blob();
              await placeImageFileOnBoard(blob, 'Web image', dropPos);
              return true;
            }
          }
        }
      } catch {
        // CORS or network blocked direct fetch — fall back safely below
      }
      return false;
    },
    [placeImageFileOnBoard, placeImageOnBoard]
  );

  // Full Drag-and-Drop handlers across the entire whiteboard & split-screen
  const handleWorkspaceDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current += 1;
    if (dragCounterRef.current === 1) {
      setIsDraggingOver(true);
    }
  };

  const handleWorkspaceDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleWorkspaceDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDraggingOver(false);
    }
  };

  const handleWorkspaceDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingOver(false);

    const dropPos = { clientX: e.clientX, clientY: e.clientY };
    const resourceRect = resourcePanelWrapperRef.current?.getBoundingClientRect();
    const droppedOnResourcePanel =
      splitScreen &&
      Boolean(
        resourceRect &&
          e.clientX >= resourceRect.left &&
          e.clientX <= resourceRect.right &&
          e.clientY >= resourceRect.top &&
          e.clientY <= resourceRect.bottom
      );

    // 1. Dropped local files (images including .heic, PDF, Word, Excel, PPT, videos)
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      if (files.length === 1 && isSupportedImageFile(files[0]) && !droppedOnResourcePanel) {
        await placeImageFileOnBoard(files[0], files[0].name, dropPos);
      } else {
        await handleImportFiles(files);
      }
      return;
    }

    // 2. Dropped web image from browser (HTML <img> or image URL)
    const html = e.dataTransfer.getData('text/html');
    if (html) {
      const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (match?.[1]) {
        const ok = await handleDropWebImageUrl(match[1], dropPos);
        if (ok) return;
      }
    }

    const uriList = e.dataTransfer.getData('text/uri-list');
    if (uriList) {
      const firstUrl = uriList
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line && !line.startsWith('#'));
      if (firstUrl) {
        const ok = await handleDropWebImageUrl(firstUrl, dropPos);
        if (ok) return;
      }
    }

    // 3. Dropped plain text card
    const text = e.dataTransfer.getData('text/plain');
    if (text && text.trim()) {
      placeTextOnBoard(text, dropPos);
    }
  };

  // Export notes (synchronously commits any active floating lasso cutout first)
  const handleExportPNG = async () => {
    const committed = boardRef.current?.commitFloatingSelection();
    const pageToExport = committed ? { ...activePage, elements: committed } : activePage;
    const size = boardRef.current?.getSize() || { width: 1280, height: 720 };
    setIsExporting(true);
    try {
      await exportCurrentPageAsPNG(
        pageToExport,
        size.width,
        size.height,
        settings.showGridOverlay
      );
      showToast('Exported current page as PNG');
    } catch {
      showToast('Could not export PNG');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPDF = async () => {
    const committed = boardRef.current?.commitFloatingSelection();
    const pagesToExport = committed
      ? pages.map((p, idx) => (idx === activePageIndex ? { ...p, elements: committed } : p))
      : pages;
    const size = boardRef.current?.getSize() || { width: 1280, height: 720 };
    setIsExporting(true);
    try {
      await exportAllPagesAsPDF(
        pagesToExport,
        size.width,
        size.height,
        settings.showGridOverlay
      );
      showToast(`Exported ${pages.length} page${pages.length > 1 ? 's' : ''} as PDF`);
    } catch {
      showToast('Could not export PDF');
    } finally {
      setIsExporting(false);
    }
  };

  // Toggle Maths Ruler centered in the active whiteboard
  const handleToggleRuler = () => {
    const size = boardRef.current?.getSize() || { width: 900, height: 600 };
    setRuler((prev) => ({
      ...prev,
      visible: !prev.visible,
      x: Math.round(size.width / 2),
      y: Math.round(size.height / 2),
      length: Math.min(460, Math.max(260, Math.round(size.width * 0.52))),
    }));
  };

  // Draggable split-screen divider
  const handleDividerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dividerDraggingRef.current = true;
  };

  const handleDividerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dividerDraggingRef.current || !splitContainerRef.current) return;
    const rect = splitContainerRef.current.getBoundingClientRect();
    if (isPortraitMobile) {
      const pct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
      setSplitRatio(Math.max(22, Math.min(78, pct)));
    } else {
      const pct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      setSplitRatio(Math.max(20, Math.min(80, pct)));
    }
  };

  const handleDividerPointerUp = () => {
    dividerDraggingRef.current = false;
  };

  // Cleanup all active recording streams & Web Audio DSP chain
  const cleanupRecordingResources = useCallback(() => {
    if (compositeRafRef.current !== null) {
      cancelAnimationFrame(compositeRafRef.current);
      compositeRafRef.current = null;
    }
    if (displayVideoRef.current) {
      displayVideoRef.current.pause();
      displayVideoRef.current.srcObject = null;
      displayVideoRef.current = null;
    }
    for (const s of activeStreamsRef.current) {
      s.getTracks().forEach((t) => t.stop());
    }
    activeStreamsRef.current = [];
    if (audioProcessorRef.current) {
      audioProcessorRef.current.dispose();
      audioProcessorRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setWebcamStream(null);
    setIsRecording(false);
    setIsPaused(false);
    setIsMicMuted(false);
    setElapsedSeconds(0);
  }, []);

  useEffect(() => {
    return () => {
      cleanupRecordingResources();
    };
  }, [cleanupRecordingResources]);

  // Stop recording and trigger automatic file download
  const handleStopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupRecordingResources();
    }
  }, [cleanupRecordingResources]);

  // Real-time mid-recording mute/unmute
  const handleToggleRecordingMute = useCallback(() => {
    setIsMicMuted((prev) => {
      const next = !prev;
      audioProcessorRef.current?.setMuted(next);
      return next;
    });
  }, []);

  // Real-time mid-recording voice filter switcher
  const handleChangeLiveVoiceFilter = useCallback((nextFilter: VoiceFilterId) => {
    setRecordingConfig((prev) => ({ ...prev, voiceFilter: nextFilter }));
    audioProcessorRef.current?.setFilter(nextFilter);
  }, []);

  // Confirm Pre-Live Mode from Setup Modal
  const handleConfirmLiveMode = useCallback(async () => {
    await enterLiveMode();
    if (recordingConfig.includeWebcam && !liveWebcamRef.current && !webcamStream) {
      startFaceCamStream();
    }
  }, [enterLiveMode, recordingConfig.includeWebcam, startFaceCamStream, webcamStream]);

  // Start Smart Lecture Recording based on Pre-Recording Studio Setup Modal
  const handleStartRecording = async () => {
    setRecordingError(null);
    // Immediately close the setup modal so nothing covers the whiteboard while teaching
    setRecordingModalOpen(false);
    const createdStreams: MediaStream[] = [];
    let createdProcessor: VoiceAudioProcessor | null = null;

    try {
      let videoTrack: MediaStreamTrack | null = null;
      let displayAudioTracks: MediaStreamTrack[] = [];
      let micStream: MediaStream | null = null;
      let camStream: MediaStream | null = null;

      // 1. Webcam Face-Cam PiP (reuse active Live Face-Cam if already running!)
      if (recordingConfig.includeWebcam) {
        if (liveWebcamRef.current) {
          camStream = liveWebcamRef.current;
          setWebcamStream(camStream);
        } else {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: 'user',
              width: { ideal: 320 },
              height: { ideal: 320 },
            },
            audio: false,
          });
          createdStreams.push(camStream);
          setWebcamStream(camStream);
        }
      }

      // 2. Microphone Audio routed through real-time Web Audio API DSP chain
      if (recordingConfig.recordAudio) {
        const audioConstraints = buildMicConstraints({
          micDeviceId: recordingConfig.micDeviceId,
          noiseReduction: recordingConfig.noiseReduction,
          echoCancellation: recordingConfig.echoCancellation,
          voiceClarityBoost: recordingConfig.voiceClarityBoost,
        });
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });
        createdStreams.push(micStream);

        createdProcessor = new VoiceAudioProcessor(micStream, {
          noiseReduction: recordingConfig.noiseReduction,
          voiceClarityBoost: recordingConfig.voiceClarityBoost,
          voiceFilter: recordingConfig.voiceFilter,
        });
        await createdProcessor.resume();
      }

      // Helper to composite source into exact 1920x1080 (16:9) or 1080x1920 (9:16) with zero stretching
      const isPortrait916 = recordingConfig.aspectRatio === '9:16';
      const compW = isPortrait916 ? 1080 : 1920;
      const compH = isPortrait916 ? 1920 : 1080;

      const drawFramedSource = (
        ctx: CanvasRenderingContext2D,
        source: CanvasImageSource,
        srcW: number,
        srcH: number
      ) => {
        if (srcW <= 0 || srcH <= 0) return;
        if (isPortrait916) {
          // Crop exact center 9:16 vertical window matching the on-screen 9:16 guide frame
          const targetAspect = 9 / 16;
          const srcAspect = srcW / srcH;
          let sx = 0;
          let sy = 0;
          let sw = srcW;
          let sh = srcH;
          if (srcAspect > targetAspect) {
            sw = srcH * targetAspect;
            sx = (srcW - sw) / 2;
          } else {
            sh = srcW / targetAspect;
            sy = (srcH - sh) / 2;
          }
          ctx.drawImage(source, sx, sy, sw, sh, 0, 0, compW, compH);
        } else {
          // Aspect-preserving proportional fit inside 1920x1080 (zero stretching)
          const scale = Math.min(compW / srcW, compH / srcH);
          const drawW = srcW * scale;
          const drawH = srcH * scale;
          const dx = (compW - drawW) / 2;
          const dy = (compH - drawH) / 2;
          ctx.drawImage(source, 0, 0, srcW, srcH, dx, dy, drawW, drawH);
        }
      };

      const drawFaceCamOverlay = (ctx: CanvasRenderingContext2D) => {
        const vid = webcamVideoRef.current;
        if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
          const r = Math.round(Math.min(compW, compH) * 0.11);
          const cx = compW - r - 32;
          const cy = compH - r - 32;
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.closePath();
          ctx.clip();
          ctx.translate(cx + r, cy - r);
          ctx.scale(-1, 1);
          ctx.drawImage(vid, 0, 0, r * 2, r * 2);
          ctx.restore();

          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 4;
          ctx.stroke();
        }
      };

      // 3. Video Source: Exact-Ratio Screen Capture OR Direct Whiteboard Canvas Compositor OR Webcam-only
      if (recordingConfig.recordBoard) {
        if (recordingConfig.captureSource === 'screen' && supportsDisplayMedia) {
          const displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 30 } },
            audio: true,
          });
          createdStreams.push(displayStream);
          const rawDisplayTrack = displayStream.getVideoTracks()[0] || null;
          displayAudioTracks = displayStream.getAudioTracks();

          if (rawDisplayTrack) {
            rawDisplayTrack.onended = () => {
              handleStopRecording();
            };

            // Composite Screen Capture into exact 1080x1920 (9:16) or 1920x1080 (16:9) without stretching
            const hiddenVideo = document.createElement('video');
            hiddenVideo.srcObject = new MediaStream([rawDisplayTrack]);
            hiddenVideo.muted = true;
            hiddenVideo.playsInline = true;
            await hiddenVideo.play().catch(() => {});
            displayVideoRef.current = hiddenVideo;

            const compCanvas = document.createElement('canvas');
            compCanvas.width = compW;
            compCanvas.height = compH;
            const compCtx = compCanvas.getContext('2d')!;

            const drawDisplayFrame = () => {
              compCtx.fillStyle = '#0F172A';
              compCtx.fillRect(0, 0, compW, compH);
              if (hiddenVideo.readyState >= 2 && hiddenVideo.videoWidth > 0) {
                drawFramedSource(
                  compCtx,
                  hiddenVideo,
                  hiddenVideo.videoWidth,
                  hiddenVideo.videoHeight
                );
              }
              compositeRafRef.current = requestAnimationFrame(drawDisplayFrame);
            };
            drawDisplayFrame();

            const framedStream = compCanvas.captureStream(30);
            createdStreams.push(framedStream);
            videoTrack = framedStream.getVideoTracks()[0] || rawDisplayTrack;
          }
        } else {
          // Direct Whiteboard Canvas Compositor in exact 1920x1080 (16:9) or 1080x1920 (9:16)
          const compCanvas = document.createElement('canvas');
          compCanvas.width = compW;
          compCanvas.height = compH;
          const compCtx = compCanvas.getContext('2d')!;

          const drawCompositeFrame = () => {
            const cur = boardRef.current?.getCompositeCanvases();
            const bgFill =
              activeBgRef.current === 'blackboard'
                ? '#121518'
                : activeBgRef.current === 'chalkboard'
                ? '#14452F'
                : '#FFFFFF';
            compCtx.fillStyle = bgFill;
            compCtx.fillRect(0, 0, compW, compH);

            if (cur?.bg && cur.bg.width > 0 && cur.bg.height > 0) {
              drawFramedSource(compCtx, cur.bg, cur.bg.width, cur.bg.height);
            }
            if (cur?.ink && cur.ink.width > 0 && cur.ink.height > 0) {
              drawFramedSource(compCtx, cur.ink, cur.ink.width, cur.ink.height);
            }
            if (cur?.live && cur.live.width > 0 && cur.live.height > 0) {
              drawFramedSource(compCtx, cur.live, cur.live.width, cur.live.height);
            }

            drawFaceCamOverlay(compCtx);
            compositeRafRef.current = requestAnimationFrame(drawCompositeFrame);
          };
          drawCompositeFrame();

          const canvasStream = compCanvas.captureStream(30);
          createdStreams.push(canvasStream);
          videoTrack = canvasStream.getVideoTracks()[0] || null;
        }
      } else if (camStream) {
        videoTrack = camStream.getVideoTracks()[0] || null;
      }

      // 4. Attach processed Web Audio DSP mic track + any display audio cleanly
      const finalTracks: MediaStreamTrack[] = [];
      if (videoTrack) finalTracks.push(videoTrack);

      if (createdProcessor) {
        if (displayAudioTracks.length > 0) {
          createdProcessor.addExtraAudioTracks(displayAudioTracks);
        }
        createdProcessor.destination.stream.getAudioTracks().forEach((t) => {
          finalTracks.push(t);
        });
      } else if (displayAudioTracks.length > 0) {
        displayAudioTracks.forEach((t) => finalTracks.push(t));
      }

      if (finalTracks.length === 0) {
        throw new Error('No audio or video source was available to record.');
      }

      audioProcessorRef.current = createdProcessor;
      activeStreamsRef.current = createdStreams;
      const combinedStream = new MediaStream(finalTracks);
      const { mimeType, ext } = pickSupportedMimeType(Boolean(videoTrack));
      recordMimeRef.current = mimeType;
      recordExtRef.current = ext;

      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(combinedStream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const chunks = recordedChunksRef.current;
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: recordMimeRef.current });
          const url = URL.createObjectURL(blob);
          const now = new Date();
          const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
            now.getDate()
          ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
            now.getMinutes()
          ).padStart(2, '0')}`;
          const ratioTag = recordingConfig.aspectRatio === '9:16' ? '9x16' : '16x9';
          const a = document.createElement('a');
          a.href = url;
          a.download = `SanviBoard-Lecture-${ratioTag}-${stamp}.${recordExtRef.current}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.setTimeout(() => URL.revokeObjectURL(url), 5000);
          showToast('Lecture video saved to device');
        }
        cleanupRecordingResources();
      };

      recorder.start(1000);
      setElapsedSeconds(0);
      setIsPaused(false);
      setIsMicMuted(false);
      setIsRecording(true);
      setRecordingModalOpen(false);
    } catch (err) {
      createdProcessor?.dispose();
      createdStreams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      setWebcamStream(null);
      const msg = (err as Error)?.message || 'Permission denied or recording not supported.';
      setRecordingError(msg);
      setRecordingModalOpen(true);
    }
  };

  const handleTogglePauseRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (recorder.state === 'recording') {
      recorder.pause();
      setIsPaused(true);
    } else if (recorder.state === 'paused') {
      recorder.resume();
      setIsPaused(false);
    }
  };

  return (
    <div
      onDragEnter={handleWorkspaceDragEnter}
      onDragOver={handleWorkspaceDragOver}
      onDragLeave={handleWorkspaceDragLeave}
      onDrop={handleWorkspaceDrop}
      onContextMenu={(e) => e.preventDefault()}
      onAuxClick={(e) => {
        if (e.button === 1 || e.button === 2 || e.button === 5) {
          e.preventDefault();
        }
      }}
      className="sanvi-fullscreen-shell flex flex-col overflow-hidden bg-[#0B132B] select-none"
    >
      {/* Hidden Global File Import Input */}
      <input
        ref={globalFileInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.xlsx,.csv,.pptx,.mp4,.webm,.mov,.heic,.heif,video/*,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Tiny Non-Intrusive Top-Left Corner Brand Label (keeps entire upper board open for writing) */}
      <div
        aria-label="SanviBoard"
        style={{ zIndex: 9980 }}
        className="pointer-events-none fixed left-2.5 top-2 z-[9980] flex items-center gap-1.5 rounded-full border border-white/15 bg-[#0B132B]/75 px-2.5 py-1 text-white shadow-sm backdrop-blur-md"
      >
        <SanviLogoMark className="h-4 w-4 shrink-0 rounded-xs object-cover" />
        <span className="whitespace-nowrap text-[11px] font-bold tracking-tight text-white/95">
          SanviBoard
        </span>
      </div>

      {/* Edge-to-Edge Main Teaching Workspace (Single Board OR Split-Screen) */}
      <div
        ref={splitContainerRef}
        className={`flex min-h-0 flex-1 w-full overflow-hidden bg-white ${
          splitScreen && isPortraitMobile ? 'flex-col' : 'flex-row'
        }`}
      >
        {/* Left (or Top on Mobile Portrait) Resource Panel */}
        {splitScreen && (
          <>
            <div
              ref={resourcePanelWrapperRef}
              style={
                isPortraitMobile
                  ? { height: `${splitRatio}%`, width: '100%' }
                  : { width: `${splitRatio}%`, height: '100%' }
              }
              className="relative shrink-0 overflow-hidden"
            >
              <ResourcePanel
                resource={resource}
                onImportFiles={handleImportFiles}
                onLoadYouTubeUrl={handleLoadYouTubeUrl}
                onOpenAiImport={() => setImportModalOpen(true)}
                onUpdateResource={setResource}
                onSnipToBoard={placeImageOnBoard}
                onToast={showToast}
                isLoading={isLoadingResource}
                loadingMessage={resourceLoadingMessage}
              />
            </div>

            {/* Draggable Split-Screen Divider */}
            <div
              onPointerDown={handleDividerPointerDown}
              onPointerMove={handleDividerPointerMove}
              onPointerUp={handleDividerPointerUp}
              onPointerCancel={handleDividerPointerUp}
              style={{ touchAction: 'none' }}
              title="Drag to resize split windows"
              className={`z-30 flex shrink-0 items-center justify-center bg-slate-200 transition-colors hover:bg-sky-500/70 active:bg-sky-600 ${
                isPortraitMobile
                  ? 'h-3 w-full cursor-row-resize border-y border-slate-300'
                  : 'h-full w-3 cursor-col-resize border-x border-slate-300'
              }`}
            >
              {isPortraitMobile ? (
                <GripHorizontal className="h-3.5 w-3.5 text-slate-500" />
              ) : (
                <GripVertical className="h-3.5 w-3.5 text-slate-500" />
              )}
            </div>
          </>
        )}

        {/* Primary Blank Whiteboard Canvas */}
        <div
          onContextMenu={(e) => e.preventDefault()}
          onAuxClick={(e) => {
            if (e.button === 1 || e.button === 2 || e.button === 5) {
              e.preventDefault();
            }
          }}
          className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
        >
          <WhiteboardCanvas
            ref={boardRef}
            background={activePage.background}
            elements={activePage.elements}
            settings={settings}
            ruler={ruler}
            onRulerChange={setRuler}
            onAddElement={handleAddElement}
            onReplaceElements={handleReplaceElements}
            onUpdateElement={handleUpdateElement}
            onDeleteElement={handleDeleteElement}
            selectedImageId={selectedImageId}
            onSelectImageId={setSelectedImageId}
            lassoClipboard={lassoClipboard}
            onSetLassoClipboard={setLassoClipboard}
            onToast={showToast}
            onToolChange={(tool) => setSettings((prev) => ({ ...prev, tool }))}
            onZoomChange={setZoomPct}
            bottomInset={taskbarCollapsed ? 12 : 72}
          />
        </div>
      </div>

      {/* Reachable Bottom Taskbar + Right-Corner Compact Recording Pill + More Tools Menu */}
      <FloatingToolbar
        settings={settings}
        onChangeSettings={(patch) => {
          if (typeof patch.palmRejection === 'boolean') {
            try {
              window.localStorage.setItem(
                'sanviboard_only_pen_mode',
                String(patch.palmRejection)
              );
            } catch {
              // ignore storage errors
            }
            showToast(
              patch.palmRejection
                ? 'Only Pen Mode ON — finger/palm writing ignored'
                : 'Only Pen Mode OFF — finger & pen writing enabled'
            );
          }
          setSettings((prev) => ({ ...prev, ...patch }));
        }}
        pages={pages}
        activePageIndex={activePageIndex}
        onSelectPage={(idx) => {
          boardRef.current?.commitFloatingSelection();
          setSelectedImageId(null);
          setActivePageIndex(idx);
        }}
        onAddPage={handleAddPage}
        onDuplicatePage={handleDuplicatePage}
        onDeletePage={handleDeletePage}
        onChangeBackground={handleChangeBackground}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={activePage.undoStack.length > 0}
        canRedo={activePage.redoStack.length > 0}
        undoCount={activePage.undoStack.length}
        redoCount={activePage.redoStack.length}
        onClearPage={handleClearPage}
        splitScreen={splitScreen}
        onToggleSplitScreen={() => setSplitScreen((s) => !s)}
        rulerVisible={ruler.visible}
        onToggleRuler={handleToggleRuler}
        onOpenImport={() => setImportModalOpen(true)}
        onPasteFromClipboard={handlePasteFromClipboard}
        onExportPNG={handleExportPNG}
        onExportPDF={handleExportPDF}
        isExporting={isExporting}
        isRecording={isRecording}
        isPaused={isPaused}
        elapsedSeconds={elapsedSeconds}
        recordingAspectRatio={recordingConfig.aspectRatio}
        recordAudio={recordingConfig.recordAudio}
        micLabel={recordingConfig.micLabel}
        voiceFilter={recordingConfig.voiceFilter}
        isMicMuted={isMicMuted}
        onToggleRecordingMute={handleToggleRecordingMute}
        onChangeVoiceFilter={handleChangeLiveVoiceFilter}
        onTogglePauseRecording={handleTogglePauseRecording}
        onStopRecording={handleStopRecording}
        onOpenRecordingModal={() => {
          if (isRecording) {
            handleStopRecording();
          } else {
            setSetupModalMode('record');
            setRecordingError(null);
            setRecordingModalOpen(true);
          }
        }}
        liveMode={liveMode}
        onToggleLiveMode={handleToggleLiveMode}
        faceCamEnabled={Boolean(liveWebcamStream || webcamStream)}
        onToggleFaceCam={handleToggleFaceCam}
        zoomPct={zoomPct}
        onResetZoom={() => {
          boardRef.current?.resetViewport();
          setZoomPct(100);
          showToast('Zoom reset to 100%');
        }}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onInstallApp={async () => {
          const res = await install();
          if (res === 'accepted') {
            showToast('SanviBoard installed!');
          }
        }}
        onCollapsedChange={setTaskbarCollapsed}
      />

      {/* Full-App Drag-and-Drop Dashed Visual Overlay */}
      {isDraggingOver && (
        <div
          aria-hidden="true"
          style={{ zIndex: 10020 }}
          className="pointer-events-none fixed inset-3 z-[10020] flex items-center justify-center rounded-2xl border-2 border-dashed border-sky-400 bg-[#0B132B]/70 backdrop-blur-xs"
        >
          <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-sky-400/40 bg-[#0B132B]/95 px-7 py-5 text-center text-white shadow-2xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
              <Upload className="h-6 w-6" />
            </div>
            <div className="text-sm font-bold tracking-tight">
              Drop image, PDF, or text here
            </div>
            <div className="text-xs text-slate-300">
              Supports photos (including HEIC), PDFs, Word, PPT, Excel &amp; copied text
            </div>
          </div>
        </div>
      )}

      {/* Non-Blocking 9:16 Portrait Safe-Zone Guide Overlay during 9:16 Recording or Live Mode */}
      {recordingConfig.aspectRatio === '9:16' && (isRecording || liveMode) && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-30 flex items-stretch justify-center overflow-hidden"
        >
          <div className="flex-1 bg-slate-950/35" />
          <div
            style={{ width: 'min(100vw, calc(var(--app-height, 100vh) * 9 / 16))' }}
            className="relative h-full shrink-0 border-x-2 border-dashed border-sky-400/80"
          >
            <div className="font-mono-tabular absolute left-1/2 top-2 -translate-x-1/2 rounded-md bg-slate-900/75 px-2.5 py-0.5 text-[10px] font-semibold text-sky-200 backdrop-blur-xs whitespace-nowrap">
              9:16 Portrait Frame (1080×1920)
            </div>
          </div>
          <div className="flex-1 bg-slate-950/35" />
        </div>
      )}

      {/* Universal AI Study & Teaching Analyzer Import Modal */}
      <StudyImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onViewFilesDirectly={handleImportFiles}
        onLoadYouTubeDirectly={handleLoadYouTubeUrl}
        onAddImageToBoard={(url, w, h, label) => {
          placeImageOnBoard(url, w, h, label);
          setSettings((prev) => ({ ...prev, tool: 'select' }));
        }}
        onOpenAiResultInSplitScreen={handleOpenAiResultInSplitScreen}
        onPasteFromClipboard={handlePasteFromClipboard}
        onToast={showToast}
      />

      {/* Pre-Recording & Live Stream Studio Setup Modal */}
      <RecordingModal
        open={recordingModalOpen}
        mode={setupModalMode}
        config={recordingConfig}
        supportsDisplayMedia={supportsDisplayMedia}
        error={recordingError}
        onChangeConfig={setRecordingConfig}
        onClose={() => setRecordingModalOpen(false)}
        onStart={setupModalMode === 'live' ? handleConfirmLiveMode : handleStartRecording}
      />

      {/* Floating Draggable Webcam Face-Cam PiP (works in both Live Mode and Recording) */}
      <WebcamPiP
        stream={webcamStream || liveWebcamStream}
        videoRef={webcamVideoRef}
        liveMode={liveMode}
      />

      {/* Non-intrusive Offline Mode Indicator (hidden in clean Live Mode) */}
      {!isOnline && !liveMode && (
        <div className="pointer-events-none fixed right-3 top-2.5 z-50 flex items-center gap-1.5 rounded-full bg-amber-600/95 px-3 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur">
          <WifiOff className="h-3.5 w-3.5" />
          <span>Offline Mode</span>
        </div>
      )}

      {/* Direct Board Photo Conversion / Loading Indicator */}
      {isLoadingResource && !splitScreen && (
        <div className="pointer-events-none fixed left-1/2 top-3 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-xl bg-slate-900/92 px-4 py-2.5 text-xs font-semibold text-white shadow-xl backdrop-blur">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-sky-400" />
          <span>{resourceLoadingMessage}</span>
        </div>
      )}

      {/* Clear 3-Second Dismissible Live Mode Helper Banner */}
      {liveBannerVisible && (
        <div
          role="status"
          className="fixed left-1/2 top-3 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-2.5 rounded-xl border border-emerald-400/30 bg-slate-900/95 px-4 py-2.5 text-xs font-semibold text-white shadow-2xl backdrop-blur"
        >
          <Radio className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            Full-Screen Live Board Ready — Start YouTube Screencast or OBS to broadcast your screen.
          </span>
          <button
            type="button"
            onClick={dismissLiveBanner}
            aria-label="Dismiss Live Mode notice"
            className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* User-Friendly Camera Permission / Retry Popup */}
      {cameraErrorModal && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ zIndex: 10000 }}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {cameraErrorModal.title}
                  </h3>
                  <p className="text-xs text-slate-500">Face-Cam PiP Permission</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCameraErrorModal(null)}
                aria-label="Close camera notice"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
              {cameraErrorModal.message}
            </p>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCameraErrorModal(null)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                disabled={isRetryingCamera}
                onClick={startFaceCamStream}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRetryingCamera ? 'animate-spin' : ''}`}
                />
                <span>{isRetryingCamera ? 'Requesting...' : 'Retry Camera'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightweight Non-Blocking Toast Notification (suppressed in clean Live Mode) */}
      {toast && !liveMode && (
        <div className="pointer-events-none fixed left-1/2 top-3 z-[9992] -translate-x-1/2 rounded-xl bg-slate-900/90 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur">
          {toast}
        </div>
      )}

      {/* Branded Instant Startup Welcome / Splash Screen */}
      {showWelcomeSplash && (
        <WelcomeSplash onDone={() => setShowWelcomeSplash(false)} />
      )}
    </div>
  );
}
