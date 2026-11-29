import { html, type MailContent } from '@nestjs/mail';
import { automaticNotice, mailLayout, type MailContext } from './layout.js';

export interface LoginCodeMailParams {
  name: string;
  code: string;
  /** Minutes the code stays valid. */
  validMinutes: number;
}

export function loginCodeMail(
  { name, code, validMinutes }: LoginCodeMailParams,
  context: MailContext,
): MailContent {
  const recipient = name.trim() || 'משתמש';
  return {
    subject: `${code} הוא קוד ההתחברות שלך ל-Inkmind CRM`,
    html: mailLayout(
      {
        title: 'קוד התחברות',
        heading: 'קוד ההתחברות שלך',
        body: html`<p
            style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#3a3a3c;"
          >
            שלום ${recipient}, הזינו את הקוד באפליקציה כדי להתחבר:
          </p>
          <p
            dir="ltr"
            style="margin:0 0 28px 0;text-align:center;font-size:36px;font-weight:800;letter-spacing:10px;color:#111113;"
          >
            ${code}
          </p>
          <p style="margin:0;font-size:15px;line-height:1.6;color:#3a3a3c;">
            אם לא ביקשת להתחבר, אפשר להתעלם מהודעה זו.
          </p>`,
        footer: `הקוד תקף ל-${validMinutes} דקות ופועל פעם אחת בלבד. אין לשתף אותו עם אף אחד.`,
      },
      context,
    ),
    text: [
      `שלום ${recipient},`,
      '',
      `קוד ההתחברות שלך ל-Inkmind CRM: ${code}`,
      '',
      `הקוד תקף ל-${validMinutes} דקות ופועל פעם אחת בלבד. אם לא ביקשת להתחבר, אפשר להתעלם מהודעה זו.`,
      '',
      automaticNotice(context),
    ].join('\n'),
    headers: { 'Auto-Submitted': 'auto-generated' },
  };
}
