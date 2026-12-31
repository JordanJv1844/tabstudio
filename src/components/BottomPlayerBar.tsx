import { useEffect, useState } from 'react';
import {
  Play,
  Square,
  Repeat,
  Guitar,
  MoreHorizontal,
  Undo2,
  Redo2,
  Download,
  Cloud,
  Pencil,
  Eye,
  Volume2,
  VolumeX,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import type { GuitarTimbre } from '../engine/audioEngine';
import type { TimeSignature } from '../types/tab';
import { TUNING_PRESETS } from '../engine/guitarTheory';

interface BottomPlayerBarProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
  loopEnabled: boolean;
  onToggleLoop: () => void;
  showFretboard: boolean;
  onToggleFretboard: () => void;
  editMode: boolean;
  onToggleEditMode: () => void;
  bpm: number;
  onBpmChange: (bpm: number) => void;
  speedPercent: number;
  onSpeedChange: (percent: number) => void;
  volume: number;
  onVolumeChange: (v: number) => void;
  timbre: GuitarTimbre;
  onTimbreChange: (t: GuitarTimbre) => void;
  audioSupported: boolean;
  timeSignature: TimeSignature;
  onTimeSignatureChange: (ts: TimeSignature) => void;
  tuning: string[];
  onTuningChange: (tuning: string[]) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onExportJson: () => void;
  onOpenSync: () => void;
}

const SPEED_PRESETS = [50, 75, 100];

