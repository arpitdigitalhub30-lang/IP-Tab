import { GoogleGenAI } from '@google/genai';
import JSZip from 'jszip';
import mammoth from 'mammoth/mammoth.browser.js';
import type {
  AiStudyResult,
  AiStudyTask,
  AnalyzeStudyPayload,
  OutputLanguage,
  PreparedStudySource,
} from '../types/aiStudy';
import {
  buildStudyPrompt,
  extractJsonFromText,
  normalizeAiStudyResult,
} from './aiPrompts';
import { normalizeYouTubeUrl, pdfjsLib } from './fileParsers';
import { isSupportedImageFile, processImportedImage } from './imageProcessor';

const FALLBACK_KEY_STORAGE = 'sanviboard_gemini_api_key';
const MAX_INLINE_BYTES = 18 * 1024 * 1024; // 18 MB safe inline payload limit
const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const MISSING_API_KEY_MESSAGE =
  'Please enter your free Google AI Studio API key to analyze YouTube videos and files.';

export class MissingApiKeyError extends Error {
  constructor() {
    super(MISSING_API_KEY_MESSAGE);
    this.name = 'MissingApiKeyError';
  }
}

export function getStoredFallbackApiKey(): string {
  try {
    return window.localStorage.getItem(FALLBACK_KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
}

export function getEnvGeminiApiKey(): string {
  let processKey = '';
  try {
    // Vite statically replaces exact `process.env.GEMINI_API_KEY` at build/dev time
    const definedKey = process.env.GEMINI_API_KEY;
    if (typeof definedKey === 'string') {
      processKey = definedKey.trim();
    }
  } catch {
    // ignore if process is not defined in browser runtime
  }
  if (processKey && processKey !== 'MY_GEMINI_API_KEY') {
    return processKey;
  }

  const viteKey =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_GEMINI_API_KEY
      ? String(import.meta.env.VITE_GEMINI_API_KEY).trim()
      : '';
  if (viteKey && viteKey !== 'MY_GEMINI_API_KEY') {
    return viteKey;
  }

  return '';
}

export function resolveClientGeminiApiKey(): string {
  return getStoredFallbackApiKey() || getEnvGeminiApiKey();
}

export function setStoredFallbackApiKey(key: string): void {
  try {
    const clean = key.trim();
    if (clean) {
      window.localStorage.setItem(FALLBACK_KEY_STORAGE, clean);
    } else {
      window.localStorage.removeItem(FALLBACK_KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file for AI analysis.'));
    reader.readAsDataURL(file);
  });
}

async function extractPdfText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const maxPages = Math.min(pdf.numPages, 80);
  const chunks: string[] = [];
  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const line = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (line) {
      chunks.push(`--- Page ${p} ---\n${line}`);
    }
  }
  await loadingTask.destroy();
  return chunks.join('\n\n');
}

async function extractPptxText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml$/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml$/i)?.[1] || '0', 10);
      return na - nb;
    });
  const parser = new DOMParser();
  const out: string[] = [];
  for (let i = 0; i < slideFiles.length; i++) {
    const xml = await zip.files[slideFiles[i]].async('string');
    const doc = parser.parseFromString(xml, 'application/xml');
    const pNodes = Array.from(doc.getElementsByTagName('*')).filter((n) => n.localName === 'p');
    const lines = pNodes
      .map((p) =>
        Array.from(p.getElementsByTagName('*'))
          .filter((n) => n.localName === 't')
          .map((t) => t.textContent ?? '')
          .join('')
          .trim()
      )
      .filter(Boolean);
    if (lines.length > 0) {
      out.push(`Slide ${i + 1}:\n${lines.join('\n')}`);
    }
  }
  return out.join('\n\n');
}

