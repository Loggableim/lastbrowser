import { describe, expect, it } from 'vitest';
import { releaseNotesBetween } from '../src/renderer/release-notes.js';

describe('offline versioned release notes', () => {
  it('includes published 0.1.58 through 0.1.60 changes in every UI language', () => {
    for (const locale of ['en', 'de', 'it', 'es', 'fr', 'pt-BR', 'ru', 'ja'] as const) {
      const notes = releaseNotesBetween({ fromVersion: '0.1.57', toVersion: '0.1.60' }, locale);
      expect(notes.map(entry => entry.version)).toEqual(['0.1.58', '0.1.59', '0.1.60']);
      expect(notes.every(entry => entry.changes.length > 0 && entry.changes.every(change => change.trim().length > 12))).toBe(true);
      if (locale !== 'en') expect(notes[2].changes).not.toEqual(releaseNotesBetween({fromVersion:'0.1.59',toVersion:'0.1.60'}, 'en')[0].changes);
    }
  });

  it('provides actual 0.1.62 notes for an upgrade in every shipped language', () => {
    const english = releaseNotesBetween({ fromVersion: '0.1.61', toVersion: '0.1.62' }, 'en')[0].changes;
    for (const locale of ['en', 'de', 'it', 'es', 'fr', 'pt-BR', 'ru', 'ja'] as const) {
      const notes = releaseNotesBetween({ fromVersion: '0.1.61', toVersion: '0.1.62' }, locale);
      expect(notes).toHaveLength(1);
      expect(notes[0].version).toBe('0.1.62');
      expect(notes[0].changes).toHaveLength(3);
      expect(notes[0].changes.every(change => change.trim().length > 20)).toBe(true);
      if (locale !== 'en') expect(notes[0].changes).not.toEqual(english);
    }
  });

  it('provides actual 0.1.64 notes for an upgrade in every shipped language', () => {
    const english = releaseNotesBetween({ fromVersion: '0.1.63', toVersion: '0.1.64' }, 'en')[0].changes;
    for (const locale of ['en', 'de', 'it', 'es', 'fr', 'pt-BR', 'ru', 'ja'] as const) {
      const notes = releaseNotesBetween({ fromVersion: '0.1.63', toVersion: '0.1.64' }, locale);
      expect(notes).toHaveLength(1);
      expect(notes[0].version).toBe('0.1.64');
      expect(notes[0].changes).toHaveLength(3);
      expect(notes[0].changes.every(change => change.trim().length > 20)).toBe(true);
      if (locale !== 'en') expect(notes[0].changes).not.toEqual(english);
    }
  });

  it('provides actual 0.1.63 notes for an upgrade in every shipped language', () => {
    const english = releaseNotesBetween({ fromVersion: '0.1.62', toVersion: '0.1.63' }, 'en')[0].changes;
    for (const locale of ['en', 'de', 'it', 'es', 'fr', 'pt-BR', 'ru', 'ja'] as const) {
      const notes = releaseNotesBetween({ fromVersion: '0.1.62', toVersion: '0.1.63' }, locale);
      expect(notes).toHaveLength(1);
      expect(notes[0].version).toBe('0.1.63');
      expect(notes[0].changes).toHaveLength(3);
      expect(notes[0].changes.every(change => change.trim().length > 20)).toBe(true);
      if (locale !== 'en') expect(notes[0].changes).not.toEqual(english);
    }
  });
  it('includes the new beta.3 features in every UI language after beta.2', () => {
    for (const locale of ['en', 'de', 'it', 'es', 'fr', 'pt-BR', 'ru', 'ja'] as const) {
      const notes = releaseNotesBetween({ fromVersion: '0.1.57-beta.2', toVersion: '0.1.57-beta.3' }, locale);
      expect(notes.map(entry => entry.version)).toEqual(['0.1.57-beta.3']);
      expect(notes[0].changes).toHaveLength(6);
      expect(notes[0].changes.every(change => change.trim().length > 20)).toBe(true);
      expect(notes[0].changes.some(change => change.includes('40'))).toBe(true);
      expect(notes[0].changes.some(change => change.includes('8'))).toBe(true);
    }
  });
  it('returns localized notes only for versions inside the upgrade range', () => {
    const notes = releaseNotesBetween({ fromVersion: '0.1.45', toVersion: '0.1.46' }, 'de');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ version: '0.1.46' });
    expect(notes[0].changes[0]).toContain('Zen Mode');
  });

  it('covers a multi-version jump with the available current release notes', () => {
    const notes = releaseNotesBetween({ fromVersion: '0.1.42', toVersion: '0.1.46' }, 'en');
    expect(notes.map((entry) => entry.version)).toEqual(['0.1.46']);
    expect(notes[0].changes).toContain('Fixed Quickchat startup on Windows.');
  });

  it('shows notes for the confirmed target when the original version is unknown', () => {
    expect(releaseNotesBetween({ fromVersion: null, toVersion: '0.1.46' }, 'de')).toHaveLength(1);
    expect(releaseNotesBetween({ fromVersion: null, toVersion: '0.1.53' }, 'de').map(entry => entry.version))
      .toEqual(['0.1.53']);
    expect(releaseNotesBetween({ fromVersion: null, toVersion: '0.1.54' }, 'de')).toEqual([{
      version: '0.1.54',
      changes: ['Lastbrowser wurde auf Version 0.1.54 aktualisiert.']
    }]);
  });

  it('shows the published release notes for the 0.1.53 upgrade seen in P-003', () => {
    const notes = releaseNotesBetween({ fromVersion: '0.1.52', toVersion: '0.1.53' }, 'en');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ version: '0.1.53' });
    expect(notes[0].changes).toContain('First-run setup no longer blocks the sidebar or top navigation.');
  });

  it('shows an honest update confirmation when the real upgrade has no bundled release notes', () => {
    expect(releaseNotesBetween({ fromVersion: '0.1.53', toVersion: '0.1.54' }, 'de')).toEqual([{
      version: '0.1.54',
      changes: ['Lastbrowser wurde auf Version 0.1.54 aktualisiert.']
    }]);
  });

  it('does not fabricate notes for an unknown or non-upgrade range', () => {
    expect(releaseNotesBetween({ fromVersion: '0.1.46', toVersion: '0.1.45' }, 'en')).toEqual([]);
    expect(releaseNotesBetween({ fromVersion: 'unknown', toVersion: '0.1.46' }, 'en')).toEqual([]);
  });

  it('shows only the new localized notes for a 0.1.46 to 0.1.47 upgrade', () => {
    const notes = releaseNotesBetween({ fromVersion: '0.1.46', toVersion: '0.1.47' }, 'de');
    expect(notes.map(entry => entry.version)).toEqual(['0.1.47']);
    expect(notes[0].changes[0]).toContain('ausgewählten Space');
  });

  it('includes only 0.1.48 changes for an upgrade from 0.1.47 in every UI language', () => {
    for (const locale of ['en', 'de', 'it', 'es', 'fr', 'pt-BR', 'ru', 'ja'] as const) {
      const notes = releaseNotesBetween({ fromVersion: '0.1.47', toVersion: '0.1.48' }, locale);
      expect(notes.map(entry => entry.version)).toEqual(['0.1.48']);
      expect(notes[0].changes).toHaveLength(5);
      expect(notes[0].changes.every(change => change.trim().length > 0)).toBe(true);
    }
  });
});
