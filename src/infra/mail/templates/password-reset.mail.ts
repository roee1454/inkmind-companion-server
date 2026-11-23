import { html, type MailContent } from '@nestjs/mail';
import { linkBlock, mailLayout } from './layout.js';

export interface PasswordResetMailParams {
  name: string;
  resetUrl: string;
}

export function passwordResetMail({
  name,
  resetUrl,
}: PasswordResetMailParams): MailContent {
  const recipient = name.trim() || 'משתמש';
  return {
    subject: 'איפוס סיסמה - Inkmind CRM',
    html: mailLayout({
      title: 'איפוס סיסמה',
      heading: 'איפוס סיסמה',
      body: html`<p
          style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#3a3a3c;"
        >
          שלום ${recipient},
        </p>
        <p
          style="margin:0 0 28px 0;font-size:15px;line-height:1.6;color:#3a3a3c;"
        >
          התקבלה בקשה לאיפוס הסיסמה לחשבון שלך. אם לא ביקשת זאת, אפשר להתעלם
          מהודעה זו.
        </p>
        ${linkBlock('בחירת סיסמה חדשה', resetUrl)}`,
      footer:
        'הקישור תקף לשעה אחת ופועל פעם אחת בלבד. ההודעה נשלחה אוטומטית ממערכת Inkmind CRM.',
    }),
    text: [
      `שלום ${recipient},`,
      '',
      'התקבלה בקשה לאיפוס הסיסמה לחשבון שלך ב-Inkmind CRM.',
      'לבחירת סיסמה חדשה, לחץ על הקישור הבא:',
      resetUrl,
      '',
      'הקישור תקף לשעה אחת ופועל פעם אחת בלבד. אם לא ביקשת זאת, אפשר להתעלם מהודעה זו.',
    ].join('\n'),
    headers: { 'Auto-Submitted': 'auto-generated' },
  };
}