async function extractXlsxText(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'csv') {
    return (await file.text()).slice(0, 140000);
  }
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  const sharedStrings: string[] = [];
  if (zip.files['xl/sharedStrings.xml']) {
    const ssXml = await zip.files['xl/sharedStrings.xml'].async('string');
    const ssDoc = parser.parseFromString(ssXml, 'application/xml');
    const siNodes = Array.from(ssDoc.getElementsByTagName('*')).filter((n) => n.localName === 'si');
    for (const si of siNodes) {
      const tNodes = Array.from(si.getElementsByTagName('*')).filter((n) => n.localName === 't');
      sharedStrings.push(tNodes.map((t) => t.textContent ?? '').join(''));
    }
  }

  const sheetPaths = Object.keys(zip.files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort();

  const sheetTexts: string[] = [];
  for (let sIdx = 0; sIdx < sheetPaths.length; sIdx++) {
    const xml = await zip.files[sheetPaths[sIdx]].async('string');
    const doc = parser.parseFromString(xml, 'application/xml');
    const rows = Array.from(doc.getElementsByTagName('*'))
      .filter((n) => n.localName === 'row')
      .slice(0, 300);
    const lines: string[] = [];
    for (const r of rows) {
      const cells = Array.from(r.children).filter((c) => c.localName === 'c');
      const vals = cells.map((c) => {
        const t = c.getAttribute('t') || '';
        const vNode = Array.from(c.children).find((n) => n.localName === 'v');
        if (t === 's') {
          const idx = parseInt(vNode?.textContent || '', 10);
          return Number.isFinite(idx) ? sharedStrings[idx] ?? '' : '';
        }
        if (t === 'inlineStr') {
          return Array.from(c.getElementsByTagName('*'))
            .filter((n) => n.localName === 't')
            .map((tn) => tn.textContent ?? '')
            .join('');
        }
        return vNode?.textContent ?? '';
      });
      if (vals.some(Boolean)) {
        lines.push(vals.join(' | '));
      }
    }
    if (lines.length > 0) {
      sheetTexts.push(`Sheet ${sIdx + 1}:\n${lines.join('\n')}`);
    }
  }
  return sheetTexts.join('\n\n');
}

export async function prepareFileForAiStudy(
  file: File,
  onStatus?: (message: string) => void
): Promise<PreparedStudySource> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const sizeLabel = formatFileSize(file.size);

  // Plain text / Markdown / CSV
  if (['txt', 'md', 'markdown', 'csv'].includes(ext) || file.type.startsWith('text/')) {
    const textContent = await file.text();
    return {
      kind: 'file',
      name: file.name,
      file,
      textContent,
      sizeLabel,
    };
  }

  // Word (.docx)
  if (ext === 'docx') {
    const arrayBuffer = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer });
    return {
      kind: 'file',
      name: file.name,
      file,
      textContent: res.value || '',
      sizeLabel,
    };
  }

  // PowerPoint (.pptx)
  if (ext === 'pptx') {
    const textContent = await extractPptxText(file);
    return {
      kind: 'file',
      name: file.name,
      file,
      textContent,
      sizeLabel,
    };
  }

  // Excel (.xlsx)
  if (ext === 'xlsx') {
    const textContent = await extractXlsxText(file);
    return {
      kind: 'file',
      name: file.name,
      file,
      textContent,
      sizeLabel,
    };
  }

  // PDF: multimodal inlineData up to 18MB (preserves diagrams & scanned notes!), fallback to PDF text extraction for huge textbooks
  if (ext === 'pdf' || file.type === 'application/pdf') {
    if (file.size <= MAX_INLINE_BYTES) {
      const data = await readFileAsBase64(file);
      return {
        kind: 'file',
        name: file.name,
        file,
        inlineData: { mimeType: 'application/pdf', data },
        sizeLabel,
      };
    }
    const textContent = await extractPdfText(file);
    if (!textContent.trim()) {
      throw new Error('This PDF exceeds 18 MB and has no selectable text. Try a smaller PDF.');
    }
    return {
      kind: 'file',
      name: file.name,
      file,
      textContent,
      sizeLabel,
    };
  }

  // Images (.jpg, .png, .webp, .gif, .heic, .heif) — auto-converts HEIC/HEIF & resizes >2048px mobile photos
  if (isSupportedImageFile(file)) {
    const processed = await processImportedImage(file, { onStatus });
    return {
      kind: 'file',
      name: file.name,
      file,
      inlineData: {
        mimeType: processed.mimeType,
        data: processed.base64,
      },
      sizeLabel: `${sizeLabel} (${processed.width}×${processed.height})`,
    };
  }

  // Audio & Video lecture files (.mp3, .wav, .m4a, .ogg, .mp4, .webm, .mov)
  if (
    file.type.startsWith('audio/') ||
    file.type.startsWith('video/') ||
    ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'mp4', 'webm', 'mov'].includes(ext)
  ) {
    if (file.size > MAX_INLINE_BYTES) {
      throw new Error(
        `Audio/Video file (${sizeLabel}) is over 18 MB. Please trim or compress it under 18 MB for AI analysis, or view it directly in Split-Screen.`
      );
    }
    const mimeType =
      file.type ||
      (ext === 'mp3'
        ? 'audio/mpeg'
        : ext === 'wav'
        ? 'audio/wav'
        : ext === 'm4a'
        ? 'audio/mp4'
        : ext === 'ogg'
        ? 'audio/ogg'
        : ext === 'webm'
        ? 'video/webm'
        : ext === 'mov'
        ? 'video/quicktime'
        : 'video/mp4');
    const data = await readFileAsBase64(file);
    return {
      kind: 'file',
      name: file.name,
      file,
      inlineData: { mimeType, data },
      sizeLabel,
    };
  }

  throw new Error(
    `Unsupported file type (.${ext || 'unknown'}). Upload PDF, Word, Excel, CSV, PPTX, TXT, MD, Image, MP3, or MP4.`
  );
}

