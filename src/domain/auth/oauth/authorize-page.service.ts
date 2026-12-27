import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';

const FONTS = ['heebo.ttf', 'secular-one.ttf'];

const read = (file: string) =>
  readFileSync(join(import.meta.dirname, 'page', file));

/** Google's own mark, in the colours its branding rules ask for. */
const GOOGLE =
  '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const SQUIGGLE =
  '<svg class="squiggle" viewBox="0 0 72 16" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" aria-hidden="true"><path pathLength="100" d="M4 8q8-9 16 0t16 0 16 0 16 0"/></svg>';

/** JSON for inside a `<script>`: a client's name must not be able to close it. */
const inScript = (value: unknown) =>
  JSON.stringify(value).replace(/</g, '\\u003c');

/**
 * The page a member sees when an AI app asks to connect, in the look of the app's own sign-in screens (`page/`). It
 * goes out as one document: the page's policy lets it load nothing but the two typefaces and the icon of this server.
 */
@Injectable()
export class AuthorizePageService {
  private readonly css = read('page.css').toString();
  private readonly ink = read('ink.js').toString();
  private readonly steps = read('authorize.js').toString();
  private readonly logo = / d="([^"]+)"/.exec(read('logo.svg').toString())![1];
  private readonly icons: Record<string, string> = {
    ...(JSON.parse(read('icons.json').toString()) as Record<string, string>),
    google: GOOGLE,
    squiggle: SQUIGGLE,
  };

  /** The first step: who is asking, and the sign-in with Google. */
  request(client: string, params: object): string {
    return this.connect({ client, params });
  }

  /** Where Google sends the browser back to; the page kept the request in `sessionStorage` before leaving. */
  returning(): string {
    return this.connect({ client: null, params: null });
  }

  /** Shown when the request cannot be trusted, so nothing is redirected and nobody is asked to sign in. */
  refused(): string {
    return this.page(
      '<h1>בקשת החיבור אינה תקינה</h1><p id="lead">חזרו לעוזר ונסו להתחבר שוב.</p>',
      '',
      this.icons.alert,
    );
  }

  font(file: string): Buffer | null {
    return FONTS.includes(file) ? read(join('fonts', file)) : null;
  }

  private connect(request: object): string {
    return this.page(
      '<h1 id="title" tabindex="-1"></h1><p id="lead"></p><div id="body"></div><p id="error" role="alert"></p>',
      `const REQUEST=${inScript(request)},ICONS=${inScript(this.icons)};\n${this.steps}`,
    );
  }

  private page(main: string, script: string, status = ''): string {
    return `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#0a1f4d" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#12306b" media="(prefers-color-scheme: dark)">
<title>חיבור עוזר AI · INKMIND</title>
<link rel="icon" href="/icon-192.png?v=2">
<style>${this.css}</style></head><body>
<canvas id="canvas" aria-hidden="true"></canvas>
<div id="ink"><div id="mark" role="img" aria-label="INKMIND Tattoos"></div></div>
<main><div id="status" aria-hidden="true">${status}</div>${main}</main>
<script>${this.ink}
const curtain = new Ink.Curtain({
  canvas: document.getElementById('canvas'),
  top: document.getElementById('ink'),
  mark: document.getElementById('mark'),
  floor: () => document.querySelector('[data-floor], main button, main .button'),
  logo: ${inScript(this.logo)},
  arrived: location.pathname.endsWith('/return'),
});
${script}</script></body></html>`;
  }
}
