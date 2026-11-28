import { loginCodeMail } from './login-code.mail.js';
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
      loginCodeMail({ name: '', code: '123456', validMinutes: 10 }).text,
    ).toContain('שלום משתמש');
  });

  it('shows the code in the text, the subject and the HTML, with its lifetime', () => {
    const mail = loginCodeMail({
      name: 'Dana',
      code: '042917',
      validMinutes: 10,
    });
    expect(mail.subject).toContain('042917');
    expect(mail.text).toContain('042917');
    expect(String(mail.html)).toContain('042917');
    expect(mail.text).toContain('10 דקות');
  });
});
