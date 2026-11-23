import { transcribeAudioWithGroq } from './groq-whisper.js';

const KEY = 'gsk_test_key_123';
const blob = () => new Blob(['fake-audio-bytes'], { type: 'audio/ogg' });

describe('transcribeAudioWithGroq', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns an empty string without an API key', async () => {
    expect(await transcribeAudioWithGroq(undefined, blob())).toBe('');
  });

  it('transcribes audio and returns trimmed Hebrew text', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        text: '  היי אני רוצה לתאם קעקוע פיין ליין קטן   ',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    expect(await transcribeAudioWithGroq(KEY, blob())).toBe(
      'היי אני רוצה לתאם קעקוע פיין ליין קטן',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.groq.com/openai/v1/audio/transcriptions',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: `Bearer ${KEY}` },
      }),
    );
  });

  it('handles API errors gracefully and returns an empty string', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => 'Unauthorized',
      }),
    );
    expect(await transcribeAudioWithGroq(KEY, blob())).toBe('');
  });
});