export function BottomPlayerBar({
  isPlaying,
  onTogglePlay,
  loopEnabled,
  onToggleLoop,
  showFretboard,
  onToggleFretboard,
  editMode,
  onToggleEditMode,
  bpm,
  onBpmChange,
  speedPercent,
  onSpeedChange,
  volume,
  onVolumeChange,
  timbre,
  onTimbreChange,
  audioSupported,
  timeSignature,
  onTimeSignatureChange,
  tuning,
  onTuningChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onExportJson,
  onOpenSync,
}: BottomPlayerBarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  // Estado local de texto para permitir escribir cualquier BPM (ej. 120) sin saltar a 30/240
  const [bpmDraft, setBpmDraft] = useState(String(bpm));

  useEffect(() => {
    setBpmDraft(String(bpm));
  }, [bpm]);

  const commitBpm = (raw: string) => {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isFinite(parsed)) {
      const clamped = Math.max(30, Math.min(240, parsed));
      onBpmChange(clamped);
      setBpmDraft(String(clamped));
    } else {
      setBpmDraft(String(bpm));
    }
  };

  const adjustBpm = (delta: number) => {
    const next = Math.max(30, Math.min(240, bpm + delta));
    onBpmChange(next);
    setBpmDraft(String(next));
  };

  const effectiveBpm = Math.round((bpm * speedPercent) / 100);
  const currentTuningKey = tuning.join(',');
  const activePreset = TUNING_PRESETS.find((p) => p.notes.join(',') === currentTuningKey);

  return (
    <>
      {/* Barra fija inferior minimalista (solo iconos) */}
      <div className="bottom-player-bar" role="region" aria-label="Reproductor">
        <div className="bottom-player-inner">
          <button
            type="button"
            className={`player-icon-btn ${loopEnabled ? 'active' : ''}`}
            onClick={onToggleLoop}
            title="Loop A–B (L)"
            aria-label="Activar o desactivar bucle A-B"
          >
            <Repeat size={19} />
          </button>

          {editMode && (
            <button
              type="button"
              className="player-icon-btn"
              onClick={onUndo}
              disabled={!canUndo}
              title="Deshacer (Ctrl+Z)"
              aria-label="Deshacer"
            >
              <Undo2 size={18} />
            </button>
          )}

          <button
            type="button"
            className={`player-play-btn ${isPlaying ? 'playing' : ''}`}
            onClick={onTogglePlay}
            title={isPlaying ? 'Detener (Espacio)' : 'Reproducir (Espacio)'}
            aria-label={isPlaying ? 'Detener' : 'Reproducir'}
          >
            {isPlaying ? <Square size={20} fill="currentColor" /> : <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />}
          </button>

          {editMode && (
            <button
              type="button"
              className="player-icon-btn"
              onClick={onRedo}
              disabled={!canRedo}
              title="Rehacer (Ctrl+Y)"
              aria-label="Rehacer"
            >
              <Redo2 size={18} />
            </button>
          )}

          <button
            type="button"
            className={`player-icon-btn ${showFretboard ? 'active' : ''}`}
            onClick={onToggleFretboard}
            title={showFretboard ? 'Ocultar diapasón' : 'Mostrar diapasón'}
            aria-label="Mostrar u ocultar diapasón interactivo"
          >
            <Guitar size={19} />
          </button>

          <button
            type="button"
            className={`player-icon-btn ${sheetOpen ? 'active' : ''}`}
            onClick={() => setSheetOpen(true)}
            title="Opciones de reproducción y tablatura"
            aria-label="Más opciones"
          >
            <MoreHorizontal size={20} />
          </button>
        </div>
      </div>

      {/* Bottom Sheet de opciones secundarias (estilo captura 3) */}
      {sheetOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => setSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Opciones de reproducción"
        >
          <div className="bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle-bar" />

            <div className="sheet-header">
              <strong>Opciones</strong>
              <button
                type="button"
                className="btn btn-icon btn-ghost btn-sm"
                onClick={() => setSheetOpen(false)}
                aria-label="Cerrar opciones"
              >
                <X size={17} />
              </button>
            </div>

            {/* Fila de iconos rápidos */}
            <div className="sheet-quick-grid">
              <button
                type="button"
                className={`sheet-quick-btn ${editMode ? 'active' : ''}`}
                onClick={() => {
                  onToggleEditMode();
                  setSheetOpen(false);
                }}
              >
                <span className="sheet-quick-icon">
                  {editMode ? <Eye size={18} /> : <Pencil size={18} />}
                </span>
                <span>{editMode ? 'Ver' : 'Editar'}</span>
              </button>

              <button
                type="button"
                className="sheet-quick-btn"
                disabled={!canUndo}
                onClick={onUndo}
              >
                <span className="sheet-quick-icon">
                  <Undo2 size={18} />
                </span>
                <span>Deshacer</span>
              </button>

              <button
                type="button"
                className="sheet-quick-btn"
                disabled={!canRedo}
                onClick={onRedo}
              >
                <span className="sheet-quick-icon">
                  <Redo2 size={18} />
                </span>
                <span>Rehacer</span>
              </button>

              <button
                type="button"
                className="sheet-quick-btn"
                onClick={() => {
                  onExportJson();
                  setSheetOpen(false);
                }}
              >
                <span className="sheet-quick-icon">
                  <Download size={18} />
                </span>
                <span>JSON</span>
              </button>

              <button
                type="button"
                className="sheet-quick-btn"
                onClick={() => {
                  setSheetOpen(false);
                  onOpenSync();
                }}
              >
                <span className="sheet-quick-icon">
                  <Cloud size={18} />
                </span>
                <span>Nube</span>
              </button>
            </div>

            {/* Bloque de Tempo (BPM arreglado + Velocidad) */}
            <div className="sheet-card">
              <div className="sheet-card-row">
                <span className="sheet-card-label">Tempo (BPM)</span>
                <div className="bpm-stepper">
                  <button
                    type="button"
                    className="btn btn-icon btn-sm"
                    onClick={() => adjustBpm(-5)}
                    aria-label="Bajar 5 BPM"
                  >
                    <Minus size={14} />
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="input bpm-text-input"
                    value={bpmDraft}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 3);
                      setBpmDraft(digits);
                      const num = Number.parseInt(digits, 10);
                      if (Number.isFinite(num) && num >= 30 && num <= 240) {
                        onBpmChange(num);
                      }
                    }}
                    onBlur={() => commitBpm(bpmDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitBpm(bpmDraft);
                        (e.currentTarget as HTMLInputElement).blur();
                      }
                    }}
                    aria-label="Tempo en BPM"
                  />
                  <button
                    type="button"
                    className="btn btn-icon btn-sm"
                    onClick={() => adjustBpm(5)}
                    aria-label="Subir 5 BPM"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>

              <div className="sheet-card-row" style={{ marginTop: '0.65rem' }}>
                <span className="sheet-card-label">
                  Velocidad ({speedPercent}% · {effectiveBpm} BPM)
                </span>
              </div>
              <div className="speed-presets-row">
                {SPEED_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={`btn btn-sm ${speedPercent === pct ? 'btn-primary' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => onSpeedChange(pct)}
                  >
                    {pct / 100}×
                  </button>
                ))}
              </div>
              <input
                type="range"
                className="sheet-range"
                min={50}
                max={100}
                step={5}
                value={speedPercent}
                onChange={(e) => onSpeedChange(Number(e.target.value))}
                aria-label="Velocidad de reproducción"
              />
            </div>

            {/* Bloque de Audio */}
            {audioSupported && (
              <div className="sheet-card">
                <div className="sheet-card-row">
                  <span className="sheet-card-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    Volumen ({Math.round(volume * 100)}%)
                  </span>
                  <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${timbre === 'nylon' ? 'btn-primary' : ''}`}
                      onClick={() => onTimbreChange('nylon')}
                    >
                      Nylon
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${timbre === 'acoustic' ? 'btn-primary' : ''}`}
                      onClick={() => onTimbreChange('acoustic')}
                    >
                      Acústica
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  className="sheet-range"
                  min={0}
                  max={100}
                  value={Math.round(volume * 100)}
                  onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
                  aria-label="Volumen de guitarra"
                />
              </div>
            )}

            {/* Bloque de Compás y Afinación */}
            <div className="sheet-card">
              <div className="sheet-card-row">
                <span className="sheet-card-label">Compás</span>
                <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                  {['3/4', '4/4', '6/8', '2/4'].map((sig) => {
                    const active = `${timeSignature.beats}/${timeSignature.beatValue}` === sig;
                    return (
                      <button
                        key={sig}
                        type="button"
                        className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                        onClick={() => {
                          const [b, bv] = sig.split('/').map(Number);
                          onTimeSignatureChange({ beats: b, beatValue: bv });
                        }}
                      >
                        {sig}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sheet-card-row" style={{ marginTop: '0.65rem' }}>
                <span className="sheet-card-label">Afinación</span>
                <select
                  className="select select-compact"
                  value={activePreset?.id ?? 'standard'}
                  onChange={(e) => {
                    const preset = TUNING_PRESETS.find((p) => p.id === e.target.value);
                    if (preset) onTuningChange([...preset.notes]);
                  }}
                  aria-label="Afinación de guitarra"
                >
                  {TUNING_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
