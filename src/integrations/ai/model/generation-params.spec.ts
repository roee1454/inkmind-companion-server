import { describe, expect, it } from 'vitest';
import { buildGenerationParams } from './generation-params.js';

describe('buildGenerationParams', () => {
  it('passes the temperature and the token cap', () => {
    expect(buildGenerationParams({ temperature: 0.7, maxTokens: 500 })).toEqual(
      { maxOutputTokens: 500, temperature: 0.7 },
    );
  });

  it('clamps temperature to Anthropic range 0..1', () => {
    expect(buildGenerationParams({ temperature: 1.4, maxTokens: null })).toEqual(
      { temperature: 1 },
    );
    expect(buildGenerationParams({ temperature: -1, maxTokens: null })).toEqual(
      { temperature: 0 },
    );
  });

  it('omits maxOutputTokens when maxTokens is null', () => {
    expect(buildGenerationParams({ temperature: 0.4, maxTokens: null })).toEqual(
      { temperature: 0.4 },
    );
  });

  it('omits maxOutputTokens when maxTokens is 0 (unset default, not a real cap)', () => {
    expect(buildGenerationParams({ temperature: 0.4, maxTokens: 0 })).toEqual({
      temperature: 0.4,
    });
  });
});
