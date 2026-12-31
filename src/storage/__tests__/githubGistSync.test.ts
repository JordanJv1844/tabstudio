import { describe, expect, it } from 'vitest';
import { createInitialSampleTabs } from '../../data/sampleTabs';
import {
  mapGitHubHttpError,
  mergeTabsByLatestUpdatedAt,
} from '../githubGistSync';

describe('githubGistSync', () => {
  it('merges local and remote tabs keeping the newest updatedAt per ID', () => {
    const [base] = createInitialSampleTabs();

    const localOlder = {
      ...base,
      metadata: { ...base.metadata, title: 'Versión vieja', updatedAt: '2026-01-01T10:00:00.000Z' },
    };
    const remoteNewer = {
      ...base,
      metadata: { ...base.metadata, title: 'Versión nueva', updatedAt: '2026-01-02T10:00:00.000Z' },
    };
    const localOnly = {
      ...base,
      id: 'local-only-tab',
      metadata: { ...base.metadata, title: 'Solo local', updatedAt: '2026-01-01T12:00:00.000Z' },
    };
    const remoteOnly = {
      ...base,
      id: 'remote-only-tab',
      metadata: { ...base.metadata, title: 'Solo nube', updatedAt: '2026-01-03T12:00:00.000Z' },
    };

    const merged = mergeTabsByLatestUpdatedAt(
      [localOlder, localOnly],
      [remoteNewer, remoteOnly],
    );

    expect(merged).toHaveLength(3);
    expect(merged.find((t) => t.id === base.id)?.metadata.title).toBe('Versión nueva');
    expect(merged.find((t) => t.id === 'local-only-tab')).toBeDefined();
    expect(merged.find((t) => t.id === 'remote-only-tab')).toBeDefined();
  });

  it('maps 401, 403, and 404 errors to clear Spanish messages', () => {
    expect(mapGitHubHttpError(401, 'upload').message).toContain('401');
    expect(mapGitHubHttpError(403, 'upload').message).toContain('gist');
    expect(mapGitHubHttpError(404, 'download').message).toContain('404');
  });
});
