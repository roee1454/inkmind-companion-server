import { html, type SafeHtml } from '@nestjs/mail';
import { MAIL_LOGO_CID } from '../branding/mail-logo.service.js';

/** What the service knows about this send and a template cannot: the host the mail leaves from (unset in development). */
export interface MailContext {
  sourceHost?: string;
}

/** The sender name every mail carries, in the header as well as in `From`. */
export const MAIL_BRAND_NAME = 'INKMIND';

/** The one-line notice that closes every mail, in the plain-text part as well. */
export function automaticNotice({ sourceHost }: MailContext): string {
  return sourceHost
    ? `הודעה זו נשלחה אוטומטית מ-${sourceHost}.`
    : 'הודעה זו נשלחה אוטומטית.';
}

function automaticNoticeHtml({ sourceHost }: MailContext): SafeHtml {
  return sourceHost
    ? html`הודעה זו נשלחה אוטומטית מ-<span dir="ltr">${sourceHost}</span>.`
    : html`הודעה זו נשלחה אוטומטית.`;
}

/**
 * Shared Hebrew RTL shell for transactional mail. Interpolated values are escaped by `html`. `dir` and
 * `text-align` are repeated on the body and the cells because several clients ignore the one on `<html>`.
 */
export function mailLayout(
  params: {
    title: string;
    heading: string;
    body: SafeHtml;
    footer: string;
  },
  context: MailContext,
): SafeHtml {
  return html`<!DOCTYPE html>
    <html lang="he" dir="rtl">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${params.title}</title>
      </head>
      <body
        dir="rtl"
        style="margin:0;padding:0;background-color:#f7f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;direction:rtl;text-align:right;"
      >
        <table
          role="presentation"
          dir="rtl"
          width="100%"
          border="0"
          cellspacing="0"
          cellpadding="0"
          style="background-color:#f7f7f8;padding:40px 16px;"
        >
          <tr>
            <td align="center">
              <table
                role="presentation"
                dir="rtl"
                width="100%"
                border="0"
                cellspacing="0"
                cellpadding="0"
                style="max-width:520px;background-color:#ffffff;border-radius:16px;direction:rtl;text-align:right;"
              >
                <tr>
                  <td
                    align="right"
                    style="padding:24px 32px 20px 32px;border-bottom:1px solid #f0f0f2;text-align:right;"
                  >
                    <table
                      role="presentation"
                      dir="rtl"
                      border="0"
                      cellspacing="0"
                      cellpadding="0"
                    >
                      <tr>
                        <td style="padding-left:12px;vertical-align:middle;">
                          <img
                            src="cid:${MAIL_LOGO_CID}"
                            alt="${MAIL_BRAND_NAME}"
                            height="48"
                            style="display:block;height:48px;width:auto;border:0;"
                          />
                        </td>
                        <td style="vertical-align:middle;">
                          <span
                            style="font-size:18px;font-weight:800;letter-spacing:1px;color:#111113;"
                            >${MAIL_BRAND_NAME}</span
                          >
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td
                    align="right"
                    style="padding:32px 32px 28px 32px;text-align:right;"
                  >
                    <h1
                      style="margin:0 0 16px 0;font-size:22px;font-weight:800;color:#111113;line-height:1.3;"
                    >
                      ${params.heading}
                    </h1>
                    ${params.body}
                  </td>
                </tr>
                <tr>
                  <td
                    align="right"
                    style="padding:20px 32px 24px 32px;background-color:#fafafb;border-top:1px solid #f0f0f2;text-align:right;"
                  >
                    <p
                      style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#8e8e93;"
                    >
                      ${params.footer}
                    </p>
                    <p
                      style="margin:0;font-size:12px;line-height:1.5;color:#8e8e93;"
                    >
                      ${automaticNoticeHtml(context)}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>`;
}

/** Call-to-action button plus the raw link for clients that block buttons. */
export function linkBlock(label: string, url: string): SafeHtml {
  return html`<table
      role="presentation"
      border="0"
      cellspacing="0"
      cellpadding="0"
      style="margin:0 0 28px 0;width:100%;"
    >
      <tr>
        <td align="center">
          <a
            href="${url}"
            target="_blank"
            rel="noopener"
            style="display:block;width:100%;box-sizing:border-box;text-align:center;background-color:#111113;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 24px;border-radius:12px;"
            >${label}</a
          >
        </td>
      </tr>
    </table>
    <p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;color:#8e8e93;">
      אם הכפתור אינו נפתח, העתק והדבק את הקישור הבא בדפדפן:
    </p>
    <p
      dir="ltr"
      style="margin:0;font-size:13px;line-height:1.5;word-break:break-all;text-align:right;"
    >
      <a href="${url}" style="color:#2563eb;text-decoration:underline;"
        >${url}</a
      >
    </p>`;
}
