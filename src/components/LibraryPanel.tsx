import { useRef, useState } from 'react';
import {
  Download,
  Upload,
  Plus,
  Trash2,
  FolderOpen,
  FileJson,
  CheckCircle2,
  AlertCircle,
  Cloud,
} from 'lucide-react';
import type { TabDocument } from '../types/tab';
import {
  parseAndValidateTabsJson,
  serializeTabsToJson,
} from '../engine/jsonSchema';

interface LibraryPanelProps {
  tabs: TabDocument[];
  activeTabId: string;
  storageBackend: 'indexeddb' | 'localstorage' | 'memory';
  onSelectTab: (id: string) => void;
  onCreateBlankTab: () => void;
  onDeleteTab: (id: string) => void;
  onImportTabs: (incoming: TabDocument[], mode: 'merge' | 'replace') => void;
  onOpenGitHubSync?: () => void;
}

function triggerDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function LibraryPanel({
  tabs,
  activeTabId,
  storageBackend,
  onSelectTab,
  onCreateBlankTab,
  onDeleteTab,
  onImportTabs,
  onOpenGitHubSync,
}: LibraryPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleExportSingle = (tab: TabDocument) => {
    const slug = tab.metadata.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    triggerDownload(
      `${slug || 'tabstudio-tab'}.tabstudio.json`,
      serializeTabsToJson([tab], 'single'),
    );
    setFeedback({ type: 'ok', text: `Exportado "${tab.metadata.title}" en JSON (schemaVersion: 1).` });
  };

  const handleExportLibrary = () => {
    const dateTag = new Date().toISOString().slice(0, 10);
    triggerDownload(
      `tabstudio-biblioteca-${dateTag}.json`,
      serializeTabsToJson(tabs, 'library'),
    );
    setFeedback({
      type: 'ok',
      text: `Biblioteca completa (${tabs.length} tablaturas) exportada en JSON.`,
    });
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseAndValidateTabsJson(text);
      if (!result.ok) {
        setFeedback({ type: 'err', text: result.errors.join(' ') });
        return;
      }
      onImportTabs(result.tabs, importMode);
      setFeedback({
        type: 'ok',
        text: `Se importaron ${result.tabs.length} tablatura(s) en modo "${
          importMode === 'merge' ? 'Combinar' : 'Reemplazar'
        }".`,
      });
    } catch {
      setFeedback({ type: 'err', text: 'No se pudo leer el archivo JSON seleccionado.' });
    }
  };

  return (
    <section className="panel" aria-label="Biblioteca y respaldo JSON">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <h2 className="panel-title">
            <FileJson size={17} />
            Biblioteca local y respaldo JSON entre dispositivos
          </h2>
          <span className="badge">
            Almacenamiento:{' '}
            {storageBackend === 'indexeddb'
              ? 'IndexedDB'
              : storageBackend === 'localstorage'
                ? 'LocalStorage (compat.)'
                : 'Memoria'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn btn-primary" onClick={onCreateBlankTab}>
            <Plus size={15} />
            Nueva tablatura
          </button>

          {onOpenGitHubSync && (
            <button type="button" className="btn" onClick={onOpenGitHubSync}>
              <Cloud size={15} />
              Sincronizar (GitHub)
            </button>
          )}

          <button type="button" className="btn" onClick={handleExportLibrary}>
            <Download size={15} />
            Exportar biblioteca JSON
          </button>

          <select
            className="select"
            value={importMode}
            onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
            aria-label="Modo de importación JSON"
          >
            <option value="merge">Importar: Combinar</option>
            <option value="replace">Importar: Reemplazar</option>
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              void handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} />
            Importar JSON
          </button>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            marginBottom: '0.75rem',
            padding: '0.55rem 0.75rem',
            borderRadius: 8,
            fontSize: '0.83rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            background:
              feedback.type === 'ok' ? 'var(--accent-same-soft)' : 'var(--accent-danger-soft)',
            border: `1px solid ${
              feedback.type === 'ok' ? 'var(--accent-same)' : 'var(--accent-danger)'
            }`,
          }}
        >
          {feedback.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          {feedback.text}
        </div>
      )}

      <div className="library-grid">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const totalNotes = tab.measures.reduce((acc, m) => acc + m.notes.length, 0);
          return (
            <div key={tab.id} className={`library-card ${isActive ? 'active' : ''}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                <strong style={{ fontSize: '0.94rem' }}>{tab.metadata.title}</strong>
                {isActive && <span className="badge badge-primary">Activa</span>}
              </div>

              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                <span className="badge">
                  {tab.metadata.timeSignature.beats}/{tab.metadata.timeSignature.beatValue}
                </span>
                <span className="badge">{tab.metadata.bpm} BPM</span>
                <span className="badge">{tab.measures.length} comp.</span>
                <span className="badge">{totalNotes} notas</span>
              </div>

              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Afinación: {tab.metadata.tuning.join(' ')} · v{tab.schemaVersion}
              </div>

              <div style={{ display: 'flex', gap: '0.4rem', marginTop: 'auto', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => onSelectTab(tab.id)}
                >
                  <FolderOpen size={13} />
                  Abrir
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleExportSingle(tab)}
                >
                  <Download size={13} />
                  Exportar JSON
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={tabs.length <= 1}
                  onClick={() => onDeleteTab(tab.id)}
                  title="Eliminar de la biblioteca"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
