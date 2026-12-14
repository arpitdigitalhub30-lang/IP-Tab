import type {
  AiStudyResult,
  AiStudyTask,
  MindMapNode,
  OutputLanguage,
} from '../types/aiStudy';

export function buildLanguageGuidance(language: OutputLanguage): string {
  if (language === 'Hindi') {
    return 'Write all explanations, headings, labels, questions, and answers in clear, natural Devanagari Hindi (हिन्दी). Keep standard mathematical symbols, scientific formulas, and essential technical terms accurate.';
  }
  if (language === 'English') {
    return 'Write all explanations, headings, labels, questions, and answers in crisp, clear, exam-ready academic English.';
  }
  return 'Write all explanations, headings, labels, questions, and answers in natural Indian classroom Hinglish (Roman script mixing everyday Hindi with standard English academic/technical terms so Indian students grasp concepts immediately).';
}

export function buildStudyPrompt(
  task: AiStudyTask,
  language: OutputLanguage,
  sourceName: string,
  customInstruction?: string
): string {
  const langRule = buildLanguageGuidance(language);

  if (task === 'mindmap') {
    return [
      `You are an expert Indian educator creating a visual classroom Mind Map from "${sourceName}".`,
      langRule,
      'Create a well-structured hierarchical mind map covering the central topic, 4 to 6 primary branches (subtopics), and 2 to 4 concise child nodes under each branch (with optional 3rd-level key points where helpful).',
      'Keep every node label crisp (2 to 7 words) and optionally include a short 1-sentence detail for deeper classroom explanation.',
      'Return ONLY valid JSON matching this exact shape:',
      `{
  "title": "Main Topic Title",
  "subtitle": "Short 1-line scope summary",
  "root": {
    "id": "root",
    "label": "Central Topic",
    "detail": "Short core idea",
    "children": [
      {
        "id": "b1",
        "label": "Branch 1",
        "detail": "Brief explanation",
        "children": [
          { "id": "b1-1", "label": "Key point", "detail": "Concise detail" }
        ]
      }
    ]
  }
}`,
    ].join('\n\n');
  }

  if (task === 'summary') {
    return [
      `You are an expert Indian educator preparing Smart Summary & Revision Notes from "${sourceName}".`,
      langRule,
      'Organize the material into clear revision sections with crisp bullet points, a list of key definitions/terms, and a list of important formulas, dates, rules, or exam highlights.',
      'Return ONLY valid JSON matching this exact shape:',
      `{
  "title": "Topic Revision Notes",
  "overview": "2-3 sentence high-level overview of the topic",
  "sections": [
    { "heading": "Section Title", "bullets": ["Point 1", "Point 2"] }
  ],
  "keyDefinitions": [
    { "term": "Key Term", "meaning": "Clear concise definition" }
  ],
  "formulasAndFacts": [
    "Important formula, date, law, or exam tip"
  ]
}`,
    ].join('\n\n');
  }

  if (task === 'mcqs') {
    return [
      `You are an expert exam-prep teacher creating Practice MCQs & Quiz questions from "${sourceName}".`,
      langRule,
      'Generate 8 to 10 high-quality exam-style multiple choice questions (mix of conceptual, application, and direct recall). Each question MUST have exactly 4 distinct options, a valid 0-based correctIndex (0, 1, 2, or 3), and a short clear explanation.',
      'Return ONLY valid JSON matching this exact shape:',
      `{
  "title": "Practice Quiz Title",
  "questions": [
    {
      "question": "Question text?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "Short clear explanation of why this option is correct"
    }
  ]
}`,
    ].join('\n\n');
  }

  if (task === 'oneliners') {
    return [
      `You are an expert educator creating Key One-Liners & Facts for rapid classroom recap from "${sourceName}".`,
      langRule,
      'Generate 12 to 18 punchy, exam-focused one-liner revision facts. Group or label each with a short optional category (e.g., Concept, Formula, Date, Exception, Shortcut).',
      'Return ONLY valid JSON matching this exact shape:',
      `{
  "title": "Quick Revision One-Liners",
  "points": [
    { "category": "Concept", "fact": "One crisp, memorable revision fact." }
  ]
}`,
    ].join('\n\n');
  }

  return [
    `You are an expert teacher fulfilling a custom classroom request based on "${sourceName}".`,
    langRule,
    `Teacher's Custom Instruction: "${(customInstruction || '').trim()}"`,
    'Follow the teacher instruction faithfully and structure the output cleanly into sections. Use paragraphs ("body"), bullet lists ("bullets"), and/or structured comparison tables ("table" with "headers" and "rows") wherever appropriate.',
    'Return ONLY valid JSON matching this exact shape:',
    `{
  "title": "Clear Title Matching the Request",
  "sections": [
    {
      "heading": "Section Heading",
      "body": "Optional concise explanation paragraph",
      "bullets": ["Optional bullet 1", "Optional bullet 2"],
      "table": {
        "headers": ["Column 1", "Column 2"],
        "rows": [["Row 1 Col 1", "Row 1 Col 2"]]
      }
    }
  ]
}`,
  ].join('\n\n');
}

