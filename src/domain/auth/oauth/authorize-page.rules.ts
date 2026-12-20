/** What the AI app will and will not be able to do, said plainly before a member agrees. Matches the MCP tools. */
const CAN_SEE = [
  'לקוחות: שמות, טלפונים והערות',
  'תורים, פרויקטים והתשלומים שלהם',
  'שיחות הוואטסאפ של הסטודיו עם הלקוחות',
  'צוות הסטודיו, ימי סגירה וחסימות יומן',
  'הגדרות הסטודיו',
];
const CANNOT = [
  'לשנות, למחוק או ליצור לקוחות, תורים ותשלומים',
  'לשלוח הודעות ללקוחות',
  'לגעת בחשבון Google שלכם, או להתחבר לחשבונות אחרים',
];

const list = (items: string[]) => items.map((i) => `<li>${i}</li>`).join('');

const STYLE = `
@font-face{font-family:Heebo;src:url(/v1/oauth/fonts/heebo.ttf);font-weight:100 900;font-display:swap}
@font-face{font-family:"Secular One";src:url(/v1/oauth/fonts/secular-one.ttf);font-display:swap}
:root{--bg:#f5f8fc;--surface:#fff;--subtle:#ebf0f7;--border:#dce3ee;--text:#141b29;--text2:#4f5d75;--brand:#0a1f4d;--on-brand:#fff;--accent:#0f64b8;--accent-bg:#d3ecfc;--danger:#b42318;--ok:#0f6b3a;--ok-bg:#e3f5ea;--no:#7a1f1a;--no-bg:#fdeceb}
@media(prefers-color-scheme:dark){:root{--bg:#06142f;--surface:#0e1b38;--subtle:#14264a;--border:#24375e;--text:#eef3fb;--text2:#b2c0d8;--brand:#dce7f7;--on-brand:#0a1f4d;--accent:#6fbef4;--accent-bg:#0b2b4d;--danger:#ff8a80;--ok:#7be0a4;--ok-bg:#0f2a1c;--no:#ffb4ab;--no-bg:#33161a}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--text);font:16px/1.55 Heebo,system-ui,sans-serif}
main{width:min(100%,420px);background:var(--surface);border:1px solid var(--border);border-radius:24px;padding:28px 24px;box-shadow:0 8px 32px #00000014}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:18px}
.brand img{width:40px;height:40px;border-radius:12px}
.brand span{font:19px "Secular One",Heebo,sans-serif;color:var(--brand)}
.pair{display:none;align-items:center;gap:10px;margin-bottom:18px}
main.first .pair{display:flex}
.pair b{width:48px;height:48px;border-radius:14px;display:grid;place-items:center;font:600 18px Heebo,sans-serif;background:var(--subtle);color:var(--brand);border:1px solid var(--border);overflow:hidden}
.pair b.me{background:var(--brand);color:var(--on-brand);border-color:var(--brand)}
.pair i{flex:1;border-top:2px dashed var(--border)}
h1{font:24px/1.25 "Secular One",Heebo,sans-serif;color:var(--brand);margin:0 0 8px;font-weight:400}
p{margin:0 0 16px;color:var(--text2)}
button,a.btn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:52px;font:inherit;font-weight:600;border-radius:12px;border:1.5px solid var(--brand);background:var(--brand);color:var(--on-brand);cursor:pointer;text-decoration:none;transition:opacity .15s}
button:focus-visible,a.btn:focus-visible,.link:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
button:disabled{opacity:.5;cursor:default}
button.s{background:transparent;color:var(--text);border-color:var(--border);margin-top:8px}
button.g{background:#fff;color:#1f1f1f;border:1px solid #747775;font-weight:500}
.e{color:var(--danger);min-height:22px;font-size:14px;margin:4px 0 0}
.who{display:flex;align-items:center;gap:10px;border:1px solid var(--border);border-radius:14px;padding:10px 12px;margin-bottom:16px}
.who .av{width:36px;height:36px;border-radius:50%;background:var(--accent-bg);color:var(--brand);display:grid;place-items:center;font-weight:700;flex:none}
.who div{min-width:0;flex:1}.who b{display:block}.who small{display:block;color:var(--text2);font-size:13px;overflow-wrap:anywhere}
.link{background:none;border:0;color:var(--accent);height:auto;width:auto;padding:4px;font-size:14px;font-weight:500}
.box{border-radius:14px;padding:14px 16px;margin-bottom:12px}
.box h2{font:600 15px Heebo,sans-serif;margin:0 0 8px}.box ul{margin:0;padding:0 18px 0 0}.box li{margin:2px 0;font-size:15px}
.ok{background:var(--ok-bg)}.ok h2{color:var(--ok)}.no{background:var(--no-bg)}.no h2{color:var(--no)}
.fine{font-size:13px;color:var(--text2);margin:4px 0 16px}
.done{display:grid;place-items:center;width:72px;height:72px;border-radius:50%;background:var(--ok-bg);color:var(--ok);font-size:36px;margin:8px auto 18px}
.center{text-align:center}p:empty{display:none}
@media(prefers-reduced-motion:no-preference){main{animation:in .25s ease-out}}@keyframes in{from{opacity:0;transform:translateY(6px)}}
`;

