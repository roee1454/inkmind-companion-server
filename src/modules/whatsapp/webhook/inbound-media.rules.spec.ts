import {
  determineMediaCategory,
  extensionFor,
  extractIntroducedName,
  notificationPreview,
  STATUS_RANK,
  unixSecondsToDate,
} from './inbound-media.rules.js';

describe('Deterministic media classification (inspiration vs. verification)', () => {
  it('returns null for text messages', () => {
    expect(
      determineMediaCategory('text', 'COLLECTING_INFO', 'שלום'),
    ).toBeNull();
    expect(
      determineMediaCategory('text', 'AWAIT_PAYMENT', 'הנה האסמכתא'),
    ).toBeNull();
  });

  it('classifies images during intake stages as inspiration', () => {
    for (const state of [
      'NEW',
      'WANTS_TO_BOOK',
      'WAITLIST',
      'AWAIT_PRICE_OFFER',
      'AWAIT_HEALTH_NOTICE',
    ]) {
      expect(determineMediaCategory('image', state)).toBe('inspiration');
    }
    expect(
      determineMediaCategory('image', 'COLLECTING_INFO', 'משהו כזה על הזרוע'),
    ).toBe('inspiration');
  });

  it('classifies inbound media during AWAIT_PAYMENT as verification (receipt)', () => {
    expect(determineMediaCategory('image', 'AWAIT_PAYMENT')).toBe(
      'verification',
    );
    expect(determineMediaCategory('image', 'AWAIT_PAYMENT', '')).toBe(
      'verification',
    );
  });

  it('classifies documents as verification even during intake stages', () => {
    expect(determineMediaCategory('document', 'COLLECTING_INFO')).toBe(
      'verification',
    );
  });

  it('classifies images with receipt keywords as verification even outside AWAIT_PAYMENT', () => {
    expect(
      determineMediaCategory('image', 'COLLECTING_INFO', 'הנה הקבלה'),
    ).toBe('verification');
    expect(determineMediaCategory('image', 'NEW', 'שילמתי בביט עכשיו')).toBe(
      'verification',
    );
    expect(
      determineMediaCategory('image', 'WANTS_TO_BOOK', 'העברתי את המקדמה'),
    ).toBe('verification');
  });
});

describe('status ranking', () => {
  it('lets a failure outrank every later delivery status', () => {
    expect(STATUS_RANK.failed).toBeGreaterThan(STATUS_RANK.read);
    expect(STATUS_RANK.read).toBeGreaterThan(STATUS_RANK.delivered);
    expect(STATUS_RANK.delivered).toBeGreaterThan(STATUS_RANK.sent);
  });
});

describe('small helpers', () => {
  it('reads Meta timestamps as unix seconds and falls back to now', () => {
    expect(unixSecondsToDate('1683229471').toISOString()).toBe(
      '2023-05-04T19:44:31.000Z',
    );
    expect(
      Math.abs(unixSecondsToDate('garbage').getTime() - Date.now()),
    ).toBeLessThan(1000);
  });

  it('maps known mime types to extensions', () => {
    expect(extensionFor('image/jpeg')).toBe('.jpg');
    expect(extensionFor('audio/ogg; codecs=opus')).toBe('.ogg');
    expect(extensionFor('application/x-weird')).toBe('');
  });

  it('extracts an introduced name only from an explicit introduction', () => {
    expect(
      extractIntroducedName('היי, קוראים לי דנה כהן ואני רוצה קעקוע'),
    ).toBe('דנה כהן');
    expect(extractIntroducedName('שמי נועה')).toBe('נועה');
    expect(extractIntroducedName('אני רוצה קעקוע')).toBeNull();
  });

  it('labels a text-less message for the notification', () => {
    expect(notificationPreview('image', '')).toBe('📷 תמונה');
    expect(notificationPreview('text', 'שלום')).toBe('שלום');
    expect(notificationPreview('video', '')).toBe('קובץ מדיה');
  });
});
