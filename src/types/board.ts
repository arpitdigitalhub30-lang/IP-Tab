import type { AiStudyResult } from './aiStudy';

export type ToolType =
  | 'pen'
  | 'pencil'
  | 'highlighter'
  | 'laser'
  | 'eraser'
  | 'lasso'
  | 'text'
  | 'select'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'circle'
  | 'triangle';

export type EraserMode = 'stroke' | 'area';

export type BoardBackground =
  | 'white'
  | 'blackboard'
  | 'chalkboard'
  | 'grid'
  | 'ruled';

export interface InkPoint {
  x: number;
  y: number;
  pressure?: number;
}

export interface StrokeItem {
  id: string;
  kind: 'stroke';
  tool: 'pen' | 'pencil' | 'highlighter' | 'area-eraser';
  color: string;
  size: number;
  points: InkPoint[];
}

export interface ShapeItem {
  id: string;
  kind: 'shape';
  shape: 'line' | 'arrow' | 'rect' | 'circle' | 'triangle';
  color: string;
  size: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TextItem {
  id: string;
  kind: 'text';
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

export interface ImageItem {
  id: string;
  kind: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  label?: string;
}

export interface CutoutItem {
  id: string;
  kind: 'cutout';
  x: number;
  y: number;
  width: number;
  height: number;
  polygon: Array<{ x: number; y: number }>;
  src: string;
}

export interface PolygonMaskItem {
  id: string;
  kind: 'polygon-mask';
  points: Array<{ x: number; y: number }>;
}

export interface LassoClipboardData {
  width: number;
  height: number;
  /** Polygon vertices relative to (0, 0) top-left of the cutout bounds */
  relativePolygon: Array<{ x: number; y: number }>;
  src: string;
  sourceX?: number;
  sourceY?: number;
}

export type CanvasElement =
  | StrokeItem
  | ShapeItem
  | TextItem
  | ImageItem
  | CutoutItem
  | PolygonMaskItem;

export interface BoardPage {
  id: string;
  name: string;
  background: BoardBackground;
  elements: CanvasElement[];
  undoStack: CanvasElement[][];
  redoStack: CanvasElement[][];
}

export interface RulerState {
  visible: boolean;
  x: number;
  y: number;
  angle: number; // degrees
  length: number;
}

export interface LaserTrailPoint {
  x: number;
  y: number;
  timestamp: number;
}

export interface LaserStroke {
  id: string;
  color: string;
  points: LaserTrailPoint[];
}

export interface ToolSettings {
  tool: ToolType;
  penColor: string;
  penSize: number;
  pencilColor: string;
  pencilSize: number;
  highlighterColor: string;
  highlighterSize: number;
  laserColor: string;
  eraserMode: EraserMode;
  eraserSize: number;
  shapeColor: string;
  shapeSize: number;
  textColor: string;
  textSize: number;
  palmRejection: boolean; // Pen-only mode for S-Pen
  showGridOverlay: boolean;
}

export type VideoAspectRatio = '16:9' | '9:16';

export type SetupModalMode = 'record' | 'live';

export type VoiceFilterId =
  | 'original'
  | 'clear-vocals'
  | 'studio-mic'
  | 'sound-sharpener'
  | 'deep-clear'
  | 'bass-mic'
  | 'live-stage'
  | 'echo';

export interface VoiceFilterPreset {
  id: VoiceFilterId;
  label: string;
  subtitle: string;
}

export const VOICE_FILTERS: VoiceFilterPreset[] = [
  { id: 'original', label: 'Original', subtitle: 'Clean natural voice' },
  { id: 'clear-vocals', label: 'Clear Vocals', subtitle: 'Crisp teaching presence' },
  { id: 'studio-mic', label: 'Studio Mic', subtitle: 'Warm broadcast punch' },
  { id: 'sound-sharpener', label: 'Sound Sharpener', subtitle: 'Distant mic clarity' },
  { id: 'deep-clear', label: 'Deep & Clear', subtitle: 'Rich bass + crisp air' },
  { id: 'bass-mic', label: 'Bass Mic', subtitle: 'Deeper, fuller tone' },
  { id: 'live-stage', label: 'Live Stage', subtitle: 'Classroom ambience' },
  { id: 'echo', label: 'Echo', subtitle: 'Light hall echo' },
];

export interface RecordingConfig {
  recordBoard: boolean;
  recordAudio: boolean;
  includeWebcam: boolean;
  captureSource: 'screen' | 'canvas';
  aspectRatio: VideoAspectRatio;
  micDeviceId: string;
  micGroup: 'builtin' | 'external';
  micLabel: string;
  noiseReduction: boolean;
  echoCancellation: boolean;
  voiceClarityBoost: boolean;
  voiceFilter: VoiceFilterId;
}

export type ImportedResource =
  | {
      type: 'image';
      name: string;
      src: string;
      naturalWidth: number;
      naturalHeight: number;
    }
  | {
      type: 'pdf';
      name: string;
      data: Uint8Array;
      numPages: number;
    }
  | {
      type: 'docx';
      name: string;
      sanitizedHtml: string;
    }
  | {
      type: 'xlsx';
      name: string;
      sheets: Array<{ name: string; rows: string[][] }>;
    }
  | {
      type: 'pptx';
      name: string;
      slides: Array<{
        index: number;
        title: string;
        bullets: string[];
        images: string[];
      }>;
    }
  | {
      type: 'image-deck';
      name: string;
      slides: Array<{ name: string; src: string }>;
    }
  | {
      type: 'video';
      name: string;
      src: string;
    }
  | {
      type: 'youtube';
      name: string;
      videoId: string;
      embedUrl: string;
      originalUrl: string;
    }
  | {
      type: 'ai-study';
      name: string;
      result: AiStudyResult;
    };

export const PEN_COLORS = [
  { name: 'Ink Black', hex: '#0F172A' },
  { name: 'Chalk White', hex: '#F8FAFC' },
  { name: 'Royal Blue', hex: '#2563EB' },
  { name: 'Crimson Red', hex: '#DC2626' },
  { name: 'Emerald', hex: '#059669' },
  { name: 'Amber Gold', hex: '#D97706' },
  { name: 'Violet', hex: '#7C3AED' },
  { name: 'Sky Cyan', hex: '#0284C7' },
] as const;

export const HIGHLIGHTER_COLORS = [
  { name: 'Sunny Yellow', hex: '#FDE047' },
  { name: 'Mint Green', hex: '#6EE7B7' },
  { name: 'Sky Blue', hex: '#7DD3FC' },
  { name: 'Rose Pink', hex: '#F9A8D4' },
  { name: 'Soft Orange', hex: '#FDBA74' },
] as const;

export const PEN_SIZES = [
  { label: 'Fine', value: 2.5 },
  { label: 'Medium', value: 4.5 },
  { label: 'Bold', value: 7.5 },
  { label: 'Marker', value: 12 },
] as const;

export const HIGHLIGHTER_SIZES = [
  { label: 'Slim', value: 16 },
  { label: 'Wide', value: 26 },
  { label: 'Broad', value: 38 },
] as const;

export const BACKGROUNDS: Array<{
  id: BoardBackground;
  label: string;
  swatch: string;
  isDark: boolean;
}> = [
  { id: 'white', label: 'Whiteboard', swatch: '#FFFFFF', isDark: false },
  { id: 'blackboard', label: 'Blackboard', swatch: '#121518', isDark: true },
  { id: 'chalkboard', label: 'Greenboard', swatch: '#14452F', isDark: true },
  { id: 'ruled', label: 'Ruled Page', swatch: '#FFFFFF', isDark: false },
  { id: 'grid', label: 'Maths Grid', swatch: '#FFFFFF', isDark: false },
];

export function createBlankPage(index: number, background: BoardBackground = 'white'): BoardPage {
  return {
    id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: `Page ${index}`,
    background,
    elements: [],
    undoStack: [],
    redoStack: [],
  };
}
