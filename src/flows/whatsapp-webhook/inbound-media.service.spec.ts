import { describe, expect, it, vi } from 'vitest';
import { InboundMediaService } from './inbound-media.service.js';
import { determineMediaCategory } from './inbound-media.rules.js';

describe('InboundMediaService.linkToAppointment', () => {
  it('files a customer file under the current appointment, as a receipt or a reference', async () => {
    const attachMedia = vi.fn(async () => {});
    const svc = new InboundMediaService(
      {} as never,
      {} as never,
      { forBot: async () => ({ id: 'appt1' }) } as never,
      { attachMedia } as never,
      { attachToAppointment: async () => {} } as never,
    );
    const send = (type: string, caption = '') =>
      svc.linkToAppointment({ id: 'msg1', type: type as never, body: caption, mediaCategory: determineMediaCategory(type, caption) }, 'cust1');
    await send('image');
    expect(attachMedia).toHaveBeenLastCalledWith('appt1', 'reference', expect.any(String));
    await send('image', 'העברתי בביט');
    expect(attachMedia).toHaveBeenLastCalledWith('appt1', 'receipt', expect.any(String));
  });
});