export function extractJsonFromText(rawText: string): unknown {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('AI returned an empty response. Please try again.');
  }

  // Strip accidental markdown code fences (```json ... ``` or ``` ... ```)
  let candidate = cleaned;
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidate = fenceMatch[1].trim();
  } else {
    candidate = cleaned
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }

  const tryParse = (str: string): unknown => {
    try {
      return JSON.parse(str);
    } catch {
      // Recover from trailing commas occasionally emitted in search-grounded JSON
      const withoutTrailingCommas = str.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(withoutTrailingCommas);
    }
  };

  try {
    return tryParse(candidate);
  } catch {
    // Attempt to locate outermost JSON object
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const sliced = candidate.slice(firstBrace, lastBrace + 1);
      try {
        return tryParse(sliced);
      } catch {
        // fall through to clear error below
      }
    }
    throw new Error('Could not parse structured study output from Gemini. Please try generating again.');
  }
}

function sanitizeMindMapNode(raw: unknown, fallbackId: string, depth = 0): MindMapNode {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const label =
    typeof obj.label === 'string' && obj.label.trim()
      ? obj.label.trim()
      : typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : 'Topic';
  const detail =
    typeof obj.detail === 'string' && obj.detail.trim() ? obj.detail.trim() : undefined;
  const rawChildren = Array.isArray(obj.children) ? obj.children : [];
  const children =
    depth < 4 && rawChildren.length > 0
      ? rawChildren.map((child, idx) =>
          sanitizeMindMapNode(child, `${fallbackId}-${idx + 1}`, depth + 1)
        )
      : undefined;

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : fallbackId,
    label,
    detail,
    children,
  };
}

