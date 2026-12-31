import {
  Play,
  Square,
  Repeat,
  Volume2,
  VolumeX,
  Undo2,
  Redo2,
  Plus,
} from 'lucide-react';
import type { GuitarTimbre } from '../engine/audioEngine';

interface TransportBarProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
  bpm: number;
  onBpmChange: (bpm: number) => void;
  speedPercent: number;
  onSpeedChange: (percent: number) => void;
  loopEnabled: boolean;
  onToggleLoop: () => void;
  loopStartMeasure: number;
  loopEndMeasure: number;
  totalMeasures: number;
  onLoopRangeChange: (start: number, end: number) => void;
  volume: number;
  onVolumeChange: (v: number) => void;
  timbre: GuitarTimbre;
  onTimbreChange: (t: GuitarTimbre) => void;
  audioSupported: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAddMeasure: () => void;
}

export function TransportBar({
  isPlaying,
  onTogglePlay,
  bpm,
  onBpmChange,
  speedPercent,
  onSpeedChange,
  loopEnabled,
  onToggleLoop,
  loopStartMeasure,
  loopEndMeasure,
  totalMeasures,
  onLoopRangeChange,
  volume,
  onVolumeChange,
  timbre,
  onTimbreChange,
  audioSupported,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAddMeasure,
}: TransportBarProps) {
  const effectiveBpm = Math.round((bpm * speedPercent) / 100);

  return (
    <div className="panel transport-bar" role="region" aria-label="Controles de reproducción">
      <div className="transport-group">
        <button
          type="button"
          className={`btn ${isPlaying ? 'btn-danger' : 'btn-primary'}`}
          onClick={onTogglePlay}
          title="Reproducir o detener (Espacio)"
        >
          {isPlaying ? <Square size={16} /> : <Play size={16} />}
          {isPlaying ? 'Detener' : 'Reproducir'}
        </button>

        <button
          type="button"
          className={`btn ${loopEnabled ? 'btn-primary' : ''}`}
          onClick={onToggleLoop}
          title="Activar/desactivar bucle A-B (L)"
        >
          <Repeat size={15} />
          Loop A-B
        </button>

        <div className="slider-field" title="Rango de compases para el bucle A-B">
          <span>Comp.</span>
          <select
            className="select"
            style={{ minHeight: 32, padding: '0.2rem 0.4rem' }}
            value={loopStartMeasure}
            onChange={(e) => {
              const nextStart = Number(e.target.value);
              onLoopRangeChange(nextStart, Math.max(nextStart, loopEndMeasure));
            }}
            aria-label="Compás inicial del bucle"
          >
            {Array.from({ length: totalMeasures }, (_, i) => (
              <option key={i} value={i}>
                {i + 1}
              </option>
            ))}
          </select>
          <span>a</span>
          <select
            className="select"
            style={{ minHeight: 32, padding: '0.2rem 0.4rem' }}
            value={loopEndMeasure}
            onChange={(e) => {
              const nextEnd = Number(e.target.value);
              onLoopRangeChange(Math.min(loopStartMeasure, nextEnd), nextEnd);
            }}
            aria-label="Compás final del bucle"
          >
            {Array.from({ length: totalMeasures }, (_, i) => (
              <option key={i} value={i}>
                {i + 1}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="transport-group">
        <label className="slider-field">
          <span>BPM</span>
          <input
            type="number"
            className="input"
            style={{ width: 64, minHeight: 32, padding: '0.2rem 0.4rem' }}
            min={30}
            max={240}
            value={bpm}
            onChange={(e) => onBpmChange(Math.max(30, Math.min(240, Number(e.target.value) || 90)))}
          />
        </label>

        <label className="slider-field" title="Velocidad de práctica (50% a 100%)">
          <span>Vel. {speedPercent}% ({effectiveBpm})</span>
          <input
            type="range"
            min={50}
            max={100}
            step={5}
            value={speedPercent}
            onChange={(e) => onSpeedChange(Number(e.target.value))}
          />
        </label>

        {audioSupported && (
          <>
            <label className="slider-field" title="Volumen de guitarra">
              {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(volume * 100)}
                onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
              />
            </label>

            <select
              className="select"
              style={{ minHeight: 32, padding: '0.2rem 0.5rem' }}
              value={timbre}
              onChange={(e) => onTimbreChange(e.target.value as GuitarTimbre)}
              aria-label="Timbre de guitarra"
            >
              <option value="nylon">Nylon</option>
              <option value="acoustic">Acústica</option>
            </select>
          </>
        )}
      </div>

      <div className="transport-group">
        <button
          type="button"
          className="btn btn-icon"
          onClick={onUndo}
          disabled={!canUndo}
          title="Deshacer (Ctrl+Z)"
          aria-label="Deshacer"
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onRedo}
          disabled={!canRedo}
          title="Rehacer (Ctrl+Y)"
          aria-label="Rehacer"
        >
          <Redo2 size={16} />
        </button>
        <button
          type="button"
          className="btn"
          onClick={onAddMeasure}
          title="Añadir nuevo compás al final"
        >
          <Plus size={15} />
          Compás
        </button>
      </div>
    </div>
  );
}
