export type GuitarStringNumber = 1 | 2 | 3 | 4 | 5 | 6;

export interface TimeSignature {
  beats: number;
  beatValue: number;
}

export interface TabNote {
  id: string;
  /** 1 = 1ra cuerda (mi agudo / línea superior), 6 = 6ta cuerda (MI grave / línea inferior) */
  string: GuitarStringNumber;
  /** Número de traste (0-24) o null si es incierto ("?") */
  fret: number | null;
  /** Posición dentro del compás en tiempos (base 0, ej. 0, 0.5, 1, 1.5, 2, 2.5) */
  beat: number;
  /** Duración en tiempos (ej. 0.5 = corchea, 1 = negra, 2 = blanca) */
  duration: number;
  /** Cifrado opcional asociado al evento */
  chord?: string;
  /** Nombre de nota calculado (ej. "E", "F#", "?") */
  noteName: string;
  /** Octava calculada (ej. 2..6) o null si incierto */
  octave: number | null;
  /** Marca si proviene del escáner con baja confianza ("?") */
  uncertain?: boolean;
}

export interface TabMeasure {
  id: string;
  index: number;
  chord?: string;
  timeSignature?: TimeSignature;
  notes: TabNote[];
}

export interface TabMetadata {
  title: string;
  artist?: string;
  /** Afinación de 6ta a 1ra cuerda con octava, ej. ["E2","A2","D3","G3","B3","E4"] */
  tuning: string[];
  timeSignature: TimeSignature;
  bpm: number;
  createdAt: string;
  updatedAt: string;
}

export interface TabDocument {
  id: string;
  schemaVersion: 1;
  metadata: TabMetadata;
  measures: TabMeasure[];
}

export interface TabStudioExportPayload {
  schemaVersion: 1;
  exportedAt: string;
  kind: 'single' | 'library';
  tabs: TabDocument[];
}

export interface NotePosition {
  string: GuitarStringNumber;
  fret: number;
  midi: number;
  frequency: number;
  noteName: string;
  octave: number;
  label: string;
}

export interface EquivalentPositionsResult {
  current: NotePosition;
  sameOctave: NotePosition[];
  otherOctaves: NotePosition[];
}

export type ThemeMode = 'dark' | 'light';
export type AppView = 'editor' | 'scanner' | 'library';
export type LayoutMode = 'auto' | 'stand';
