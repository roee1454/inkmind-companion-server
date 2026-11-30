// The renderer of the spec. No framework and no network: it reads window.SPEC (the narrative) and
// window.SPEC_GEN (facts extracted from the code) and draws the pages. What a reader decides (scope
// choices, answers to the open questions, the stack matrix) is kept in localStorage and can be
// exported as JSON for the next working session.
(() => {
  const SP = window.SPEC;
  const G = window.SPEC_GEN;

  // --- small helpers ---------------------------------------------------------------------------------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const code = (s) => `<code>${esc(s)}</code>`;
  const num = (n) => Number(n).toLocaleString('he-IL');
  const store = {
    get(k, d) { try { const v = localStorage.getItem('inkspec.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('inkspec.' + k, JSON.stringify(v)); } catch { /* private window: the page still works */ } },
  };
  const toast = (msg) => {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('show'), 2200);
  };
  const copy = async (text, msg = 'הועתק') => {
    try { await navigator.clipboard.writeText(text); }
    catch { const a = document.createElement('textarea'); a.value = text; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }
    toast(msg);
  };
  const download = (name, text) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // --- state -------------------------------------------------------------------------------------------
  const S = {
    aud: store.get('aud', 'dev'),
    theme: store.get('theme', null),
    page: 'overview',
    q: '',
    decisions: store.get('decisions', { reqs: {}, qs: {}, matrix: null }),
    ui: { step: 0, stateTab: 'conversation', state: 'NEW', matrix: false, appPhase: 'all', apiTab: 'routes', entity: 'Appointment', stage: {}, tasks: {} },
  };
  const saveDecisions = () => store.set('decisions', S.decisions);

  const stName = (k) => SP.statusLabels[k] ?? k;
  const chipSt = (k) => `<span class="chip st-${k}">${esc(stName(k))}</span>`;
  const chipId = (id) => `<span class="chip id">${esc(id)}</span>`;
  const reqChip = (id) => `<button class="chip id btnlike" data-act="go" data-page="requirements" data-q="${esc(id)}">${esc(id)}</button>`;
  const reqById = (id) => SP.requirements.find((r) => r.id === id);
  const STAGE_HE = { inquiry: 'פנייה', consultation_scheduled: 'נקבעה פגישת ייעוץ', consultation_done: 'בוצעה פגישת ייעוץ', quoted: 'נשלחה הצעת מחיר', booked: 'נקבע סשן', in_progress: 'בעבודה', completed: 'הושלם', lost: 'אבוד' };
  const DRIVER_HE = { bot: 'הבוט', staff: 'הצוות', customer: 'הלקוח', system: 'המערכת' };

  // --- pages ---------------------------------------------------------------------------------------------
  const PAGES = [
    { id: 'overview', he: 'סקירה', group: 'מבוא', aud: 'both', render: pOverview },
    { id: 'proposal', he: 'הצעה מול מציאות', group: 'מבוא', aud: 'both', render: pProposal },
    { id: 'requirements', he: 'דרישות', group: 'מה המערכת עושה', aud: 'both', render: pRequirements, mount: mReqs },
    { id: 'journey', he: 'מסע הלקוח', group: 'מה המערכת עושה', aud: 'both', render: pJourney },
    { id: 'states', he: 'מצבים ומעברים', group: 'מה המערכת עושה', aud: 'both', render: pStates },
    { id: 'bot', he: 'הבוט', group: 'מה המערכת עושה', aud: 'both', render: pBot },
    { id: 'automation', he: 'אוטומציות', group: 'מה המערכת עושה', aud: 'both', render: pAutomation },
    { id: 'app', he: 'אפליקציית הצוות', group: 'מה המערכת עושה', aud: 'both', render: pApp },
    { id: 'integrations', he: 'אינטגרציות ופריסה', group: 'איך זה בנוי', aud: 'both', render: pIntegrations },
    { id: 'data', he: 'מודל נתונים', group: 'איך זה בנוי', aud: 'dev', render: pData },
    { id: 'api', he: 'API, שגיאות, הגדרות', group: 'איך זה בנוי', aud: 'dev', render: pApi, mount: mApi },
    { id: 'design', he: 'מערכת עיצוב', group: 'איך זה בנוי', aud: 'both', render: pDesign },
    { id: 'quality', he: 'איכות והטמעה', group: 'איכות והחלטות', aud: 'both', render: pQuality },
    { id: 'assessment', he: 'הערכה טכנולוגית', group: 'איכות והחלטות', aud: 'dev', render: pAssessment },
    { id: 'decisions', he: 'החלטות פתוחות', group: 'איכות והחלטות', aud: 'both', render: pDecisions },
    { id: 'agents', he: 'לסוכנים ולמפתחים', group: 'כלים', aud: 'dev', render: pAgents },
  ];
  const visible = (p) => p.aud === 'both' || p.aud === S.aud;

  // --- overview ----------------------------------------------------------------------------------------
  function counts(key, skipNa) {
    const c = { done: 0, partial: 0, none: 0, parked: 0, na: 0 };
    SP.requirements.forEach((r) => { c[r[key]]++; });
    const total = SP.requirements.length - (skipNa ? c.na : 0);
    return { c, total };
  }
  function bar(c, total) {
    return `<div class="bar" role="img" aria-label="התפלגות סטטוס">${['done', 'partial', 'none', 'parked']
      .map((k) => (c[k] ? `<span class="${k}" style="width:${(c[k] / total) * 100}%" title="${stName(k)}: ${c[k]}"></span>` : '')).join('')}</div>`;
  }
  const legend = () => `<div class="legend">${[['done', 'var(--text-success)'], ['partial', '#d9a43a'], ['none', 'var(--text-danger)'], ['parked', 'var(--action-secondary)']]
    .map(([k, col]) => `<span><i style="background:${col}"></i>${stName(k)}</span>`).join('')}</div>`;

  function pOverview() {
    const m = SP.meta;
    const srv = counts('server', true);
    const app = counts('app', true);
    const must = SP.requirements.filter((r) => r.priority === 'must');
    const srvBlock = must.filter((r) => r.server === 'none' || r.server === 'partial');
    const appBlock = must.filter((r) => r.server === 'done' && (r.app === 'none' || r.app === 'partial'));
    const li = (r) => `<li>${reqChip(r.id)} ${esc(r.title)} ${chipSt(r.server === 'done' ? r.app : r.server)}</li>`;
    const areaRows = Object.entries(SP.areas).map(([k, he]) => {
      const rs = SP.requirements.filter((r) => r.area === k);
      const c = (key, st) => rs.filter((r) => r[key] === st).length;
      return `<tr><td>${esc(he)}</td><td>${rs.length}</td><td>${c('server', 'done')}</td><td>${c('server', 'partial')}</td><td>${c('server', 'none')}</td><td>${c('server', 'parked')}</td><td>${rs.filter((r) => r.app === 'done').length}</td><td>${rs.filter((r) => r.app === 'none' || r.app === 'partial').length}</td></tr>`;
    }).join('');
    return `
      <div class="page-head">
        <span class="chip tone-info" style="align-self:start">${esc(m.version)}</span>
        <h1>${esc(m.title)}</h1>
        <p>${esc(m.subtitle)}</p>
        <p class="tiny">${esc(m.client)} · ${esc(m.date)} · מבוסס על: ${esc(m.basedOn)}</p>
      </div>
      <div class="callout"><span>${esc(m.howToRead)}</span></div>

      <section class="section"><h3>מה אנחנו בונים ולמה</h3>
        <div class="grid two">${SP.goals.map((g) => `<div class="card"><h4>${esc(g.title)}</h4><p class="meta">${esc(g.text)}</p></div>`).join('')}</div>
      </section>

      <section class="section"><h3>איפה אנחנו היום</h3>
        <p class="muted">${SP.requirements.length} דרישות, כל אחת עם סטטוס של השרת ושל האפליקציה. הסטטוס נקרא מהקוד, לא מהזיכרון.</p>
        <div class="grid two">
          <div class="card"><h4>השרת</h4>${bar(srv.c, srv.total)}${legend()}<p class="tiny">${srv.c.done} מתוך ${srv.total} קיימות במלואן</p></div>
          <div class="card"><h4>אפליקציית הצוות</h4>${bar(app.c, app.total)}${legend()}<p class="tiny">${app.c.done} מתוך ${app.total} קיימות. כל מסך מלבד כניסה והגדרה עדיין לא נבנה.</p></div>
        </div>
        <div class="callout good"><span><b>המסקנה הראשונה:</b> השרת עושה כמעט כל מה שההצעה מבקשת, ויותר. מה שחסר הוא האפליקציה שבה דור רואה ועונה, ומספר פערים קטנים אבל חשובים בשרת.</span></div>
      </section>

      <section class="section"><h3>מה חוסם שחרור</h3>
        <div class="grid two">
          <div class="card"><h4>בשרת (${srvBlock.length})</h4><ul class="stack" style="margin:0;padding-inline-start:18px">${srvBlock.map(li).join('')}</ul></div>
          <div class="card"><h4>השרת מוכן, חסר מסך (${appBlock.length})</h4><ul class="stack" style="margin:0;padding-inline-start:18px">${appBlock.map(li).join('')}</ul></div>
        </div>
      </section>

      <section class="section"><h3>לפי תחום</h3>
        <div class="table-wrap"><table><thead><tr><th>תחום</th><th>דרישות</th><th>שרת: קיים</th><th>חלקי</th><th>חסר</th><th>הוקפא</th><th>אפליקציה: קיים</th><th>חסר או חלקי</th></tr></thead><tbody>${areaRows}</tbody></table></div>
      </section>

      <section class="section"><h3>עקרונות</h3>
        <div class="card"><ul class="stack" style="margin:0;padding-inline-start:18px">${SP.principles.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>
      </section>

      <section class="section"><h3>מי משתתף</h3>
        <div class="grid">${SP.actors.map((a) => `<div class="card"><div class="row"><h4>${esc(a.name)}</h4><span class="chip">${{ human: 'אדם', system: 'מערכת', external: 'חיצוני' }[a.kind]}</span></div><p class="meta">${esc(a.text)}</p></div>`).join('')}</div>
      </section>

      <section class="section"><h3>תנאים בהצעה שמשפיעים על העבודה</h3>
        <div class="card"><ul class="stack" style="margin:0;padding-inline-start:18px">${SP.proposalTerms.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
      </section>`;
  }

  // --- proposal vs reality -----------------------------------------------------------------------------
  function itemStatus(ids) {
    if (!ids.length) return 'none';
    const st = ids.map((id) => reqById(id)?.server).filter(Boolean);
    if (st.every((s) => s === 'parked')) return 'parked';
    if (st.every((s) => s === 'done' || s === 'na')) return 'done';
    if (st.some((s) => s === 'done' || s === 'partial')) return 'partial';
    return st.some((s) => s === 'parked') ? 'parked' : 'none';
  }
  function pProposal() {
    const all = SP.proposal.flatMap((s) => s.items.map(([id, text]) => ({ id, text, reqs: SP.proposalIndex[id] ?? [] })));
    const tally = { done: 0, partial: 0, none: 0, parked: 0 };
    all.forEach((i) => { tally[itemStatus(i.reqs)]++; });
    const extra = SP.requirements.filter((r) => r.origin !== 'proposal');
    return `
      <div class="page-head"><h1>הצעה מול מציאות</h1>
        <p>כל שורה בהצעה מקושרת לדרישה, והסטטוס נגזר מהשרת. שורה בלי דרישה תופיע כ"חסר".</p></div>
      <div class="grid">
        <div class="tile"><b>${all.length}</b><span>שורות בהצעה</span></div>
        <div class="tile"><b style="color:var(--text-success)">${tally.done}</b><span>קיימות בשרת</span></div>
        <div class="tile"><b style="color:var(--text-warning)">${tally.partial}</b><span>חלקיות</span></div>
        <div class="tile"><b style="color:var(--text-danger)">${tally.none}</b><span>חסרות</span></div>
        <div class="tile"><b style="color:var(--text-brand)">${tally.parked}</b><span>הוקפאו בכוונה</span></div>
        <div class="tile"><b>${extra.length}</b><span>דרישות מעבר להצעה</span></div>
      </div>
      <div class="callout warn"><span>ההצעה מתארת <b>מדידה ושימור</b> (דוחות, מקורות, ימי הולדת) כחלק מהמערכת, בזמן שהשרת השקיע בעיקר ב<b>תיאום, מקדמה ובריאות</b>. הדוחות הוקפאו. ימי הולדת לא נבנו והם דורשים הסכמה מתועדת.</span></div>
      ${SP.proposal.map((sec) => `
        <section class="section"><h3>${esc(sec.id)} · ${esc(sec.title)}</h3>
          <div class="table-wrap"><table><thead><tr><th style="width:70px">מס׳</th><th>בהצעה</th><th style="width:96px">סטטוס</th><th>דרישות</th></tr></thead><tbody>
          ${sec.items.map(([id, text]) => { const ids = SP.proposalIndex[id] ?? []; return `<tr><td>${chipId(id)}</td><td>${esc(text)}</td><td>${chipSt(itemStatus(ids))}</td><td>${ids.map(reqChip).join(' ') || '<span class="tiny">אין דרישה מקושרת</span>'}</td></tr>`; }).join('')}
          </tbody></table></div></section>`).join('')}
      <section class="section"><h3>מעבר להצעה</h3>
        <p class="muted">דברים שהמערכת צריכה או כבר עושה, ואינם כתובים בהצעה. הם נגזרים מהעסק (הצהרת בריאות, פרויקטים רב-סשנים, כסף) או מהצורך להפעיל אותה (גיבוי, התראות).</p>
        <div class="table-wrap"><table><thead><tr><th>מס׳</th><th>דרישה</th><th>מקור</th><th>שרת</th><th>אפליקציה</th></tr></thead><tbody>
        ${extra.map((r) => `<tr><td>${reqChip(r.id)}</td><td>${esc(r.title)}</td><td>${esc(SP.originLabels[r.origin])}</td><td>${chipSt(r.server)}</td><td>${chipSt(r.app)}</td></tr>`).join('')}
        </tbody></table></div></section>`;
  }

  // --- requirements ------------------------------------------------------------------------------------
  const DECISIONS = { '': 'לא הוחלט', keep: 'נכנס לגרסה 1', later: 'אחרי גרסה 1', park: 'להקפיא', cut: 'להוריד' };
  const reqFilter = { q: '', area: '', server: '', app: '', pri: '', origin: '' };
  function pRequirements() {
    const opt = (obj, all) => `<option value="">${all}</option>${Object.entries(obj).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}`;
    return `
      <div class="page-head"><h1>דרישות</h1>
        <p>הקטלוג המלא. כל דרישה: מה הלקוח מקבל, איך זה ממומש, איפה בקוד, איך יודעים שהיא הושלמה, והחלטה שלכם עליה. ההחלטות נשמרות בדפדפן ואפשר לייצא אותן.</p></div>
      <div class="card"><div class="row filters">
        <input class="field" id="rq" type="search" placeholder="חיפוש: מספר, כותרת או טקסט" style="flex:2 1 220px" />
        <select class="field" id="ra">${opt(SP.areas, 'כל התחומים')}</select>
        <select class="field" id="rs">${opt(SP.statusLabels, 'כל סטטוס שרת')}</select>
        <select class="field" id="rp">${opt(SP.statusLabels, 'כל סטטוס אפליקציה')}</select>
        <select class="field" id="rr">${opt(SP.priorityLabels, 'כל העדיפויות')}</select>
        <select class="field" id="ro">${opt(SP.originLabels, 'כל המקורות')}</select>
      </div>
      <div class="row"><span class="tiny" id="rcount"></span><span style="flex:1"></span>
        <button class="btn tertiary small" data-act="exportDecisions">ייצוא החלטות</button>
        <label class="btn tertiary small" style="cursor:pointer">ייבוא<input type="file" id="imp" accept="application/json" hidden></label></div></div>
      <div class="stack" id="rlist"></div>`;
  }
  function reqCard(r) {
    const d = S.decisions.reqs[r.id] ?? {};
    const list = (a) => (a.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    const ptr = (a) => a.map((x) => `<span class="pointer">${code(x)}</span>`).join('');
    return `<details class="req" data-id="${r.id}">
      <summary>${chipId(r.id)}<span class="t">${esc(r.title)}</span>
        <span class="chip pri-${r.priority}">${SP.priorityLabels[r.priority]}</span>
        <span class="chip" title="שרת">שרת ${esc(stName(r.server))}</span>
        <span class="chip st-${r.app}" title="אפליקציה">אפליקציה ${esc(stName(r.app))}</span>
        <span class="chip tone-info" data-dchip="${r.id}" ${d.d ? '' : 'hidden'}>${esc(DECISIONS[d.d] ?? '')}</span></summary>
      <div class="req-body">
        <div><h5>מה הלקוח מקבל</h5><p>${esc(r.client)}</p></div>
        ${r.accept.length ? `<div><h5>קריטריוני קבלה</h5>${list(r.accept)}</div>` : ''}
        ${r.notes ? `<div class="callout warn"><span>${esc(r.notes)}</span></div>` : ''}
        ${r.tech ? `<div class="dev"><h5>מימוש</h5><p>${esc(r.tech)}</p></div>` : ''}
        ${r.code.length ? `<div class="dev"><h5>קוד</h5>${ptr(r.code)}</div>` : ''}
        ${r.tests.length ? `<div class="dev"><h5>בדיקות</h5>${ptr(r.tests)}</div>` : ''}
        <div class="row"><span class="tiny">בהצעה: ${r.proposal.map((p) => `<span class="chip id">${p}</span>`).join(' ') || 'לא'}</span><span class="tiny">מקור: ${esc(SP.originLabels[r.origin])}</span></div>
        <div class="row">
          <select class="field" data-act="decide" data-id="${r.id}" aria-label="החלטה">${Object.entries(DECISIONS).map(([k, v]) => `<option value="${k}" ${d.d === k || (!d.d && !k) ? 'selected' : ''}>${v}</option>`).join('')}</select>
          <input class="field" data-act="note" data-id="${r.id}" placeholder="הערה" value="${esc(d.note ?? '')}" style="flex:1;min-width:180px" />
          <button class="btn tertiary small dev" data-act="copyTask" data-id="${r.id}">העתק משימה לסוכן</button>
        </div>
      </div></details>`;
  }
  function renderReqList() {
    const f = reqFilter;
    const q = f.q.trim().toLowerCase();
    // A whole requirement number means that requirement, not every text that mentions it.
    const exact = SP.requirements.some((r) => r.id.toLowerCase() === q);
    const rs = SP.requirements.filter((r) =>
      (!f.area || r.area === f.area) && (!f.server || r.server === f.server) && (!f.app || r.app === f.app) &&
      (!f.pri || r.priority === f.pri) && (!f.origin || r.origin === f.origin) &&
      (!q || (exact ? r.id.toLowerCase() === q : [r.id, r.title, r.client, r.tech, r.notes, ...r.proposal].join(' ').toLowerCase().includes(q))));
    $('#rcount').textContent = `מוצגות ${rs.length} מתוך ${SP.requirements.length}`;
    const byArea = {};
    rs.forEach((r) => (byArea[r.area] ||= []).push(r));
    $('#rlist').innerHTML = Object.entries(byArea).map(([a, items]) =>
      `<h3 style="margin-top:var(--space-md)">${esc(SP.areas[a])} <span class="tiny">${items.length}</span></h3>${items.map(reqCard).join('')}`).join('') || '<div class="card">אין דרישות שמתאימות</div>';
    if (rs.length === 1) $('#rlist details')?.setAttribute('open', '');
  }
  function mReqs() {
    reqFilter.q = S.q; Object.assign(reqFilter, { area: '', server: '', app: '', pri: '', origin: '' });
    $('#rq').value = S.q;
    const bind = (id, key) => $(id).addEventListener('input', (e) => { reqFilter[key] = e.target.value; renderReqList(); });
    bind('#rq', 'q'); bind('#ra', 'area'); bind('#rs', 'server'); bind('#rp', 'app'); bind('#rr', 'pri'); bind('#ro', 'origin');
    $('#imp').addEventListener('change', async (e) => {
      try { const j = JSON.parse(await e.target.files[0].text()); S.decisions = { reqs: j.reqs ?? {}, qs: j.qs ?? {}, matrix: j.matrix ?? null }; saveDecisions(); toast('ההחלטות נטענו'); renderReqList(); }
      catch { toast('הקובץ לא תקין'); }
    });
    renderReqList();
  }
  function taskPrompt(r) {
    const refs = r.proposal.length ? `בהצעה: ${r.proposal.join(', ')}` : 'לא מופיע בהצעה';
    return [
      `# משימה ${r.id}: ${r.title}`, '',
      `סטטוס היום: שרת ${stName(r.server)}, אפליקציה ${stName(r.app)}. עדיפות: ${SP.priorityLabels[r.priority]}. ${refs}.`, '',
      '## מה הלקוח מקבל', r.client, '',
      r.accept.length ? `## קריטריוני קבלה\n${r.accept.map((a) => `- ${a}`).join('\n')}\n` : '',
      r.tech ? `## הקשר טכני\n${r.tech}\n` : '',
      r.notes ? `## הערות\n${r.notes}\n` : '',
      r.code.length ? `## קוד קיים\n${r.code.map((c) => `- ${c}`).join('\n')}\n` : '',
      r.tests.length ? `## בדיקות קיימות\n${r.tests.map((c) => `- ${c}`).join('\n')}\n` : '',
      S.decisions.reqs[r.id]?.note ? `## הערת בעל המוצר\n${S.decisions.reqs[r.id].note}\n` : '',
      '## כללי עבודה',
      '- לקרוא CLAUDE.md, docs/refactor/README.md ו-rulebook.md לפני שמוסיפים קובץ, ואת עמוד המודול ב-docs/refactor/modules.',
      '- שינוי בהתנהגות, בסכמה, בנתיב או בתזמון נרשם כ-BC ב-docs/refactor/behavior-changes.md וממתין לאישור.',
      '- סיום: pnpm verify ירוק. אחרי שינוי סכמה או נתיב: pnpm spec:build.',
    ].filter((x) => x !== '').join('\n');
  }

  // --- journey -----------------------------------------------------------------------------------------
  const apptHe = { pending: 'ממתין (hold)', confirmed: 'אושר', completed: 'הושלם', cancelled: 'בוטל' };
  const payHe = { verified: 'מקדמה אומתה', pending_verification: 'ממתין לאימות' };
  function pJourney() {
    const i = S.ui.step;
    const st = SP.journey[i];
    const track = (label, val, he) => `<div class="track ${val ? '' : 'empty'}"><small>${label}</small><b>${val ? esc(he) : 'אין עדיין'}</b>${val && S.aud !== 'client' ? `<div class="tiny ltr">${esc(val)}</div>` : ''}</div>`;
    const cs = SP.convStates[st.conv.state];
    return `
      <div class="page-head"><h1>מסע הלקוח</h1>
        <p>מהודעה ראשונה ועד ביקורת. בכל שלב רואים מי פועל, מה הלקוח רואה, ואיך שלוש הרשומות (שיחה, תור, פרויקט) זזות יחד. לחצו על שלב, או השתמשו בחצים במקלדת.</p></div>
      <div class="stepper" role="tablist">${SP.journey.map((s, n) => `<button role="tab" data-act="step" data-n="${n}" class="${n < i ? 'past' : ''}" ${n === i ? 'aria-current="step"' : ''}><span class="n">${n + 1}</span>${esc(s.title)}</button>`).join('')}</div>
      <div class="card">
        <div class="row"><h3 style="flex:1">${i + 1}. ${esc(st.title)}</h3><span class="chip tone-info">פועל: ${esc(DRIVER_HE[st.actor] ?? st.actor)}</span></div>
        <p class="muted">${esc(st.summary)}</p>
        <div class="tracks">
          ${track('שיחה (מצב)', st.conv.state, cs.he)}
          ${track('שיחה (מי מנהל)', st.conv.status, SP.convStatuses[st.conv.status].he)}
          ${track('תור', st.appt, apptHe[st.appt])}
          ${track('פרויקט (שלב)', st.project, STAGE_HE[st.project])}
          ${track('תשלום', st.payment, payHe[st.payment])}
        </div>
        <div class="chat" aria-label="דוגמה לשיחה">${st.chat.map(([w, t]) => `<div class="bubble ${w}"><small>${{ customer: 'לקוח', bot: 'בוט', staff: 'צוות' }[w]}</small>${esc(t)}</div>`).join('')}</div>
        ${st.watch ? `<div class="callout warn"><span>${esc(st.watch)}</span></div>` : ''}
        <div class="dev"><h4>מה קורה במערכת</h4><ul class="stack" style="margin:0;padding-inline-start:18px">${st.system.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          ${st.tools ? `<div class="row" style="margin-top:8px"><span class="tiny">כלי בוט:</span>${st.tools.map((t) => `<code>${t}</code>`).join(' ')}</div>` : ''}</div>
        <div class="row"><span class="tiny">דרישות:</span>${st.reqs.map(reqChip).join(' ')}</div>
        <div class="row"><button class="btn tertiary" data-act="step" data-n="${Math.max(0, i - 1)}">← הקודם</button><button class="btn" data-act="step" data-n="${Math.min(SP.journey.length - 1, i + 1)}">הבא →</button></div>
      </div>
      <section class="section"><h3>מסלולי צד</h3>
        <div class="grid two">${SP.sideJourneys.map((s) => `<div class="card"><h4>${esc(s.title)}</h4><ol class="stack" style="margin:0;padding-inline-start:20px">${s.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><div class="row">${s.reqs.map(reqChip).join(' ')}</div></div>`).join('')}</div>
      </section>`;
  }

  // --- states -------------------------------------------------------------------------------------------
  const MAIN = ['NEW', 'WANTS_TO_BOOK', 'COLLECTING_INFO', 'AWAIT_PRICE_OFFER', 'AWAIT_HEALTH_NOTICE', 'AWAIT_PAYMENT', 'AWAIT_FINAL_CONFIRMATION', 'AWAITING_APPOINTMENT', 'PROJECT_IN_PROGRESS', 'AWAIT_NPS_SCORE', 'COMPLETED'];
  function deriveStage(f) {
    // Mirror of deriveProjectStage (src/domain/projects/stage/stage.rules.ts), so the page can play with it.
    if (f.lost) return 'lost';
    if (f.completed) return 'completed';
    if (f.sessionDone) return 'in_progress';
    if (f.sessionConfirmed) return 'booked';
    if (f.quoted) return 'quoted';
    if (f.consultDone) return 'consultation_done';
    if (f.consultOpen) return 'consultation_scheduled';
    return 'inquiry';
  }
  function pStates() {
    const tab = S.ui.stateTab;
    const tabs = [['conversation', 'שיחה'], ['appointment', 'תור'], ['project', 'פרויקט'], ['payment', 'תשלום'], ['waitlist', 'המתנה']];
    let body = '';
    if (tab === 'conversation') {
      const sel = S.ui.state;
      const info = SP.convStates[sel];
      const out = G.conversation.transitions[sel];
      const inn = Object.keys(G.conversation.transitions).filter((k) => G.conversation.transitions[k].includes(sel));
      const tools = G.conversation.toolsByState[sel] ?? [];
      const node = (k) => `<button class="node ${k === 'WAITLIST' ? 'side' : ''}" data-act="state" data-s="${k}" aria-pressed="${k === sel}">${esc(SP.convStates[k].he)}<small>${k}</small></button>`;
      const edge = (from, to) => { const n = SP.convEdgeNotes[`${from}>${to}`]; return `<button class="chip btnlike" data-act="state" data-s="${to}" title="${esc(n ?? '')}">${esc(SP.convStates[to].he)}${n ? ' ·' : ''}</button>${n ? `<span class="tiny"> ${esc(n)}</span>` : ''}`; };
      const keys = Object.keys(G.conversation.transitions);
      body = `
        <div class="card"><h4>צירים: שני דברים נפרדים נשמרים בשיחה</h4>
          <p class="meta"><b>מצב</b> אומר איפה הלקוח בתהליך. <b>מי מנהל</b> אומר מי עונה עכשיו. הם עצמאיים: אפשר להעביר לאדם מכל מצב.</p>
          <div class="grid">${Object.entries(SP.convStatuses).map(([k, v]) => `<div class="track"><small class="ltr">${k}</small><b>${esc(v.he)}</b><div class="tiny">${esc(v.text)}</div></div>`).join('')}</div></div>
        <div class="card"><h4>המשפך</h4><p class="meta">לחצו על מצב כדי לראות מי פועל בו, לאן אפשר להמשיך, ומה הבוט מורשה לעשות.</p>
          <div class="rail">${MAIN.map((k, n) => `${node(k)}${n < MAIN.length - 1 ? '<span class="arrow">←</span>' : ''}`).join('')}</div>
          <div class="rail"><span class="tiny">מצד:</span>${node('WAITLIST')}</div></div>
        <div class="card"><div class="row"><h3 style="flex:1">${esc(info.he)} <code>${sel}</code></h3><span class="chip tone-info">מנהל: ${esc(DRIVER_HE[info.driver])}</span></div>
          <p>${esc(info.text)}</p>
          <div><h5 class="tiny">אפשר להמשיך אל</h5><div class="stack">${out.map((t) => `<div>${edge(sel, t)}</div>`).join('')}</div></div>
          <div><h5 class="tiny">מגיעים אליו מ</h5><div class="row">${inn.map((f) => `<button class="chip btnlike" data-act="state" data-s="${f}">${esc(SP.convStates[f].he)}</button>`).join('') || '<span class="tiny">אין</span>'}</div></div>
          <div class="callout"><span>איש צוות יכול להעביר את השיחה מכל מצב ל: ${SP.staffOverrides.map((s) => esc(SP.convStates[s].he)).join(', ')}. כל העברה כזו נרשמת כ"עקיפה".</span></div>
          <div class="dev"><h5 class="tiny">כלי הבוט שמורשים במצב הזה</h5><div class="row">${tools.map((t) => `<code title="${esc(SP.botTools[t] ?? '')}">${t}</code>`).join(' ')}</div></div></div>
        <div class="dev"><div class="row"><h3 style="flex:1">מטריצת המעברים</h3><button class="btn tertiary small" data-act="matrix">${S.ui.matrix ? 'הסתר' : 'הצג'}</button></div>
          ${S.ui.matrix ? `<div class="table-wrap" style="padding:12px"><table class="matrix"><thead><tr><th class="rowh"></th>${keys.map((k) => `<th>${esc(SP.convStates[k].he)}</th>`).join('')}</tr></thead><tbody>${keys.map((f) => `<tr><th class="rowh">${esc(SP.convStates[f].he)}</th>${keys.map((t) => `<td class="${f === t ? 'diag' : G.conversation.transitions[f].includes(t) ? 'on' : ''} ${f === sel || t === sel ? 'hot' : ''}" title="${f} → ${t}"></td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="tiny">שורה: ממצב. עמודה: אל מצב. ${G.conversation.transitions ? Object.values(G.conversation.transitions).reduce((n, a) => n + a.length, 0) : 0} מעברים מותרים (בלי עקיפות צוות). הטבלה נקראת מהקוד.</p>` : ''}</div>`;
    } else if (tab === 'appointment') {
      const keys = Object.keys(G.appointmentTransitions);
      body = `<div class="grid">${keys.map((k) => `<div class="card"><h4>${esc(SP.appointmentStatusNotes[k].he)} <code>${k}</code></h4><p class="meta">${esc(SP.appointmentStatusNotes[k].text)}</p><div class="row"><span class="tiny">אפשר לעבור ל:</span>${G.appointmentTransitions[k].map((t) => `<span class="chip">${esc(SP.appointmentStatusNotes[t].he)}</span>`).join('')}</div></div>`).join('')}</div>
        <div class="callout"><span>הטבלה מתארת מה צוות רשאי לשנות ידנית. הבוט והמערכת משנים דרך כללים נוספים. אי אפשר לבטל תור שהושלם, ולא לסמן כ"הושלם" תור שבוטל.</span></div>
        <div class="callout warn"><span>סשן או טאצ׳-אפ עוברים ל"הושלם" רק דרך סגירת סשן עם מחיר סופי או "ללא חיוב". ייעוץ לא נסגר עם מחיר. כל שינוי סטטוס רושם תאריך (אישור, השלמה, ביטול) ומי ביטל.</span></div>`;
    } else if (tab === 'project') {
      const f = S.ui.stage;
      const toggles = [['lost', 'סומן אבוד'], ['completed', 'סומן הושלם'], ['quoted', 'נשלחה הצעת מחיר'], ['consultOpen', 'יש ייעוץ ממתין או מאושר'], ['consultDone', 'יש ייעוץ שהושלם'], ['sessionConfirmed', 'יש סשן מאושר'], ['sessionDone', 'יש סשן שהושלם']];
      const res = deriveStage(f);
      body = `<div class="card"><h4>שלב הפרויקט מחושב, לא נבחר</h4><p class="meta">הכלל הראשון שמתקיים קובע. ככה הפרויקט לא יכול לסתור את מה שקרה בפועל. נסו בעצמכם:</p>
        <div class="row">${toggles.map(([k, l]) => `<label class="chip btnlike"><input type="checkbox" data-act="stagebox" data-k="${k}" ${f[k] ? 'checked' : ''}/> ${l}</label>`).join('')}</div>
        <div class="callout good"><span>השלב: <b>${esc(STAGE_HE[res])}</b> <code>${res}</code></span></div></div>
        <div class="table-wrap"><table><thead><tr><th>סדר</th><th>שלב</th><th>מתי</th></tr></thead><tbody>${SP.projectRules.map(([k, t], n) => `<tr><td>${n + 1}</td><td>${esc(STAGE_HE[k])} <code>${k}</code></td><td>${esc(t)}</td></tr>`).join('')}</tbody></table></div>
        <div class="callout"><span>טאצ׳-אפ לא משנה שלב. תור שבוטל או שהלקוח לא הגיע אליו לא נספר, ולכן ביטול סשן מחזיר את הפרויקט אחורה.</span></div>`;
    } else {
      const flow = tab === 'payment' ? SP.paymentFlow : SP.waitlistFlow;
      body = `<div class="table-wrap"><table><thead><tr><th>סטטוס</th><th>משמעות</th></tr></thead><tbody>${flow.map(([k, t]) => `<tr><td><code>${k}</code></td><td>${esc(t)}</td></tr>`).join('')}</tbody></table></div>
        ${tab === 'payment' ? '<div class="callout warn"><span>תשלום לא נמחק לעולם, רק מבוטל. פרויקט שיש בו תשלומים לא נמחק, וגם לא הלקוח שלו.</span></div>' : ''}`;
    }
    return `<div class="page-head"><h1>מצבים ומעברים</h1><p>חמש מכונות מצב קטנות מניעות את המערכת. כאן רואים כל אחת, ואילו מעברים מותרים. המעברים נקראים מהקוד.</p></div>
      <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-act="stateTab" data-t="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</div>${body}`;
  }

  // --- bot ----------------------------------------------------------------------------------------------
  function pBot() {
    const states = Object.keys(G.conversation.toolsByState);
    const tools = Object.keys(SP.botTools);
    return `
      <div class="page-head"><h1>הבוט</h1><p>מה הבוט מורשה לעשות, מתי, ומה הוא אף פעם לא עושה. הבוט לא "חופשי": בכל מצב יש לו רשימת כלים מצומצמת, ואין לו דרך לבצע פעולה מחוץ לה.</p></div>
      <section class="section"><h3>הכללים שהבוט מקיים</h3>
        <div class="table-wrap"><table><tbody>${SP.botRules.map(([k, v]) => `<tr><td style="width:130px"><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="section dev"><h3>כלים לפי מצב</h3><p class="muted">נקרא מהקוד (STATE_TOOLS). עמודה: מצב שיחה. נקודה: הכלי זמין.</p>
        <div class="table-wrap"><table><thead><tr><th>כלי</th>${states.map((s) => `<th style="font-size:10px">${esc(SP.convStates[s].he)}</th>`).join('')}</tr></thead><tbody>
        ${tools.map((t) => `<tr><td><code>${t}</code><div class="tiny">${esc(SP.botTools[t])}</div></td>${states.map((s) => `<td style="text-align:center">${G.conversation.toolsByState[s].includes(t) ? '●' : ''}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div></section>
      <section class="section dev"><h3>שומרי עובדות</h3><p class="muted">מצב השיחה יכול להיות שגוי (תקלה, עריכה ידנית). לכן כלי נחסם גם לפי העובדות עצמן, ובודק אותן שוב בזמן הריצה.</p>
        <div class="table-wrap"><table><tbody>${SP.botGuards.map((g) => `<tr><td><code>${esc(g.tool)}</code></td><td>${esc(g.rule)}</td></tr>`).join('')}</tbody></table></div>
        <div class="callout warn"><span>הפרומפטים כתובים בקוד (${code('src/flows/bot/prompts/')}), כולל דוגמאות עם שמות מקעקעים, קישורים וטלפון. שינוי בהם דורש פריסה. ראו D2.</span></div></section>`;
  }

  // --- automation ---------------------------------------------------------------------------------------
  function pAutomation() {
    const templates = [
      ['appointment_reminder_3d', 'תזכורת שלושה ימים לפני תור'], ['appointment_reminder_1d', 'תזכורת יום לפני תור'],
      ['healing_check', 'בדיקת החלמה'], ['healing_check_next_session', 'בדיקת החלמה עם הזמנה לסשן הבא'],
      ['consultation_followup', 'מעקב אחרי ייעוץ שלא התקדם'], ['nps_request', 'בקשת ציון'], ['review_request', 'בקשת ביקורת'],
    ];
    return `
      <div class="page-head"><h1>אוטומציות</h1><p>מה המערכת עושה בלי שמישהו לוחץ. מתזמן אחד רץ כל 15 דקות ובודק מה הגיע זמנו. הזמנים נקבעים בהגדרות הסטודיו, לא בקוד.</p></div>
      <div class="table-wrap"><table><thead><tr><th>משימה</th><th>מתי</th><th>מה קורה</th><th class="dev">הגדרה</th><th>דרישות</th></tr></thead><tbody>
      ${SP.lifecycleJobs.map((j) => `<tr><td><b>${esc(j.he)}</b><div class="tiny dev ltr">${j.id}</div></td><td>${esc(j.when)}</td><td>${esc(j.what)}</td><td class="dev">${j.setting ? j.setting.split(', ').map(code).join(' ') : ''}</td><td>${j.reqs.map(reqChip).join(' ')}</td></tr>`).join('')}
      </tbody></table></div>
      <section class="section"><h3>הודעות שנשלחות אחרי שחלון ה-24 שעות נסגר</h3>
        <p class="muted">וואטסאפ מאפשרת רק תבניות שאושרו מראש. לכל תבנית יש נוסח חופשי (בתוך החלון) ותבנית מאושרת (מחוץ לו).</p>
        <div class="table-wrap"><table><thead><tr><th>תבנית</th><th>מה היא עושה</th><th>אושרה ב-Meta?</th></tr></thead><tbody>${templates.map(([n, t]) => `<tr><td><code>${n}</code></td><td>${esc(t)}</td><td><span class="chip st-partial">לא נבדק</span></td></tr>`).join('')}</tbody></table></div>
        <div class="callout warn"><span>לא נבדק האם התבניות הוגשו ואושרו. אישור לוקח ימים, ולכן זו משימה ראשונה (Q8).</span></div></section>`;
  }

  // --- the staff app --------------------------------------------------------------------------------------
  function pApp() {
    const ph = S.ui.appPhase;
    const phases = [['all', 'הכול'], ['v0', 'קיים'], ['v1', 'גרסה 1'], ['v1.1', 'גרסה 1.1'], ['later', 'אחר כך']];
    const stLabel = { built: 'קיים', stub: 'שלד בלבד', none: 'לא נבנה', parked: 'הוקפא' };
    const shown = SP.screens.filter((s) => ph === 'all' || s.phase === ph);
    const c = (k) => SP.screens.filter((s) => s.status === k).length;
    return `
      <div class="page-head"><h1>אפליקציית הצוות</h1><p>מה דור והצוות רואים ועושים. האפליקציה בנויה מרכיבים קיימים של מערכת העיצוב, ולכן רוב העבודה היא חיבור נתונים ולא עיצוב.</p></div>
      <div class="grid"><div class="tile"><b>${c('built')}</b><span>מסכים קיימים</span></div><div class="tile"><b>${c('stub')}</b><span>שלד ניווט בלבד</span></div><div class="tile"><b>${c('none')}</b><span>לא נבנו</span></div><div class="tile"><b>${c('parked')}</b><span>הוקפאו</span></div></div>
      <div class="callout warn"><span>${SP.screenNotes.map(esc).join('<br>')}</span></div>
      <div class="tabs">${phases.map(([k, l]) => `<button data-act="phase" data-p="${k}" aria-selected="${k === ph}">${l}</button>`).join('')}</div>
      <div class="grid two">${shown.map((s) => `<div class="card"><div class="row"><span class="chip id">${s.id}</span><h4 style="flex:1">${esc(s.he)}</h4><span class="chip ${s.status}">${stLabel[s.status]}</span><span class="chip">${esc(s.phase)}</span></div>
        <p class="meta">${esc(s.text)}</p><p class="tiny">למי: ${esc(s.who)}</p>
        <div class="row">${s.reqs.map(reqChip).join(' ')}</div>
        ${s.api.length ? `<div class="dev"><h5 class="tiny">API</h5>${s.api.map((a) => `<span class="pointer">${code(a)}</span>`).join('')}</div>` : ''}
        ${s.ds.length ? `<div class="dev"><h5 class="tiny">רכיבי מערכת העיצוב</h5><div class="row">${s.ds.map(code).join(' ')}</div></div>` : ''}</div>`).join('')}</div>`;
  }

  // --- integrations ---------------------------------------------------------------------------------------
  function pIntegrations() {
    return `
      <div class="page-head"><h1>אינטגרציות ופריסה</h1><p>הגורמים שהמערכת תלויה בהם, ומה כל אחד מגביל. בחלק מהם ההחלטה היא של Meta או של Google, לא שלנו.</p></div>
      <div class="grid two">${SP.integrations.map((i) => `<div class="card"><div class="row"><h4 style="flex:1">${esc(i.name)}</h4>${chipSt(i.state === 'built' ? 'done' : i.state)}${i.open ? reqLink(i.open) : ''}</div>
        <p class="meta">${esc(i.role)}</p>${i.constraints.length ? `<ul style="margin:0;padding-inline-start:18px">${i.constraints.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
        <div class="dev">${i.code ? `<span class="pointer">${code(i.code)}</span>` : ''}<div class="row">${i.env.map(code).join(' ')}</div></div></div>`).join('')}</div>
      <section class="section"><h3>סביבות</h3><div class="table-wrap"><table><thead><tr><th>סביבה</th><th>מקור</th><th>כתובת</th><th>מצב</th></tr></thead><tbody>${SP.deployment.map((d) => `<tr><td><b>${d[0]}</b></td><td>${esc(d[1])}</td><td class="ltr">${esc(d[2])}</td><td>${esc(d[3])}</td></tr>`).join('')}</tbody></table></div>
        <p class="tiny dev">מדריך מלא: ${code('docs/runbooks/dokploy-deploy.md')}</p></section>`;
  }
  const reqLink = (qid) => `<button class="chip btnlike tone-info" data-act="go" data-page="decisions" data-q="${qid}">${qid}</button>`;

  // --- data model -------------------------------------------------------------------------------------------
  function pData() {
    const sel = G.models.find((m) => m.name === S.ui.entity) ?? G.models[0];
    const groups = {};
    G.models.forEach((m) => (groups[m.group] ||= []).push(m));
    const note = SP.entityNotes[sel.name];
    const enumOf = (n) => G.enums.find((e) => e.name === n);
    return `
      <div class="page-head"><h1>מודל נתונים</h1><p>${G.models.length} טבלאות ו-${G.enums.length} ערכים מונים, נקראים מתוך ${code('prisma/schema')}. לכל טבלה כותב יחיד, ולכן כל שינוי בה עובר דרך שירות אחד.</p></div>
      <div class="split">
        <div class="card" style="position:sticky;top:84px;max-height:80vh;overflow:auto">${Object.entries(groups).map(([g, ms]) => `<div class="tiny" style="margin-top:6px">${g}</div>${ms.map((m) => `<button class="node" style="width:100%;margin-block:2px" data-act="entity" data-e="${m.name}" aria-pressed="${m.name === sel.name}">${m.name}<small>${m.fields.length} שדות</small></button>`).join('')}`).join('')}</div>
        <div class="stack"><div class="card"><div class="row"><h3 style="flex:1" class="ltr">${sel.name}</h3><code>${sel.table ?? ''}</code></div>
          ${note ? `<p>${esc(note[0])}</p><p class="tiny">כותב יחיד: <code>${esc(note[1])}</code></p>` : ''}${sel.doc ? `<p class="tiny ltr">${esc(sel.doc)}</p>` : ''}</div>
          <div class="table-wrap"><table><thead><tr><th>שדה</th><th>סוג</th><th>אפשרי?</th><th>הגדרות והערות</th></tr></thead><tbody>
          ${sel.fields.map((f) => `<tr><td><code>${f.name}</code></td><td>${f.kind === 'relation' ? `<button class="chip btnlike tone-info" data-act="entity" data-e="${f.type}">${f.type}${f.list ? '[]' : ''}</button>` : `<code>${f.type}${f.list ? '[]' : ''}</code>`}</td><td>${f.optional ? 'כן' : ''}</td><td class="ltr"><span class="tiny">${esc(f.attrs)}</span>${f.doc ? `<div class="tiny" style="color:var(--text-secondary)">${esc(f.doc)}</div>` : ''}${f.kind === 'enum' ? `<div class="row" style="margin-top:4px">${(enumOf(f.type)?.values ?? []).map((v) => `<span class="chip">${esc(v)}</span>`).join('')}</div>` : ''}</td></tr>`).join('')}
          </tbody></table></div></div></div>`;
  }

  // --- API ------------------------------------------------------------------------------------------------------
  const apiF = { q: '', tag: '' };
  function pApi() {
    const tags = [...new Set(G.routes.map((r) => r.tag))].sort();
    const tab = S.ui.apiTab;
    return `
      <div class="page-head"><h1>API, שגיאות והגדרות</h1><p>${G.routes.length} נתיבים, ${G.errors.length} קודי שגיאה, ${SP.envDocs.length} משתני סביבה. נקראים מ-${code('openapi.json')}, מקטלוג השגיאות ומסכמת ההגדרות.</p></div>
      <div class="tabs">${[['routes', 'נתיבים'], ['errors', 'שגיאות'], ['env', 'משתני סביבה (.env)']].map(([k, l]) => `<button data-act="apiTab" data-t="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</div>
      ${tab === 'env' ? envTable() : `
      <div class="row"><input class="field" id="aq" type="search" placeholder="חיפוש" style="flex:1" />${tab === 'routes' ? `<select class="field" id="at"><option value="">כל התגיות</option>${tags.map((t) => `<option>${t}</option>`).join('')}</select>` : ''}</div>
      <div class="table-wrap"><table id="atable"></table></div>`}`;
  }
  function envTable() {
    const documented = new Set(SP.envDocs.map((e) => e.k));
    const missing = G.env.map((e) => e.name).filter((n) => !documented.has(n));
    const tally = Object.fromEntries(Object.keys(SP.envReq).map((r) => [r, SP.envDocs.filter((e) => e.req === r).length]));
    const tone = { always: 'tone-danger', prod: 'tone-warning', feature: 'tone-info', optional: '' };
    return `
      <div class="grid">${Object.entries(SP.envReq).map(([r, he]) => `<div class="tile"><b>${tally[r]}</b><span>${he}</span></div>`).join('')}</div>
      <div class="callout"><span><b>איך לקרוא:</b> <b>חובה</b>: בלעדיו השרת לא עולה. <b>חובה בייצור</b>: נדרש כש-<code>NODE_ENV=production</code>. <b>חובה לפיצ׳ר</b>: השרת עולה, אבל הפיצ׳ר (וואטסאפ, בוט, Google, דחיפה) כבוי או נכשל בלעדיו, וצריך את כל הקבוצה. <b>אופציונלי</b>: יש ברירת מחדל. הקובץ: <code>.env</code> (אישי, לא נכנס ל-git) ו-<code>.env.example</code> (לשיתוף).</span></div>
      ${missing.length ? `<div class="callout danger"><span>משתנים בסכמה ללא הסבר: ${missing.map(code).join(' ')}</span></div>` : ''}
      ${Object.entries(SP.envGroups).map(([g, he]) => `<section class="section"><h3>${he}</h3><div class="table-wrap"><table><thead><tr><th>משתנה</th><th style="width:110px">סוג</th><th>מה זה עושה</th><th style="width:120px">ברירת מחדל</th></tr></thead><tbody>${SP.envDocs.filter((e) => e.group === g).map((e) => `<tr><td style="white-space:nowrap"><code>${e.k}</code></td><td><span class="chip ${tone[e.req]}">${SP.envReq[e.req]}</span></td><td>${esc(e.he)}</td><td class="ltr tiny">${esc(e.def ?? '')}</td></tr>`).join('')}</tbody></table></div></section>`).join('')}`;
  }
  function renderApiTable() {
    const q = apiF.q.trim().toLowerCase();
    if (S.ui.apiTab === 'routes') {
      const rs = G.routes.filter((r) => (!apiF.tag || r.tag === apiF.tag) && (!q || `${r.method} ${r.path} ${r.summary} ${r.tag}`.toLowerCase().includes(q)));
      $('#atable').innerHTML = `<thead><tr><th>שיטה</th><th>נתיב</th><th>תיאור</th><th>תג</th></tr></thead><tbody>${rs.map((r) => `<tr><td><span class="method ${r.method}">${r.method}</span></td><td><code>${esc(r.path)}</code>${r.public ? ' <span class="chip tone-warning">פומבי</span>' : ''}</td><td>${esc(r.summary)}</td><td class="tiny">${esc(r.tag)}</td></tr>`).join('')}</tbody>`;
    } else {
      const es = G.errors.filter((e) => !q || `${e.code} ${e.message}`.toLowerCase().includes(q));
      $('#atable').innerHTML = `<thead><tr><th>קוד</th><th>סטטוס</th><th>הודעה ללקוח</th></tr></thead><tbody>${es.map((e) => `<tr><td><code>${e.code}</code></td><td>${e.status}</td><td>${esc(e.message)}</td></tr>`).join('')}</tbody>`;
    }
  }
  function mApi() {
    if (S.ui.apiTab === 'env') return;
    apiF.q = S.q; $('#aq').value = S.q;
    $('#aq').addEventListener('input', (e) => { apiF.q = e.target.value; renderApiTable(); });
    $('#at')?.addEventListener('input', (e) => { apiF.tag = e.target.value; renderApiTable(); });
    renderApiTable();
  }

  // --- design system ----------------------------------------------------------------------------------------------
  const TOKENS = { bg: ['bg-canvas', 'bg-surface', 'bg-subtle', 'bg-inverse', 'bg-accent-subtle', 'bg-danger-subtle', 'bg-success-subtle', 'bg-warning-subtle'], action: ['action-primary', 'action-primary-pressed', 'action-secondary', 'action-secondary-pressed', 'action-danger'], text: ['text-primary', 'text-secondary', 'text-tertiary', 'text-disabled', 'text-brand', 'text-link', 'text-success', 'text-danger', 'text-warning'], border: ['border-default', 'border-strong', 'border-focus'] };
  const TYPE = [['displayLarge', 32, 700, 'כותרת תצוגה'], ['titleLarge', 24, 700, 'כותרת עמוד'], ['titleMedium', 20, 600, 'כותרת מקטע'], ['titleSmall', 18, 600, 'כותרת כרטיס'], ['bodyLarge', 18, 400, 'גוף גדול'], ['bodyMedium', 16, 400, 'גוף'], ['bodySmall', 14, 400, 'גוף קטן'], ['caption', 12, 400, 'הערה'], ['labelLarge', 16, 600, 'תווית'], ['labelMedium', 14, 600, 'תווית בינונית'], ['labelSmall', 12, 600, 'תווית קטנה']];
  const DS_COMPONENTS = [
    ['הודעות', 'MessageBubble · ComposerBar · TypingIndicator · DaySeparator'], ['רשימות', 'AppListRow · ConversationTrailing · KeyValueRow · SectionHeader · AmountDisplay'],
    ['כרטיסים', 'AppointmentCard · EventBlock · IntegrationCard · AmountChip · AmountPresets · DayHoursRow'], ['תהליכים', 'StageTimeline · TimelineStep · SetupChecklist · ChecklistItem'],
    ['משוב', 'AppToast · AppBanner · AppEmptyState · AppSkeleton · ListRowSkeleton · AppProgressBar · AppStepper · AppSpinner'], ['שדות', 'AppTextField · FieldFrame · AppCodeField · AppCheckbox · AppSwitch · AppChip · AppTimeField'],
    ['בחירה', 'AppSegmentedControl · AppTabs · AppRangeTabs · AppSlotGrid · AppWheel'], ['ניווט', 'AppBottomNav · TopNavbar · SideNavigation · NavLink · AppMenuButton'], ['שכבות', 'SheetHeader · SheetActions'], ['זהות', 'AppAvatar · AvatarStack · StatusBadge · CountBadge · AppButton · AppIconButton'],
  ];
  function pDesign() {
    const sw = (mode) => `<div class="theme-${mode}" style="background:var(--bg-canvas);color:var(--text-primary);border:1px solid var(--border-default);border-radius:var(--r-lg);padding:var(--space-lg);display:flex;flex-direction:column;gap:var(--space-md)">
      <h4>${mode === 'light' ? 'מצב בהיר' : 'מצב כהה'}</h4>${Object.entries(TOKENS).map(([g, ts]) => `<div class="swatches">${ts.map((t) => `<div class="sw" style="background:var(--bg-surface)"><i style="background:var(--${t})"></i><span><b>${t}</b><span class="tiny" data-tok="${t}" data-mode="${mode}"></span></span></div>`).join('')}</div>`).join('')}</div>`;
    return `
      <div class="page-head"><h1>מערכת עיצוב</h1><p>המסמך הזה נבנה על אותם ערכים שבאפליקציה: ${code('lib/theme/palette.dart')}, ${code('app_colors.dart')}, ${code('app_tokens.dart')} ו-${code('app_typography.dart')}. האפליקציה משתמשת בגופן Playpen Sans Hebrew, והמסמך עצמו נקרא ב-Assistant כדי שהטקסט הארוך יהיה קריא. פריסה מימין לשמאל, ושני מצבים. את הערכים משנים קודם באפליקציה (מקור: Penpot), ואז כאן.</p></div>
      <div class="grid two">${sw('light')}${sw('dark')}</div>
      <section class="section"><h3>טיפוגרפיה (בגופן של האפליקציה)</h3><div class="card" style="font-family:'Playpen Sans Hebrew',sans-serif">${TYPE.map(([n, size, w, he]) => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--border-default);padding-block:6px"><span style="font-size:${size}px;font-weight:${w}">${he} · קעקוע</span><span class="tiny ltr">${n} · ${size}/${w}</span></div>`).join('')}</div></section>
      <section class="section"><h3>מרווחים, רדיוסים, גדלי בקרה</h3><div class="card">
        <div class="row">${[['xxs', 2], ['xs', 4], ['sm', 8], ['md', 12], ['lg', 16], ['xl', 24], ['xxl', 32], ['xxxl', 48]].map(([n, v]) => `<div style="text-align:center"><div style="width:${v}px;height:${v}px;background:var(--action-secondary);border-radius:3px;margin-inline:auto"></div><span class="tiny ltr">${n} ${v}</span></div>`).join('')}</div>
        <div class="row">${[['xs', 6], ['sm', 8], ['md', 12], ['lg', 16], ['xl', 24], ['full', 9999]].map(([n, v]) => `<div style="text-align:center"><div style="width:56px;height:40px;border:2px solid var(--action-secondary);border-radius:${v}px;margin-inline:auto"></div><span class="tiny ltr">${n} ${v === 9999 ? '∞' : v}</span></div>`).join('')}</div>
        <p class="tiny">בקרות: 40, 48, 56. נקודות שבירה: טלפון עד 600, טאבלט עד 1024, שולחן עבודה מעל.</p></div></section>
      <section class="section"><h3>הרכיבים הקיימים באפליקציה</h3><div class="table-wrap"><table><tbody>${DS_COMPONENTS.map(([g, c]) => `<tr><td style="width:110px"><b>${g}</b></td><td>${c.split(' · ').map(code).join(' ')}</td></tr>`).join('')}</tbody></table></div><p class="tiny">מתוך ${code('companion/lib/ui')}. שכבת המסך שלמעלה נשענת עליהם.</p></section>`;
  }
  function fillTokens() {
    $$('[data-tok]').forEach((el) => {
      const host = el.closest('.theme-light, .theme-dark');
      el.textContent = ' ' + getComputedStyle(host).getPropertyValue('--' + el.dataset.tok).trim();
    });
  }

  // --- quality ------------------------------------------------------------------------------------------------------
  function pQuality() {
    const sev = { high: ['גבוה', 'tone-danger'], med: ['בינוני', 'tone-warning'], low: ['נמוך', 'tone-success'] };
    return `
      <div class="page-head"><h1>איכות והטמעה</h1><p>איך יודעים שהמערכת טובה מספיק כדי לתת לה לדבר עם לקוחות, ובאילו שלבים משחררים אותה.</p></div>
      <section class="section"><h3>דרישות איכות</h3><div class="grid two">${SP.nfr.map((n) => `<div class="card"><div class="row"><h4 style="flex:1">${esc(n.title)}</h4><span class="chip ${sev[n.sev][1]}">חומרה ${sev[n.sev][0]}</span></div><p class="tiny">${esc(n.area)}</p><p class="meta">${esc(n.text)}</p><div class="row">${n.refs.map(reqChip).join(' ')}</div></div>`).join('')}</div></section>
      <section class="section"><h3>איך נמדוד הצלחה</h3><p class="muted">היעדים הם נקודת פתיחה לדיון, לא התחייבות.</p>
        <div class="table-wrap"><table><thead><tr><th>מדד</th><th>איך מודדים</th><th>יעד</th></tr></thead><tbody>${SP.successMetrics.map((m) => `<tr><td><b>${esc(m.name)}</b></td><td>${esc(m.how)}</td><td>${esc(m.target)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="section"><h3>שלבי שחרור</h3><div class="grid two">${SP.rollout.map((p) => `<div class="card"><div class="row"><span class="chip id">${p.phase}</span><h4 style="flex:1">${esc(p.title)}</h4>${p.status === 'now' ? '<span class="chip tone-success">עכשיו</span>' : p.status === 'next' ? '<span class="chip tone-info">הבא</span>' : ''}</div><p class="meta">${esc(p.text)}</p><p class="tiny">מוכן כש: ${esc(p.exit)}</p></div>`).join('')}</div></section>
      <section class="section"><h3>מילון</h3><div class="table-wrap"><table><tbody>${SP.glossary.map(([k, v]) => `<tr><td style="width:140px"><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div></section>`;
  }

  // --- assessment ---------------------------------------------------------------------------------------------------
  const MATRIX_KEY = 'matrix';
  function matrixState() {
    const A = SP.assessment;
    if (!S.decisions.matrix) S.decisions.matrix = { w: A.criteria.map((c) => c.w), s: A.options.map((o) => [...o.scores]) };
    return S.decisions.matrix;
  }
  function matrixScores() {
    const m = matrixState();
    const tot = m.w.reduce((a, b) => a + b, 0) * 5 || 1;
    return SP.assessment.options.map((o, i) => ({ o, pct: Math.round((m.s[i].reduce((a, v, j) => a + v * m.w[j], 0) / tot) * 100) }));
  }
  function pAssessment() {
    const A = SP.assessment;
    const M = G.metrics;
    const layers = Object.entries(M.layers);
    const code_ = layers.reduce((n, [, l]) => n + l.lines, 0);
    const specs = layers.reduce((n, [, l]) => n + l.specLines, 0);
    const max = Math.max(...layers.map(([, l]) => l.lines));
    const m = matrixState();
    const sev = { high: ['גבוה', 'tone-danger'], med: ['בינוני', 'tone-warning'], low: ['נמוך', 'tone-success'] };
    const scores = matrixScores();
    return `
      <div class="page-head"><h1>הערכה טכנולוגית</h1><p>כמה המערכת גדולה, איפה המורכבות, כמה חוב יש, והאם כדאי להחליף שפה. המספרים נקראים מהקוד ב-${G.generatedAt}. השיפוט הוא שלי, וחלק ממנו ניתן לשינוי בטבלה למטה.</p></div>
      <div class="grid">
        <div class="tile"><b>${num(code_)}</b><span>שורות קוד בשרת (בלי בדיקות)</span></div>
        <div class="tile"><b>${num(specs + M.e2eLines)}</b><span>שורות בדיקות (${num(M.e2eFiles)} קבצי e2e)</span></div>
        <div class="tile"><b>${M.models}</b><span>טבלאות</span></div><div class="tile"><b>${M.enums}</b><span>ערכים מונים</span></div>
        <div class="tile"><b>${M.routes}</b><span>נתיבי API</span></div><div class="tile"><b>${M.errorCodes}</b><span>קודי שגיאה</span></div></div>
      <section class="section"><h3>איפה הקוד</h3><div class="card">${layers.map(([k, l]) => `<div class="hbar"><span>${k}</span><div class="track"><div class="fill" style="width:${(l.lines / max) * 100}%"></div></div><span class="tiny ltr">${num(l.lines)} · ${l.files} קבצים</span></div>`).join('')}
        <p class="tiny"><b>platform</b>: תשתית (אימות, מסד, תורים). <b>domain</b>: הכללים העסקיים. <b>flows</b>: תהליכים שמחברים כמה כללים (הבוט, מחזור חיים). <b>integrations</b>: ספקים חיצוניים. התשתית היא ${Math.round((M.layers.platform.lines / code_) * 100)}% מהקוד.</p></div></section>
      <section class="section"><h3>מה אני חושב</h3><div class="card">${A.summary.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
        <div class="grid two"><div class="card"><h4>החוזקות</h4><ul style="margin:0;padding-inline-start:18px" class="stack">${A.strengths.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
        <div class="card"><h4>מה היה משנה את ההערכה</h4><ul style="margin:0;padding-inline-start:18px" class="stack">${A.wouldChange.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div></div></section>
      <section class="section"><h3>רישום חוב טכנולוגי</h3><div class="table-wrap"><table><thead><tr><th>מס׳</th><th>חומרה</th><th>מה</th><th>הוכחה</th><th>תיקון</th><th>עלות</th></tr></thead><tbody>
        ${[...A.debts].sort((a, b) => ['high', 'med', 'low'].indexOf(a.sev) - ['high', 'med', 'low'].indexOf(b.sev)).map((d) => `<tr><td><span class="chip id">${d.id}</span></td><td><span class="chip ${sev[d.sev][1]}">${sev[d.sev][0]}</span></td><td><b>${esc(d.title)}</b><div class="row">${d.refs.map(reqChip).join(' ')}</div></td><td>${esc(d.evidence)}</td><td>${esc(d.fix)}</td><td>${esc(d.cost)}</td></tr>`).join('')}</tbody></table></div></section>
      <section class="section"><h3>הקבצים הגדולים ביותר</h3><div class="table-wrap"><table><tbody>${M.largest.map((f) => `<tr><td><code>${esc(f.file)}</code></td><td class="ltr">${f.lines}</td></tr>`).join('')}</tbody></table></div><p class="tiny">אף קובץ לא עובר 500 שורות. זה סימן לקוד שאפשר להבין קובץ-קובץ.</p></section>
      <section class="section"><h3>שפה ומסגרת: טבלת הכרעה</h3>
        <p class="muted">הציונים (1 עד 5) והמשקלים הם הערכה ראשונה שלי. שנו אותם, והתוצאה תתעדכן. הם נשמרים בדפדפן. אם התשובה משתנה כשמשנים הנחה אחת, זה אומר שההכרעה תלויה בה.</p>
        <div class="table-wrap"><table class="score"><thead><tr><th>קריטריון</th><th>משקל</th>${A.options.map((o) => `<th>${esc(o.name)}</th>`).join('')}</tr></thead><tbody>
        ${A.criteria.map((c, j) => `<tr><td><b>${esc(c.name)}</b><div class="tiny">${esc(c.hint)}</div></td><td><input class="field" type="number" min="0" max="5" value="${m.w[j]}" data-act="mw" data-j="${j}" style="width:60px"></td>${A.options.map((o, i) => `<td><input class="field" type="number" min="1" max="5" value="${m.s[i][j]}" data-act="ms" data-i="${i}" data-j="${j}" style="width:60px"></td>`).join('')}</tr>`).join('')}
        <tr id="mtotal">${matrixTotalCells(scores)}</tr></tbody></table></div>
        <div class="grid two">${A.options.map((o) => `<div class="card flat"><h4>${esc(o.name)}</h4><p class="meta">${esc(o.note)}</p></div>`).join('')}</div>
        <div class="row"><button class="btn tertiary small" data-act="matrixReset">איפוס לציונים שלי</button></div></section>`;
  }
  function matrixTotalCells(scores) {
    const best = Math.max(...scores.map((s) => s.pct));
    return `<td colspan="2"><b>סך הכול</b></td>${scores.map((s) => `<td><b style="font-size:20px;color:${s.pct === best ? 'var(--text-success)' : 'inherit'}">${s.pct}%</b></td>`).join('')}`;
  }

  // --- decisions ------------------------------------------------------------------------------------------------------
  function pDecisions() {
    const done = SP.decisions.filter((d) => S.decisions.qs[d.id]?.pick).length;
    return `
      <div class="page-head"><h1>החלטות פתוחות</h1><p>שאלות שחוסמות או מעצבות את העבודה. לכל אחת: למה היא חשובה, האפשרויות, ומה אני ממליץ. בחירה נשמרת בדפדפן ואפשר לייצא את כולן יחד.</p></div>
      <div class="row"><span class="chip tone-info" id="dcount">${done} מתוך ${SP.decisions.length} הוחלט</span><button class="btn tertiary small" data-act="exportDecisions">ייצוא כל ההחלטות</button></div>
      <div class="grid two">${SP.decisions.map((d) => {
        const cur = S.decisions.qs[d.id] ?? {};
        return `<div class="card" id="q-${d.id}"><div class="row"><span class="chip id">${d.id}</span><h4 style="flex:1">${esc(d.title)}</h4></div>
          <p class="tiny">מחליט: ${esc(d.owner)} · חוסם: ${esc(d.blocks)}</p><p class="meta">${esc(d.why)}</p>
          <div class="stack">${d.options.map((o) => `<label class="card flat" style="cursor:pointer;flex-direction:row;gap:12px;align-items:flex-start"><input type="radio" name="${d.id}" data-act="pick" data-id="${d.id}" value="${o.k}" ${cur.pick === o.k ? 'checked' : ''}><span><b>${esc(o.t)}</b>${o.k === d.lean ? ' <span class="chip tone-success">ההמלצה שלי</span>' : ''}${o.d ? `<div class="tiny">${esc(o.d)}</div>` : ''}</span></label>`).join('')}</div>
          ${d.leanWhy ? `<p class="tiny">${d.lean ? 'למה: ' : 'הערה: '}${esc(d.leanWhy)}</p>` : ''}
          <input class="field" data-act="qnote" data-id="${d.id}" placeholder="הערה" value="${esc(cur.note ?? '')}"></div>`;
      }).join('')}</div>`;
  }

  // --- for agents and developers ------------------------------------------------------------------------------------------
  function pAgents() {
    const open = SP.requirements.filter((r) => r.server !== 'parked' && (r.server !== 'done' || r.app === 'none' || r.app === 'partial'));
    return `
      <div class="page-head"><h1>לסוכנים ולמפתחים</h1><p>איך עובדים מול המסמך הזה. הוא נועד להיות מקור הכוונה: מה נבנה ולמה. הקוד נשאר מקור האמת על מה שכבר קיים.</p></div>
      <div class="grid two">
        <div class="card"><h4>הקבצים</h4><div class="stack">
          <div>${code('docs/spec/spec-data.js')} <span class="tiny">מטרות, הצעה, דרישות. נכתב ביד.</span></div>
          <div>${code('docs/spec/spec-data-flow.js')} <span class="tiny">מסע, מצבים, בוט, אוטומציות, מסכים, אינטגרציות.</span></div>
          <div>${code('docs/spec/spec-data-assess.js')} <span class="tiny">איכות, חוב, שפה, החלטות.</span></div>
          <div>${code('docs/spec/generated.js')} <span class="tiny">נקרא מהקוד. לא לערוך.</span></div></div>
          <p class="tiny">הנתונים חשופים כ-${code('window.SPEC')} ו-${code('window.SPEC_GEN')}, ולכן סוכן יכול לקרוא את הקבצים ישירות בלי לפתוח דפדפן.</p></div>
        <div class="card"><h4>איך מעדכנים</h4><ol class="stack" style="margin:0;padding-inline-start:20px">
          <li>שינוי בסכמה, בנתיב או במעברי מצב: <code>pnpm spec:build</code>.</li><li>שינוי בכוונה (דרישה, סטטוס, החלטה): עורכים את קובץ הנתונים ומרעננים.</li><li>כשקוד וסטטוס חלוקים, הקוד צודק והמסמך מתוקן.</li><li>שינוי בהתנהגות עובר BC לפני ביצוע.</li></ol></div>
        <div class="card"><h4>סדר קריאה לסוכן לפני משימה</h4><ol class="stack" style="margin:0;padding-inline-start:20px">
          <li>${code('CLAUDE.md')}</li><li>${code('docs/refactor/README.md')} ו-${code('rulebook.md')}</li><li>עמוד המודול ב-${code('docs/refactor/modules/')}</li><li>הדרישה כאן, וההחלטות שנשמרו</li><li>הקוד והבדיקות שהדרישה מצביעה עליהם</li></ol></div>
        <div class="card"><h4>הגדרת סיום</h4><ul class="stack" style="margin:0;padding-inline-start:18px"><li><code>pnpm verify</code> ירוק (דורש <code>pnpm db:up</code>).</li><li>קריטריוני הקבלה של הדרישה מכוסים בבדיקה.</li><li>נתיב או DTO השתנו: <code>pnpm openapi:export</code> ו-<code>pnpm client:dart</code>.</li><li>הסטטוס בדרישה עודכן.</li></ul></div></div>
      <section class="section"><h3>בונה משימה לסוכן</h3><p class="muted">מסמנים דרישות שעדיין לא הושלמו, ומקבלים הנחיה אחת שאפשר להדביק. ${open.length} דרישות פתוחות (בלי מה שהוקפא).</p>
        <div class="grid two"><div class="card" style="max-height:420px;overflow:auto">${open.map((r) => `<label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" data-act="task" data-id="${r.id}" ${S.ui.tasks[r.id] ? 'checked' : ''}> ${chipId(r.id)} <span>${esc(r.title)}</span></label>`).join('')}</div>
        <div class="card"><textarea class="field" id="taskout" rows="14" readonly style="min-height:300px;font-family:ui-monospace,Menlo,monospace;font-size:12px;direction:rtl"></textarea><div class="row"><button class="btn" data-act="copyTasks">העתק הנחיה</button><span class="tiny" id="taskcount"></span></div></div></div></section>
      <section class="section"><h3>מבנה קובץ ההחלטות</h3><div class="card"><pre class="ltr" style="margin:0;overflow:auto;font-size:12px">{ "reqs": { "AGT-16": { "d": "keep", "note": "…" } },
  "qs": { "Q1": { "pick": "a", "note": "…" } },
  "matrix": { "w": [5,5,3,3,2,4], "s": [[5,3,4,5,3,5], …] } }</pre><p class="tiny">d: keep (גרסה 1), later, park, cut. הקובץ מיוצא מהדפדפן ונכנס לשיחה הבאה כהקשר.</p></div></section>`;
  }
  function updateTasks() {
    const picked = SP.requirements.filter((r) => S.ui.tasks[r.id]);
    const out = $('#taskout');
    if (!out) return;
    out.value = picked.length ? picked.map(taskPrompt).join('\n\n---\n\n') : '';
    $('#taskcount').textContent = `${picked.length} נבחרו`;
  }

  // --- search --------------------------------------------------------------------------------------------------------------
  let sIndex = null;
  function buildIndex() {
    sIndex = [];
    SP.requirements.forEach((r) => sIndex.push({ t: 'דרישה', title: `${r.id} ${r.title}`, sub: r.client, text: `${r.id} ${r.title} ${r.client} ${r.tech}`, go: ['requirements', r.id] }));
    SP.decisions.forEach((d) => sIndex.push({ t: 'החלטה', title: `${d.id} ${d.title}`, sub: d.why, text: `${d.id} ${d.title} ${d.why}`, go: ['decisions', d.id] }));
    G.routes.forEach((r) => sIndex.push({ t: 'נתיב', title: `${r.method} ${r.path}`, sub: r.summary, text: `${r.method} ${r.path} ${r.summary}`, go: ['api', r.path], dev: true }));
    G.models.forEach((m) => sIndex.push({ t: 'טבלה', title: m.name, sub: (SP.entityNotes[m.name] ?? [''])[0], text: `${m.name} ${m.fields.map((f) => f.name).join(' ')}`, go: ['data', m.name], dev: true }));
    G.errors.forEach((e) => sIndex.push({ t: 'שגיאה', title: e.code, sub: e.message, text: `${e.code} ${e.message}`, go: ['api', e.code], dev: true }));
    Object.keys(SP.botTools).forEach((k) => sIndex.push({ t: 'כלי בוט', title: k, sub: SP.botTools[k], text: `${k} ${SP.botTools[k]}`, go: ['bot', ''] }));
    Object.entries(SP.convStates).forEach(([k, v]) => sIndex.push({ t: 'מצב שיחה', title: `${v.he} ${k}`, sub: v.text, text: `${k} ${v.he} ${v.text}`, go: ['states', k] }));
    SP.assessment.debts.forEach((d) => sIndex.push({ t: 'חוב', title: `${d.id} ${d.title}`, sub: d.evidence, text: `${d.id} ${d.title} ${d.evidence}`, go: ['assessment', ''], dev: true }));
  }
  let sel = 0;
  function runSearch() {
    if (!sIndex) buildIndex();
    const q = $('#q').value.trim().toLowerCase();
    const items = (q ? sIndex.filter((i) => (S.aud === 'dev' || !i.dev) && i.text.toLowerCase().includes(q)) : []).slice(0, 40);
    $('#results').innerHTML = items.map((i, n) => `<li><button data-n="${n}" class="${n === sel ? 'active' : ''}"><span class="chip">${i.t}</span><span style="flex:1;min-width:0"><b>${esc(i.title)}</b><div class="tiny" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(i.sub ?? '')}</div></span></button></li>`).join('') || (q ? '<li class="tiny" style="padding:12px">אין תוצאות</li>' : '<li class="tiny" style="padding:12px">הקלידו כדי לחפש בכל המסמך</li>');
    runSearch.items = items;
  }
  const openSearch = () => { $('#overlay').classList.add('open'); $('#q').value = ''; sel = 0; runSearch(); $('#q').focus(); };
  const closeSearch = () => $('#overlay').classList.remove('open');
  function pickResult(n) {
    const it = runSearch.items?.[n];
    if (!it) return;
    closeSearch();
    if (it.go[0] === 'data') S.ui.entity = it.go[1];
    if (it.go[0] === 'states' && it.go[1]) { S.ui.stateTab = 'conversation'; S.ui.state = it.go[1]; }
    if (it.go[0] === 'api') S.ui.apiTab = G.errors.some((e) => e.code === it.go[1]) ? 'errors' : 'routes';
    go(it.go[0], ['requirements', 'api'].includes(it.go[0]) || it.go[0] === 'decisions' ? it.go[1] : '');
    if (it.go[0] === 'decisions') setTimeout(() => $('#q-' + it.go[1])?.scrollIntoView({ block: 'center' }), 30);
  }

  // --- routing and shell ----------------------------------------------------------------------------------------------------
  function go(page, q = '') {
    location.hash = `#/${page}${q ? '?q=' + encodeURIComponent(q) : ''}`;
  }
  function readHash() {
    const m = location.hash.match(/^#\/([a-z]+)(?:\?q=(.*))?$/);
    S.page = m && PAGES.some((p) => p.id === m[1]) ? m[1] : 'overview';
    S.q = m && m[2] ? decodeURIComponent(m[2]) : '';
  }
  function renderNav() {
    const groups = [];
    PAGES.filter(visible).forEach((p) => { (groups.find((g) => g[0] === p.group) ?? (groups.push([p.group, []]), groups.at(-1)))[1].push(p); });
    $('#nav').innerHTML = `<div class="brand"><div class="brand-mark">IM</div><div><b>INKMIND</b><small>אפיון מערכת · ${esc(SP.meta.version.split(' ')[0])}</small></div></div>` +
      groups.map(([g, ps]) => `<div class="nav-group">${g}</div>${ps.map((p) => `<a class="item" href="#/${p.id}" ${p.id === S.page ? 'aria-current="page"' : ''}>${p.he}${p.id === 'requirements' ? `<span class="count">${SP.requirements.length}</span>` : p.id === 'decisions' ? `<span class="count">${SP.decisions.length}</span>` : ''}</a>`).join('')}`).join('');
  }
  function render() {
    readHash();
    let p = PAGES.find((x) => x.id === S.page);
    if (!visible(p)) { p = PAGES[0]; S.page = p.id; }
    document.body.dataset.aud = S.aud;
    $$('[data-act="aud"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === S.aud)));
    renderNav();
    $('#crumb').textContent = p.he;
    $('#page').innerHTML = p.render();
    p.mount?.();
    if (S.page === 'design') fillTokens();
    if (S.page === 'agents') updateTasks();
    document.title = `${p.he} · אפיון INKMIND`;
    $('#nav').classList.remove('open');
  }
  const rerender = () => { const y = scrollY; const a = document.activeElement; render(); scrollTo(0, y); a?.id && $('#' + a.id)?.focus?.(); };
  function applyTheme() {
    if (S.theme) document.documentElement.dataset.theme = S.theme; else delete document.documentElement.dataset.theme;
  }

  function exportAll() {
    download('inkmind-spec-decisions.json', JSON.stringify({ exportedAt: new Date().toISOString(), specVersion: SP.meta.version, ...S.decisions }, null, 2));
    toast('הקובץ ירד');
  }

  // --- events (delegated) -----------------------------------------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) { const r = e.target.closest('#results button'); if (r) pickResult(+r.dataset.n); if (e.target.id === 'overlay') closeSearch(); return; }
    const a = t.dataset.act;
    if (a === 'go') { e.preventDefault(); go(t.dataset.page, t.dataset.q); }
    else if (a === 'aud') { S.aud = t.dataset.v; store.set('aud', S.aud); const p = PAGES.find((x) => x.id === S.page); if (!visible(p)) go('overview'); else rerender(); }
    else if (a === 'theme') { S.theme = S.theme === 'dark' ? 'light' : S.theme === 'light' ? null : 'dark'; store.set('theme', S.theme); applyTheme(); toast(S.theme === 'dark' ? 'מצב כהה' : S.theme === 'light' ? 'מצב בהיר' : 'לפי המערכת'); if (S.page === 'design') fillTokens(); }
    else if (a === 'search') openSearch();
    else if (a === 'step') { S.ui.step = +t.dataset.n; rerender(); }
    else if (a === 'state') { S.ui.state = t.dataset.s; rerender(); }
    else if (a === 'stateTab') { S.ui.stateTab = t.dataset.t; rerender(); }
    else if (a === 'matrix') { S.ui.matrix = !S.ui.matrix; rerender(); }
    else if (a === 'phase') { S.ui.appPhase = t.dataset.p; rerender(); }
    else if (a === 'entity') { S.ui.entity = t.dataset.e; rerender(); scrollTo(0, 0); }
    else if (a === 'apiTab') { S.ui.apiTab = t.dataset.t; S.q = ''; rerender(); }
    else if (a === 'exportDecisions') exportAll();
    else if (a === 'copyTask') copy(taskPrompt(reqById(t.dataset.id)), 'המשימה הועתקה');
    else if (a === 'copyTasks') copy($('#taskout').value, 'ההנחיה הועתקה');
    else if (a === 'matrixReset') { S.decisions.matrix = null; saveDecisions(); rerender(); }
  });
  document.addEventListener('change', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const a = t.dataset.act;
    if (a === 'decide') { (S.decisions.reqs[t.dataset.id] ||= {}).d = t.value; saveDecisions(); const c = $(`[data-dchip="${t.dataset.id}"]`); c.textContent = DECISIONS[t.value] ?? ''; c.hidden = !t.value; }
    else if (a === 'pick') {
      (S.decisions.qs[t.dataset.id] ||= {}).pick = t.value; saveDecisions(); toast('נשמר');
      $('#dcount').textContent = `${SP.decisions.filter((d) => S.decisions.qs[d.id]?.pick).length} מתוך ${SP.decisions.length} הוחלט`;
    }
    else if (a === 'stagebox') { S.ui.stage[t.dataset.k] = t.checked; rerender(); }
    else if (a === 'task') { S.ui.tasks[t.dataset.id] = t.checked; updateTasks(); }
  });
  document.addEventListener('input', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const a = t.dataset.act;
    if (a === 'note') { (S.decisions.reqs[t.dataset.id] ||= {}).note = t.value; saveDecisions(); }
    else if (a === 'qnote') { (S.decisions.qs[t.dataset.id] ||= {}).note = t.value; saveDecisions(); }
    else if (a === 'mw' || a === 'ms') {
      const m = matrixState();
      const v = Math.max(a === 'mw' ? 0 : 1, Math.min(5, +t.value || 0));
      if (a === 'mw') m.w[+t.dataset.j] = v; else m.s[+t.dataset.i][+t.dataset.j] = v;
      saveDecisions();
      $('#mtotal').innerHTML = matrixTotalCells(matrixScores());
    }
  });
  $('#q').addEventListener('input', () => { sel = 0; runSearch(); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
    if ($('#overlay').classList.contains('open')) {
      const n = runSearch.items?.length ?? 0;
      if (e.key === 'Escape') closeSearch();
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(n - 1, sel + 1); runSearch(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); runSearch(); }
      else if (e.key === 'Enter') pickResult(sel);
      return;
    }
    if (S.page === 'journey' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      // The page is right to left: the arrow that points forward in reading order is the left one.
      if (e.key === 'ArrowLeft') { S.ui.step = Math.min(SP.journey.length - 1, S.ui.step + 1); rerender(); }
      if (e.key === 'ArrowRight') { S.ui.step = Math.max(0, S.ui.step - 1); rerender(); }
    }
  });
  $('#menu').addEventListener('click', () => $('#nav').classList.toggle('open'));
  window.addEventListener('hashchange', render);

  applyTheme();
  render();
})();
