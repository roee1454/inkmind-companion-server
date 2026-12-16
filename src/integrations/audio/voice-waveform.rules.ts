/** How many bars a voice note's waveform has: about what fits a chat bubble on a phone. */
export const WAVEFORM_BARS = 40;

export function durationMsOf(sampleCount: number, sampleRate: number): number {
  return Math.round((sampleCount / sampleRate) * 1000);
}

/**
 * The loudness of each slice of a recording as a bar height from 0 to 100, scaled so the loudest slice is 100. Each bar
 * is the slice's RMS, so one click does not make a bar tall. A silent or empty recording is all zeros, and a recording
 * shorter than the bar count still has `bars` bars (some empty), so the bubble keeps its shape.
 */
export function waveformOf(
  samples: Int16Array,
  bars = WAVEFORM_BARS,
): number[] {
  const levels = Array.from({ length: bars }, () => 0);
  if (!samples.length) return levels;
  for (let bar = 0; bar < bars; bar++) {
    const from = Math.floor((bar * samples.length) / bars);
    const to = Math.floor(((bar + 1) * samples.length) / bars);
    let sum = 0;
    for (let i = from; i < to; i++) sum += samples[i]! * samples[i]!;
    levels[bar] = to > from ? Math.sqrt(sum / (to - from)) : 0;
  }
  const loudest = Math.max(...levels);
  if (loudest === 0) return levels;
  return levels.map((level) => Math.round((level / loudest) * 100));
}
