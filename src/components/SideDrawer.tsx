import {
  X,
  ScanLine,
  Plus,
  Guitar,
  Cloud,
  FolderOpen,
  Sun,
  Moon,
  Trash2,
} from 'lucide-react';
import type { AppView, TabDocument, ThemeMode } from '../types/tab';
import type { SyncStatusState } from './GitHubSyncModal';

interface SideDrawerProps {
  open: boolean;
  tabs: TabDocument[];
  activeTabId: string;
  currentView: AppView;
  theme: ThemeMode;
  syncStatus: SyncStatusState;
  isSyncing: boolean;
  onClose: () => void;
  onSelectTab: (id: string) => void;
  onDeleteTab: (id: string) => void;
  onOpenScanner: () => void;
  onCreateBlankTab: () => void;
  onOpenLibrary: () => void;
  onOpenSync: () => void;
  onToggleTheme: () => void;
}

export function SideDrawer({
  open,
  tabs,
  activeTabId,
  currentView,
  theme,
  syncStatus,
  isSyncing,
  onClose,
  onSelectTab,
  onDeleteTab,
  onOpenScanner,
  onCreateBlankTab,
  onOpenLibrary,
  onOpenSync,
  onToggleTheme,
}: SideDrawerProps) {
  if (!open) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="side-drawer"
        onClick={(e) => e.stopPropagation()}
        aria-label="Menú principal"
      >
        <div className="drawer-header">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Guitar size={17} />
            </span>
            <span className="brand-title">TabStudio</span>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Cerrar menú"
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-primary-actions">
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', justifyContent: 'flex-start' }}
            onClick={() => {
              onOpenScanner();
              onClose();
            }}
          >
            <ScanLine size={16} />
            Escanear captura
          </button>
          <button
            type="button"
            className="btn"
            style={{ width: '100%', justifyContent: 'flex-start' }}
            onClick={() => {
              onCreateBlankTab();
              onClose();
            }}
          >
            <Plus size={16} />
            Nueva tablatura
          </button>
        </div>

        <div className="drawer-section-label">Mis tablaturas ({tabs.length})</div>
        <div className="drawer-tabs-list">
          {tabs.map((tab) => {
            const isActive = currentView === 'editor' && tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                className={`drawer-tab-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  onSelectTab(tab.id);
                  onClose();
                }}
              >
                <Guitar size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
                <div className="drawer-tab-info">
                  <span className="drawer-tab-title">{tab.metadata.title}</span>
                  <span className="drawer-tab-meta">
                    {tab.metadata.timeSignature.beats}/{tab.metadata.timeSignature.beatValue} ·{' '}
                    {tab.metadata.bpm} BPM
                  </span>
                </div>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-icon btn-ghost btn-sm"
                    title="Eliminar tablatura"
                    aria-label={`Eliminar ${tab.metadata.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteTab(tab.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="drawer-footer">
          <button
            type="button"
            className="drawer-footer-item"
            onClick={() => {
              onOpenSync();
              onClose();
            }}
          >
            <Cloud size={16} />
            <span>
              {isSyncing
                ? 'Sincronizando...'
                : syncStatus.kind === 'synced'
                  ? 'Sincronizar (GitHub)'
                  : syncStatus.kind === 'error'
                    ? 'Sincronizar (Error)'
                    : 'Sincronizar (GitHub)'}
            </span>
            <span
              className={`sync-dot ${isSyncing ? 'syncing' : syncStatus.kind}`}
              style={{ marginLeft: 'auto' }}
            />
          </button>

          <button
            type="button"
            className="drawer-footer-item"
            onClick={() => {
              onOpenLibrary();
              onClose();
            }}
          >
            <FolderOpen size={16} />
            <span>Biblioteca y JSON</span>
          </button>

          <button
            type="button"
            className="drawer-footer-item"
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            <span>{theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
