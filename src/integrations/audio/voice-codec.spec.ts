import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { encodeVoiceNote } from './voice-codec.js';

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Two seconds of a 440 Hz tone, the second half louder, as an AAC file (what the iPhone app records). */
function tone(): Buffer {
  return execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=1',
    '-filter_complex',
    '[0]volume=0.2[a];[1]volume=1[b];[a][b]concat=n=2:v=0:a=1',
    '-c:a',
    'aac',
    '-f',
    'adts',
    'pipe:1',
  ]);
}

// The image installs ffmpeg (Dockerfile) and so does CI; a laptop without it skips this file.
describe.runIf(hasFfmpeg())('encodeVoiceNote', () => {
  it('makes the WhatsApp copy, the playable copy, the length and the waveform', async () => {
    const out = await encodeVoiceNote(tone(), { forWhatsApp: true });
    expect(out.ogg!.subarray(0, 4).toString()).toBe('OggS');
    expect(out.ogg!.includes(Buffer.from('OpusHead'))).toBe(true);
    expect(out.m4a.subarray(4, 8).toString()).toBe('ftyp');
    expect(out.durationMs).toBeGreaterThan(1900);
    expect(out.durationMs).toBeLessThan(2200);
    expect(out.waveform).toHaveLength(40);
    expect(Math.max(...out.waveform)).toBe(100);
    expect(out.waveform[5]!).toBeLessThan(out.waveform[35]!);
  });

  it('leaves the WhatsApp copy out when the note came from WhatsApp', async () => {
    const out = await encodeVoiceNote(tone(), { forWhatsApp: false });
    expect(out.ogg).toBeUndefined();
  });

  it('throws on bytes that are not audio', async () => {
    await expect(
      encodeVoiceNote(Buffer.from('not audio at all'), { forWhatsApp: true }),
    ).rejects.toThrow();
  });
});
