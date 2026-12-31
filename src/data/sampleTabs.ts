import type { GuitarStringNumber, TabDocument, TabNote } from '../types/tab';
import { positionToNote, STANDARD_TUNING } from '../engine/guitarTheory';

function makeNote(
  id: string,
  string: GuitarStringNumber,
  fret: number,
  beat: number,
  duration = 0.5,
  chord?: string,
): TabNote {
  const info = positionToNote(string, fret, STANDARD_TUNING);
  return {
    id,
    string,
    fret,
    beat,
    duration,
    chord,
    noteName: info.noteName,
    octave: info.octave,
  };
}

export function createInitialSampleTabs(): TabDocument[] {
  const now = new Date().toISOString();

  const waltzEm: TabDocument = {
    id: 'sample-vals-em-3-4',
    schemaVersion: 1,
    metadata: {
      title: 'Estudio en Vals (Em) — 3/4',
      artist: 'Arreglo TabStudio',
      tuning: [...STANDARD_TUNING],
      timeSignature: { beats: 3, beatValue: 4 },
      bpm: 96,
      createdAt: now,
      updatedAt: now,
    },
    measures: [
      {
        id: 'm-1',
        index: 0,
        chord: 'Em',
        notes: [
          makeNote('n-1-1', 6, 0, 0, 1.5, 'Em'),
          makeNote('n-1-2', 1, 7, 0, 0.5),
          makeNote('n-1-3', 2, 0, 0.5, 0.5),
          makeNote('n-1-4', 3, 0, 1, 0.5),
          makeNote('n-1-5', 1, 7, 1.5, 0.5),
          makeNote('n-1-6', 2, 0, 2, 0.5),
          makeNote('n-1-7', 3, 0, 2.5, 0.5),
        ],
      },
      {
        id: 'm-2',
        index: 1,
        chord: 'Em',
        notes: [
          makeNote('n-2-1', 6, 0, 0, 1.5, 'Em'),
          makeNote('n-2-2', 1, 7, 0, 0.5),
          makeNote('n-2-3', 2, 0, 0.5, 0.5),
          makeNote('n-2-4', 3, 0, 1, 0.5),
          makeNote('n-2-5', 1, 5, 1.5, 0.5),
          makeNote('n-2-6', 2, 0, 2, 0.5),
          makeNote('n-2-7', 1, 3, 2.5, 0.5),
        ],
      },
      {
        id: 'm-3',
        index: 2,
        chord: 'Am',
        notes: [
          makeNote('n-3-1', 5, 0, 0, 1.5, 'Am'),
          makeNote('n-3-2', 1, 5, 0, 0.5),
          makeNote('n-3-3', 2, 5, 0.5, 0.5),
          makeNote('n-3-4', 3, 5, 1, 0.5),
          makeNote('n-3-5', 1, 8, 1.5, 0.5),
          makeNote('n-3-6', 2, 5, 2, 0.5),
          makeNote('n-3-7', 1, 7, 2.5, 0.5),
        ],
      },
      {
        id: 'm-4',
        index: 3,
        chord: 'B7',
        notes: [
          makeNote('n-4-1', 5, 2, 0, 1.5, 'B7'),
          makeNote('n-4-2', 1, 7, 0, 0.5),
          makeNote('n-4-3', 2, 4, 0.5, 0.5),
          makeNote('n-4-4', 3, 4, 1, 0.5),
          makeNote('n-4-5', 1, 5, 1.5, 0.5),
          makeNote('n-4-6', 2, 4, 2, 0.5),
          makeNote('n-4-7', 1, 2, 2.5, 0.5),
        ],
      },
      {
        id: 'm-5',
        index: 4,
        chord: 'Em',
        notes: [
          makeNote('n-5-1', 6, 0, 0, 3, 'Em'),
          makeNote('n-5-2', 1, 0, 0, 1),
          makeNote('n-5-3', 2, 0, 1, 1),
          makeNote('n-5-4', 3, 0, 2, 1),
        ],
      },
    ],
  };

  return [waltzEm];
}
