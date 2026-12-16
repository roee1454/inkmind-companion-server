import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { durationMsOf, waveformOf } from './voice-waveform.rules.js';

const exec = promisify(execFile);

/** The rate the level samples are decoded at: plenty for a waveform and a duration, cheap to read. */
const LEVEL_RATE = 8000;

export interface VoiceNoteFiles {
  /** Ogg Opus, mono: the only format WhatsApp shows as a voice note (`voice: true`). Only when asked for. */
  ogg?: Buffer;
  /** AAC in MP4, mono: plays everywhere, including iPhone, which cannot play WhatsApp's Ogg Opus. */
  m4a: Buffer;
  durationMs: number;
  /** Bar heights 0..100, oldest sound first. */
  waveform: number[];
}

/**
 * Reads a recording in any format ffmpeg knows (WhatsApp's Ogg Opus, the app's AAC or WebM) once and writes what a
 * voice note needs: a copy every player can play, its length and its waveform, and when `forWhatsApp` the Ogg Opus copy
 * to send. Files go through a temporary folder because MP4 cannot be read from or written to a pipe. Throws when ffmpeg
 * cannot read the input or is not installed.
 */
export async function encodeVoiceNote(
  input: Buffer,
  opts: { forWhatsApp: boolean },
): Promise<VoiceNoteFiles> {
  const dir = await mkdtemp(join(tmpdir(), 'voice-'));
  try {
    const source = join(dir, 'in');
    const ogg = join(dir, 'voice.ogg');
    const m4a = join(dir, 'voice.m4a');
    const pcm = join(dir, 'levels.raw');
    await writeFile(source, input);
    const audio = ['-map', '0:a:0', '-vn', '-ac', '1'];
    await exec(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-y',
        '-i',
        source,
        ...(opts.forWhatsApp
          ? [
              ...audio,
              '-ar',
              '48000',
              '-c:a',
              'libopus',
              '-b:a',
              '24k',
              '-application',
              'voip',
              ogg,
            ]
          : []),
        ...audio,
        '-c:a',
        'aac',
        '-b:a',
        '48k',
        '-movflags',
        '+faststart',
        m4a,
        ...audio,
        '-ar',
        String(LEVEL_RATE),
        '-f',
        's16le',
        pcm,
      ],
      { timeout: 60_000, maxBuffer: 1024 * 1024 },
    );
    const raw = await readFile(pcm);
    const samples = new Int16Array(
      raw.buffer,
      raw.byteOffset,
      Math.floor(raw.byteLength / 2),
    );
    return {
      ...(opts.forWhatsApp ? { ogg: await readFile(ogg) } : {}),
      m4a: await readFile(m4a),
      durationMs: durationMsOf(samples.length, LEVEL_RATE),
      waveform: waveformOf(samples),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
