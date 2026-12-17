/** The page a member sees when an AI app asks for access: sign in with a mailed code, then approve. */
export function authorizePage(client: string, paramsJson: string): string {
  const params = paramsJson.replace(/</g, '\\u003c');
  const name = JSON.stringify(client).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>חיבור עוזר AI · INKMIND</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f6f4f1;color:#1d1b19;display:grid;place-items:center;min-height:100vh}
main{background:#fff;border-radius:20px;padding:28px;width:min(92vw,380px);box-shadow:0 2px 12px #0001}
h1{font-size:20px;margin:0 0 8px}p{color:#5d584f;line-height:1.5;margin:0 0 16px}
input{width:100%;box-sizing:border-box;font-size:18px;padding:12px;border:1px solid #cfc9c0;border-radius:12px;margin-bottom:12px}
button{width:100%;font-size:16px;padding:13px;border-radius:12px;border:0;background:#1d1b19;color:#fff;cursor:pointer}
button.s{background:#fff;color:#1d1b19;border:1px solid #cfc9c0;margin-top:8px}
.e{color:#b3261e;min-height:20px;font-size:14px;margin:0 0 8px}
</style></head><body><main>
<h1 id="t"></h1><p id="d"></p>
<div id="f"></div><p class="e" id="e" role="alert"></p>
</main><script>
const P=${params},C=${name};let email='',jwt='';
const $=id=>document.getElementById(id);
const api=async(path,body,auth)=>{const r=await fetch('/v1'+path,{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+auth}:{})},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.detail||j.message||'משהו השתבש, נסו שוב.');return j};
const view=(t,d,html)=>{$('t').textContent=t;$('d').textContent=d;$('f').innerHTML=html;$('e').textContent=''};
const err=m=>{$('e').textContent=m};
function askEmail(){view('חיבור '+C+' ל-INKMIND','התחברו עם האימייל שלכם כדי לאשר גישה לנתוני הסטודיו.','<input id="i" type="email" autocomplete="email" placeholder="אימייל" dir="ltr"><button id="b">שליחת קוד</button>');
$('b').onclick=async()=>{email=$('i').value.trim();try{await api('/auth/code',{email});askCode()}catch(x){err(x.message)}}}
function askCode(){view('הקוד נשלח','הזינו את הקוד בן 6 הספרות שנשלח ל-'+email+'.','<input id="i" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" dir="ltr"><button id="b">המשך</button>');
$('b').onclick=async()=>{try{const s=await api('/auth/code/verify',{email,code:$('i').value.trim()});if(!s.staff.isAdmin){view('אין הרשאה','רק מנהלי הסטודיו יכולים לחבר עוזר AI.','');return}jwt=s.accessToken;consent(s.staff.name)}catch(x){err(x.message)}}}
function consent(n){view(C+' מבקש גישה','שלום '+n+'. העוזר יראה את הלקוחות, התורים והתשלומים כמו שאתם רואים, ויפעל בשמכם. אפשר לנתק אותו בכל רגע מההגדרות באפליקציה.','<button id="b">אישור</button><button id="c" class="s">ביטול</button>');
$('b').onclick=async()=>{try{const r=await api('/oauth/authorize/approve',P,jwt);location.href=r.redirectUrl}catch(x){err(x.message)}};
$('c').onclick=()=>{const u=new URL(P.redirect_uri);u.searchParams.set('error','access_denied');if(P.state)u.searchParams.set('state',P.state);location.href=u.toString()}}
askEmail();
</script></body></html>`;
}

/** Shown instead of the sign-in when the request cannot be trusted, so nothing is redirected. */
export function errorPage(): string {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>INKMIND</title></head><body style="font-family:system-ui;padding:32px"><h1>בקשת החיבור אינה תקינה</h1><p>חזרו לעוזר ונסו להתחבר שוב.</p></body></html>`;
}
