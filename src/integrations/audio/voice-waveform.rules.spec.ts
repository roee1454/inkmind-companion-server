import { describe, expect, it } from 'vitest';
import { durationMsOf, waveformOf } from './voice-waveform.rules.js';

describe('waveformOf', () => {
  it('scales the loudest slice to 100', () => {
    const samples = new Int16Array([100, -100, 1000, -1000, 0, 0, 500, -500]);
    expect(waveformOf(samples, 4)).toEqual([10, 100, 0, 50]);
  });

  it('is all zeros for silence and for an empty recording, with the bar count kept', () => {
    expect(waveformOf(new Int16Array(10), 5)).toEqual([0, 0, 0, 0, 0]);
    expect(waveformOf(new Int16Array(0), 3)).toEqual([0, 0, 0]);
  });

  it('keeps the bar count for a recording shorter than it', () => {
    expect(waveformOf(new Int16Array([1000, 1000]), 4)).toHaveLength(4);
  });
});

describe('durationMsOf', () => {
  it('turns samples into milliseconds', () => {
    expect(durationMsOf(8000 * 3 + 4000, 8000)).toBe(3500);
  });
});
