import type { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import type { Env } from '../../../platform/config/env.schema.js';
import { SimulationTokenGuard } from './simulation-token.guard.js';

const TOKEN = 'a'.repeat(40);
const context = (token?: string) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ headers: { 'x-simulation-token': token } }),
    }),
  }) as ExecutionContext;
const guard = (configured?: string) =>
  new SimulationTokenGuard({
    get: () => configured,
  } as unknown as ConfigService<Env, true>);

describe('SimulationTokenGuard', () => {
  it('answers 404 where the token is not configured', () => {
    expect(() => guard().canActivate(context(TOKEN))).toThrowError(
      expect.objectContaining({ status: 404 }),
    );
  });

  it('answers 401 for a missing or wrong token', () => {
    expect(() => guard(TOKEN).canActivate(context())).toThrowError(
      expect.objectContaining({ status: 401 }),
    );
    expect(() =>
      guard(TOKEN).canActivate(context('b'.repeat(40))),
    ).toThrowError(expect.objectContaining({ status: 401 }));
  });

  it('lets the right token through', () => {
    expect(guard(TOKEN).canActivate(context(TOKEN))).toBe(true);
  });
});
