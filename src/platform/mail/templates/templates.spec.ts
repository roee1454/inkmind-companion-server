import { passwordResetMail } from './password-reset.mail.js';
import { staffInviteMail } from './staff-invite.mail.js';

describe('mail templates', () => {
  it('escapes the recipient name in HTML and keeps the link in both bodies', () => {
    const mail = staffInviteMail({
      name: '<script>alert(1)</script>',
      inviteUrl: 'https://app.test/invite?token=abc',
    });
    expect(String(mail.html)).not.toContain('<script>');
    expect(String(mail.html)).toContain('&lt;script&gt;');
    expect(String(mail.html)).toContain('dir="rtl"');
    expect(String(mail.html)).toContain('https://app.test/invite?token=abc');
    expect(mail.text).toContain('https://app.test/invite?token=abc');
  });

  it('falls back to a generic greeting for a blank name', () => {
    expect(
      staffInviteMail({ name: '  ', inviteUrl: 'https://x.test' }).text,
    ).toContain('שלום איש צוות');
    expect(
      passwordResetMail({ name: '', resetUrl: 'https://x.test' }).text,
    ).toContain('שלום משתמש');
  });

  it('states the reset link is single use and short lived', () => {
    expect(
      passwordResetMail({ name: 'Dana', resetUrl: 'https://x.test' }).text,
    ).toContain('שעה אחת');
  });
});
