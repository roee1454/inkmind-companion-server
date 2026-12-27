import { AuthorizePageService } from './authorize-page.service.js';

const script = (html: string) => /<script>([\s\S]*)<\/script>/.exec(html)![1]!;

describe('AuthorizePageService', () => {
  const page = new AuthorizePageService();
  const params = {
    client_id: 'c',
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    state: 's',
  };

  it('ships scripts that parse', () => {
    for (const html of [
      page.request('Claude', params),
      page.returning(),
      page.refused(),
    ])
      expect(() => new Function(script(html))).not.toThrow();
  });

  it('keeps a client name from closing the script or reaching the page as markup', () => {
    const html = page.request('</script><img src=x onerror=alert(1)>', params);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).not.toContain('<img src=x');
  });

  it('offers both accesses and chooses neither for the member', () => {
    const steps = script(page.request('Claude', params));
    expect(steps).toContain("option('staff')");
    expect(steps).toContain("option('read')");
    expect(steps).not.toContain(' checked');
  });

  it('has no way to sign in on a request that cannot be trusted', () => {
    const html = page.refused();
    expect(html).not.toContain('/auth/google/start');
    expect(html).not.toContain('<button');
  });

  it('serves only its own two typefaces', () => {
    expect(page.font('heebo.ttf')!.length).toBeGreaterThan(0);
    expect(page.font('../authorize.js')).toBeNull();
  });
});
