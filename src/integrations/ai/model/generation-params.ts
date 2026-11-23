export interface GenerationParams {
  maxOutputTokens?: number;
  temperature?: number;
}

/**
 * Sampling parameters for `generateText`. The only model is `SYSTEM_AI_MODEL`, so there is no per-model
 * rule here: temperature is always sent. If Anthropic rejects sampling parameters for a model family
 * (HTTP 400), omit `temperature` here when the model is moved to that family.
 */
export function buildGenerationParams({
  temperature,
  maxTokens,
}: {
  temperature: number;
  maxTokens: number | null;
}): GenerationParams {
  const params: GenerationParams = {};
  // `0` means "no cap" in this app's settings UI (empty input, unset DB default), not
  // "zero tokens" — treat it like null.
  if (maxTokens != null && maxTokens > 0) params.maxOutputTokens = maxTokens;
  // Clamp to Anthropic's 0..1 range — settings saved in the OpenAI era could hold up to 2.
  params.temperature = Math.min(Math.max(temperature, 0), 1);
  return params;
}
