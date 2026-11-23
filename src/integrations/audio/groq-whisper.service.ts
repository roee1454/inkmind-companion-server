import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../platform/config/env.schema.js';
import { transcribeAudioWithGroq } from './groq-whisper.js';

/** Speech-to-text for voice notes. Without `GROQ_API_KEY` it answers an empty transcript. */
@Injectable()
export class SpeechToText {
  constructor(private readonly config: ConfigService<Env, true>) {}

  transcribe(audio: Blob, filename: string): Promise<string> {
    return transcribeAudioWithGroq(
      this.config.get('GROQ_API_KEY', { infer: true }),
      audio,
      filename,
    );
  }
}
