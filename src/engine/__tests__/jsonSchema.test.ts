import { describe, expect, it } from 'vitest';
import { createInitialSampleTabs } from '../../data/sampleTabs';
import { parseAndValidateTabsJson, serializeTabsToJson } from '../jsonSchema';

describe('jsonSchema', () => {
  it('round-trips TabStudio export payload with schemaVersion 1', () => {
    const samples = createInitialSampleTabs();
    const json = serializeTabsToJson(samples, 'library');
    const result = parseAndValidateTabsJson(json);

    expect(result.ok).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.tabs).toHaveLength(1);
    expect(result.tabs[0].schemaVersion).toBe(1);
    expect(result.tabs[0].metadata.timeSignature).toEqual({ beats: 3, beatValue: 4 });
    expect(result.tabs[0].measures.length).toBeGreaterThan(0);
  });

  it('rejects unsupported schema versions and malformed JSON', () => {
    expect(parseAndValidateTabsJson('{bad json').ok).toBe(false);
    expect(
      parseAndValidateTabsJson(JSON.stringify({ schemaVersion: 99, tabs: [] })).ok,
    ).toBe(false);
  });
});