const G_ICON =
  '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';

/**
 * The page a member sees when an AI app asks for access, in two screens: who is asking and sign in with Google, then
 * what the app can and cannot do and the approval. Google sends the browser back to the same page at
 * `/oauth/authorize/return`, where the request is read from `sessionStorage` (pass `null` for both arguments to serve
 * that page). The client name is chosen by whoever registered the client, so it only ever reaches the page as text.
 */
export function authorizePage(
  client: string | null,
  paramsJson: string | null,
): string {
  const params = (paramsJson ?? 'null').replace(/</g, '\\u003c');
  const name = JSON.stringify(client).replace(/</g, '\\u003c');
  const can = JSON.stringify(list(CAN_SEE));
  const cannot = JSON.stringify(list(CANNOT));
  const gIcon = JSON.stringify(G_ICON);
  return `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>חיבור עוזר AI · INKMIND</title>
<link rel="icon" href="/icon-192.png?v=2">
<style>${STYLE}</style></head><body><main id="m" class="first">
<div class="brand"><img src="/icon-192.png?v=2" alt=""><span>INKMIND Tattoos</span></div>
<div class="pair" aria-hidden="true"><b id="pc"></b><i></i><b class="me">I</b></div>
<h1 id="t"></h1><p id="d"></p>
<div id="f"></div><p class="e" id="e" role="alert"></p>
</main><script>
let P=${params},C=${name};const CAN=${can},CANNOT=${cannot},GI=${gIcon};let jwt='';
const $=id=>document.getElementById(id),S=sessionStorage,KEY='inkmind-oauth';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api=async(path,body,auth)=>{const r=await fetch('/v1'+path,{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+auth}:{})},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.errors?.[0]?.message||j.detail||j.message||'משהו השתבש. נסו שוב.');return j};
const view=(first,t,d,html)=>{$('m').className=first?'first':'';$('pc').textContent=(C||'?').trim().charAt(0).toUpperCase();$('t').textContent=t;$('d').textContent=d;$('f').innerHTML=html;$('e').textContent=''};
const err=m=>{$('e').textContent=m};
const busy=async(b,fn)=>{b.disabled=true;try{await fn()}catch(x){err(x.message)}finally{b.disabled=false}};
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
const from=()=>{try{const u=new URL(P.redirect_uri);return['localhost','127.0.0.1','[::1]'].includes(u.hostname)?'הבקשה הגיעה מהמחשב שלכם (שורת פקודה).':'הבקשה הגיעה מ-'+u.hostname+'.'}catch(x){return''}};
const deny=()=>{const u=new URL(P.redirect_uri);u.searchParams.set('error','access_denied');if(P.state)u.searchParams.set('state',P.state);location.href=u.toString()};
const startGoogle=b=>busy(b,async()=>{const v=b64(crypto.getRandomValues(new Uint8Array(32)));const ch=b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));S.setItem(KEY,JSON.stringify({v,P,C}));const r=await api('/auth/google/start',{codeChallenge:ch,returnTo:'oauth'});location.href=r.url});
const REASONS={cancelled:'ההתחברות בוטלה.'};
const DEAD={not_invited:['החשבון הזה לא רשום בסטודיו','אם יש לכם חשבון אחר שהוזמן, נסו אותו. אחרת, בקשו הזמנה ממנהל הסטודיו.'],account_inactive:['החשבון הזה אינו פעיל','בקשו ממנהל הסטודיו להפעיל אותו, או נסו חשבון אחר.'],email_not_verified:['האימייל בחשבון Google לא אומת','אמתו אותו ב-Google, או נסו חשבון אחר.']};
function dead(t,d){view(false,t,d,'<button id="b">כניסה עם חשבון אחר</button><button id="c" class="s"></button>');$('c').textContent='ביטול וחזרה ל-'+C;$('b').onclick=()=>startGoogle($('b'));$('c').onclick=deny}
function askGoogle(msg){view(true,C+' מבקש להתחבר לסטודיו',from()+' כדי לאשר צריך להתחבר עם חשבון Google של הסטודיו. זה לא נותן ל-'+C+' שום גישה לחשבון Google שלכם.','<button id="b" class="g">'+GI+'המשך עם Google</button><p class="fine center" style="margin-top:12px">רק בעלים ומנהלים של הסטודיו יכולים לחבר עוזר.</p>');
if(msg)err(msg);$('b').onclick=()=>startGoogle($('b'))}
async function back(q){const st=JSON.parse(S.getItem(KEY)||'null');S.removeItem(KEY);history.replaceState(null,'',location.pathname);
if(!st){view(false,'הבקשה פגה','עברו יותר מדי דקות, או שהדף נפתח בדפדפן אחר. חזרו לעוזר ולחצו התחברות שוב.','');return}
P=st.P;C=st.C;
const er=q.get('error');
if(er){if(DEAD[er])dead(...DEAD[er]);else askGoogle(REASONS[er]||'ההתחברות עם Google לא הצליחה. נסו שוב.');return}
view(false,'מתחברים…','','');
try{const s=await api('/auth/google/exchange',{code:q.get('code'),codeVerifier:st.v});if(!s.staff.isAdmin){jwt='';dead('רק מנהלים יכולים לחבר עוזר','העוזר רואה את כל לקוחות הסטודיו, ולכן החיבור שמור לבעלים ולמנהלים. בקשו ממנהל לבצע את החיבור או להעניק לכם הרשאת ניהול.');return}jwt=s.accessToken;consent(s.staff)}catch(x){askGoogle(x.message)}}
function consent(u){view(false,'לאשר ל-'+C+' לקרוא את נתוני הסטודיו?','',
'<div class="who"><span class="av"></span><div><b></b><small></small></div><button class="link" id="sw">החלפה</button></div>'+
'<div class="box ok"><h2>'+esc(C)+' יוכל לראות</h2><ul>'+CAN+'</ul></div>'+
'<div class="box no"><h2>'+esc(C)+' לא יוכל</h2><ul>'+CANNOT+'</ul></div>'+
'<p class="fine">הוא פועל בשמכם. המידע שהוא קורא עובר לספק ה-AI ונשמר לפי מדיניות הפרטיות שלו. הגישה תקפה 90 יום, ואפשר לנתק אותה בכל רגע באפליקציה: הגדרות › עוזרי AI.</p>'+
'<button id="b">אישור וחיבור</button><button id="c" class="s">ביטול</button>');
const w=document.querySelector('.who');w.querySelector('.av').textContent=(u.name||'?').trim().charAt(0);w.querySelector('b').textContent=u.name||'';w.querySelector('small').textContent=u.email||'';
$('sw').onclick=()=>startGoogle($('sw'));
$('b').onclick=()=>busy($('b'),async()=>{const r=await api('/oauth/authorize/approve',P,jwt);done(r.redirectUrl)});
$('c').onclick=deny}
function done(url){view(false,C+' מחובר','','<div class="done" aria-hidden="true">✓</div><a class="btn" id="go"></a><p class="fine center" style="margin-top:12px">אם לא קרה כלום, הכפתור פותח את '+esc(C)+'. אפשר גם לסגור את הלשונית.</p>');
$('m').classList.add('center');$('d').textContent='חוזרים ל-'+C+' אוטומטית…';$('go').textContent='חזרה ל-'+C;$('go').href=url;setTimeout(()=>{location.href=url},1500)}
const Q=new URLSearchParams(location.search);if(Q.has('code')||Q.has('error'))back(Q);else askGoogle();
</script></body></html>`;
}

/** Shown instead of the sign-in when the request cannot be trusted, so nothing is redirected. */
export function errorPage(): string {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>INKMIND</title><style>${STYLE}</style></head><body><main><div class="brand"><img src="/icon-192.png?v=2" alt=""><span>INKMIND</span></div><h1>בקשת החיבור אינה תקינה</h1><p>חזרו לעוזר ונסו להתחבר שוב.</p></main></body></html>`;
}
