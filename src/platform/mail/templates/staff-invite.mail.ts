import { html, type MailContent } from '@nestjs/mail';
import { linkBlock, mailLayout } from './layout.js';

export interface StaffInviteMailParams {
  name: string;
  inviteUrl: string;
}

export function staffInviteMail({
  name,
  inviteUrl,
}: StaffInviteMailParams): MailContent {
  const recipient = name.trim() || 'איש צוות';
  return {
    subject: 'הזמנה להצטרפות לצוות הסטודיו - Inkmind CRM',
    html: mailLayout({
      title: 'הזמנה להצטרפות לצוות הסטודיו',
      heading: 'הוזמנת להצטרף לצוות הסטודיו!',
      body: html`<p
          style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#3a3a3c;"
        >
          שלום ${recipient},
        </p>
        <p
          style="margin:0 0 28px 0;font-size:15px;line-height:1.6;color:#3a3a3c;"
        >
          מנהל הסטודיו הזמין אותך להצטרף למערכת הניהול והתיאום של Inkmind.
          באמצעות הקישור תוכל להגדיר סיסמה אישית, שעות פעילות ולסנכרן את יומן
          העבודה שלך.
        </p>
        ${linkBlock('הצטרפות לצוות', inviteUrl)}`,
      footer: 'הזמנה זו תקפה ל-7 ימים ונשלחה אוטומטית ממערכת Inkmind CRM.',
    }),
    text: [
      'הוזמנת להצטרף לצוות הסטודיו ב-Inkmind CRM',
      '',
      `שלום ${recipient},`,
      'מנהל הסטודיו הזמין אותך להצטרף לצוות המערכת.',
      'באמצעות הקישור תוכל להגדיר סיסמה אישית, שעות פעילות ולסנכרן את יומן העבודה שלך.',
      '',
      'להשלמת תהליך ההצטרפות, לחץ על הקישור הבא:',
      inviteUrl,
      '',
      'לתשומת לבך: קישור זה הינו אישי ותקף למשך 7 ימים.',
      '',
      'הודעה זו נשלחה אוטומטית ממערכת Inkmind CRM.',
    ].join('\n'),
    headers: { 'Auto-Submitted': 'auto-generated' },
  };
}
