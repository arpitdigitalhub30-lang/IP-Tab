import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  buildStudyPrompt,
  extractJsonFromText,
  normalizeAiStudyResult,
} from './src/utils/aiPrompts.ts';
import type {
  AiStudyTask,
  AnalyzeStudyPayload,
  OutputLanguage,
} from './src/types/aiStudy.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_TASKS = new Set<AiStudyTask>([
  'mindmap',
  'summary',
  'mcqs',
  'oneliners',
  'custom',
]);
const ALLOWED_LANGUAGES = new Set<OutputLanguage>(['Hinglish', 'English', 'Hindi']);
const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function validateCanonicalYouTubeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withProtocol);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid YouTube URL protocol.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    throw new Error('Only official YouTube URLs are allowed.');
  }
  let videoId = '';
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
  } else {
    videoId = parsed.searchParams.get('v') || '';
    if (!videoId) {
      const segs = parsed.pathname.split('/').filter(Boolean);
      if (segs.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(segs[0].toLowerCase())) {
        videoId = segs[1];
      }
    }
  }
  videoId = videoId.trim().slice(0, 11);
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    throw new Error('Could not find a valid 11-character YouTube video ID.');
  }
  return `https://www.youtube.com/watch?v=${videoId}`;
}

async function fetchYouTubeTitleBestEffort(canonicalUrl: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!resp.ok) return '';
    const data = (await resp.json()) as { title?: string };
    return typeof data.title === 'string' ? data.title.trim() : '';
  } catch {
    return '';
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('NO_SERVER_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '26mb' }));

  // Check if server-side GEMINI_API_KEY is available (never returns the key itself)
  app.get('/api/ai/status', (_req, res) => {
    const configured = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({ serverKeyConfigured: configured });
  });

  // Universal Study & Teaching Analyzer endpoint using @google/genai (gemini-3.5-flash-lite)
  app.post('/api/ai/analyze', async (req, res) => {
    try {
      const body = req.body as Partial<AnalyzeStudyPayload>;
      const task = body.task;
      const language = body.language;
      const sourceType = body.sourceType;
      const sourceName =
        typeof body.sourceName === 'string' && body.sourceName.trim()
          ? body.sourceName.trim().slice(0, 180)
          : 'Study Material';

      if (!task || !ALLOWED_TASKS.has(task)) {
        res.status(400).json({ error: 'Invalid study generation option selected.' });
        return;
      }
      if (!language || !ALLOWED_LANGUAGES.has(language)) {
        res.status(400).json({ error: 'Invalid output language selected.' });
        return;
      }
      if (task === 'custom' && (!body.customInstruction || !body.customInstruction.trim())) {
        res.status(400).json({ error: 'Please enter your custom instruction first.' });
        return;
      }

      let ai: GoogleGenAI;
      try {
        ai = getGeminiClient();
      } catch {
        res.status(503).json({
          code: 'NO_SERVER_KEY',
          error: 'Server Gemini API key is not configured.',
        });
        return;
      }

      const prompt = buildStudyPrompt(task, language, sourceName, body.customInstruction);
      const model = 'gemini-3.5-flash-lite';

      let responseText = '';

      if (sourceType === 'youtube') {
        if (!body.youtubeUrl || typeof body.youtubeUrl !== 'string') {
          res.status(400).json({ error: 'Missing YouTube video URL.' });
          return;
        }
        const canonicalUrl = validateCanonicalYouTubeUrl(body.youtubeUrl);

        try {
          // Primary path: Gemini native YouTube video understanding via fileData
          const response = await ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    fileData: {
                      fileUri: canonicalUrl,
                    },
                  },
                  { text: prompt },
                ],
              },
            ],
            config: {
              responseMimeType: 'application/json',
            },
          });
          responseText = (response.text ?? '').trim();
          if (!responseText) {
            throw new Error('Empty response from direct YouTube analysis.');
          }
        } catch (ytErr) {
          const ytMsg = ytErr instanceof Error ? ytErr.message : String(ytErr);
          if (
            ytMsg.includes('API_KEY_INVALID') ||
            ytMsg.includes('API key not valid') ||
            ytMsg.includes('PERMISSION_DENIED') ||
            ytMsg.includes('RESOURCE_EXHAUSTED') ||
            ytMsg.includes('429')
          ) {
            throw ytErr;
          }
          // Fallback path: Search-grounded analysis for restricted/unlisted YouTube URLs
          const videoTitle = await fetchYouTubeTitleBestEffort(canonicalUrl);
          const titleLine = videoTitle ? `\nVideo Title: "${videoTitle}"` : '';
          const groundedResponse = await ai.models.generateContent({
            model,
            contents: `Analyze this YouTube educational video using Google Search context:\nYouTube URL: ${canonicalUrl}${titleLine}\n\n${prompt}\n\nRespond ONLY with raw valid JSON (no markdown code fences).`,
            config: {
              tools: [{ googleSearch: {} }],
            },
          });
          responseText = (groundedResponse.text ?? '').trim();
        }
      } else {
        const parts: Array<
          | { text: string }
          | { inlineData: { mimeType: string; data: string } }
        > = [];

        if (
          body.inlineData &&
          typeof body.inlineData.mimeType === 'string' &&
          typeof body.inlineData.data === 'string' &&
          body.inlineData.data.length > 0
        ) {
          parts.push({
            inlineData: {
              mimeType: body.inlineData.mimeType,
              data: body.inlineData.data,
            },
          });
        }

        if (typeof body.textContent === 'string' && body.textContent.trim().length > 0) {
          // Cap extracted text at ~180k chars so prompt stays fast and reliable
          const trimmedText = body.textContent.trim().slice(0, 180000);
          parts.push({
            text: `STUDY MATERIAL CONTENT (${sourceName}):\n\n${trimmedText}`,
          });
        }

        if (parts.length === 0) {
          res.status(400).json({
            error: 'No readable study content was provided. Please upload a file or paste notes.',
          });
          return;
        }

        parts.push({ text: prompt });

        const response = await ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            responseMimeType: 'application/json',
          },
        });
        responseText = response.text ?? '';
      }

      const parsedJson = extractJsonFromText(responseText);
      const normalized = normalizeAiStudyResult(
        parsedJson,
        task,
        language,
        sourceName,
        body.customInstruction
      );

      res.json({ result: normalized });
    } catch (err) {
      let rawMessage =
        err instanceof Error ? err.message : 'Failed to analyze study material.';
      const firstBrace = rawMessage.indexOf('{');
      const lastBrace = rawMessage.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          const parsedErr = JSON.parse(rawMessage.slice(firstBrace, lastBrace + 1)) as {
            error?: { message?: string; status?: string };
            message?: string;
          };
          if (parsedErr?.error?.message) {
            rawMessage = parsedErr.error.message;
          } else if (parsedErr?.message) {
            rawMessage = parsedErr.message;
          }
        } catch {
          // rawMessage is already plain text
        }
      }

      if (
        rawMessage.includes('API_KEY_INVALID') ||
        rawMessage.includes('API key not valid') ||
        rawMessage.includes('PERMISSION_DENIED')
      ) {
        res.status(403).json({
          error:
            'Gemini API key is missing or invalid. Please check your GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
        res.status(429).json({
          error: 'Gemini API rate limit reached. Please wait a moment and try again.',
        });
        return;
      }
      if (rawMessage.includes('NOT_FOUND') || rawMessage.includes('404')) {
        res.status(404).json({
          error: `Gemini model request returned 404: ${rawMessage}`,
        });
        return;
      }
      res.status(500).json({ error: rawMessage });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // When HMR/WS is disabled in middleware mode, Vite still injects /@vite/client which
    // attempts to open a WebSocket to port 24678. Serve a clean no-WebSocket client shim
    // that preserves full style injection (updateStyle/removeStyle) and createHotContext.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const data = {};
  return {
    get data() { return data; },
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends (globalThis.HTMLElement || class {}) {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SanviBoard server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
