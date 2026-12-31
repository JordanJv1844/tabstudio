import type { TabDocument } from '../types/tab';
import { parseAndValidateTabsJson, serializeTabsToJson } from '../engine/jsonSchema';

export const GIST_FILENAME = 'tabstudio-data.json';
const SYNC_STORAGE_KEY = 'tabstudio_github_sync_v1';
const GITHUB_API_BASE = 'https://api.github.com';

export interface GitHubSyncConfig {
  token: string;
  gistId: string;
  lastSyncedAt: string | null;
}

export class GitHubSyncError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'GitHubSyncError';
    this.status = status;
  }
}

export function loadSyncConfig(): GitHubSyncConfig {
  try {
    const raw = window.localStorage.getItem(SYNC_STORAGE_KEY);
    if (!raw) return { token: '', gistId: '', lastSyncedAt: null };
    const parsed = JSON.parse(raw) as Partial<GitHubSyncConfig>;
    return {
      token: typeof parsed.token === 'string' ? parsed.token : '',
      gistId: typeof parsed.gistId === 'string' ? parsed.gistId : '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return { token: '', gistId: '', lastSyncedAt: null };
  }
}

export function saveSyncConfig(config: GitHubSyncConfig): void {
  try {
    window.localStorage.setItem(
      SYNC_STORAGE_KEY,
      JSON.stringify({
        token: config.token.trim(),
        gistId: config.gistId.trim(),
        lastSyncedAt: config.lastSyncedAt,
      }),
    );
  } catch {
    // Degradación silenciosa si localStorage está restringido
  }
}

export function clearSyncConfig(): void {
  try {
    window.localStorage.removeItem(SYNC_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function mapGitHubHttpError(status: number, context: 'create' | 'upload' | 'download'): GitHubSyncError {
  if (status === 401) {
    return new GitHubSyncError(
      'Token inválido o expirado (401). Genera un nuevo Personal Access Token en GitHub.',
      401,
    );
  }
  if (status === 403) {
    return new GitHubSyncError(
      'Permisos insuficientes (403). Verifica que el token tenga habilitado el permiso "gist".',
      403,
    );
  }
  if (status === 404) {
    return new GitHubSyncError(
      context === 'create'
        ? 'No se pudo acceder a la API de Gists (404). Revisa los permisos del token.'
        : 'Gist no encontrado (404). Verifica el Gist ID o crea un Gist secreto nuevo.',
      404,
    );
  }
  return new GitHubSyncError(`Error de GitHub API (HTTP ${status}). Intenta nuevamente.`, status);
}

function buildHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

/**
 * Crea un Gist privado (secreto) con `tabstudio-data.json` y devuelve su ID y fecha.
 */
export async function createSecretGist(
  token: string,
  tabs: TabDocument[],
): Promise<{ gistId: string; updatedAt: string }> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new GitHubSyncError('Ingresa tu GitHub Personal Access Token primero.');
  }

  let response: Response;
  try {
    response = await fetch(`${GITHUB_API_BASE}/gists`, {
      method: 'POST',
      headers: buildHeaders(cleanToken),
      body: JSON.stringify({
        description: 'TabStudio — Respaldo privado de tablaturas',
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: serializeTabsToJson(tabs, 'library'),
          },
        },
      }),
    });
  } catch {
    throw new GitHubSyncError('Sin conexión a internet. Tus tablaturas locales siguen seguras.');
  }

  if (!response.ok) {
    throw mapGitHubHttpError(response.status, 'create');
  }

  const data = (await response.json()) as { id?: string; updated_at?: string };
  if (!data.id) {
    throw new GitHubSyncError('GitHub no devolvió un Gist ID válido.');
  }

  return {
    gistId: data.id,
    updatedAt: data.updated_at ?? new Date().toISOString(),
  };
}

/**
 * Sube toda la biblioteca actual al Gist privado (`PATCH /gists/{id}`).
 */
