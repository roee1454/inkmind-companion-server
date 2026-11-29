import { MailLogoService } from './mail-logo.service.js';

const PNG = Buffer.from('studio-logo');

function service(options: {
  logoKey?: string | null;
  object?: { body: Buffer; contentType: string } | null;
  storageFails?: boolean;
}) {
  const prisma = {
    settings: {
      findFirst: async () => ({ logoKey: options.logoKey ?? null }),
    },
  };
  const storage = {
    get: async () => {
      if (options.storageFails) throw new Error('storage down');
      return options.object ?? null;
    },
  };
  return new MailLogoService(prisma as never, storage as never);
}

describe('MailLogoService', () => {
  it("sends the studio's own logo inline when it uploaded one", async () => {
    const logo = await service({
      logoKey: 'logos/a.png',
      object: { body: PNG, contentType: 'image/png' },
    }).attachment();
    expect(logo).toMatchObject({ cid: 'logo', contentType: 'image/png' });
    expect(logo.content).toBe(PNG);
  });

  it.each([
    ['has no logo', { logoKey: null }],
    [
      'has a logo that is gone from storage',
      { logoKey: 'logos/a.png', object: null },
    ],
    [
      'has a logo of a type mail clients cannot show',
      {
        logoKey: 'logos/a.png',
        object: { body: PNG, contentType: 'image/svg+xml' },
      },
    ],
    ['cannot reach storage', { logoKey: 'logos/a.png', storageFails: true }],
  ])('sends the app logo when the studio %s', async (_case, options) => {
    const logo = await service(options).attachment();
    expect(logo).toMatchObject({ cid: 'logo', contentType: 'image/png' });
    expect(Buffer.isBuffer(logo.content)).toBe(true);
    expect((logo.content as Buffer).subarray(1, 4).toString()).toBe('PNG');
  });
});
