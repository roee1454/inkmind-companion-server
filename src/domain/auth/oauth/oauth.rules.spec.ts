import { describe, expect, it } from 'vitest';
import { connectionName, isAllowedRedirectUri } from './oauth.rules.js';

describe('isAllowedRedirectUri', () => {
  it.each([
    'https://claude.ai/api/mcp/auth_callback',
    'https://chatgpt.com/connector_platform_oauth_redirect',
    'http://localhost:33418/callback',
    'http://127.0.0.1:8080/cb',
  ])('accepts %s', (uri) => expect(isAllowedRedirectUri(uri)).toBe(true));

  it.each([
    'http://evil.example/cb',
    'javascript:alert(1)',
    'myapp://callback',
    'https://claude.ai/cb#frag',
    'not a url',
  ])('rejects %s', (uri) => expect(isAllowedRedirectUri(uri)).toBe(false));
});

describe('connectionName', () => {
  it('names the client and the day', () =>
    expect(connectionName('Claude', new Date(2026, 11, 17))).toBe(
      'Claude · 17.12.26',
    ));
});
