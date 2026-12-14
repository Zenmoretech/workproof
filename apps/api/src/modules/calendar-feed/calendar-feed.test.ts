import { describe, expect, it } from 'vitest';
import { fold, icsText, toIcs } from './calendar-feed.service';

describe('iCalendar output (RFC 5545)', () => {
  it('escapes backslashes, semicolons, commas and new lines', () => {
    expect(icsText('a\\b; c, d\ne')).toBe('a\\\\b\\; c\\, d\\ne');
  });

  it('folds long lines at 75 bytes without splitting a character', () => {
    const line = `SUMMARY:${'வேலை '.repeat(20)}`;
    const folded = fold(line).split('\r\n');
    expect(folded.length).toBeGreaterThan(1);
    expect(folded.every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(folded.slice(1).every((l) => l.startsWith(' '))).toBe(true);
    expect(folded.map((l, i) => (i ? l.slice(1) : l)).join('')).toBe(line);
  });

  it('writes one event per job with UTC times', () => {
    const ics = toIcs('Test Co', [
      {
        uid: 'j1@workproof',
        start: new Date('2030-01-07T03:30:00Z'),
        end: new Date('2030-01-07T05:30:00Z'),
        stamp: new Date('2030-01-01T00:00:00Z'),
        summary: 'J-1001 Pump check',
        location: '',
        description: 'Lakeside',
        url: 'https://app.example/go/job/j1',
      },
    ]);
    expect(ics).toContain('DTSTART:20300107T033000Z');
    expect(ics).toContain('DTEND:20300107T053000Z');
    expect(ics).not.toContain('LOCATION');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});
