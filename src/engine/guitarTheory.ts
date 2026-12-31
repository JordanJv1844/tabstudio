import type {
  EquivalentPositionsResult,
  GuitarStringNumber,
  NotePosition,
} from '../types/tab';

export const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

const FLAT_TO_SHARP: Record<string, string> = {
  DB: 'C#',
  EB: 'D#',
  GB: 'F#',
  AB: 'G#',
  BB: 'A#',
};

export interface TuningPreset {
  id: string;
  name: string;
  /** De 6ta a 1ra cuerda */
  notes: string[];
}

export const STANDARD_TUNING: string[] = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'];

export const TUNING_PRESETS: TuningPreset[] = [
  { id: 'standard', name: 'Estándar (E-A-D-G-B-E)', notes: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
  { id: 'drop-d', name: 'Drop D (D-A-D-G-B-E)', notes: ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'] },
  { id: 'eb', name: 'Medio tono abajo (Eb)', notes: ['D#2', 'G#2', 'C#3', 'F#3', 'A#3', 'D#4'] },
  { id: 'dadgad', name: 'DADGAD', notes: ['D2', 'A2', 'D3', 'G3', 'A3', 'D4'] },
  { id: 'open-g', name: 'Open G (D-G-D-G-B-D)', notes: ['D2', 'G2', 'D3', 'G3', 'B3', 'D4'] },
];

/**
 * Convierte una nota científica (ej. "E2", "F#3", "Bb3") a número MIDI.
 * C4 = 60, A4 = 69.
 */
export function noteLabelToMidi(label: string): number {
  const cleaned = label.trim().toUpperCase();
  const match = cleaned.match(/^([A-G])([#B]?)(-?\d)$/);
  if (!match) {
    throw new Error(`Nota inválida: "${label}"`);
  }
  const [, letter, accidental, octaveStr] = match;
  let pitchClassName = `${letter}${accidental}`;
  if (accidental === 'B' && FLAT_TO_SHARP[pitchClassName]) {
    pitchClassName = FLAT_TO_SHARP[pitchClassName];
  }
  const pitchClass = NOTE_NAMES.indexOf(pitchClassName as (typeof NOTE_NAMES)[number]);
  if (pitchClass === -1) {
    throw new Error(`Clase de altura inválida: "${label}"`);
  }
  const octave = Number.parseInt(octaveStr, 10);
  return (octave + 1) * 12 + pitchClass;
}

/**
 * Convierte un número MIDI a nombre de nota, octava y etiqueta completa.
 */
export function midiToNoteInfo(midi: number): {
  noteName: string;
  octave: number;
  label: string;
} {
  const rounded = Math.round(midi);
  const pitchClass = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  const noteName = NOTE_NAMES[pitchClass];
  return {
    noteName,
    octave,
    label: `${noteName}${octave}`,
  };
}

/**
 * Convierte MIDI a frecuencia en Hz (A4 = 440 Hz).
 */
export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Obtiene el MIDI de la cuerda al aire.
 * tuning está ordenado de 6ta cuerda (índice 0) a 1ra cuerda (índice 5).
 */
export function getOpenStringMidi(
  stringNumber: GuitarStringNumber,
  tuning: string[] = STANDARD_TUNING,
): number {
  const safeTuning = tuning.length === 6 ? tuning : STANDARD_TUNING;
  const idx = 6 - stringNumber; // string 6 -> 0, string 1 -> 5
  return noteLabelToMidi(safeTuning[idx]);
}

/**
 * Etiqueta corta de una cuerda para mostrar en la cabecera de la tablatura (ej. "e", "B", "G", "D", "A", "E").
 */
export function getStringShortLabel(
  stringNumber: GuitarStringNumber,
  tuning: string[] = STANDARD_TUNING,
): string {
  const safeTuning = tuning.length === 6 ? tuning : STANDARD_TUNING;
  const raw = safeTuning[6 - stringNumber] ?? STANDARD_TUNING[6 - stringNumber];
  const noteOnly = raw.replace(/-?\d+$/, '');
  return stringNumber === 1 ? noteOnly.toLowerCase() : noteOnly.toUpperCase();
}

/**
 * Calcula toda la información musical de una posición (cuerda + traste).
 */
export function positionToNote(
  stringNumber: GuitarStringNumber,
  fret: number,
  tuning: string[] = STANDARD_TUNING,
): NotePosition {
  const safeFret = Math.max(0, Math.min(24, Math.round(fret)));
  const midi = getOpenStringMidi(stringNumber, tuning) + safeFret;
  const { noteName, octave, label } = midiToNoteInfo(midi);
  return {
    string: stringNumber,
    fret: safeFret,
    midi,
    frequency: midiToFrequency(midi),
    noteName,
    octave,
    label,
  };
}

/**
 * Encuentra posiciones equivalentes en la MISMA octava (mismo MIDI, distinta cuerda)
 * y otras octavas de la MISMA clase de nota (mismo pitch class, distinto MIDI).
 */
export function findEquivalentPositions(
  stringNumber: GuitarStringNumber,
  fret: number,
  tuning: string[] = STANDARD_TUNING,
  maxFret = 15,
): EquivalentPositionsResult {
  const current = positionToNote(stringNumber, fret, tuning);
  const targetPitchClass = ((current.midi % 12) + 12) % 12;
  const sameOctave: NotePosition[] = [];
  const otherOctaves: NotePosition[] = [];

  const strings: GuitarStringNumber[] = [1, 2, 3, 4, 5, 6];
  for (const s of strings) {
    const openMidi = getOpenStringMidi(s, tuning);
    for (let f = 0; f <= maxFret; f++) {
      const midi = openMidi + f;
      if (s === current.string && f === current.fret) {
        continue;
      }
      if (midi === current.midi) {
        sameOctave.push(positionToNote(s, f, tuning));
      } else if (((midi % 12) + 12) % 12 === targetPitchClass) {
        otherOctaves.push(positionToNote(s, f, tuning));
      }
    }
  }

  sameOctave.sort((a, b) => a.fret - b.fret || a.string - b.string);
  otherOctaves.sort(
    (a, b) =>
      Math.abs(a.midi - current.midi) - Math.abs(b.midi - current.midi) ||
      a.fret - b.fret ||
      a.string - b.string,
  );

  return { current, sameOctave, otherOctaves };
}

/**
 * Formatea una duración en beats a nombre musical en español.
 */
export function formatDurationLabel(duration: number): string {
  if (duration <= 0.25) return 'Semicorchea (1/16)';
  if (duration <= 0.5) return 'Corchea (1/8)';
  if (duration <= 0.75) return 'Corchea c/puntillo';
  if (duration <= 1) return 'Negra (1/4)';
  if (duration <= 1.5) return 'Negra c/puntillo';
  if (duration <= 2) return 'Blanca (1/2)';
  return 'Blanca c/puntillo (3/4)';
}
