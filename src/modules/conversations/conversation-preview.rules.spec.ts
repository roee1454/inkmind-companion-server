import { MAX_PREVIEW, previewOf } from './conversation-preview.rules.js';

// Ported from the old app's tests/integration/conversation-preview.test.ts (pb_hooks/conversation-preview).
const msg = (
  fields: Partial<{
    whatsappMessageId: string;
    type: string;
    body: string | null;
  }> = {},
) => ({ whatsappMessageId: 'wamid.1', type: 'text', body: '', ...fields });

describe('previewOf', () => {
  it('shows the text, with whitespace and line breaks collapsed', () => {
    expect(previewOf(msg({ body: 'היי, רציתי לשאול על קעקוע' }))).toBe(
      'היי, רציתי לשאול על קעקוע',
    );
    expect(previewOf(msg({ body: 'היי!  אפשר\nתמונת השראה?' }))).toBe(
      'היי! אפשר תמונת השראה?',
    );
  });

  it('names media without text', () => {
    expect(previewOf(msg({ type: 'image' }))).toBe('תמונה');
    expect(previewOf(msg({ type: 'audio', body: null }))).toBe('הודעה קולית');
    expect(previewOf(msg({ type: 'video' }))).toBe('סרטון');
    expect(previewOf(msg({ type: 'document' }))).toBe('מסמך');
    expect(previewOf(msg({ type: 'sticker' }))).toBe('מדבקה');
    expect(previewOf(msg({ type: 'location' }))).toBe('מיקום');
  });

  it('prefers the caption over the media label', () => {
    expect(previewOf(msg({ type: 'image', body: 'זה הסקיצה' }))).toBe(
      'זה הסקיצה',
    );
  });

  it('does not replace the line for a staff instruction to the bot or for a reaction', () => {
    expect(
      previewOf(
        msg({
          whatsappMessageId: 'internal_staff_1',
          body: 'תעבירי לשלב המקדמה',
        }),
      ),
    ).toBeNull();
    expect(previewOf(msg({ type: 'reaction', body: '👍' }))).toBeNull();
  });

  it('has nothing to show for an empty message of a type without a label', () => {
    expect(previewOf(msg({ type: 'text', body: '   ' }))).toBeNull();
    expect(previewOf(msg({ type: 'template', body: null }))).toBeNull();
  });

  it('cuts a long message to 140 characters, ending with an ellipsis', () => {
    const preview = previewOf(msg({ body: 'א'.repeat(300) }))!;
    expect(preview).toHaveLength(MAX_PREVIEW);
    expect(preview.endsWith('…')).toBe(true);
    expect(previewOf(msg({ body: 'א'.repeat(140) }))).toHaveLength(140);
  });
});
