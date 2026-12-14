import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ClipboardPaste,
  Columns2,
  Download,
  FileText,
  GitBranch,
  HelpCircle,
  KeyRound,
  Layers,
  Link2,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  PlayCircle,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiStudyResult,
  AiStudyTask,
  OutputLanguage,
  PreparedStudySource,
} from '../types/aiStudy';
import {
  analyzeStudyMaterial,
  formatFileSize,
  getEnvGeminiApiKey,
  getStoredFallbackApiKey,
  MISSING_API_KEY_MESSAGE,
  MissingApiKeyError,
  prepareFileForAiStudy,
  prepareTextForAiStudy,
  prepareYouTubeForAiStudy,
  resolveClientGeminiApiKey,
  setStoredFallbackApiKey,
} from '../utils/aiStudyClient';
import {
  exportStudyResultAsPDF,
  exportStudyResultAsPNG,
  renderStudyResultToImage,
} from '../utils/studyExport';
import { AiStudyResultView } from './AiStudyResultView';

type ModalStep = 'source' | 'choose' | 'result';
type SourceTab = 'file' | 'link-text';

interface StudyImportModalProps {
  open: boolean;
  onClose: () => void;
  onViewFilesDirectly: (files: FileList | File[]) => void;
  onLoadYouTubeDirectly: (url: string) => void;
  onAddImageToBoard: (dataUrl: string, width: number, height: number, label: string) => void;
  onOpenAiResultInSplitScreen: (result: AiStudyResult) => void;
  onPasteFromClipboard?: () => void;
  onToast: (message: string) => void;
}

const OPTION_CARDS: Array<{
  id: AiStudyTask;
  title: string;
  description: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'mindmap',
    title: 'Interactive Mind Map',
    description:
      'Visual node-and-branch diagram with expandable branches covering the main topic, subtopics, and key points.',
    icon: GitBranch,
  },
  {
    id: 'summary',
    title: 'Smart Summary & Revision Notes',
    description:
      'Clean structured bullet notes, key definitions, important formulas, dates, and exam highlights.',
    icon: BookOpen,
  },
  {
    id: 'mcqs',
    title: 'Practice MCQs & Quiz',
    description:
      'Exam-style multiple-choice questions with toggleable answers and clear classroom explanations.',
    icon: HelpCircle,
  },
  {
    id: 'oneliners',
    title: 'Key One-Liners & Facts',
    description:
      'Fast, punchy revision points built for quick classroom recap before tests and exams.',
    icon: ListChecks,
  },
  {
    id: 'custom',
    title: 'Custom Request (Something Else)',
    description:
      'Tell SanviBoard exactly what you want — formulas only, comparison tables, or story-style explanations.',
    icon: MessageSquarePlus,
  },
];

const CUSTOM_EXAMPLES = [
  'Extract only Maths formulas',
  'Create a comparison table',
  'Explain this topic in simple stories',
];

const LANGUAGES: OutputLanguage[] = ['Hinglish', 'English', 'Hindi'];