export function prepareYouTubeForAiStudy(rawUrl: string): PreparedStudySource {
  const { videoId, normalizedUrl } = normalizeYouTubeUrl(rawUrl);
  return {
    kind: 'youtube',
    name: `YouTube Video (${videoId})`,
    youtubeUrl: normalizedUrl,
    youtubeVideoId: videoId,
  };
}

export function prepareTextForAiStudy(rawText: string): PreparedStudySource {
  const clean = rawText.trim();
  if (clean.length < 10) {
    throw new Error('Please paste at least a short paragraph or topic notes to analyze.');
  }
  const firstLine = clean.split('\n')[0].trim().slice(0, 48);
  return {
    kind: 'text',
    name: firstLine || 'Pasted Study Notes',
    textContent: clean,
    sizeLabel: `${clean.length.toLocaleString()} chars`,
  };
}

function extractReadableApiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown Gemini API error');
  const trimmed = raw.trim();
  if (!trimmed) return 'Failed to generate study material from Gemini. Please try again.';

  // Unwrap JSON error payloads sometimes embedded in SDK error messages
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as {
        error?: { message?: string };
        message?: string;
      };
      const inner = parsed.error?.message || parsed.message;
      if (inner && typeof inner === 'string') {
        return inner.trim();
      }
    } catch {
      // keep original message
    }
  }

  return trimmed;
}

function isAuthOrQuotaError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key is invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota')
  );
}

async function fetchYouTubeTitleBestEffort(normalizedUrl: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(normalizedUrl)}&format=json`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!resp.ok) return '';
    const data = (await resp.json()) as { title?: string };
    return typeof data.title === 'string' ? data.title.trim() : '';
  } catch {
    return '';
  }
}

export async function analyzeStudyMaterial(
  source: PreparedStudySource,
  task: AiStudyTask,
  language: OutputLanguage,
  customInstruction?: string
): Promise<AiStudyResult> {
  const apiKey = resolveClientGeminiApiKey();
  if (!apiKey) {
    throw new MissingApiKeyError();
  }

  const payload: AnalyzeStudyPayload = {
    sourceType: source.kind,
    sourceName: source.name,
    textContent: source.textContent,
    inlineData: source.inlineData,
    youtubeUrl: source.youtubeUrl,
    task,
    language,
    customInstruction,
  };

  const ai = new GoogleGenAI({ apiKey });
  const prompt = buildStudyPrompt(
    payload.task,
    payload.language,
    payload.sourceName,
    payload.customInstruction
  );

  let rawText = '';

  try {
    if (payload.sourceType === 'youtube' && payload.youtubeUrl) {
      const { normalizedUrl } = normalizeYouTubeUrl(payload.youtubeUrl);

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [
            {
              role: 'user',
              parts: [
                { fileData: { fileUri: normalizedUrl } },
                { text: prompt },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
          },
        });
        rawText = (response.text || '').trim();
        if (!rawText) {
          throw new Error('Empty response from direct YouTube analysis.');
        }
      } catch (ytErr) {
        const ytMessage = extractReadableApiError(ytErr);
        if (isAuthOrQuotaError(ytMessage)) {
          throw new Error(ytMessage);
        }

        // Automatic fallback for restricted/unlisted videos using Google Search grounding
        const videoTitle = await fetchYouTubeTitleBestEffort(normalizedUrl);
        const titleLine = videoTitle ? `\nVideo Title: "${videoTitle}"` : '';
        const fallbackResponse = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Analyze this YouTube educational video using Google Search context:\nYouTube URL: ${normalizedUrl}${titleLine}\n\n${prompt}\n\nRespond ONLY with raw valid JSON (no markdown code fences).`,
                },
              ],
            },
          ],
          config: {
            tools: [{ googleSearch: {} }],
          },
        });
        rawText = (fallbackResponse.text || '').trim();
      }
    } else {
      const parts: Array<
        | { inlineData: { mimeType: string; data: string } }
        | { text: string }
      > = [];

      if (payload.inlineData) {
        parts.push({ inlineData: payload.inlineData });
      }
      if (payload.textContent) {
        parts.push({
          text: `STUDY MATERIAL CONTENT (${payload.sourceName}):\n\n${payload.textContent.slice(0, 180000)}`,
        });
      }
      parts.push({ text: prompt });

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: 'user', parts }],
        config: {
          responseMimeType: 'application/json',
        },
      });
      rawText = (response.text || '').trim();
    }
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      throw err;
    }
    throw new Error(extractReadableApiError(err));
  }

  const parsed = extractJsonFromText(rawText);
  return normalizeAiStudyResult(
    parsed,
    payload.task,
    payload.language,
    payload.sourceName,
    payload.customInstruction
  );
}
