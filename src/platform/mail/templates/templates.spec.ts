import { loginCodeMail } from './login-code.mail.js';
import { staffInviteMail } from './staff-invite.mail.js';

const HOST = { sourceHost: 'mail.roee.fyi' };

describe('mail templates', () => {
  it('escapes the recipient name in HTML and keeps the link in both bodies', () => {
    const mail = staffInviteMail(
      {
        name: '<script>alert(1)</script>',
        inviteUrl: 'https://app.test/invite?token=abc',
      },
      HOST,
    );
    expect(String(mail.html)).not.toContain('<script>');
    expect(String(mail.html)).toContain('&lt;script&gt;');
    expect(String(mail.html)).toContain('dir="rtl"');
    expect(String(mail.html)).toContain('https://app.test/invite?token=abc');
    expect(mail.text).toContain('https://app.test/invite?token=abc');
  });

  it('falls back to a generic greeting for a blank name', () => {
    expect(
      staffInviteMail({ name: '  ', inviteUrl: 'https://x.test' }, HOST).text,
    ).toContain('שלום איש צוות');
    expect(
      loginCodeMail({ name: '', code: '123456', validMinutes: 10 }, HOST).text,
    ).toContain('שלום משתמש');
  });

  it('shows the code in the text, the subject and the HTML, with its lifetime', () => {
    const mail = loginCodeMail(
      { name: 'Dana', code: '042917', validMinutes: 10 },
      HOST,
    );
    expect(mail.subject).toContain('042917');
    expect(mail.text).toContain('042917');
    expect(String(mail.html)).toContain('042917');
    expect(mail.text).toContain('10 דקות');
  });

  const both = [
    staffInviteMail({ name: 'Dana', inviteUrl: 'https://x.test' }, HOST),
    loginCodeMail({ name: 'Dana', code: '042917', validMinutes: 10 }, HOST),
  ];

  it.each(both.map((mail) => [mail.subject, mail]))(
    'right-to-left, with the logo and the brand name (%s)',
    (_subject, mail) => {
      const body = String(mail.html);
      expect(body).toContain('<html lang="he" dir="rtl">');
      expect(body).toContain('<body\n        dir="rtl"');
      expect(body).toContain('src="cid:logo"');
      expect(body).toContain('INKMIND');
      expect(body).not.toContain('Inkmind CRM');
    },
  );

  it.each(both.map((mail) => [mail.subject, mail]))(
    'closes with the automatic-mail notice naming the host, in both parts (%s)',
    (_subject, mail) => {
      expect(String(mail.html)).toContain(
        '<span dir="ltr">mail.roee.fyi</span>',
      );
      expect(mail.text).toContain('הודעה זו נשלחה אוטומטית מ-mail.roee.fyi.');
      expect(mail.headers).toMatchObject({
        'Auto-Submitted': 'auto-generated',
      });
    },
  );

  it('still closes with the notice when no host is configured', () => {
    const mail = loginCodeMail(
      { name: 'Dana', code: '042917', validMinutes: 10 },
      {},
    );
    expect(mail.text).toContain('הודעה זו נשלחה אוטומטית.');
    expect(mail.text).not.toContain('מ-');
  });
});
