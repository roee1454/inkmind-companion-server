/*
 * The steps of the connect page: who is asking and the sign-in with Google, then what the assistant may do, then done.
 * `REQUEST` (the client's request and its name, or null on the way back from Google), `ICONS` and `Ink` are put before
 * this by AuthorizePageService. A client chooses its own name, so it reaches the page as text only (`say`, `escape`).
 */
const $ = (id) => document.getElementById(id);
const KEY = 'inkmind-oauth';
let { params, client } = REQUEST;
let session = '';

const MAY = {
  staff: {
    title: 'נציג צוות',
    lead: 'עובד באפליקציה בשמכם, כמו איש צוות.',
    button: 'חיבור כנציג צוות',
    done: 'מחובר כנציג צוות',
    yes: [
      'מחליט על בקשות: הערכת מחיר, העברה לייעוץ, אישור מועד ומקדמה',
      'שולח ללקוחות הודעות וואטסאפ אמיתיות',
      'קובע, מזיז ומבטל תורים, ומעדכן לקוחות ופרויקטים',
      'רואה את כל מה שבצפייה בלבד',
    ],
    no: ['לא משנה הגדרות סטודיו ולא מנהל את הצוות'],
  },
  read: {
    title: 'צפייה בלבד',
    lead: 'רואה את נתוני הסטודיו ועונה לכם עליהם.',
    button: 'חיבור לצפייה בלבד',
    done: 'מחובר לצפייה בלבד',
    yes: [
      'רואה לקוחות, כולל הצהרות בריאות',
      'רואה תורים, פרויקטים ותשלומים',
      'רואה את שיחות הוואטסאפ של הסטודיו',
    ],
    no: ['לא משנה כלום ולא שולח הודעות'],
  },
};
/** Failures of Google sign-in that trying the same account again does not solve. */
const DEAD_ENDS = {
  not_invited: [
    'החשבון הזה לא רשום בסטודיו',
    'אם הוזמנתם עם חשבון אחר, נסו אותו. אחרת, בקשו הזמנה ממנהל הסטודיו.',
  ],
  account_inactive: [
    'החשבון הזה אינו פעיל',
    'בקשו ממנהל הסטודיו להפעיל אותו, או נסו חשבון אחר.',
  ],
  email_not_verified: [
    'האימייל בחשבון Google לא אומת',
    'אמתו אותו ב-Google, או נסו חשבון אחר.',
  ],
};

const escape = (s) =>
  String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const say = (error) => ($('error').textContent = error);

/** Shows a step; `icon` makes it a status page, as in the app. */
function show(title, lead, body, icon = '') {
  const first = !$('title').textContent;
  $('status').innerHTML = icon;
  $('title').textContent = title;
  $('lead').textContent = lead;
  $('body').innerHTML = body;
  say('');
  for (const e of document.querySelectorAll('main > *'))
    e.getAnimations().forEach((a) => (a.cancel(), a.play()));
  scrollTo(0, 0);
  if (!first) $('title').focus({ preventScroll: true });
}

