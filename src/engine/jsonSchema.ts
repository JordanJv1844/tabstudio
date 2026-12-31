import type {
  GuitarStringNumber,
  TabDocument,
  TabMeasure,
  TabNote,
  TabStudioExportPayload,
} from '../types/tab';
import { positionToNote, STANDARD_TUNING } from './guitarTheory';

export const CURRENT_SCHEMA_VERSION = 1 as const;

export function createExportPayload(
  tabs: TabDocument[],
  kind: 'single' | 'library',
): TabStudioExportPayload {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    kind,
    tabs,
  };
}

export function serializeTabsToJson(
  tabs: TabDocument[],
  kind: 'single' | 'library',
): string {
  return JSON.stringify(createExportPayload(tabs, kind), null, 2);
}

export interface ValidationResult {
  ok: boolean;
  tabs: TabDocument[];
  errors: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeStringNumber(value: unknown): GuitarStringNumber | null {
  const n = Number(value);
  if (Number.isInteger(n) && n >= 1 && n <= 6) {
    return n as GuitarStringNumber;
  }
  return null;
}

function normalizeNote(raw: unknown, tuning: string[], fallbackId: string): TabNote | null {
  if (!isRecord(raw)) return null;
  const str = normalizeStringNumber(raw.string);
  if (!str) return null;

  const isNullFret = raw.fret === null || raw.fret === undefined || raw.fret === '?';
  const fretNum = isNullFret ? null : Number(raw.fret);
  if (fretNum !== null && (!Number.isFinite(fretNum) || fretNum < 0 || fretNum > 24)) {
    return null;
  }

  const beat = Number.isFinite(Number(raw.beat)) ? Math.max(0, Number(raw.beat)) : 0;
  const duration = Number.isFinite(Number(raw.duration))
    ? Math.max(0.125, Number(raw.duration))
    : 0.5;

  let noteName = typeof raw.noteName === 'string' ? raw.noteName : '?';
  let octave: number | null =
    typeof raw.octave === 'number' && Number.isFinite(raw.octave) ? raw.octave : null;

  if (fretNum !== null) {
    const info = positionToNote(str, fretNum, tuning);
    noteName = info.noteName;
    octave = info.octave;
  } else {
    noteName = '?';
    octave = null;
  }

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : fallbackId,
    string: str,
    fret: fretNum !== null ? Math.round(fretNum) : null,
    beat,
    duration,
    chord: typeof raw.chord === 'string' && raw.chord.trim() ? raw.chord.trim() : undefined,
    noteName,
    octave,
    uncertain: Boolean(raw.uncertain) || fretNum === null,
  };
}

function normalizeMeasure(raw: unknown, index: number, tuning: string[]): TabMeasure | null {
  if (!isRecord(raw)) return null;
  const rawNotes = Array.isArray(raw.notes) ? raw.notes : [];
  const notes: TabNote[] = [];
  rawNotes.forEach((n, idx) => {
    const parsed = normalizeNote(n, tuning, `n-${index}-${idx}-${Date.now()}`);
    if (parsed) notes.push(parsed);
  });

  const ts = isRecord(raw.timeSignature)
    ? {
        beats: Math.max(1, Math.min(12, Number(raw.timeSignature.beats) || 3)),
        beatValue: Math.max(2, Math.min(16, Number(raw.timeSignature.beatValue) || 4)),
      }
    : undefined;

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `m-${index}-${Date.now()}`,
    index,
    chord: typeof raw.chord === 'string' && raw.chord.trim() ? raw.chord.trim() : undefined,
    timeSignature: ts,
    notes,
  };
}

function normalizeTabDocument(raw: unknown, idx: number): { doc?: TabDocument; error?: string } {
  if (!isRecord(raw)) {
    return { error: `Entrada #${idx + 1}: objeto inválido.` };
  }
  const version = raw.schemaVersion;
  if (version !== undefined && version !== 1) {
    return { error: `Entrada #${idx + 1}: schemaVersion "${String(version)}" no soportada.` };
  }
  if (!isRecord(raw.metadata)) {
    return { error: `Entrada #${idx + 1}: falta el bloque "metadata".` };
  }
  if (!Array.isArray(raw.measures) || raw.measures.length === 0) {
    return { error: `Entrada #${idx + 1}: debe incluir al menos un compás en "measures".` };
  }

  const rawTuning = Array.isArray(raw.metadata.tuning)
    ? raw.metadata.tuning.filter((t): t is string => typeof t === 'string')
    : STANDARD_TUNING;
  const tuning = rawTuning.length === 6 ? rawTuning : [...STANDARD_TUNING];

  const tsRaw = isRecord(raw.metadata.timeSignature) ? raw.metadata.timeSignature : {};
  const beats = Math.max(1, Math.min(12, Number(tsRaw.beats) || 3));
  const beatValue = Math.max(2, Math.min(16, Number(tsRaw.beatValue) || 4));
  const bpm = Math.max(30, Math.min(260, Number(raw.metadata.bpm) || 100));
  const now = new Date().toISOString();

  const measures: TabMeasure[] = [];
  raw.measures.forEach((m, mIdx) => {
    const parsed = normalizeMeasure(m, mIdx, tuning);
    if (parsed) measures.push(parsed);
  });

  if (measures.length === 0) {
    return { error: `Entrada #${idx + 1}: ningún compás válido encontrado.` };
  }

  return {
    doc: {
      id:
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id
          : `tab-${Date.now()}-${idx}`,
      schemaVersion: 1,
      metadata: {
        title:
          typeof raw.metadata.title === 'string' && raw.metadata.title.trim()
            ? raw.metadata.title.trim()
            : `Tablatura importada ${idx + 1}`,
        artist:
          typeof raw.metadata.artist === 'string' && raw.metadata.artist.trim()
            ? raw.metadata.artist.trim()
            : undefined,
        tuning,
        timeSignature: { beats, beatValue },
        bpm,
        createdAt: typeof raw.metadata.createdAt === 'string' ? raw.metadata.createdAt : now,
        updatedAt: typeof raw.metadata.updatedAt === 'string' ? raw.metadata.updatedAt : now,
      },
      measures,
    },
  };
}

/**
 * Valida y parsea un JSON exportado por TabStudio (ya sea payload con `tabs[]` o un `TabDocument` directo).
 */
export function parseAndValidateTabsJson(jsonText: string): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, tabs: [], errors: ['El archivo no contiene JSON válido.'] };
  }

  if (!isRecord(parsed)) {
    return { ok: false, tabs: [], errors: ['El JSON raíz debe ser un objeto.'] };
  }

  const errors: string[] = [];
  const tabs: TabDocument[] = [];

  if (Array.isArray(parsed.tabs)) {
    if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== 1) {
      return {
        ok: false,
        tabs: [],
        errors: [`schemaVersion ${String(parsed.schemaVersion)} no soportada (se esperaba 1).`],
      };
    }
    parsed.tabs.forEach((item, i) => {
      const res = normalizeTabDocument(item, i);
      if (res.doc) tabs.push(res.doc);
      if (res.error) errors.push(res.error);
    });
  } else if (parsed.metadata && parsed.measures) {
    const res = normalizeTabDocument(parsed, 0);
    if (res.doc) tabs.push(res.doc);
    if (res.error) errors.push(res.error);
  } else {
    return {
      ok: false,
      tabs: [],
      errors: ['Estructura desconocida: se esperaba "tabs[]" o "metadata" + "measures".'],
    };
  }

  return {
    ok: tabs.length > 0 && errors.length === 0,
    tabs,
    errors,
  };
}
