import { describe, expect, it } from 'vitest';
import { authorizePage, errorPage } from './authorize-page.rules.js';

const script = (html: string) => /<script>([\s\S]*)<\/script>/.exec(html)![1];

describe('authorizePage', () => {
  const params = JSON.stringify({
    client_id: 'c',
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    state: 's',
  });

  it('ships a script that parses', () => {
    expect(
      () => new Function(script(authorizePage('Claude', params))),
    ).not.toThrow();
    expect(() => new Function(script(authorizePage(null, null)))).not.toThrow();
  });

  it('keeps a client name from closing the script or reaching the page as markup', () => {
    const html = authorizePage('</script><img src=x onerror=alert(1)>', params);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toContain('<img src=x');
  });

  it('no longer offers a code by email', () => {
    expect(authorizePage('Claude', params)).not.toContain('/auth/code');
  });

  it('serves an error page without a script', () => {
    expect(errorPage()).not.toContain('<script');
  });
});
