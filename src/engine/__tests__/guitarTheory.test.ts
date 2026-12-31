import { describe, expect, it } from 'vitest';
import {
  findEquivalentPositions,
  midiToFrequency,
  midiToNoteInfo,
  noteLabelToMidi,
  positionToNote,
  STANDARD_TUNING,
} from '../guitarTheory';

describe('guitarTheory', () => {
  it('converts scientific pitch notation to MIDI accurately', () => {
    expect(noteLabelToMidi('E2')).toBe(40);
    expect(noteLabelToMidi('A2')).toBe(45);
    expect(noteLabelToMidi('A4')).toBe(69);
    expect(noteLabelToMidi('E4')).toBe(64);
    expect(noteLabelToMidi('Bb3')).toBe(58);
  });

  it('maps string + fret to note, octave, MIDI and frequency', () => {
    const highEOpen = positionToNote(1, 0, STANDARD_TUNING);
    expect(highEOpen.midi).toBe(64);
    expect(highEOpen.noteName).toBe('E');
    expect(highEOpen.octave).toBe(4);
    expect(Math.round(highEOpen.frequency * 100) / 100).toBeCloseTo(329.63, 1);

    const a4 = positionToNote(1, 5, STANDARD_TUNING);
    expect(a4.midi).toBe(69);
    expect(a4.label).toBe('A4');
    expect(midiToFrequency(a4.midi)).toBeCloseTo(440, 4);
  });

  it('finds same-octave equivalents and other-octave alternatives', () => {
    // 1ra cuerda traste 0 (E4, MIDI 64) == 2da cuerda traste 5, 3ra cuerda traste 9, 4ta cuerda traste 14
    const eq = findEquivalentPositions(1, 0, STANDARD_TUNING, 15);
    expect(eq.current.label).toBe('E4');
    expect(eq.sameOctave.map((p) => `${p.string}:${p.fret}`)).toEqual([
      '2:5',
      '3:9',
      '4:14',
    ]);
    // Debe incluir E2 (6:0), E3 (4:2), E5 (1:12), etc. en otherOctaves
    expect(eq.otherOctaves.some((p) => p.string === 6 && p.fret === 0 && p.octave === 2)).toBe(true);
    expect(eq.otherOctaves.some((p) => p.string === 4 && p.fret === 2 && p.octave === 3)).toBe(true);
    expect(eq.otherOctaves.some((p) => p.string === 1 && p.fret === 12 && p.octave === 5)).toBe(true);
  });

  it('maps MIDI back to noteName and octave', () => {
    expect(midiToNoteInfo(60)).toEqual({ noteName: 'C', octave: 4, label: 'C4' });
  });
});
