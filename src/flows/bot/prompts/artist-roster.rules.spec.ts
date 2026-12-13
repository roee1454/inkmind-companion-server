import { describe, expect, it } from 'vitest';
import { formatArtistRoster, resolveArtistId } from './artist-roster.rules.js';

const roee = { id: 'staff_1', name: 'רואי חיילי' };
const dor = { id: 'staff_2', name: 'דור חיילי' };

describe('formatArtistRoster', () => {
  it('lists every artist with the id the tools need, and keeps the choice', () => {
    const block = formatArtistRoster([roee, dor]);
    expect(block).toContain('- רואי חיילי [staffId: staff_1]');
    expect(block).toContain('- דור חיילי [staffId: staff_2]');
    expect(block).toContain('אל תקרא שוב ל-suggest_artists');
  });

  it('tells the bot a lone artist is not a choice', () => {
    const block = formatArtistRoster([roee]);
    expect(block).toContain('אמן פעיל אחד בלבד');
    expect(block).toContain('אל תשאל את הלקוח עם מי');
  });

  it('is empty without artists', () => {
    expect(formatArtistRoster([])).toBe('');
  });
});

describe('resolveArtistId', () => {
  it('accepts the id', () => {
    expect(resolveArtistId([roee, dor], 'staff_2')).toBe('staff_2');
  });

  it('maps a name the model passed in place of the id', () => {
    expect(resolveArtistId([roee, dor], 'רואי חיילי')).toBe('staff_1');
    expect(resolveArtistId([roee, dor], 'רואי')).toBe('staff_1');
  });

  it('refuses an ambiguous or unknown reference', () => {
    expect(resolveArtistId([roee, dor], 'חיילי')).toBeNull();
    expect(resolveArtistId([roee, dor], 'מישהו')).toBeNull();
    expect(resolveArtistId([roee, dor], ' ')).toBeNull();
  });
});
