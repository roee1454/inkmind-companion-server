/**
 * Groq Whisper Speech-to-Text Pipeline.
 * Transcribes voice messages and audio notes in ~250ms using
 * Groq's high-speed Whisper Large v3 Turbo inference.
 * Supports auto-detection across languages (Hebrew, English, Russian, etc.).
 */

const GROQ_API_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const DEFAULT_MODEL = 'whisper-large-v3-turbo';

const WHISPER_PROMPT =
  'סטודיו קעקועים אינקמיינד, קעקוע, סקיצה, פירסינג, פלאש, פיין ליין, ריאליזם, מקדמה, ביט, פייבוקס, Inkmind Tattoo';

export async function transcribeAudioWithGroq(
  apiKey: string | undefined,
  audio: Blob,
  filename = 'voice_note.ogg',
): Promise<string> {
  if (!apiKey) {
    console.warn(
      '[groq-whisper] GROQ_API_KEY is not configured; skipping audio transcription.',
    );
    return '';
  }

  const formData = new FormData();
  formData.append('file', audio, filename);
  formData.append('model', DEFAULT_MODEL);
  // No `language`: Whisper detects Hebrew, English, Russian, etc. per message.
  formData.append('response_format', 'json');
  formData.append('prompt', WHISPER_PROMPT);

  try {
    const res = await fetch(GROQ_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[groq-whisper] HTTP error ${res.status}: ${errText}`);
      return '';
    }

    const data = (await res.json()) as { text?: string };
    return data.text ? data.text.trim() : '';
  } catch (err) {
    console.error('[groq-whisper] Transcription request failed:', err);
    return '';
  }
}
