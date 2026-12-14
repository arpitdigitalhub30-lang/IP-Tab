import DOMPurify from 'dompurify';
import JSZip from 'jszip';
import mammoth from 'mammoth/mammoth.browser.js';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ImportedResource } from '../types/board';
import { isSupportedImageFile, processImportedImage } from './imageProcessor';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export { pdfjsLib };

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (rows.length >= 500) break;
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.slice(0, 40));
}

async function parseXlsxFile(file: File): Promise<ImportedResource> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'csv') {
    const text = await file.text();
    return {
      type: 'xlsx',
      name: file.name,
      sheets: [{ name: file.name.replace(/\.csv$/i, '') || 'Sheet1', rows: parseCsvText(text) }],
    };
  }

  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();

  // 1. Parse shared strings table
  const sharedStrings: string[] = [];
  if (zip.files['xl/sharedStrings.xml']) {
    const ssXml = await zip.files['xl/sharedStrings.xml'].async('string');
    const ssDoc = parser.parseFromString(ssXml, 'application/xml');
    const siNodes = Array.from(ssDoc.getElementsByTagName('*')).filter(
      (n) => n.localName === 'si'
    );
    for (const si of siNodes) {
      const tNodes = Array.from(si.getElementsByTagName('*')).filter(
        (n) => n.localName === 't'
      );
      sharedStrings.push(tNodes.map((t) => t.textContent ?? '').join(''));
    }
  }

  // 2. Map sheet names to worksheet XML paths via workbook.xml + workbook.xml.rels
  const relMap = new Map<string, string>();
  if (zip.files['xl/_rels/workbook.xml.rels']) {
    const relsXml = await zip.files['xl/_rels/workbook.xml.rels'].async('string');
    const relsDoc = parser.parseFromString(relsXml, 'application/xml');
    const rels = Array.from(relsDoc.getElementsByTagName('Relationship'));
    for (const rel of rels) {
      const id = rel.getAttribute('Id') || '';
      const target = rel.getAttribute('Target') || '';
      if (id && target) {
        const cleanTarget = target.startsWith('/')
          ? target.slice(1)
          : target.startsWith('xl/')
          ? target
          : `xl/${target.replace(/^\.\//, '')}`;
        relMap.set(id, cleanTarget);
      }
    }
  }

  const sheetSpecs: Array<{ name: string; path: string }> = [];
  if (zip.files['xl/workbook.xml']) {
    const wbXml = await zip.files['xl/workbook.xml'].async('string');
    const wbDoc = parser.parseFromString(wbXml, 'application/xml');
    const sheetNodes = Array.from(wbDoc.getElementsByTagName('*')).filter(
      (n) => n.localName === 'sheet'
    );
    sheetNodes.forEach((node, idx) => {
      const name = node.getAttribute('name') || `Sheet ${idx + 1}`;
      const rId =
        node.getAttribute('r:id') ||
        node.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'id'
        ) ||
        '';
      const path = relMap.get(rId) || `xl/worksheets/sheet${idx + 1}.xml`;
      if (zip.files[path]) {
        sheetSpecs.push({ name, path });
      }
    });
  }

  if (sheetSpecs.length === 0) {
    Object.keys(zip.files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort()
      .forEach((path, idx) => sheetSpecs.push({ name: `Sheet ${idx + 1}`, path }));
  }

  const sheets: Array<{ name: string; rows: string[][] }> = [];
  for (const spec of sheetSpecs) {
    const xml = await zip.files[spec.path].async('string');
    const doc = parser.parseFromString(xml, 'application/xml');
    const rowNodes = Array.from(doc.getElementsByTagName('*'))
      .filter((n) => n.localName === 'row')
      .slice(0, 500);

    const parsedRows: string[][] = [];
    let maxCol = 0;

    for (const rNode of rowNodes) {
      const cells = Array.from(rNode.children).filter((c) => c.localName === 'c');
      const rowValues: string[] = [];
      for (const cell of cells) {
        const ref = cell.getAttribute('r') || '';
        const colIdx = ref ? colRefToIndex(ref) : rowValues.length;
        if (colIdx >= 40) continue;
        const type = cell.getAttribute('t') || '';
        let value = '';
        if (type === 's') {
          const vNode = Array.from(cell.children).find((n) => n.localName === 'v');
          const idx = parseInt(vNode?.textContent || '', 10);
          value = Number.isFinite(idx) ? sharedStrings[idx] ?? '' : '';
        } else if (type === 'inlineStr') {
          const tNodes = Array.from(cell.getElementsByTagName('*')).filter(
            (n) => n.localName === 't'
          );
          value = tNodes.map((t) => t.textContent ?? '').join('');
        } else if (type === 'b') {
          const vNode = Array.from(cell.children).find((n) => n.localName === 'v');
          value = vNode?.textContent === '1' ? 'TRUE' : 'FALSE';
        } else {
          const vNode = Array.from(cell.children).find((n) => n.localName === 'v');
          value = vNode?.textContent ?? '';
        }
        rowValues[colIdx] = value;
        if (colIdx + 1 > maxCol) maxCol = colIdx + 1;
      }
      parsedRows.push(rowValues);
    }

    const normalizedRows = parsedRows.map((r) => {
      const out = new Array<string>(Math.max(1, maxCol)).fill('');
      for (let i = 0; i < out.length; i++) {
        out[i] = r[i] ?? '';
      }
      return out;
    });

    sheets.push({ name: spec.name, rows: normalizedRows });
  }

  return {
    type: 'xlsx',
    name: file.name,
    sheets: sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [['Empty worksheet']] }],
  };
}

