import {
  Play,
  Square,
  Repeat,
  Volume2,
  VolumeX,
  Undo2,
  Redo2,
  Download,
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
  volume: number;
  onVolumeChange: (v: number) => void;
  timbre: GuitarTimbre;
  onTimbreChange: (t: GuitarTimbre) => void;
  audioSupported: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onExportJson: () => void;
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
  volume,
  onVolumeChange,
  timbre,
  onTimbreChange,
  audioSupported,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onExportJson,
}: TransportBarProps) {
  const effectiveBpm = Math.round((bpm * speedPercent) / 100);

  return (
    <div className="panel transport-bar compact-toolbar" role="region" aria-label="Controles principales">
      <div className="transport-group">
        <button
          type="button"
          className={`btn ${isPlaying ? 'btn-danger' : 'btn-primary'}`}
          onClick={onTogglePlay}
          title="Reproducir o detener (Espacio)"
        >
          {isPlaying ? <Square size={15} /> : <Play size={15} />}
          {isPlaying ? 'Detener' : 'Reproducir'}
        </button>

        <button
          type="button"
          className={`btn ${loopEnabled ? 'btn-primary' : ''}`}
          onClick={onToggleLoop}
          title="Activar/desactivar bucle A-B (L)"
        >
          <Repeat size={15} />
          Loop A–B
        </button>
      </div>

      <div className="transport-group">
        <label className="slider-field" title="Tempo base">
          <span>BPM</span>
          <input
            type="number"
            className="input"
            style={{ width: 60, minHeight: 32, padding: '0.18rem 0.35rem' }}
            min={30}
            max={240}
            value={bpm}
            onChange={(e) => onBpmChange(Math.max(30, Math.min(240, Number(e.target.value) || 90)))}
          />
        </label>

        <label className="slider-field" title="Velocidad de práctica (50%–100%)">
          <span>{speedPercent}% ({effectiveBpm})</span>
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
            <label className="slider-field" title="Volumen">
              {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(volume * 100)}
                onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
              />
            </label>

            <select
              className="select select-compact"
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
          <Undo2 size={15} />
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onRedo}
          disabled={!canRedo}
          title="Rehacer (Ctrl+Y)"
          aria-label="Rehacer"
        >
          <Redo2 size={15} />
        </button>
        <button
          type="button"
          className="btn"
          onClick={onExportJson}
          title="Guardar / Exportar JSON"
        >
          <Download size={15} />
          Exportar JSON
        </button>
      </div>
    </div>
  );
}
