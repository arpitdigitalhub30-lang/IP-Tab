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
import { parseYouTubeUrl, pdfjsLib } from './fileParsers';

const FALLBACK_KEY_STORAGE = 'sanviboard_gemini_api_key';
const MAX_INLINE_BYTES = 18 * 1024 * 1024; // 18 MB safe inline payload limit

export function getStoredFallbackApiKey(): string {
  try {
    return window.localStorage.getItem(FALLBACK_KEY_STORAGE)?.trim() || '';
  } catch {
    return '';
  }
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

export async function prepareFileForAiStudy(file: File): Promise<PreparedStudySource> {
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

  // Images (.jpg, .png, .webp, .gif)
  if (
    file.type.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)
  ) {
    if (file.size > MAX_INLINE_BYTES) {
      throw new Error('Image is larger than 18 MB. Please choose a smaller image.');
    }
    const mimeType =
      file.type ||
      (ext === 'png'
        ? 'image/png'
        : ext === 'webp'
        ? 'image/webp'
        : 'image/jpeg');
    const data = await readFileAsBase64(file);
    return {
      kind: 'file',
      name: file.name,
      file,
      inlineData: { mimeType, data },
      sizeLabel,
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
  const parsed = parseYouTubeUrl(rawUrl);
  if (parsed.type !== 'youtube') {
    throw new Error('Please paste a valid YouTube link.');
  }
  return {
    kind: 'youtube',
    name: `YouTube Video (${parsed.videoId})`,
    youtubeUrl: `https://www.youtube.com/watch?v=${parsed.videoId}`,
    youtubeVideoId: parsed.videoId,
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

export async function checkServerAiStatus(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.location.protocol === 'file:' || window.location.protocol === 'capacitor:') {
    return false;
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    const res = await fetch('/api/ai/status', { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return false;
    const data = (await res.json()) as { serverKeyConfigured?: boolean };
    return Boolean(data.serverKeyConfigured);
  } catch {
    return false;
  }
}

// Direct REST fallback strictly for standalone installed Android APK / Windows .exe when user provides a personal key in localStorage
async function callGeminiDirectWithFallbackKey(
  payload: AnalyzeStudyPayload,
  apiKey: string
): Promise<AiStudyResult> {
  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
  const prompt = buildStudyPrompt(
    payload.task,
    payload.language,
    payload.sourceName,
    payload.customInstruction
  );

  const callRest = async (requestBody: Record<string, unknown>): Promise<string> => {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(requestBody),
    });

    if (!resp.ok) {
      let errMsg = `Gemini API error (${resp.status})`;
      try {
        const errJson = (await resp.json()) as { error?: { message?: string; status?: string } };
        if (errJson.error?.message) errMsg = errJson.error.message;
      } catch {
        // ignore parse error
      }
      if (
        resp.status === 401 ||
        resp.status === 403 ||
        errMsg.includes('API_KEY_INVALID') ||
        errMsg.includes('API key not valid') ||
        errMsg.includes('PERMISSION_DENIED')
      ) {
        throw new Error(
          'Your Gemini API key is invalid or lacks permission. Please check it in API Key Settings.'
        );
      }
      throw new Error(errMsg);
    }

    const json = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const parts = json.candidates?.[0]?.content?.parts || [];
    return parts.map((p) => p.text || '').join('');
  };

  let rawText = '';

  if (payload.sourceType === 'youtube' && payload.youtubeUrl) {
    try {
      rawText = await callRest({
        contents: [
          {
            role: 'user',
            parts: [
              { fileData: { fileUri: payload.youtubeUrl } },
              { text: prompt },
            ],
          },
        ],
        generationConfig: { responseMimeType: 'application/json' },
      });
    } catch (ytErr) {
      const ytMsg = ytErr instanceof Error ? ytErr.message : String(ytErr);
      if (ytMsg.includes('API key') || ytMsg.includes('429') || ytMsg.includes('RESOURCE_EXHAUSTED')) {
        throw ytErr;
      }
      rawText = await callRest({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Analyze this YouTube educational video: ${payload.youtubeUrl}\n\n${prompt}\n\nRespond ONLY with raw valid JSON.`,
              },
            ],
          },
        ],
        tools: [{ google_search: {} }],
      });
    }
  } else {
    const parts: Array<Record<string, unknown>> = [];
    if (payload.inlineData) {
      parts.push({ inlineData: payload.inlineData });
    }
    if (payload.textContent) {
      parts.push({
        text: `STUDY MATERIAL CONTENT (${payload.sourceName}):\n\n${payload.textContent.slice(0, 180000)}`,
      });
    }
    parts.push({ text: prompt });

    rawText = await callRest({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json' },
    });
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

export async function analyzeStudyMaterial(
  source: PreparedStudySource,
  task: AiStudyTask,
  language: OutputLanguage,
  customInstruction?: string
): Promise<AiStudyResult> {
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

  const isStandaloneRuntime =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'file:' || window.location.protocol === 'capacitor:');

  // 1. Primary path: Full-stack server proxy (/api/ai/analyze) using server-side process.env.GEMINI_API_KEY
  if (!isStandaloneRuntime) {
    try {
      const response = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await response.json()) as {
          result?: AiStudyResult;
          error?: string;
          code?: string;
        };

        if (response.ok && data.result) {
          return data.result;
        }

        // If server key isn't configured, fall through to optional localStorage fallback key
        if (data.code !== 'NO_SERVER_KEY') {
          throw new Error(data.error || 'AI analysis failed. Please try again.');
        }
      } else if (response.status !== 404 && response.status !== 405) {
        throw new Error(`Unexpected server response (${response.status}).`);
      }
    } catch (err) {
      // Only fall through to fallback key on network/unreachable server; rethrow real API/validation errors
      const isNetworkErr =
        err instanceof TypeError ||
        (err instanceof Error &&
          (err.message.includes('Failed to fetch') || err.message.includes('NetworkError')));
      if (!isNetworkErr) {
        throw err;
      }
    }
  }

  // 2. Standalone APK / Windows .exe Fallback: use user-configured key from localStorage
  const fallbackKey = getStoredFallbackApiKey();
  if (!fallbackKey) {
    throw new Error(
      isStandaloneRuntime
        ? 'Gemini API key is missing. Tap the API Key Settings icon in the top-right to add your Gemini API key.'
        : 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets (or tap API Key Settings in the top-right for standalone mode).'
    );
  }

  return callGeminiDirectWithFallbackKey(payload, fallbackKey);
}
