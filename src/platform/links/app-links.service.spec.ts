import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import { AppLinksService } from './app-links.service.js';

const links = (appUrl: string) =>
  new AppLinksService({ get: () => appUrl } as unknown as ConfigService<
    Env,
    true
  >);

describe('AppLinksService', () => {
  it('builds links on the app host and tolerates a trailing slash', () => {
    expect(links('https://app.inkmind.test/').invite('abc')).toBe(
      'https://app.inkmind.test/invite?token=abc',
    );
  });

  it('links to a project’s page', () => {
    expect(links('https://a.test/').project('p1')).toBe(
      'https://a.test/projects/p1',
    );
  });

  it('encodes the token', () => {
    expect(links('https://a.test').invite('a b&c')).toBe(
      'https://a.test/invite?token=a%20b%26c',
    );
  });
});