export function normalizeAiStudyResult(
  rawParsed: unknown,
  task: AiStudyTask,
  language: OutputLanguage,
  sourceName: string,
  customInstruction?: string
): AiStudyResult {
  const data = (rawParsed && typeof rawParsed === 'object' ? rawParsed : {}) as Record<
    string,
    unknown
  >;
  const title =
    typeof data.title === 'string' && data.title.trim()
      ? data.title.trim()
      : `${sourceName}`;

  if (task === 'mindmap') {
    const rootRaw = data.root && typeof data.root === 'object' ? data.root : data;
    const root = sanitizeMindMapNode(rootRaw, 'root', 0);
    return {
      task: 'mindmap',
      title,
      subtitle:
        typeof data.subtitle === 'string' && data.subtitle.trim()
          ? data.subtitle.trim()
          : undefined,
      language,
      sourceName,
      root,
    };
  }

  if (task === 'summary') {
    const sections = Array.isArray(data.sections)
      ? data.sections
          .map((s) => {
            const sec = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
            const heading =
              typeof sec.heading === 'string' && sec.heading.trim()
                ? sec.heading.trim()
                : 'Key Points';
            const bullets = Array.isArray(sec.bullets)
              ? sec.bullets.map((b) => String(b).trim()).filter(Boolean)
              : [];
            return { heading, bullets };
          })
          .filter((s) => s.bullets.length > 0)
      : [];

    const keyDefinitions = Array.isArray(data.keyDefinitions)
      ? data.keyDefinitions
          .map((d) => {
            const def = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
            return {
              term: String(def.term ?? '').trim(),
              meaning: String(def.meaning ?? '').trim(),
            };
          })
          .filter((d) => d.term && d.meaning)
      : [];

    const formulasAndFacts = Array.isArray(data.formulasAndFacts)
      ? data.formulasAndFacts.map((f) => String(f).trim()).filter(Boolean)
      : [];

    return {
      task: 'summary',
      title,
      overview:
        typeof data.overview === 'string' && data.overview.trim()
          ? data.overview.trim()
          : '',
      language,
      sourceName,
      sections,
      keyDefinitions,
      formulasAndFacts,
    };
  }

  if (task === 'mcqs') {
    const questions = Array.isArray(data.questions)
      ? data.questions
          .map((q) => {
            const item = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>;
            const question = String(item.question ?? '').trim();
            const options = Array.isArray(item.options)
              ? item.options.map((o) => String(o).trim()).filter(Boolean)
              : [];
            const rawIdx = Number(item.correctIndex);
            const correctIndex =
              Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < options.length ? rawIdx : 0;
            const explanation = String(item.explanation ?? '').trim();
            return { question, options, correctIndex, explanation };
          })
          .filter((q) => q.question && q.options.length >= 2)
      : [];

    return {
      task: 'mcqs',
      title,
      language,
      sourceName,
      questions,
    };
  }

  if (task === 'oneliners') {
    const points = Array.isArray(data.points)
      ? data.points
          .map((p) => {
            if (typeof p === 'string') {
              return { fact: p.trim() };
            }
            const obj = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
            const fact = String(obj.fact ?? obj.text ?? '').trim();
            const category =
              typeof obj.category === 'string' && obj.category.trim()
                ? obj.category.trim()
                : undefined;
            return { category, fact };
          })
          .filter((p) => p.fact)
      : [];

    return {
      task: 'oneliners',
      title,
      language,
      sourceName,
      points,
    };
  }

  const sections = Array.isArray(data.sections)
    ? data.sections
        .map((s) => {
          const sec = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
          const heading =
            typeof sec.heading === 'string' && sec.heading.trim()
              ? sec.heading.trim()
              : 'Response';
          const body =
            typeof sec.body === 'string' && sec.body.trim() ? sec.body.trim() : undefined;
          const bullets = Array.isArray(sec.bullets)
            ? sec.bullets.map((b) => String(b).trim()).filter(Boolean)
            : undefined;
          let table: { headers: string[]; rows: string[][] } | undefined;
          if (sec.table && typeof sec.table === 'object') {
            const tbl = sec.table as Record<string, unknown>;
            const headers = Array.isArray(tbl.headers)
              ? tbl.headers.map((h) => String(h).trim())
              : [];
            const rows = Array.isArray(tbl.rows)
              ? tbl.rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c).trim()) : []))
              : [];
            if (headers.length > 0 && rows.length > 0) {
              table = { headers, rows };
            }
          }
          return {
            heading,
            body,
            bullets: bullets && bullets.length > 0 ? bullets : undefined,
            table,
          };
        })
        .filter((s) => s.body || (s.bullets && s.bullets.length > 0) || s.table)
    : [];

  return {
    task: 'custom',
    title,
    instruction: (customInstruction || '').trim(),
    language,
    sourceName,
    sections,
  };
}
