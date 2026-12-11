export type OutputLanguage = 'Hinglish' | 'English' | 'Hindi';

export type AiStudyTask =
  | 'mindmap'
  | 'summary'
  | 'mcqs'
  | 'oneliners'
  | 'custom';

export interface MindMapNode {
  id: string;
  label: string;
  detail?: string;
  children?: MindMapNode[];
}

export interface MindMapResult {
  task: 'mindmap';
  title: string;
  subtitle?: string;
  language: OutputLanguage;
  sourceName: string;
  root: MindMapNode;
}

export interface SummaryResult {
  task: 'summary';
  title: string;
  overview: string;
  language: OutputLanguage;
  sourceName: string;
  sections: Array<{
    heading: string;
    bullets: string[];
  }>;
  keyDefinitions: Array<{
    term: string;
    meaning: string;
  }>;
  formulasAndFacts: string[];
}

export interface McqQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface McqResult {
  task: 'mcqs';
  title: string;
  language: OutputLanguage;
  sourceName: string;
  questions: McqQuestion[];
}

export interface OneLinersResult {
  task: 'oneliners';
  title: string;
  language: OutputLanguage;
  sourceName: string;
  points: Array<{
    category?: string;
    fact: string;
  }>;
}

export interface CustomOutputSection {
  heading: string;
  body?: string;
  bullets?: string[];
  table?: {
    headers: string[];
    rows: string[][];
  };
}

export interface CustomResult {
  task: 'custom';
  title: string;
  instruction: string;
  language: OutputLanguage;
  sourceName: string;
  sections: CustomOutputSection[];
}

export type AiStudyResult =
  | MindMapResult
  | SummaryResult
  | McqResult
  | OneLinersResult
  | CustomResult;

export interface PreparedStudySource {
  kind: 'file' | 'youtube' | 'text';
  name: string;
  file?: File;
  youtubeUrl?: string;
  youtubeVideoId?: string;
  textContent?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  sizeLabel?: string;
}

export interface AnalyzeStudyPayload {
  sourceType: 'file' | 'youtube' | 'text';
  sourceName: string;
  textContent?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  youtubeUrl?: string;
  task: AiStudyTask;
  language: OutputLanguage;
  customInstruction?: string;
}