export async function uploadLibraryToGist(
  token: string,
  gistId: string,
  tabs: TabDocument[],
): Promise<{ updatedAt: string }> {
  const cleanToken = token.trim();
  const cleanGistId = gistId.trim();
  if (!cleanToken) {
    throw new GitHubSyncError('Falta el GitHub Personal Access Token.');
  }
  if (!cleanGistId) {
    throw new GitHubSyncError('Falta el Gist ID. Puedes crear un Gist secreto primero.');
  }

  let response: Response;
  try {
    response = await fetch(`${GITHUB_API_BASE}/gists/${encodeURIComponent(cleanGistId)}`, {
      method: 'PATCH',
      headers: buildHeaders(cleanToken),
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: serializeTabsToJson(tabs, 'library'),
          },
        },
      }),
    });
  } catch {
    throw new GitHubSyncError('Sin conexión a internet. No se pudo subir al Gist.');
  }

  if (!response.ok) {
    throw mapGitHubHttpError(response.status, 'upload');
  }

  const data = (await response.json()) as { updated_at?: string };
  return {
    updatedAt: data.updated_at ?? new Date().toISOString(),
  };
}

/**
 * Descarga `tabstudio-data.json` desde el Gist privado (`GET /gists/{id}`).
 */
export async function downloadLibraryFromGist(
  token: string,
  gistId: string,
): Promise<{ tabs: TabDocument[]; updatedAt: string }> {
  const cleanToken = token.trim();
  const cleanGistId = gistId.trim();
  if (!cleanToken) {
    throw new GitHubSyncError('Falta el GitHub Personal Access Token.');
  }
  if (!cleanGistId) {
    throw new GitHubSyncError('Falta el Gist ID para descargar.');
  }

  let response: Response;
  try {
    response = await fetch(`${GITHUB_API_BASE}/gists/${encodeURIComponent(cleanGistId)}`, {
      method: 'GET',
      headers: buildHeaders(cleanToken),
    });
  } catch {
    throw new GitHubSyncError('Sin conexión a internet. Tus tablaturas locales siguen seguras.');
  }

  if (!response.ok) {
    throw mapGitHubHttpError(response.status, 'download');
  }

  const data = (await response.json()) as {
    updated_at?: string;
    files?: Record<string, { content?: string; truncated?: boolean; raw_url?: string }>;
  };

  const fileEntry = data.files?.[GIST_FILENAME];
  if (!fileEntry) {
    throw new GitHubSyncError(
      `El Gist no contiene el archivo "${GIST_FILENAME}". Sube tu biblioteca primero.`,
    );
  }

  let rawContent = fileEntry.content ?? '';
  if (fileEntry.truncated && fileEntry.raw_url) {
    try {
      const rawRes = await fetch(fileEntry.raw_url);
      if (rawRes.ok) {
        rawContent = await rawRes.text();
      }
    } catch {
      throw new GitHubSyncError('No se pudo descargar el contenido completo del Gist.');
    }
  }

  const validated = parseAndValidateTabsJson(rawContent);
  if (!validated.ok) {
    throw new GitHubSyncError(
      `El archivo remoto tiene un formato inválido: ${validated.errors.join(' ')}`,
    );
  }

  return {
    tabs: validated.tabs,
    updatedAt: data.updated_at ?? new Date().toISOString(),
  };
}

/**
 * Combina tablaturas locales y remotas por ID conservando la versión con `updatedAt` más reciente.
 */
export function mergeTabsByLatestUpdatedAt(
  localTabs: TabDocument[],
  remoteTabs: TabDocument[],
): TabDocument[] {
  const byId = new Map<string, TabDocument>();
  for (const tab of localTabs) {
    byId.set(tab.id, tab);
  }
  for (const remote of remoteTabs) {
    const existing = byId.get(remote.id);
    if (!existing) {
      byId.set(remote.id, remote);
      continue;
    }
    const localTime = Date.parse(existing.metadata.updatedAt) || 0;
    const remoteTime = Date.parse(remote.metadata.updatedAt) || 0;
    if (remoteTime >= localTime) {
      byId.set(remote.id, remote);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const tb = Date.parse(b.metadata.updatedAt) || 0;
    const ta = Date.parse(a.metadata.updatedAt) || 0;
    return tb - ta;
  });
}
