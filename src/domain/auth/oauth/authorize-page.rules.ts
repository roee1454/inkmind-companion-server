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
label{display:block;font-weight:500;margin-bottom:6px}
input{width:100%;height:52px;font:inherit;font-size:18px;padding:0 14px;border:1.5px solid var(--border);border-radius:12px;background:var(--surface);color:var(--text);margin-bottom:12px}
input:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.otp{display:flex;gap:8px;justify-content:center;direction:ltr;margin-bottom:16px}
.otp input{width:100%;max-width:52px;height:60px;padding:0;margin:0;text-align:center;font:600 26px Heebo,sans-serif;border-radius:12px}
.otp input:focus{border-color:var(--accent)}.otp input.f{border-color:var(--brand)}.otp.bad input{border-color:var(--danger)}
button{width:100%;height:52px;font:inherit;font-weight:600;border-radius:12px;border:1.5px solid transparent;background:var(--brand);color:var(--on-brand);cursor:pointer;transition:opacity .15s}
button:disabled{opacity:.5;cursor:default}button.s{background:transparent;color:var(--text);border-color:var(--border);margin-top:8px}
.e{color:var(--danger);min-height:22px;font-size:14px;margin:4px 0 0}
.box{border-radius:14px;padding:14px 16px;margin-bottom:12px}
.box h2{font:600 15px Heebo,sans-serif;margin:0 0 8px}.box ul{margin:0;padding:0 18px 0 0}.box li{margin:2px 0;font-size:15px}
.ok{background:var(--ok-bg)}.ok h2{color:var(--ok)}.no{background:var(--no-bg)}.no h2{color:var(--no)}
.fine{font-size:13px;color:var(--text2);margin:4px 0 16px}
@media(prefers-reduced-motion:no-preference){main{animation:in .25s ease-out}}@keyframes in{from{opacity:0;transform:translateY(6px)}}
`;

/** The page a member sees when an AI app asks for access: sign in with a mailed code, then read and approve. */
export function authorizePage(client: string, paramsJson: string): string {
  const params = paramsJson.replace(/</g, '\\u003c');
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
const P=${params},C=${name},CAN=${can},CANNOT=${cannot};let email='',jwt='';
const $=id=>document.getElementById(id);
const step=n=>[1,2,3].forEach(i=>$('s'+i).classList.toggle('on',i<=n));
const api=async(path,body,auth)=>{const r=await fetch('/v1'+path,{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+auth}:{})},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.errors?.[0]?.message||j.detail||j.message||'משהו השתבש. נסו שוב.');return j};
const view=(n,t,d,html)=>{step(n);$('t').textContent=t;$('d').textContent=d;$('f').innerHTML=html;$('e').textContent='';const i=$('i');if(i)i.focus()};
const err=m=>{$('e').textContent=m};
const busy=async(b,fn)=>{b.disabled=true;try{await fn()}catch(x){err(x.message)}finally{b.disabled=false}};
function askEmail(){view(1,'התחברות לאישור החיבור',C+' מבקש גישה לנתוני הסטודיו. כדי לאשר, התחברו עם האימייל שלכם ב-INKMIND.','<label for="i">אימייל</label><input id="i" type="email" autocomplete="email" dir="ltr" placeholder="name@studio.com"><button id="b">שליחת קוד לאימייל</button>');
$('b').onclick=()=>busy($('b'),async()=>{email=$('i').value.trim();await api('/auth/code',{email});askCode()})}
function askCode(){view(2,'בדקו את תיבת המייל','שלחנו קוד בן 6 ספרות אל '+email+'. הוא תקף לכמה דקות.','<div class="otp" id="o" role="group" aria-label="קוד בן 6 ספרות">'+[0,1,2,3,4,5].map(n=>'<input inputmode="numeric" maxlength="1" pattern="[0-9]" aria-label="ספרה '+(n+1)+'"'+(n?'':' autocomplete="one-time-code"')+'>').join('')+'</div><button id="b" disabled>המשך</button><button id="c" class="s">אימייל אחר</button>');
const bx=[...document.querySelectorAll('#o input')],val=()=>bx.map(x=>x.value).join('');
const sync=()=>{bx.forEach(x=>x.classList.toggle('f',!!x.value));$('o').classList.remove('bad');$('b').disabled=val().length<6};
const submit=()=>busy($('b'),async()=>{try{const s=await api('/auth/code/verify',{email,code:val()});if(!s.staff.isAdmin){view(2,'אין הרשאה','רק בעלים ומנהלים של הסטודיו יכולים לחבר עוזר AI. בקשו ממנהל לבצע את החיבור.','');return}jwt=s.accessToken;consent(s.staff.name)}catch(x){$('o').classList.add('bad');bx.forEach(b=>b.value='');sync();bx[0].focus();throw x}});
const fill=t=>{const d=t.replace(/\\D/g,'').slice(0,6);bx.forEach((x,k)=>x.value=d[k]||'');sync();(bx[Math.min(d.length,5)]).focus();if(d.length===6)submit()};
bx.forEach((x,k)=>{x.oninput=()=>{if(x.value.length>1)return fill(x.value);x.value=x.value.replace(/\\D/g,'');sync();if(x.value&&k<5)bx[k+1].focus();if(val().length===6)submit()};
x.onkeydown=e=>{if(e.key==='Backspace'&&!x.value&&k>0){bx[k-1].value='';bx[k-1].focus();sync()}else if(e.key==='ArrowLeft'&&k>0)bx[k-1].focus();else if(e.key==='ArrowRight'&&k<5)bx[k+1].focus()};
x.onpaste=e=>{e.preventDefault();fill(e.clipboardData.getData('text'))};x.onfocus=()=>x.select()});
bx[0].focus();$('c').onclick=askEmail;$('b').onclick=submit}
function consent(n){view(3,'לאשר ל-'+C+' גישה?','שלום '+n+', זה מה שחשוב לדעת לפני שמאשרים.',
'<div class="box ok"><h2>'+C+' יוכל לקרוא</h2><ul>'+CAN+'</ul></div>'+
'<div class="box no"><h2>'+C+' לא יוכל</h2><ul>'+CANNOT+'</ul></div>'+
'<p class="fine">העוזר פועל בשמך ובתפקיד שלך. המידע שהוא קורא עובר לספק ה-AI ונשמר לפי מדיניות הפרטיות שלו. הגישה תקפה 90 יום, ואפשר לנתק אותה בכל רגע באפליקציה: הגדרות › עוזרי AI.</p>'+
'<button id="b">אישור וחיבור</button><button id="c" class="s">ביטול</button>');
$('b').onclick=()=>busy($('b'),async()=>{const r=await api('/oauth/authorize/approve',P,jwt);location.href=r.redirectUrl});
$('c').onclick=()=>{const u=new URL(P.redirect_uri);u.searchParams.set('error','access_denied');if(P.state)u.searchParams.set('state',P.state);location.href=u.toString()}}
askEmail();
</script></body></html>`;
}

/** Shown instead of the sign-in when the request cannot be trusted, so nothing is redirected. */
export function errorPage(): string {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>INKMIND</title><style>${STYLE}</style></head><body><main><div class="brand"><img src="/icon-192.png?v=2" alt=""><span>INKMIND</span></div><h1>בקשת החיבור אינה תקינה</h1><p>חזרו לעוזר ונסו להתחבר שוב.</p></main></body></html>`;
}
