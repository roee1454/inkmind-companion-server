import {
  determineMediaCategory,
  extensionFor,
  extractIntroducedName,
  isAlbumAnnouncement,
  mediaFilingTarget,
  notificationPreview,
  unixSecondsToDate,
} from './inbound-media.rules.js';

describe('Media classification (inspiration vs. verification)', () => {
  it('returns null for text messages', () => {
    expect(determineMediaCategory('text', 'הנה האסמכתא')).toBeNull();
  });
  it('classifies a document or a receipt caption as verification, any other file as inspiration', () => {
    expect(determineMediaCategory('document')).toBe('verification');
    expect(determineMediaCategory('image', 'שילמתי בביט עכשיו')).toBe('verification');
    expect(determineMediaCategory('image', 'משהו כזה על הזרוע')).toBe('inspiration');
    expect(determineMediaCategory('image')).toBe('inspiration');
  });
});

describe('mediaFilingTarget', () => {
  it('files a receipt as a receipt and anything else as a reference', () => {
    expect(mediaFilingTarget('verification')).toBe('receipt');
    expect(mediaFilingTarget('inspiration')).toBe('reference');
    expect(mediaFilingTarget(null)).toBe('reference');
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

describe('Album announcement', () => {
  it('is the unsupported `album` message, and nothing else', () => {
    expect(isAlbumAnnouncement({ type: 'text', platformKind: 'album' })).toBe(true);
    expect(isAlbumAnnouncement({ type: 'text', platformKind: 'edit' })).toBe(false);
    expect(isAlbumAnnouncement({ type: 'image', platformKind: null })).toBe(false);
  });
});
