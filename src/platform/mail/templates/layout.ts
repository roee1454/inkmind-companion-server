import { html, type SafeHtml } from '@nestjs/mail';

/** Shared Hebrew RTL shell for transactional mail. Interpolated values are escaped by `html`. */
export function mailLayout(params: {
  title: string;
  heading: string;
  body: SafeHtml;
  footer: string;
}): SafeHtml {
  return html`<!DOCTYPE html>
    <html lang="he" dir="rtl">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${params.title}</title>
      </head>
      <body
        style="margin:0;padding:0;background-color:#f7f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"
      >
        <table
          role="presentation"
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
                width="100%"
                border="0"
                cellspacing="0"
                cellpadding="0"
                style="max-width:520px;background-color:#ffffff;border-radius:16px;"
              >
                <tr>
                  <td
                    style="padding:28px 32px 20px 32px;border-bottom:1px solid #f0f0f2;"
                  >
                    <span style="font-size:18px;font-weight:800;color:#111113;"
                      >Inkmind CRM</span
                    >
                  </td>
                </tr>
                <tr>
                  <td style="padding:32px 32px 28px 32px;">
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
                    style="padding:20px 32px 24px 32px;background-color:#fafafb;border-top:1px solid #f0f0f2;"
                  >
                    <p
                      style="margin:0;font-size:12px;line-height:1.5;color:#8e8e93;"
                    >
                      ${params.footer}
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
    <p style="margin:0;font-size:13px;line-height:1.5;word-break:break-all;">
      <a href="${url}" style="color:#2563eb;text-decoration:underline;"
        >${url}</a
      >
    </p>`;
}
