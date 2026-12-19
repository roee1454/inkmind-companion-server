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
  'לראות סיסמאות, או להתחבר לחשבונות אחרים',
];

const list = (items: string[]) => items.map((i) => `<li>${i}</li>`).join('');

const STYLE = `
@font-face{font-family:Heebo;src:url(/v1/oauth/fonts/heebo.ttf);font-weight:100 900;font-display:swap}
@font-face{font-family:"Secular One";src:url(/v1/oauth/fonts/secular-one.ttf);font-display:swap}
:root{--bg:#f5f8fc;--surface:#fff;--subtle:#ebf0f7;--border:#dce3ee;--text:#141b29;--text2:#4f5d75;--brand:#0a1f4d;--on-brand:#fff;--accent:#1273d1;--accent-bg:#d3ecfc;--danger:#b42318;--ok:#0f6b3a;--ok-bg:#e3f5ea;--no:#7a1f1a;--no-bg:#fdeceb}
@media(prefers-color-scheme:dark){:root{--bg:#06142f;--surface:#0e1b38;--subtle:#14264a;--border:#24375e;--text:#eef3fb;--text2:#b2c0d8;--brand:#dce7f7;--on-brand:#0a1f4d;--accent:#6fbef4;--accent-bg:#0b2b4d;--danger:#ff8a80;--ok:#7be0a4;--ok-bg:#0f2a1c;--no:#ffb4ab;--no-bg:#33161a}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--text);font:16px/1.55 Heebo,system-ui,sans-serif}
main{width:min(100%,420px);background:var(--surface);border:1px solid var(--border);border-radius:24px;padding:28px 24px;box-shadow:0 8px 32px #0a1f4d14}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:20px}
.brand img{width:44px;height:44px;border-radius:12px}
.brand span{font:20px "Secular One",Heebo,sans-serif;color:var(--brand);letter-spacing:.02em}
.steps{display:flex;gap:6px;margin-bottom:20px}.steps i{flex:1;height:4px;border-radius:2px;background:var(--border)}.steps i.on{background:var(--accent)}
h1{font:24px/1.25 "Secular One",Heebo,sans-serif;color:var(--brand);margin:0 0 8px;font-weight:400}
p{margin:0 0 16px;color:var(--text2)}
button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
button{width:100%;height:52px;font:inherit;font-weight:600;border-radius:12px;border:1.5px solid transparent;background:var(--brand);color:var(--on-brand);cursor:pointer;transition:opacity .15s}
button:disabled{opacity:.5;cursor:default}button.s{background:transparent;color:var(--text);border-color:var(--border);margin-top:8px}
.e{color:var(--danger);min-height:22px;font-size:14px;margin:4px 0 0}
.box{border-radius:14px;padding:14px 16px;margin-bottom:12px}
.box h2{font:600 15px Heebo,sans-serif;margin:0 0 8px}.box ul{margin:0;padding:0 18px 0 0}.box li{margin:2px 0;font-size:15px}
.ok{background:var(--ok-bg)}.ok h2{color:var(--ok)}.no{background:var(--no-bg)}.no h2{color:var(--no)}
.fine{font-size:13px;color:var(--text2);margin:4px 0 16px}
@media(prefers-reduced-motion:no-preference){main{animation:in .25s ease-out}}@keyframes in{from{opacity:0;transform:translateY(6px)}}
`;

/**
 * The page a member sees when an AI app asks for access: sign in with Google, then read and approve. Google sends the
 * browser back to the same page at `/oauth/authorize/return`, where the request is read from `sessionStorage`
 * (pass `null` for both arguments to serve that page).
 */
