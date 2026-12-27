import { reaches, type NotificationReader } from './audience.rules.js';

const reader = (
  level: NotificationReader['level'],
  role: NotificationReader['role'] = 'staff',
): NotificationReader => ({ id: 'me', role, level });

const system = (concerns: string[]) => ({ kind: 'system' as const, concerns });
const whatsApp = (concerns: string[]) => ({
  kind: 'whatsapp_message' as const,
  concerns,
});

describe('reaches', () => {
  it('everything: every notification, whoever it concerns', () => {
    for (const n of [system([]), system(['other']), whatsApp([]), whatsApp(['other'])])
      expect(reaches(reader('everything'), n)).toBe(true);
  });

  it('system: every system notification, and WhatsApp messages only of the reader’s own customers', () => {
    expect(reaches(reader('system'), system(['other']))).toBe(true);
    expect(reaches(reader('system'), system([]))).toBe(true);
    expect(reaches(reader('system'), whatsApp(['me', 'other']))).toBe(true);
    expect(reaches(reader('system'), whatsApp(['other']))).toBe(false);
    expect(reaches(reader('system'), whatsApp([]))).toBe(false);
  });

  it('mine: only what concerns the reader', () => {
    expect(reaches(reader('mine'), system(['me']))).toBe(true);
    expect(reaches(reader('mine'), whatsApp(['other', 'me']))).toBe(true);
    expect(reaches(reader('mine'), system(['other']))).toBe(false);
    expect(reaches(reader('mine'), whatsApp(['other']))).toBe(false);
    expect(reaches(reader('mine'), system([]))).toBe(false);
  });

  it('what concerns nobody in particular concerns the owners and admins', () => {
    for (const role of ['owner', 'admin'] as const) {
      expect(reaches(reader('mine', role), system([]))).toBe(true);
      expect(reaches(reader('mine', role), whatsApp([]))).toBe(true);
      expect(reaches(reader('system', role), whatsApp([]))).toBe(true);
      expect(reaches(reader('mine', role), whatsApp(['other']))).toBe(false);
      expect(reaches(reader('system', role), whatsApp(['other']))).toBe(false);
    }
  });
});