export const StudyImportModal: React.FC<StudyImportModalProps> = ({
  open,
  onClose,
  onViewFilesDirectly,
  onLoadYouTubeDirectly,
  onAddImageToBoard,
  onOpenAiResultInSplitScreen,
  onPasteFromClipboard,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<ModalStep>('source');
  const [sourceTab, setSourceTab] = useState<SourceTab>('file');

  // Step 1 inputs
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState<string>('');
  const [pastedNotesInput, setPastedNotesInput] = useState<string>('');
  const [preparingSource, setPreparingSource] = useState<boolean>(false);
  const [preparingMessage, setPreparingMessage] = useState<string>('Reading file...');

  // Retained prepared source so "Generate Something Else" never asks to re-upload
  const [preparedSource, setPreparedSource] = useState<PreparedStudySource | null>(null);

  // Step 2 choice controls (mandatory selection before generating!)
  const [language, setLanguage] = useState<OutputLanguage>('Hinglish');
  const [selectedTask, setSelectedTask] = useState<AiStudyTask | null>(null);
  const [customInstruction, setCustomInstruction] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 3 result viewer state
  const [result, setResult] = useState<AiStudyResult | null>(null);
  const [mindMapCollapsedIds, setMindMapCollapsedIds] = useState<Set<string>>(() => new Set());
  const [showAllMcqAnswers, setShowAllMcqAnswers] = useState<boolean>(false);

  // Direct Client-Side Gemini API Key Settings (localStorage first, env fallback)
  const apiKeyInputRef = useRef<HTMLInputElement>(null);
  const [showApiKeySettings, setShowApiKeySettings] = useState<boolean>(false);
  const [fallbackKeyInput, setFallbackKeyInput] = useState<string>(() =>
    getStoredFallbackApiKey()
  );
  const envKeyAvailable = Boolean(getEnvGeminiApiKey());

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setFallbackKeyInput(getStoredFallbackApiKey());
  }, [open]);

  useEffect(() => {
    if (showApiKeySettings) {
      window.setTimeout(() => apiKeyInputRef.current?.focus(), 40);
    }
  }, [showApiKeySettings]);

  if (!open) return null;

  const handleFilePicked = (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setSelectedFiles(arr);
    setErrorMsg(null);
  };

  const handleViewDirectly = () => {
    if (selectedFiles.length === 0) return;
    onViewFilesDirectly(selectedFiles);
    setSelectedFiles([]);
    onClose();
  };

  const handleProceedWithFileToChoice = async () => {
    if (selectedFiles.length === 0) {
      setErrorMsg('Please choose a study file first.');
      return;
    }
    setPreparingSource(true);
    setPreparingMessage('Reading file...');
    setErrorMsg(null);
    try {
      const prepared = await prepareFileForAiStudy(selectedFiles[0], (msg) =>
        setPreparingMessage(msg)
      );
      setPreparedSource(prepared);
      setSelectedTask(null);
      setStep('choose');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not prepare file for AI analysis.');
    } finally {
      setPreparingSource(false);
    }
  };

  const handleProceedWithYouTubeToChoice = () => {
    setErrorMsg(null);
    try {
      const prepared = prepareYouTubeForAiStudy(youtubeUrlInput);
      setPreparedSource(prepared);
      setSelectedTask(null);
      setStep('choose');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid YouTube link.');
    }
  };

  const handleProceedWithTextToChoice = () => {
    setErrorMsg(null);
    try {
      const prepared = prepareTextForAiStudy(pastedNotesInput);
      setPreparedSource(prepared);
      setSelectedTask(null);
      setStep('choose');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Please paste study notes first.');
    }
  };

  const handleGenerate = async () => {
    if (!preparedSource || !selectedTask) return;
    if (selectedTask === 'custom' && !customInstruction.trim()) {
      setErrorMsg('Please enter what you would like to generate in the custom request box.');
      return;
    }

    // Do not make a failing request if neither localStorage nor env API key is set
    if (!resolveClientGeminiApiKey()) {
      setShowApiKeySettings(true);
      setErrorMsg(MISSING_API_KEY_MESSAGE);
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);
    try {
      const generated = await analyzeStudyMaterial(
        preparedSource,
        selectedTask,
        language,
        selectedTask === 'custom' ? customInstruction.trim() : undefined
      );
      setResult(generated);
      setMindMapCollapsedIds(new Set());
      setShowAllMcqAnswers(false);
      setStep('result');
    } catch (err) {
      if (err instanceof MissingApiKeyError) {
        setShowApiKeySettings(true);
        setErrorMsg(MISSING_API_KEY_MESSAGE);
      } else {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Failed to generate study material. Please try again.';
        setErrorMsg(message);
        if (
          /api[_\s]?key|permission[_\s]?denied|unauthenticated|401|403/i.test(message)
        ) {
          setShowApiKeySettings(true);
        }
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddToWhiteboard = () => {
    if (!result) return;
    const { dataUrl, width, height } = renderStudyResultToImage(result, {
      collapsedIds: mindMapCollapsedIds,
      includeMcqAnswers: showAllMcqAnswers,
    });
    onAddImageToBoard(dataUrl, width, height, result.title);
    onClose();
  };

  const handleOpenInSplitScreen = () => {
    if (!result) return;
    onOpenAiResultInSplitScreen(result);
    onClose();
  };

  const handleExportPNG = () => {
    if (!result) return;
    exportStudyResultAsPNG(result, {
      collapsedIds: mindMapCollapsedIds,
      includeMcqAnswers: true,
    });
    onToast('Saved PNG for students');
  };

  const handleExportPDF = () => {
    if (!result) return;
    exportStudyResultAsPDF(result, {
      collapsedIds: mindMapCollapsedIds,
      includeMcqAnswers: true,
    });
    onToast('Saved PDF for students');
  };

  const handleSaveFallbackKey = (e: React.FormEvent) => {
    e.preventDefault();
    setStoredFallbackApiKey(fallbackKeyInput);
    setShowApiKeySettings(false);
    if (fallbackKeyInput.trim()) {
      setErrorMsg(null);
      onToast('Gemini API key saved — tap Generate to analyze');
    } else {
      onToast('Saved API key cleared');
    }
  };

  const resetToSourcePicker = () => {
    setStep('source');
    setErrorMsg(null);
  };

  const canRunGenerate =
    Boolean(selectedTask) &&
    !isGenerating &&
    (selectedTask !== 'custom' || customInstruction.trim().length > 0);

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      style={{ zIndex: 10000 }}
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
    >
      {/* Hidden universal file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.xlsx,.csv,.pptx,.txt,.md,.jpg,.jpeg,.png,.webp,.heic,.heif,.mp3,.wav,.m4a,.mp4,.webm,.mov,image/*,audio/*,video/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilePicked(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <div
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl ${
          step === 'result' ? 'max-w-5xl' : 'max-w-2xl'
        }`}
      >
        {/* Clean Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {step === 'choose' && (
              <button
                type="button"
                onClick={resetToSourcePicker}
                aria-label="Back to import source"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold tracking-tight text-slate-900">
                {step === 'source'
                  ? 'Import Study Material & AI Analyzer'
                  : step === 'choose'
                  ? 'What would you like to generate?'
                  : result?.title || 'Generated Study Output'}
              </h2>
              <p className="truncate text-xs text-slate-500">
                {step === 'source'
                  ? 'View directly on SanviBoard or analyze any file, YouTube lecture, or notes with AI'
                  : step === 'choose' && preparedSource
                  ? `Source: ${preparedSource.name}${
                      preparedSource.sizeLabel ? ` · ${preparedSource.sizeLabel}` : ''
                    }`
                  : preparedSource
                  ? `${result?.language || language} · ${preparedSource.name}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {/* Optional Fallback API Key Settings button (for standalone Android APK & Windows .exe) */}
            <button
              type="button"
              onClick={() => setShowApiKeySettings((s) => !s)}
              title="Optional API Key Settings (fallback for standalone Android APK / Windows .exe)"
              aria-label="API Key Settings"
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                showApiKeySettings
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <KeyRound className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close import window"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Direct Gemini API Key Settings Panel */}
        {showApiKeySettings && (
          <form
            onSubmit={handleSaveFallbackKey}
            className="shrink-0 border-b border-slate-200 bg-slate-50 px-5 py-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800">
                Google AI Studio Gemini API Key
              </div>
              <span className="text-[11px] text-slate-500">
                {fallbackKeyInput.trim()
                  ? 'Saved in this device'
                  : envKeyAvailable
                  ? 'Built-in environment key ready'
                  : 'Required to analyze videos & files'}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              {MISSING_API_KEY_MESSAGE} Saved locally on your device so SanviBoard calls Gemini
              directly on Android APK, Windows, and Web.
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <input
                ref={apiKeyInputRef}
                type="password"
                value={fallbackKeyInput}
                onChange={(e) => setFallbackKeyInput(e.target.value)}
                placeholder="Paste Google AI Studio API key (AIza...)"
                autoComplete="off"
                className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
              />
              <button
                type="submit"
                className="h-9 shrink-0 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                Save Key
              </button>
              {fallbackKeyInput && (
                <button
                  type="button"
                  onClick={() => {
                    setFallbackKeyInput('');
                    setStoredFallbackApiKey('');
                    onToast('Saved API key cleared');
                  }}
                  className="h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                >
                  Clear
                </button>
              )}
            </div>
          </form>
        )}

        {/* Error Alert Banner */}
        {errorMsg && (
          <div className="mx-5 mt-3 shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* ==================== STEP 1: UNIVERSAL SOURCE IMPORTER ==================== */}
        {step === 'source' && (
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {/* Clean 2-Option Segmented Switcher */}
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setSourceTab('file');
                  setErrorMsg(null);
                }}
                className={`flex h-10 items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
                  sourceTab === 'file'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="h-4 w-4" />
                <span>Upload Study File</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceTab('link-text');
                  setErrorMsg(null);
                }}
                className={`flex h-10 items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
                  sourceTab === 'link-text'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Link2 className="h-4 w-4" />
                <span>YouTube Link / Text</span>
              </button>
            </div>

            {sourceTab === 'file' ? (
              <div className="space-y-4">
                {/* Drag & Drop or Tap Upload Zone */}
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                      handleFilePicked(e.dataTransfer.files);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="cursor-pointer rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center transition-colors hover:border-sky-500 hover:bg-sky-50/40"
                >
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white">
                    <Upload className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-bold text-slate-900">
                    Tap to choose or drop any study file here
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    PDF · Word (.docx) · Excel (.xlsx / .csv) · PowerPoint (.pptx) · TXT / MD ·
                    Photos (JPG, PNG, WEBP, HEIC/HEIF) · Audio &amp; Video (MP3, MP4)
                  </p>
                </div>

                {/* One-Tap Touch Clipboard Paste Action */}
                {onPasteFromClipboard && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onPasteFromClipboard();
                    }}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 transition-colors hover:border-sky-400 hover:bg-sky-50/50 hover:text-sky-700"
                  >
                    <ClipboardPaste className="h-4 w-4 text-sky-600" />
                    <span>Paste Copied Image or Text Directly to Board</span>
                  </button>
                )}

                {/* Selected File Ready Bar with Dual Action Choice */}
                {selectedFiles.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                          <FileText className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900">
                            {selectedFiles.length === 1
                              ? selectedFiles[0].name
                              : `${selectedFiles.length} files selected`}
                          </div>
                          <div className="text-xs text-slate-500">
                            {formatFileSize(selectedFiles[0].size)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedFiles([])}
                        className="text-xs font-semibold text-slate-500 hover:text-slate-900"
                      >
                        Clear
                      </button>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={handleViewDirectly}
                        className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Layers className="h-4 w-4 text-slate-600" />
                        <span>View Directly on Board</span>
                      </button>

                      <button
                        type="button"
                        disabled={preparingSource}
                        onClick={handleProceedWithFileToChoice}
                        className="flex h-11 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-60 whitespace-nowrap"
                      >
                        {preparingSource ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>{preparingMessage}</span>
                          </>
                        ) : (
                          <>
                            <span>Analyze with AI</span>
                            <ArrowRight className="h-4 w-4" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {/* Option A: Paste YouTube Video Link */}
                <div className="space-y-2">
                  <label
                    htmlFor="sanvi-yt-input"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    YouTube Lecture Video URL
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="sanvi-yt-input"
                      type="url"
                      value={youtubeUrlInput}
                      onChange={(e) => setYoutubeUrlInput(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=... or youtu.be/..."
                      className="h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!youtubeUrlInput.trim()}
                      onClick={handleProceedWithYouTubeToChoice}
                      className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-45 whitespace-nowrap"
                    >
                      <span>Next</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>

                  {youtubeUrlInput.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        onLoadYouTubeDirectly(youtubeUrlInput);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
                    >
                      <PlayCircle className="h-3.5 w-3.5 text-rose-600" />
                      <span>Or play this video directly in Split-Screen without AI</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span>or paste study notes</span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                {/* Option B: Paste Study Notes / Chapter Text */}
                <div className="space-y-2">
                  <label
                    htmlFor="sanvi-notes-input"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    Pasted Chapter Text or Lecture Notes
                  </label>
                  <textarea
                    id="sanvi-notes-input"
                    value={pastedNotesInput}
                    onChange={(e) => setPastedNotesInput(e.target.value)}
                    rows={5}
                    placeholder="Paste any textbook chapter, question bank, syllabus topic, or rough classroom notes here..."
                    className="w-full resize-y rounded-xl border border-slate-300 bg-white p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={pastedNotesInput.trim().length < 10}
                      onClick={handleProceedWithTextToChoice}
                      className="flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap"
                    >
                      <span>Next</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== STEP 2: MANDATORY "ASK WHAT YOU NEED" CHOICE MODAL ==================== */}
        {step === 'choose' && preparedSource && (
          <>
            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Output Language Selector (Hinglish default / English / Hindi) */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <div className="text-xs font-bold text-slate-900">Output Language</div>
                  <div className="text-[11px] text-slate-500">
                    Choose the language for generated diagrams, notes, and MCQs
                  </div>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-200/80 p-1">
                  {LANGUAGES.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setLanguage(lang)}
                      className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        language === lang
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>

              {/* 5 Selectable Option Cards */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {OPTION_CARDS.map((opt) => {
                  const Icon = opt.icon;
                  const active = selectedTask === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSelectedTask(opt.id);
                        setErrorMsg(null);
                      }}
                      className={`flex flex-col items-start rounded-xl border p-4 text-left transition-all ${
                        opt.id === 'custom' ? 'sm:col-span-2' : ''
                      } ${
                        active
                          ? 'border-sky-600 bg-sky-50/70 ring-2 ring-sky-600/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex w-full items-center gap-2.5">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                            active
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="text-sm font-bold text-slate-900">{opt.title}</div>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Custom Instruction Input (shown when Custom Request is selected) */}
              {selectedTask === 'custom' && (
                <div className="space-y-2.5 rounded-xl border border-sky-200 bg-sky-50/40 p-4">
                  <label
                    htmlFor="sanvi-custom-prompt"
                    className="block text-xs font-bold text-slate-900"
                  >
                    What should SanviBoard create from this material?
                  </label>
                  <input
                    id="sanvi-custom-prompt"
                    type="text"
                    value={customInstruction}
                    onChange={(e) => setCustomInstruction(e.target.value)}
                    placeholder='e.g. "Extract only Maths formulas" or "Create a comparison table"'
                    autoFocus
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {CUSTOM_EXAMPLES.map((example) => (
                      <button
                        key={example}
                        type="button"
                        onClick={() => setCustomInstruction(example)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700"
                      >
                        {example}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Step 2 Footer: Generate CTA */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <span className="text-xs text-slate-500">
                {selectedTask
                  ? `Ready to generate in ${language}`
                  : 'Select one option above to continue'}
              </span>
              <button
                type="button"
                disabled={!canRunGenerate}
                onClick={handleGenerate}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Generating with Gemini...</span>
                  </>
                ) : (
                  <span>Generate</span>
                )}
              </button>
            </div>
          </>
        )}

        {/* ==================== STEP 3: CLEAN RESULT VIEWER + BOARD & EXPORT ACTIONS ==================== */}
        {step === 'result' && result && (
          <>
            <div className="flex-1 overflow-y-auto bg-slate-50/70 p-4 sm:p-5">
              <AiStudyResultView
                result={result}
                collapsedIds={mindMapCollapsedIds}
                onCollapsedIdsChange={setMindMapCollapsedIds}
                showAllMcqAnswers={showAllMcqAnswers}
                onToggleShowAllMcqAnswers={setShowAllMcqAnswers}
              />
            </div>

            {/* Bottom 3-Action Bar: Board/Split-Screen + Export PNG/PDF + Generate Something Else */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
              {/* Group 1: Add to Whiteboard / Split-Screen */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddToWhiteboard}
                  className="flex h-10 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-sky-500 whitespace-nowrap"
                >
                  <Layers className="h-4 w-4" />
                  <span>Add to Whiteboard</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenInSplitScreen}
                  className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap"
                >
                  <Columns2 className="h-4 w-4 text-sky-600" />
                  <span>Open in Split-Screen</span>
                </button>
              </div>

              {/* Group 2 & 3: Export PNG/PDF + Generate Something Else */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportPNG}
                  className="flex h-10 items-center gap-1.5 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export PNG</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPDF}
                  className="flex h-10 items-center gap-1.5 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep('choose');
                  }}
                  className="flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Generate Something Else</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