async function parsePptxFile(file: File): Promise<ImportedResource> {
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
  const slides: Array<{
    index: number;
    title: string;
    bullets: string[];
    images: string[];
  }> = [];

  for (let i = 0; i < slideFiles.length; i++) {
    const slidePath = slideFiles[i];
    const xmlText = await zip.files[slidePath].async('string');
    const doc = parser.parseFromString(xmlText, 'application/xml');

    const paragraphs: string[] = [];
    const pNodes = Array.from(doc.getElementsByTagName('*')).filter(
      (n) => n.localName === 'p'
    );
    for (const pNode of pNodes) {
      const tNodes = Array.from(pNode.getElementsByTagName('*')).filter(
        (n) => n.localName === 't'
      );
      const line = tNodes
        .map((t) => t.textContent ?? '')
        .join('')
        .trim();
      if (line) {
        paragraphs.push(line);
      }
    }

    const title = paragraphs[0] || `Slide ${i + 1}`;
    const bullets = paragraphs.slice(1);

    const slideFileName = slidePath.split('/').pop()!;
    const relsPath = `ppt/slides/_rels/${slideFileName}.rels`;
    const images: string[] = [];

    if (zip.files[relsPath]) {
      const relsXml = await zip.files[relsPath].async('string');
      const relsDoc = parser.parseFromString(relsXml, 'application/xml');
      const relNodes = Array.from(relsDoc.getElementsByTagName('Relationship'));
      for (const rel of relNodes) {
        const target = rel.getAttribute('Target') || '';
        if (/\.(png|jpe?g|webp|gif)$/i.test(target)) {
          const normalized = target.replace(/^\.\.\//, 'ppt/');
          const mediaEntry = zip.files[normalized];
          if (mediaEntry) {
            const blob = await mediaEntry.async('blob');
            const ext = normalized.split('.').pop()?.toLowerCase() || 'png';
            const mime =
              ext === 'jpg' || ext === 'jpeg'
                ? 'image/jpeg'
                : ext === 'webp'
                ? 'image/webp'
                : ext === 'gif'
                ? 'image/gif'
                : 'image/png';
            const typedBlob = new Blob([blob], { type: mime });
            images.push(URL.createObjectURL(typedBlob));
          }
        }
      }
    }

    slides.push({
      index: i + 1,
      title,
      bullets,
      images,
    });
  }

  return {
    type: 'pptx',
    name: file.name,
    slides:
      slides.length > 0
        ? slides
        : [
            {
              index: 1,
              title: file.name,
              bullets: [
                'No readable text found in slides. Try importing as PDF or slide images for exact visuals.',
              ],
              images: [],
            },
          ],
  };
}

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

export function normalizeYouTubeUrl(rawInput: string): {
  videoId: string;
  normalizedUrl: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Please paste a YouTube video link.');
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error('Invalid URL. Please paste a valid YouTube link.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only standard http/https YouTube links are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    throw new Error('Please paste a valid youtube.com or youtu.be video link.');
  }

  let videoId = '';
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
  } else {
    const queryId = parsed.searchParams.get('v');
    if (queryId) {
      videoId = queryId;
    } else {
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (
        segments.length >= 2 &&
        ['embed', 'shorts', 'live', 'v'].includes(segments[0].toLowerCase())
      ) {
        videoId = segments[1];
      }
    }
  }

  // Strip any accidental trailing parameters/fragments attached to videoId
  videoId = videoId.trim().slice(0, 11);

  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    throw new Error('Could not find a valid 11-character YouTube video ID in that link.');
  }

  return {
    videoId,
    normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export function parseYouTubeUrl(rawInput: string): ImportedResource {
  const { videoId, normalizedUrl } = normalizeYouTubeUrl(rawInput);

  return {
    type: 'youtube',
    name: `YouTube (${videoId})`,
    videoId,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`,
    originalUrl: normalizedUrl,
  };
}

export async function parseImportedFiles(
  files: FileList | File[],
  onStatus?: (message: string) => void
): Promise<ImportedResource> {
  const fileArr = Array.from(files);
  if (fileArr.length === 0) {
    throw new Error('No file selected');
  }

  // Multiple images -> Image Slide Deck (supports JPG, PNG, WEBP, HEIC/HEIF mobile photos)
  const allImages = fileArr.every((f) => isSupportedImageFile(f));
  if (fileArr.length > 1 && allImages) {
    const sorted = [...fileArr].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    );
    const slides: Array<{ name: string; src: string }> = [];
    for (let i = 0; i < sorted.length; i++) {
      const f = sorted[i];
      const processed = await processImportedImage(f, {
        onStatus: (msg) =>
          onStatus?.(sorted.length > 1 ? `${msg} (${i + 1}/${sorted.length})` : msg),
      });
      slides.push({
        name: f.name,
        src: processed.dataUrl,
      });
    }
    return {
      type: 'image-deck',
      name: `${sorted.length} Slide Images`,
      slides,
    };
  }

  const file = fileArr[0];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  // 0. Local Video (.mp4, .webm, .mov, .m4v, .ogg)
  if (
    file.type.startsWith('video/') ||
    ['mp4', 'webm', 'mov', 'm4v', 'ogg'].includes(ext)
  ) {
    const src = URL.createObjectURL(file);
    return {
      type: 'video',
      name: file.name,
      src,
    };
  }

  // 1. Single Image (auto-converts .heic/.heif to JPEG and downscales >2048px mobile photos)
  if (isSupportedImageFile(file)) {
    const processed = await processImportedImage(file, { onStatus });
    return {
      type: 'image',
      name: file.name,
      src: processed.dataUrl,
      naturalWidth: processed.width,
      naturalHeight: processed.height,
    };
  }

  // 2. PDF
  if (file.type === 'application/pdf' || ext === 'pdf') {
    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    const loadingTask = pdfjsLib.getDocument({ data: data.slice() });
    const pdf = await loadingTask.promise;
    const numPages = pdf.numPages;
    await loadingTask.destroy();
    return {
      type: 'pdf',
      name: file.name,
      data,
      numPages,
    };
  }

  // 3. Word (.docx)
  if (ext === 'docx') {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.convertToHtml({ arrayBuffer });
    const sanitizedHtml = DOMPurify.sanitize(result.value, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'style'],
    });
    return {
      type: 'docx',
      name: file.name,
      sanitizedHtml:
        sanitizedHtml || '<p>This Word document appears to have no readable text content.</p>',
    };
  }

  // 4. Excel / CSV (.xlsx, .csv)
  if (ext === 'xlsx' || ext === 'csv') {
    return parseXlsxFile(file);
  }

  // 5. PowerPoint (.pptx)
  if (ext === 'pptx') {
    return parsePptxFile(file);
  }

  throw new Error(
    `Unsupported file format (.${ext || 'unknown'}). Please import Video (.mp4/.webm/.mov), PDF, Image, Word (.docx), Excel (.xlsx/.csv), or PowerPoint (.pptx).`
  );
}
