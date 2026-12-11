import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GripHorizontal, GripVertical, WifiOff } from 'lucide-react';
import { FloatingToolbar } from './components/FloatingToolbar';
import { RecordingIndicator } from './components/RecordingIndicator';
import { RecordingModal } from './components/RecordingModal';
import { ResourcePanel } from './components/ResourcePanel';
import { WebcamPiP } from './components/WebcamPiP';
import {
  WhiteboardCanvas,
  type WhiteboardCanvasHandle,
} from './components/WhiteboardCanvas';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  createBlankPage,
  type BoardBackground,
  type BoardPage,
  type CanvasElement,
  type ImageItem,
  type ImportedResource,
  type RecordingConfig,
  type RulerState,
  type ToolSettings,
} from './types/board';
import { isDarkBackground } from './utils/canvasRender';
import { exportAllPagesAsPDF, exportCurrentPageAsPNG } from './utils/exportBoard';
import { parseImportedFiles } from './utils/fileParsers';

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
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Active tool & drawing settings
  const [settings, setSettings] = useState<ToolSettings>({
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
    palmRejection: false,
    showGridOverlay: false,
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

  // Resource viewer state
  const [resource, setResource] = useState<ImportedResource | null>(null);
  const [isLoadingResource, setIsLoadingResource] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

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
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [recordingConfig, setRecordingConfig] = useState<RecordingConfig>({
    recordBoard: true,
    recordAudio: true,
    includeWebcam: false,
    captureSource: supportsDisplayMedia ? 'screen' : 'canvas',
  });
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [webcamStream, setWebcamStream] = useState<MediaStream | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const activeStreamsRef = useRef<MediaStream[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const compositeRafRef = useRef<number | null>(null);
  const recordExtRef = useRef<string>('webm');
  const recordMimeRef = useRef<string>('video/webm');

  // Detect portrait mobile orientation for responsive Top/Bottom vs Left/Right split-screen
  useEffect(() => {
    const checkLayout = () => {
      setIsPortraitMobile(window.innerWidth < 768 && window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', checkLayout);
    return () => window.removeEventListener('resize', checkLayout);
  }, []);

  // Recording timer
  useEffect(() => {
    if (!isRecording || isPaused) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording, isPaused]);

  const activePage = pages[activePageIndex] || pages[0];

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
    setSelectedId(null);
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
    setSelectedId(null);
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

  const handleClearPage = useCallback(() => {
    setSelectedId(null);
    mutateActivePage((page) => {
      if (page.elements.length === 0) return page;
      return {
        ...page,
        undoStack: [...page.undoStack.slice(-(MAX_HISTORY_STEPS - 1)), page.elements],
        redoStack: [],
        elements: [],
      };
    });
    showToast('Page cleared');
  }, [mutateActivePage, showToast]);

  const handleChangeBackground = useCallback(
    (bg: BoardBackground) => {
      const targetDark = isDarkBackground(bg);
      mutateActivePage((page) => ({ ...page, background: bg }));

      // Automatically flip default black/white ink so strokes stay high-contrast
      setSettings((prev) => {
        if (targetDark) {
          return {
            ...prev,
            penColor: prev.penColor === '#0F172A' ? '#F8FAFC' : prev.penColor,
            pencilColor:
              prev.pencilColor === '#334155' || prev.pencilColor === '#0F172A'
                ? '#F8FAFC'
                : prev.pencilColor,
            shapeColor: prev.shapeColor === '#0F172A' ? '#F8FAFC' : prev.shapeColor,
            textColor: prev.textColor === '#0F172A' ? '#F8FAFC' : prev.textColor,
          };
        }
        return {
          ...prev,
          penColor: prev.penColor === '#F8FAFC' ? '#0F172A' : prev.penColor,
          pencilColor: prev.pencilColor === '#F8FAFC' ? '#334155' : prev.pencilColor,
          shapeColor: prev.shapeColor === '#F8FAFC' ? '#0F172A' : prev.shapeColor,
          textColor: prev.textColor === '#F8FAFC' ? '#0F172A' : prev.textColor,
        };
      });
    },
    [mutateActivePage]
  );

  // Page management
  const handleAddPage = useCallback(() => {
    setSelectedId(null);
    const nextIdx = pages.length;
    const newPage = createBlankPage(nextIdx + 1, activePage.background);
    setPages((prev) => [...prev, newPage]);
    setActivePageIndex(nextIdx);
  }, [activePage.background, pages.length]);

  const handleDuplicatePage = useCallback(() => {
    setSelectedId(null);
    const copy: BoardPage = {
      ...createBlankPage(pages.length + 1, activePage.background),
      elements: activePage.elements.map((el) => ({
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
      setSelectedId(null);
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
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        handleDeleteElement(selectedId);
        setSelectedId(null);
      } else if (e.key === 'Escape') {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDeleteElement, handleRedo, handleUndo, selectedId]);

  // Place image or snipped region onto whiteboard
  const placeImageOnBoard = useCallback(
    (src: string, rawW: number, rawH: number, label: string) => {
      const boardSize = boardRef.current?.getSize() || { width: 800, height: 600 };
      const maxW = Math.max(220, Math.min(540, boardSize.width * 0.62));
      const maxH = Math.max(160, Math.min(420, boardSize.height * 0.45));
      const scale = Math.min(1, maxW / Math.max(1, rawW), maxH / Math.max(1, rawH));
      const width = Math.round(Math.max(80, rawW * scale));
      const height = Math.round(Math.max(60, rawH * scale));

      const item: ImageItem = {
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'image',
        x: 28,
        y: 28,
        width,
        height,
        src,
        label,
      };
      handleAddElement(item);
      showToast('Added to board — use Select tool to move or resize');
    },
    [handleAddElement, showToast]
  );

  // Universal file import handler
  const handleImportFiles = useCallback(
    async (files: FileList | File[]) => {
      setIsLoadingResource(true);
      try {
        const parsed = await parseImportedFiles(files);
        // If importing a single image while in Single Board Mode, place directly on canvas!
        if (parsed.type === 'image' && !splitScreen) {
          placeImageOnBoard(parsed.src, parsed.naturalWidth, parsed.naturalHeight, parsed.name);
          setSettings((prev) => ({ ...prev, tool: 'select' }));
        } else {
          setResource(parsed);
          setSplitScreen(true);
          showToast(`Loaded ${parsed.name}`);
        }
      } catch (err) {
        showToast((err as Error)?.message || 'Failed to import file');
      } finally {
        setIsLoadingResource(false);
      }
    },
    [placeImageOnBoard, showToast, splitScreen]
  );

  // Export notes
  const handleExportPNG = async () => {
    const size = boardRef.current?.getSize() || { width: 1280, height: 720 };
    setIsExporting(true);
    try {
      await exportCurrentPageAsPNG(activePage, size.width, size.height, settings.showGridOverlay);
      showToast('Exported current page as PNG');
    } catch {
      showToast('Could not export PNG');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPDF = async () => {
    const size = boardRef.current?.getSize() || { width: 1280, height: 720 };
    setIsExporting(true);
    try {
      await exportAllPagesAsPDF(pages, size.width, size.height, settings.showGridOverlay);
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

  // Cleanup all active recording streams
  const cleanupRecordingResources = useCallback(() => {
    if (compositeRafRef.current !== null) {
      cancelAnimationFrame(compositeRafRef.current);
      compositeRafRef.current = null;
    }
    for (const s of activeStreamsRef.current) {
      s.getTracks().forEach((t) => t.stop());
    }
    activeStreamsRef.current = [];
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setWebcamStream(null);
    setIsRecording(false);
    setIsPaused(false);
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

  // Start Smart Lecture Recording based on modal setup
  const handleStartRecording = async () => {
    setRecordingError(null);
    const createdStreams: MediaStream[] = [];

    try {
      let videoTrack: MediaStreamTrack | null = null;
      let displayAudioTracks: MediaStreamTrack[] = [];
      let micStream: MediaStream | null = null;
      let camStream: MediaStream | null = null;

      // 1. Webcam Face-Cam PiP (if toggled on)
      if (recordingConfig.includeWebcam) {
        camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        createdStreams.push(camStream);
        setWebcamStream(camStream);
      }

      // 2. Microphone Audio (if toggled on)
      if (recordingConfig.recordAudio) {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
          video: false,
        });
        createdStreams.push(micStream);
      }

      // 3. Video Source: Screen Capture OR Direct Canvas Compositor OR Webcam-only
      if (recordingConfig.recordBoard) {
        if (recordingConfig.captureSource === 'screen' && supportsDisplayMedia) {
          const displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 30 } },
            audio: true,
          });
          createdStreams.push(displayStream);
          videoTrack = displayStream.getVideoTracks()[0] || null;
          displayAudioTracks = displayStream.getAudioTracks();

          // Stop cleanly if user clicks browser's native "Stop sharing" banner
          if (videoTrack) {
            videoTrack.onended = () => {
              handleStopRecording();
            };
          }
        } else {
          // Direct Whiteboard Canvas Compositor (works seamlessly on mobile S24 Ultra & laptops!)
          const layers = boardRef.current?.getCompositeCanvases();
          const compW = Math.max(640, layers?.width || 1280);
          const compH = Math.max(480, layers?.height || 720);
          const compCanvas = document.createElement('canvas');
          compCanvas.width = compW;
          compCanvas.height = compH;
          const compCtx = compCanvas.getContext('2d')!;

          const drawCompositeFrame = () => {
            const cur = boardRef.current?.getCompositeCanvases();
            compCtx.fillStyle = '#FFFFFF';
            compCtx.fillRect(0, 0, compW, compH);
            if (cur?.bg) compCtx.drawImage(cur.bg, 0, 0, compW, compH);
            if (cur?.ink) compCtx.drawImage(cur.ink, 0, 0, compW, compH);
            if (cur?.live) compCtx.drawImage(cur.live, 0, 0, compW, compH);

            // Overlay circular Face-Cam PiP in bottom-right corner if webcam is enabled
            const vid = webcamVideoRef.current;
            if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
              const r = Math.round(Math.min(compW, compH) * 0.11);
              const cx = compW - r - 24;
              const cy = compH - r - 24;
              compCtx.save();
              compCtx.beginPath();
              compCtx.arc(cx, cy, r, 0, Math.PI * 2);
              compCtx.closePath();
              compCtx.clip();
              // Mirror front camera
              compCtx.translate(cx + r, cy - r);
              compCtx.scale(-1, 1);
              compCtx.drawImage(vid, 0, 0, r * 2, r * 2);
              compCtx.restore();

              compCtx.beginPath();
              compCtx.arc(cx, cy, r, 0, Math.PI * 2);
              compCtx.strokeStyle = 'rgba(255,255,255,0.9)';
              compCtx.lineWidth = 3;
              compCtx.stroke();
            }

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

      // 4. Mix audio tracks cleanly if both display audio & mic audio exist
      const finalTracks: MediaStreamTrack[] = [];
      if (videoTrack) finalTracks.push(videoTrack);

      const allAudioTracks = [
        ...displayAudioTracks,
        ...(micStream ? micStream.getAudioTracks() : []),
      ];

      if (allAudioTracks.length > 1) {
        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const dest = audioCtx.createMediaStreamDestination();
        for (const t of allAudioTracks) {
          const src = audioCtx.createMediaStreamSource(new MediaStream([t]));
          src.connect(dest);
        }
        dest.stream.getAudioTracks().forEach((t) => finalTracks.push(t));
      } else if (allAudioTracks.length === 1) {
        finalTracks.push(allAudioTracks[0]);
      }

      if (finalTracks.length === 0) {
        throw new Error('No audio or video source was available to record.');
      }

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
          const a = document.createElement('a');
          a.href = url;
          a.download = `TeachingPad-Lecture-${stamp}.${recordExtRef.current}`;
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
      setIsRecording(true);
      setRecordingModalOpen(false);
    } catch (err) {
      createdStreams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      setWebcamStream(null);
      const msg = (err as Error)?.message || 'Permission denied or recording not supported.';
      setRecordingError(msg);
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
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleImportFiles(e.dataTransfer.files);
        }
      }}
      className="relative h-[100dvh] w-screen overflow-hidden bg-white select-none"
    >
      {/* Hidden Global File Import Input */}
      <input
        ref={globalFileInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.xlsx,.xls,.csv,.pptx,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Edge-to-Edge Main Teaching Workspace (Single Board OR Split-Screen) */}
      <div
        ref={splitContainerRef}
        className={`flex h-full w-full overflow-hidden ${
          splitScreen && isPortraitMobile ? 'flex-col' : 'flex-row'
        }`}
      >
        {/* Left (or Top on Mobile Portrait) Resource Panel */}
        {splitScreen && (
          <>
            <div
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
                onSnipToBoard={placeImageOnBoard}
                onToast={showToast}
                isLoading={isLoadingResource}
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
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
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
            selectedId={selectedId}
            onSelectId={setSelectedId}
          />
        </div>
      </div>

      {/* Floating, Draggable & Collapsible Teaching Pill Toolbar */}
      <FloatingToolbar
        settings={settings}
        onChangeSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        pages={pages}
        activePageIndex={activePageIndex}
        onSelectPage={(idx) => {
          setSelectedId(null);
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
        onOpenImport={() => globalFileInputRef.current?.click()}
        onExportPNG={handleExportPNG}
        onExportPDF={handleExportPDF}
        isExporting={isExporting}
        isRecording={isRecording}
        onOpenRecordingModal={() => {
          if (isRecording) {
            handleStopRecording();
          } else {
            setRecordingError(null);
            setRecordingModalOpen(true);
          }
        }}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onInstallApp={async () => {
          const res = await install();
          if (res === 'accepted') {
            showToast('Teaching Pad installed!');
          }
        }}
      />

      {/* Smart Recording Setup Modal */}
      <RecordingModal
        open={recordingModalOpen}
        config={recordingConfig}
        supportsDisplayMedia={supportsDisplayMedia}
        error={recordingError}
        onChangeConfig={setRecordingConfig}
        onClose={() => setRecordingModalOpen(false)}
        onStart={handleStartRecording}
      />

      {/* Floating Draggable Webcam Face-Cam PiP */}
      <WebcamPiP stream={webcamStream} videoRef={webcamVideoRef} />

      {/* Minimal Floating Live Recording Indicator */}
      <RecordingIndicator
        isRecording={isRecording}
        isPaused={isPaused}
        elapsedSeconds={elapsedSeconds}
        onTogglePause={handleTogglePauseRecording}
        onStop={handleStopRecording}
      />

      {/* Non-intrusive Offline Mode Indicator */}
      {!isOnline && (
        <div className="pointer-events-none fixed left-3 top-3 z-50 flex items-center gap-1.5 rounded-full bg-amber-600/95 px-3 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur">
          <WifiOff className="h-3.5 w-3.5" />
          <span>Offline Mode</span>
        </div>
      )}

      {/* Lightweight Non-Blocking Toast Notification */}
      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-xl bg-slate-900/90 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur">
          {toast}
        </div>
      )}
    </div>
  );
}
