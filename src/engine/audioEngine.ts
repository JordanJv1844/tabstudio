import type { GuitarStringNumber } from '../types/tab';
import { positionToNote, STANDARD_TUNING } from './guitarTheory';

export type GuitarTimbre = 'nylon' | 'acoustic';

/**
 * Motor de síntesis de guitarra acústica/nylon usando Web Audio API
 * (síntesis tipo Karplus-Strong con filtro de cuerpo cálido y degradación elegante).
 */
class GuitarAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private volume = 0.72;
  private timbre: GuitarTimbre = 'nylon';
  private supported: boolean;

  constructor() {
    this.supported =
      typeof window !== 'undefined' &&
      (typeof window.AudioContext !== 'undefined' ||
        typeof (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext !==
          'undefined');
  }

  isSupported(): boolean {
    return this.supported;
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  getTimbre(): GuitarTimbre {
    return this.timbre;
  }

  setTimbre(t: GuitarTimbre): void {
    this.timbre = t;
  }

  private ensureContext(): AudioContext | null {
    if (!this.supported) return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.volume;
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      this.supported = false;
      return null;
    }
  }

  /**
   * Genera un buffer pulsado tipo Karplus-Strong para simular cuerda de guitarra.
   */
  private createPluckBuffer(
    ctx: AudioContext,
    frequency: number,
    durationSec: number,
    timbre: GuitarTimbre,
  ): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const totalSamples = Math.max(1, Math.floor(sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
    const out = buffer.getChannelData(0);

    const period = Math.max(2, Math.round(sampleRate / frequency));
    const ring = new Float32Array(period);

    // Excitación inicial suave (nylon = más cálido/filtrado, acoustic = más brillo)
    let prev = 0;
    const smooth = timbre === 'nylon' ? 0.62 : 0.32;
    for (let i = 0; i < period; i++) {
      const white = Math.random() * 2 - 1;
      const shaped = prev * smooth + white * (1 - smooth);
      ring[i] = shaped;
      prev = shaped;
    }

    // Damping dependiente de frecuencia para decaimiento natural
    const decay = timbre === 'nylon' ? 0.9945 : 0.9962;
    let ptr = 0;
    for (let i = 0; i < totalSamples; i++) {
      const curr = ring[ptr];
      const next = ring[(ptr + 1) % period];
      // Promedio pasa-bajos clásico de Karplus-Strong
      const filtered = (curr * 0.5 + next * 0.5) * decay;
      out[i] = curr;
      ring[ptr] = filtered;
      ptr = (ptr + 1) % period;
    }

    // Pequeño fade-out al final para evitar clics
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.04), totalSamples);
    for (let i = 0; i < fadeSamples; i++) {
      const idx = totalSamples - 1 - i;
      out[idx] *= i / fadeSamples;
    }

    return buffer;
  }

  playFrequency(frequency: number, durationSec = 1.4, whenOffsetSec = 0): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    try {
      const startTime = ctx.currentTime + Math.max(0, whenOffsetSec);
      const buffer = this.createPluckBuffer(ctx, frequency, Math.min(2.6, Math.max(0.45, durationSec)), this.timbre);

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      // Filtro de resonancia de caja acústica
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = this.timbre === 'nylon' ? 2350 : 4200;
      lowpass.Q.value = 0.7;

      const bodyWarmth = ctx.createBiquadFilter();
      bodyWarmth.type = 'peaking';
      bodyWarmth.frequency.value = 210;
      bodyWarmth.gain.value = this.timbre === 'nylon' ? 3.5 : 2.2;
      bodyWarmth.Q.value = 1.2;

      const noteGain = ctx.createGain();
      noteGain.gain.setValueAtTime(0.001, startTime);
      noteGain.gain.linearRampToValueAtTime(0.55, startTime + 0.006);
      noteGain.gain.exponentialRampToValueAtTime(0.001, startTime + Math.min(2.5, durationSec));

      source.connect(lowpass);
      lowpass.connect(bodyWarmth);
      bodyWarmth.connect(noteGain);
      noteGain.connect(this.masterGain);

      source.start(startTime);
      source.stop(startTime + Math.min(2.6, durationSec + 0.05));
    } catch {
      // Degradación silenciosa si el contexto falla en hardware antiguo
    }
  }

  playPosition(
    stringNumber: GuitarStringNumber,
    fret: number,
    tuning: string[] = STANDARD_TUNING,
    durationSec = 1.35,
  ): void {
    const pos = positionToNote(stringNumber, fret, tuning);
    this.playFrequency(pos.frequency, durationSec);
  }
}

export const audioEngine = new GuitarAudioEngine();
