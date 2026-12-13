import { describe, expect, it, vi } from 'vitest';
import { InboundMediaService } from './inbound-media.service.js';
import { determineMediaCategory } from './inbound-media.rules.js';

const setup = () => {
  const attachMedia = vi.fn(async () => {});
  const create = vi.fn(async () => {});
  const svc = new InboundMediaService(
    {} as never,
    {} as never,
    { forBot: async () => ({ id: 'appt1' }) } as never,
    { attachMedia } as never,
    { attachToAppointment: async () => {} } as never,
    { create } as never,
  );
  const send = (type: string) =>
    svc.linkToAppointment(
      {
        id: 'msg1',
        type: type as never,
        body: '',
        mediaCategory: determineMediaCategory(type, 'AWAIT_HEALTH_NOTICE', ''),
      },
      'cust1',
      { id: 'conv1', state: 'AWAIT_HEALTH_NOTICE' } as never,
    );
  return { attachMedia, create, send };
};

describe('InboundMediaService.linkToAppointment in the health declaration step', () => {
  it('files a photo as the declaration and asks staff to check it, without marking it signed', async () => {
    const { attachMedia, create, send } = setup();
    await send('image');
    expect(attachMedia).toHaveBeenCalledWith(
      'appt1',
      'health_declaration',
      expect.any(String),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'warning',
        link: '/conversations/conv1',
      }),
    );
  });

  it('files a voice note, sticker or video as a reference, and tells nobody it is a declaration', async () => {
    for (const type of ['audio', 'sticker', 'video']) {
      const { attachMedia, create, send } = setup();
      await send(type);
      expect(attachMedia).toHaveBeenCalledWith(
        'appt1',
        'reference',
        expect.any(String),
      );
      expect(create).not.toHaveBeenCalled();
    }
  });
});
