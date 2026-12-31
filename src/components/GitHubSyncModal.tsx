import { useState } from 'react';
import {
  Cloud,
  CloudUpload,
  CloudDownload,
  Copy,
  Check,
  KeyRound,
  LogOut,
  Plus,
  Save,
  X,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import type { TabDocument } from '../types/tab';
import {
  clearSyncConfig,
  createSecretGist,
  downloadLibraryFromGist,
  GIST_FILENAME,
  mergeTabsByLatestUpdatedAt,
  saveSyncConfig,
  uploadLibraryToGist,
  type GitHubSyncConfig,
} from '../storage/githubGistSync';

export type SyncStatusKind = 'unconfigured' | 'synced' | 'error';

export interface SyncStatusState {
  kind: SyncStatusKind;
  lastSyncedAt: string | null;
  errorMessage: string | null;
}

interface GitHubSyncModalProps {
  config: GitHubSyncConfig;
  status: SyncStatusState;
  tabs: TabDocument[];
  onConfigChange: (next: GitHubSyncConfig) => void;
  onStatusChange: (next: SyncStatusState) => void;
  onApplyDownloadedTabs: (nextTabs: TabDocument[]) => void;
  onClose: () => void;
}

function formatSyncDate(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('es-ES', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function GitHubSyncModal({
  config,
  status,
  tabs,
  onConfigChange,
  onStatusChange,
  onApplyDownloadedTabs,
  onClose,
}: GitHubSyncModalProps) {
  const [token, setToken] = useState(config.token);
  const [gistId, setGistId] = useState(config.gistId);
  const [showToken, setShowToken] = useState(false);
  const [downloadMode, setDownloadMode] = useState<'merge' | 'replace'>('merge');
  const [busyAction, setBusyAction] = useState<'create' | 'upload' | 'download' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const hasToken = token.trim().length > 0;
  const hasGistId = gistId.trim().length > 0;

  const persist = (nextToken: string, nextGistId: string, nextSyncedAt: string | null) => {
    const nextCfg: GitHubSyncConfig = {
      token: nextToken.trim(),
      gistId: nextGistId.trim(),
      lastSyncedAt: nextSyncedAt,
    };
    saveSyncConfig(nextCfg);
    onConfigChange(nextCfg);
  };

  const handleSaveCredentials = () => {
    persist(token, gistId, config.lastSyncedAt);
    if (token.trim() && gistId.trim()) {
      onStatusChange({
        kind: config.lastSyncedAt ? 'synced' : 'unconfigured',
        lastSyncedAt: config.lastSyncedAt,
        errorMessage: null,
      });
    } else {
      onStatusChange({ kind: 'unconfigured', lastSyncedAt: null, errorMessage: null });
    }
    setFeedback({
      type: 'ok',
      text: 'Credenciales guardadas solo en este navegador (localStorage).',
    });
  };

  const handleLogout = () => {
    clearSyncConfig();
    setToken('');
    setGistId('');
    onConfigChange({ token: '', gistId: '', lastSyncedAt: null });
    onStatusChange({ kind: 'unconfigured', lastSyncedAt: null, errorMessage: null });
    setFeedback({
      type: 'ok',
      text: 'Token y Gist ID eliminados de este navegador. Tus tablaturas locales siguen intactas.',
    });
  };

  const handleCreateSecretGist = async () => {
    if (!hasToken || busyAction) return;
    setBusyAction('create');
    setFeedback(null);
    try {
      const res = await createSecretGist(token, tabs);
      setGistId(res.gistId);
      persist(token, res.gistId, res.updatedAt);
      onStatusChange({ kind: 'synced', lastSyncedAt: res.updatedAt, errorMessage: null });
      setFeedback({
        type: 'ok',
        text: `Gist secreto "${GIST_FILENAME}" creado y sincronizado. Copia el Gist ID para usarlo en tu celular.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo crear el Gist secreto.';
      onStatusChange({ kind: 'error', lastSyncedAt: config.lastSyncedAt, errorMessage: msg });
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpload = async () => {
    if (!hasToken || !hasGistId || busyAction) return;
    setBusyAction('upload');
    setFeedback(null);
    try {
      const res = await uploadLibraryToGist(token, gistId, tabs);
      persist(token, gistId, res.updatedAt);
      onStatusChange({ kind: 'synced', lastSyncedAt: res.updatedAt, errorMessage: null });
      setFeedback({
        type: 'ok',
        text: `Biblioteca (${tabs.length} tablatura${tabs.length === 1 ? '' : 's'}) subida a GitHub.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al subir a GitHub.';
      onStatusChange({ kind: 'error', lastSyncedAt: config.lastSyncedAt, errorMessage: msg });
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = async () => {
    if (!hasToken || !hasGistId || busyAction) return;
    setBusyAction('download');
    setFeedback(null);
    try {
      const res = await downloadLibraryFromGist(token, gistId);
      const nextTabs =
        downloadMode === 'merge'
          ? mergeTabsByLatestUpdatedAt(tabs, res.tabs)
          : res.tabs;

      onApplyDownloadedTabs(nextTabs);
      persist(token, gistId, res.updatedAt);
      onStatusChange({ kind: 'synced', lastSyncedAt: res.updatedAt, errorMessage: null });
      setFeedback({
        type: 'ok',
        text:
          downloadMode === 'merge'
            ? `Sincronizado (${res.tabs.length} en nube → ${nextTabs.length} combinadas por fecha más reciente).`
            : `Biblioteca local reemplazada con ${res.tabs.length} tablatura(s) de GitHub.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al descargar de GitHub.';
      onStatusChange({ kind: 'error', lastSyncedAt: config.lastSyncedAt, errorMessage: msg });
      setFeedback({ type: 'err', text: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyGistId = async () => {
    if (!gistId.trim()) return;
    try {
      await navigator.clipboard.writeText(gistId.trim());
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // fallback silencioso
    }
  };

  return (
    <div
      className="sync-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Sincronizar con GitHub Gists"
      onClick={onClose}
    >
      <div className="sync-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sync-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Cloud size={18} style={{ color: 'var(--accent-primary)' }} />
            <strong>Sincronizar (GitHub Gists)</strong>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X size={17} />
          </button>
        </div>

        {/* Estado discreto */}
        <div className="sync-status-row">
          {status.kind === 'synced' && status.lastSyncedAt ? (
            <span className="badge badge-same">
              <CheckCircle2 size={13} />
              Sincronizado · {formatSyncDate(status.lastSyncedAt)}
            </span>
          ) : status.kind === 'error' ? (
            <span className="badge badge-danger">
              <AlertCircle size={13} />
              Error de sincronización
            </span>
          ) : (
            <span className="badge">Sin configurar (modo 100% offline)</span>
          )}
          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            Archivo: <code>{GIST_FILENAME}</code>
          </span>
        </div>

        {/* Formulario de credenciales (solo localStorage) */}
        <div className="sync-form-body">
          <label className="sync-field">
            <span className="sync-label">
              <KeyRound size={13} />
              GitHub Personal Access Token (permiso <code>gist</code>)
            </span>
            <div className="sync-input-row">
              <input
                type={showToken ? 'text' : 'password'}
                className="input"
                style={{ flex: 1 }}
                placeholder="ghp_... o github_pat_..."
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setShowToken((v) => !v)}
                title={showToken ? 'Ocultar token' : 'Mostrar token'}
                aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
              >
                {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <span className="sync-help">
              Se guarda únicamente en <code>localStorage</code> de este navegador.
            </span>
          </label>

          <label className="sync-field">
            <span className="sync-label">Gist ID (opcional si aún no tienes uno)</span>
            <div className="sync-input-row">
              <input
                type="text"
                className="input"
                style={{ flex: 1 }}
                placeholder="Déjalo vacío para crear un Gist secreto"
                autoComplete="off"
                value={gistId}
                onChange={(e) => setGistId(e.target.value)}
              />
              {hasGistId && (
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => void handleCopyGistId()}
                  title="Copiar Gist ID para pegarlo en tu celular"
                  aria-label="Copiar Gist ID"
                >
                  {copiedId ? <Check size={15} /> : <Copy size={15} />}
                </button>
              )}
            </div>
          </label>

          {/* Acciones de credenciales */}
          <div className="sync-actions-row">
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleSaveCredentials}
              disabled={!hasToken && !hasGistId}
            >
              <Save size={14} />
              Guardar credenciales
            </button>

            {!hasGistId && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void handleCreateSecretGist()}
                disabled={!hasToken || busyAction !== null}
              >
                <Plus size={14} />
                {busyAction === 'create' ? 'Creando...' : 'Crear Gist secreto'}
              </button>
            )}

            {(config.token || config.gistId || hasToken || hasGistId) && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={handleLogout}
                disabled={busyAction !== null}
              >
                <LogOut size={14} />
                Cerrar sesión / Borrar token
              </button>
            )}
          </div>

          <hr className="sync-divider" />

          {/* Acciones de sincronización */}
          <div className="sync-transfer-box">
            <div className="sync-transfer-buttons">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!hasToken || !hasGistId || busyAction !== null}
                onClick={() => void handleUpload()}
              >
                <CloudUpload size={16} />
                {busyAction === 'upload' ? 'Subiendo...' : 'Subir a GitHub'}
              </button>

              <button
                type="button"
                className="btn"
                disabled={!hasToken || !hasGistId || busyAction !== null}
                onClick={() => void handleDownload()}
              >
                <CloudDownload size={16} />
                {busyAction === 'download' ? 'Descargando...' : 'Descargar de GitHub'}
              </button>
            </div>

            <label className="sync-mode-row">
              <span>Al descargar:</span>
              <select
                className="select select-compact"
                value={downloadMode}
                onChange={(e) => setDownloadMode(e.target.value as 'merge' | 'replace')}
              >
                <option value="merge">Combinar por fecha más reciente (Recomendado)</option>
                <option value="replace">Reemplazar biblioteca local</option>
              </select>
            </label>
          </div>

          {feedback && (
            <div
              className={`sync-feedback ${feedback.type === 'ok' ? 'ok' : 'err'}`}
              role="status"
            >
              {feedback.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