async function api(path, body, token) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`/v1${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error(
      answer.errors?.[0]?.message ||
        answer.detail ||
        answer.message ||
        'משהו השתבש. נסו שוב.',
    );
  return answer;
}

/** Runs a button's work with the button off, and says what went wrong under it. */
async function busy(button, work) {
  button.disabled = true;
  say('');
  try {
    await work();
  } catch (e) {
    say(e.message);
  } finally {
    button.disabled = false;
  }
}

const base64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function askedFrom() {
  const { hostname } = new URL(params.redirect_uri);
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
    ? 'הבקשה הגיעה מהמחשב שלכם (שורת פקודה).'
    : `הבקשה הגיעה מ-${hostname}.`;
}

function deny() {
  const url = new URL(params.redirect_uri);
  url.searchParams.set('error', 'access_denied');
  if (params.state) url.searchParams.set('state', params.state);
  location.href = url.toString();
}

const signIn = (button) =>
  busy(button, async () => {
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(verifier),
    );
    sessionStorage.setItem(KEY, JSON.stringify({ verifier, params, client }));
    const { url } = await api('/auth/google/start', {
      codeChallenge: base64url(digest),
      returnTo: 'oauth',
    });
    location.href = url;
  });

function askToSignIn(error) {
  show(
    `${client} מבקש להתחבר לסטודיו`,
    `${askedFrom()} כדי לאשר נכנסים עם חשבון Google של הסטודיו.`,
    `<button id="go" class="google">${ICONS.google}המשך עם Google</button>
     <p class="fine">רק בעלים ומנהלים יכולים לחבר עוזר. החיבור לא נותן ל-${escape(client)} גישה לחשבון Google שלכם.</p>`,
  );
  if (error) say(error);
  $('go').onclick = () => signIn($('go'));
}

function deadEnd(title, lead) {
  show(
    title,
    lead,
    `<button id="go">כניסה עם חשבון אחר</button><button id="cancel" class="quiet">ביטול וחזרה ל-${escape(client)}</button>`,
    ICONS.user,
  );
  $('go').onclick = () => signIn($('go'));
  $('cancel').onclick = deny;
}

const option = (access) => {
  const { title, lead, yes, no } = MAY[access];
  const line = (icon, kind) => (text) =>
    `<li class="${kind}">${icon}<span>${text}</span></li>`;
  return `<div class="option"><label><input type="radio" name="access" value="${access}"><span><b>${title}</b><small>${lead}</small></span></label>
    <div class="more"><ul>${yes.map(line(ICONS.check, 'yes')).join('')}${no.map(line(ICONS.close, 'no')).join('')}</ul></div></div>`;
};

function consent(member) {
  show(
    `מה ${client} יוכל לעשות?`,
    '',
    `<div class="who" data-floor><span class="avatar">${escape((member.name || '?').trim().charAt(0))}</span>
       <div><strong>${escape(member.name || '')}</strong><small><bdi>${escape(member.email || '')}</bdi></small></div>
       <button id="switch" class="quiet">החלפה</button></div>
     <fieldset><legend class="hidden">מה ${escape(client)} יוכל לעשות</legend>${option('staff')}${option('read')}</fieldset>
     <button id="go">אישור וחיבור</button><button id="cancel" class="quiet">ביטול</button>
     <p class="fine">כל פעולה נרשמת על שמכם. המידע עובר לספק ה-AI ונשמר לפי מדיניות הפרטיות שלו. הגישה ל-90 יום, ואפשר לנתק בכל רגע באפליקציה: הגדרות › עוזרי AI.</p>`,
  );
  $('switch').onclick = () => signIn($('switch'));
  $('cancel').onclick = deny;
  const chosen = () => document.querySelector('[name=access]:checked')?.value;
  for (const input of document.querySelectorAll('[name=access]'))
    input.onchange = () => {
      say('');
      $('go').textContent = MAY[chosen()].button;
    };
  // Nothing is chosen in advance: acting for a member is something they say, not something they miss.
  $('go').onclick = () => {
    const access = chosen();
    if (!access) return say(`בחרו קודם מה ${client} יוכל לעשות.`);
    return busy($('go'), async () => {
      const { redirectUrl } = await api(
        '/oauth/authorize/approve',
        { ...params, access },
        session,
      );
      connected(redirectUrl, access);
    });
  };
}

function connected(url, access) {
  document.body.classList.add('poured');
  curtain.pour();
  show(
    `${client} ${MAY[access].done}`,
    `חוזרים ל-${client}…`,
    `<a id="go" class="button">חזרה ל-${escape(client)}</a><p class="fine">אם לא קרה כלום, לחצו על הכפתור. אפשר גם לסגור את הלשונית.</p>`,
    ICONS.check,
  );
  $('go').href = url;
  setTimeout(() => (location.href = url), 2000);
}

/** Back from Google: the request was kept in this tab before leaving. */
async function comeBack(query) {
  const kept = JSON.parse(sessionStorage.getItem(KEY) || 'null');
  sessionStorage.removeItem(KEY);
  history.replaceState(null, '', location.pathname);
  if (!kept) {
    show(
      'הבקשה פגה',
      'עברו יותר מדי דקות, או שהדף נפתח בדפדפן אחר. חזרו לעוזר ולחצו התחברות שוב.',
      '',
      ICONS.clock,
    );
    return;
  }
  ({ params, client } = kept);
  const error = query.get('error');
  if (DEAD_ENDS[error]) return deadEnd(...DEAD_ENDS[error]);
  if (error)
    return askToSignIn(
      error === 'cancelled'
        ? 'ההתחברות בוטלה.'
        : 'ההתחברות עם Google לא הצליחה. נסו שוב.',
    );
  show('מתחברים…', '', ICONS.squiggle);
  try {
    const { staff, accessToken } = await api('/auth/google/exchange', {
      code: query.get('code'),
      codeVerifier: kept.verifier,
    });
    if (!staff.isAdmin)
      return deadEnd(
        'רק מנהלים יכולים לחבר עוזר',
        'העוזר רואה את כל לקוחות הסטודיו, ולכן החיבור שמור לבעלים ולמנהלים. בקשו ממנהל לחבר אותו, או לתת לכם הרשאת ניהול.',
      );
    session = accessToken;
    consent(staff);
  } catch (e) {
    askToSignIn(e.message);
  }
}

const query = new URLSearchParams(location.search);
if (query.has('code') || query.has('error') || !params) comeBack(query);
else askToSignIn();