export function authorizePage(
  client: string | null,
  paramsJson: string | null,
): string {
  const params = (paramsJson ?? 'null').replace(/</g, '\\u003c');
  const name = JSON.stringify(client).replace(/</g, '\\u003c');
  const can = JSON.stringify(list(CAN_SEE));
  const cannot = JSON.stringify(list(CANNOT));
  return `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>חיבור עוזר AI · INKMIND</title>
<link rel="icon" href="/icon-192.png?v=2">
<style>${STYLE}</style></head><body><main>
<div class="brand"><img src="/icon-192.png?v=2" alt=""><span>INKMIND</span></div>
<div class="steps" aria-hidden="true"><i class="on" id="s1"></i><i id="s2"></i><i id="s3"></i></div>
<h1 id="t"></h1><p id="d"></p>
<div id="f"></div><p class="e" id="e" role="alert"></p>
</main><script>
let P=${params},C=${name};const CAN=${can},CANNOT=${cannot};let jwt='';
const $=id=>document.getElementById(id),S=sessionStorage,KEY='inkmind-oauth';
const step=n=>[1,2,3].forEach(i=>$('s'+i).classList.toggle('on',i<=n));
const api=async(path,body,auth)=>{const r=await fetch('/v1'+path,{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+auth}:{})},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.errors?.[0]?.message||j.detail||j.message||'משהו השתבש. נסו שוב.');return j};
const view=(n,t,d,html)=>{step(n);$('t').textContent=t;$('d').textContent=d;$('f').innerHTML=html;$('e').textContent=''};
const err=m=>{$('e').textContent=m};
const busy=async(b,fn)=>{b.disabled=true;try{await fn()}catch(x){err(x.message)}finally{b.disabled=false}};
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
const REASONS={cancelled:'ההתחברות בוטלה.',not_invited:'החשבון הזה לא רשום בסטודיו.',account_inactive:'החשבון הזה אינו פעיל.',email_not_verified:'כתובת האימייל של חשבון Google לא אומתה.'};
function askGoogle(msg){view(1,'התחברות לאישור החיבור',C+' מבקש גישה לנתוני הסטודיו. כדי לאשר, התחברו עם חשבון Google של הסטודיו.','<button id="b">התחברות עם Google</button>');
if(msg)err(msg);
$('b').onclick=()=>busy($('b'),async()=>{const v=b64(crypto.getRandomValues(new Uint8Array(32)));const ch=b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));S.setItem(KEY,JSON.stringify({v,P,C}));const r=await api('/auth/google/start',{codeChallenge:ch,returnTo:'oauth'});location.href=r.url})}
async function back(q){const st=JSON.parse(S.getItem(KEY)||'null');S.removeItem(KEY);history.replaceState(null,'',location.pathname);
if(!st){view(1,'הבקשה פגה','חזרו לעוזר ונסו להתחבר שוב.','');return}
P=st.P;C=st.C;
if(q.get('error')){askGoogle(REASONS[q.get('error')]||'ההתחברות עם Google לא הצליחה. נסו שוב.');return}
view(1,'מתחברים…','','');
try{const s=await api('/auth/google/exchange',{code:q.get('code'),codeVerifier:st.v});if(!s.staff.isAdmin){view(2,'אין הרשאה','רק בעלים ומנהלים של הסטודיו יכולים לחבר עוזר AI. בקשו ממנהל לבצע את החיבור.','');return}jwt=s.accessToken;consent(s.staff.name)}catch(x){askGoogle(x.message)}}
function consent(n){view(3,'לאשר ל-'+C+' גישה?','שלום '+n+', זה מה שחשוב לדעת לפני שמאשרים.',
'<div class="box ok"><h2>'+C+' יוכל לקרוא</h2><ul>'+CAN+'</ul></div>'+
'<div class="box no"><h2>'+C+' לא יוכל</h2><ul>'+CANNOT+'</ul></div>'+
'<p class="fine">העוזר פועל בשמך ובתפקיד שלך. המידע שהוא קורא עובר לספק ה-AI ונשמר לפי מדיניות הפרטיות שלו. הגישה תקפה 90 יום, ואפשר לנתק אותה בכל רגע באפליקציה: הגדרות › עוזרי AI.</p>'+
'<button id="b">אישור וחיבור</button><button id="c" class="s">ביטול</button>');
$('b').onclick=()=>busy($('b'),async()=>{const r=await api('/oauth/authorize/approve',P,jwt);location.href=r.redirectUrl});
$('c').onclick=()=>{const u=new URL(P.redirect_uri);u.searchParams.set('error','access_denied');if(P.state)u.searchParams.set('state',P.state);location.href=u.toString()}}
const Q=new URLSearchParams(location.search);if(Q.has('code')||Q.has('error'))back(Q);else askGoogle();
</script></body></html>`;
}

/** Shown instead of the sign-in when the request cannot be trusted, so nothing is redirected. */
export function errorPage(): string {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>INKMIND</title><style>${STYLE}</style></head><body><main><div class="brand"><img src="/icon-192.png?v=2" alt=""><span>INKMIND</span></div><h1>בקשת החיבור אינה תקינה</h1><p>חזרו לעוזר ונסו להתחבר שוב.</p></main></body></html>`;
}
