// RDL Studio (your CLIQinteliQ_RDL_Studio.html), inside the app. Same screens and the same generated SQL pack,
// plus "Save as report": the server converts the RDL into a report of this app, stores the SQL pack and the
// SQL of every section, and the report appears in the menu at once.
// The original vanilla UI runs in a shadow root so its styles do not mix with the reports' styles.
import { ENV, esc, sid, parseRdl, parseSqlFile, gen, defaultModel, cliqDefaults, cliqView, CLIQ, fieldOf, zip } from '../../../shared/rdl/studio.js';

const store = { get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
ENV.store = store;
if (typeof window !== 'undefined') ENV.DOMParser = window.DOMParser;

// kept while you move between reports and the Studio
const S = { readErrors: [], reports: [], cur: -1, tab: 'overview', file: 0, saved: {}, texts: {} };

export const CSS = '.bulk ol{margin:8px 0 0;padding:0;list-style:none;max-height:320px;overflow:auto}.bulk li{display:flex;gap:6px;flex-wrap:wrap;padding:3px 0;font-size:13px;border-bottom:1px solid var(--line)}.bulk li.ok span{color:var(--gd)}.bulk li.fail span{color:var(--bad)}.bulk li small{flex-basis:100%;color:var(--bad)}.bulk li.run{font-weight:600}\n:host{color-scheme:light dark;--bg:light-dark(#f6f7f5,#0f1412);--panel:light-dark(#fff,#161d1a);--ink:light-dark(#14201a,#e8eee9);--mute:light-dark(#5f6b64,#9aa69f);--line:light-dark(#e2e6e1,#26302b);--g:#58A446;--gd:light-dark(#3f7f30,#7cc56a);--o:#E65C00;--warn:light-dark(#9a5b00,#f0a24a);--bad:light-dark(#b42318,#ff8577);--code:light-dark(#f3f5f2,#101613);--sel:light-dark(#eaf5e6,#1d2a22)}\n*{box-sizing:border-box;min-width:0}\n:host{display:block;margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}\nheader{display:flex;align-items:center;gap:14px;padding:12px 20px;background:var(--panel);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5}\n.logo{display:flex;align-items:center;gap:8px;font-weight:800;font-size:18px;letter-spacing:-.2px}\n.logo i{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:7px;background:var(--g);color:#fff;font-style:normal;font-size:16px}\n.logo b{color:var(--g)}.logo .dot{color:var(--o)}\nheader .sub{color:var(--mute);font-size:13px}\nheader .sp{flex:1}\n.wrap{display:grid;grid-template-columns:260px minmax(0,1fr);min-height:calc(100vh - 54px)}\n@media(max-width:860px){.wrap{grid-template-columns:minmax(0,1fr)}aside{border-right:0!important;border-bottom:1px solid var(--line)}}\naside{background:var(--panel);border-right:1px solid var(--line);padding:16px;display:flex;flex-direction:column;gap:14px}\n.drop{border:2px dashed var(--line);border-radius:10px;padding:18px 12px;text-align:center;color:var(--mute);cursor:pointer;transition:.15s}\n.drop:hover,.drop.on{border-color:var(--g);background:var(--sel);color:var(--ink)}\n.drop b{display:block;color:var(--ink);font-size:15px;margin-bottom:2px}\n.rlist{display:flex;flex-direction:column;gap:4px}\n.rlist button{all:unset;cursor:pointer;padding:8px 10px;border-radius:8px;display:flex;justify-content:space-between;gap:8px;align-items:center}\n.rlist button:hover{background:var(--sel)}.rlist button.on{background:var(--sel);box-shadow:inset 3px 0 0 var(--g)}\n.rlist small{color:var(--mute)}\n.rlist .x{color:var(--mute);font-size:12px}\n.hint{font-size:12.5px;color:var(--mute)}\nmain{padding:20px 24px 60px;display:flex;flex-direction:column;gap:16px}\n.empty{max-width:760px;margin:40px auto;text-align:center;color:var(--mute)}\n.empty h1{color:var(--ink);font-size:28px;margin:0 0 8px;letter-spacing:-.4px}\n.steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:22px 0;text-align:left}\n.steps div{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px}\n.steps b{display:block;color:var(--ink)}.steps span{font-size:13px}\n.tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);overflow-x:auto}\n.tabs button{all:unset;cursor:pointer;padding:9px 14px;border-bottom:3px solid transparent;color:var(--mute);white-space:nowrap;font-weight:600;font-size:14px}\n.tabs button.on{color:var(--ink);border-color:var(--g)}\n.tabs .n{display:inline-block;min-width:18px;padding:0 5px;margin-left:5px;border-radius:9px;background:var(--line);font-size:11.5px;text-align:center}\n.tabs .n.bad{background:var(--bad);color:#fff}\nh2{font-size:20px;margin:0;letter-spacing:-.2px}h3{font-size:15px;margin:0 0 8px}\n.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px}\n.grid{display:grid;gap:12px}.g4{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.g2{grid-template-columns:repeat(auto-fit,minmax(320px,1fr))}\n.kpi span{font-size:12.5px;color:var(--mute)}.kpi b{display:block;font-size:26px;font-weight:800;letter-spacing:-.5px}\n.find{display:flex;gap:10px;padding:10px 12px;border-radius:8px;border:1px solid var(--line);margin-bottom:8px;align-items:flex-start}\n.find i{font-style:normal;font-weight:800;font-size:12px;padding:2px 7px;border-radius:5px;color:#fff;flex:none}\n.find.high i{background:var(--bad)}.find.med i{background:var(--o)}.find.low i{background:var(--mute)}\n.find p{margin:0}.find small{display:block;color:var(--mute)}\ntable{border-collapse:collapse;width:100%;font-size:13.5px}\nth{text-align:left;color:var(--mute);font-weight:600;font-size:12.5px;padding:7px 8px;border-bottom:1px solid var(--line);white-space:nowrap}\ntd{padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}\ntd code,.mono{font:12.5px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}\n.scroll{overflow-x:auto}\npre{margin:0;background:var(--code);border:1px solid var(--line);border-radius:8px;padding:12px;overflow:auto;max-height:480px;font:12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}\n.kw{color:light-dark(#1f5fbf,#79a8ff);font-weight:600}.str{color:light-dark(#8a4b00,#f3b26b)}.cm{color:var(--mute);font-style:italic}.var{color:var(--o)}\n.pill{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;background:var(--line);margin:1px 3px 1px 0;white-space:nowrap}\n.pill.g{background:var(--sel);color:var(--gd)}.pill.o{background:light-dark(#fdeee3,#3a2414);color:var(--o)}\nbutton.btn,a.btn{font:600 14px system-ui,sans-serif;padding:9px 14px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--ink);cursor:pointer;text-decoration:none;display:inline-flex;gap:6px;align-items:center;min-height:40px}\nbutton.btn.pri{background:var(--g);border-color:var(--g);color:#fff}\nbutton.btn:hover{border-color:var(--g)}\n:focus-visible{outline:3px solid var(--o);outline-offset:2px}\nlabel.f{display:grid;gap:3px;font-size:12.5px;color:var(--mute)}\nselect,input[type=text],input[type=number]{font:14px system-ui,sans-serif;padding:7px 9px;border:1px solid var(--line);border-radius:7px;background:var(--panel);color:var(--ink);min-height:36px;width:100%}\n.row{display:flex;gap:10px;flex-wrap:wrap;align-items:end}\n.chk{display:flex;flex-wrap:wrap;gap:6px}\n.chk label{display:inline-flex;gap:6px;align-items:center;border:1px solid var(--line);border-radius:7px;padding:5px 9px;cursor:pointer;font-size:13.5px}\n.chk label:has(input:checked){border-color:var(--g);background:var(--sel)}\n.files{display:grid;grid-template-columns:260px minmax(0,1fr);gap:12px}\n@media(max-width:900px){.files{grid-template-columns:minmax(0,1fr)}}\n.flist button{all:unset;display:block;cursor:pointer;padding:8px 10px;border-radius:7px;font:13px ui-monospace,monospace}\n.flist button.on,.flist button:hover{background:var(--sel)}\n.flist small{display:block;color:var(--mute);font-family:system-ui}\n.note{font-size:13px;color:var(--mute)}\n.ok{color:var(--gd);font-weight:600}.bad{color:var(--bad);font-weight:600}\n.toast{position:fixed;bottom:18px;right:18px;background:var(--ink);color:var(--bg);padding:10px 14px;border-radius:8px;font-size:14px;opacity:0;transition:.2s;pointer-events:none}\n.toast.on{opacity:1}';
const MARKUP = '<header>\n  <div class="logo"><i>↖</i><span><b>CliQ</b>inte<span class="dot">l</span>iQ</span></div>\n  <span class="sub">RDL Studio · SSRS report → micro tables, formulas and CLIQinteliQ datasets</span>\n  <span class="sp"></span>\n  <span class="note" id="privacy">Reports are read in your browser. “Save as report” stores the file and its SQL on this app’s server.</span>\n</header>\n<div class="wrap">\n  <aside>\n    <div class="drop" id="drop" tabindex="0" role="button" aria-label="Attach .rdl or .sql files"><b>Attach reports</b>Drop .rdl / .sql files or a .zip of them here, or click to choose<input type="file" id="file" accept=".rdl,.sql,.xml,.txt,.zip" multiple hidden></div>\n    <div class="rlist" id="rlist"></div>\n    <div class="hint" id="allbtn"></div>\n    <div id="bulk"></div>\n    <p class="hint">Passwords in connection strings are masked and never written to the generated files.</p>\n  </aside>\n  <main id="main"></main>\n</div>\n<div class="toast" id="toast"></div>';

// The Studio's own colours follow the app theme (light / dark, accent): its variables are pointed at
// the app's design tokens, which reach into the shadow root by inheritance.
const THEME_VARS = ':host{--panel:var(--surface);--line:var(--rule);--g:var(--accent);--gd:var(--accent-text);--o:var(--s2);--code:var(--sunken);--sel:var(--accent-soft)}';
function themed(css) {
  return css
    .replace(/:host\{color-scheme:light dark;[^}]*\}/, THEME_VARS)
    .replace(/system-ui,-apple-system,"Segoe UI",Roboto,sans-serif/g, 'var(--font)')
    .replace(/(font:\d+ \d+px )system-ui,sans-serif/g, '$1var(--font)')
    .replace(/(font:14px )system-ui,sans-serif/g, '$1var(--font)')
    + '\n.logo i,button.btn.pri,.tabs .n.bad,.find i{color:var(--accent-ink)}.find.high i,.tabs .n.bad{color:#fff}'
    + '\nbutton.btn,select,input[type=text],input[type=number]{border-radius:10px}.card{border-radius:var(--r,14px);box-shadow:var(--shadow)}'
    + '\n:focus-visible{outline:2px solid var(--accent);outline-offset:2px}';
}

export function mountStudio(root, { onSaved } = {}) {
  root.innerHTML = `<style>${themed(CSS)}</style>` + MARKUP;
  const $ = (id) => root.getElementById(id);
  const toast = (m) => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2600); };
  function download(data, name) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: /\.zip$/.test(name) ? 'application/zip' : 'text/plain' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('Downloaded ' + name);
  }
  // Bulk save: one file at a time, so every report reaches the menu as soon as it is done and one bad
  // RDL never stops the others. The list on the left shows each file's state.
  S.jobs = S.jobs || [];
  function renderJobs() {
    const el = $('bulk'); if (!el) return;
    const unread = S.readErrors.map((x) => `<li class="fail"><span>✗</span> ${esc(x.name)}<small>${esc(x.error)}</small></li>`).join('');
    if (!S.jobs.length) { el.innerHTML = unread ? `<div class="card bulk"><b>Not read</b><ol>${unread}</ol></div>` : ''; return; }
    const done = S.jobs.filter((j) => j.state === 'ok').length, bad = S.jobs.filter((j) => j.state === 'fail').length;
    el.innerHTML = `<div class="card bulk"><b>Saving ${done + bad} of ${S.jobs.length}</b> <span class="note">${done} saved${bad ? ' · ' + bad + ' failed' : ''}</span>
      <ol>${unread}${S.jobs.map((j) => `<li class="${j.state}"><span>${j.state === 'ok' ? '✓' : j.state === 'fail' ? '✗' : j.state === 'run' ? '…' : '·'}</span> ${esc(j.name)}${j.state === 'ok' ? ` <a href="#/${esc(j.id)}">open</a>` : ''}${j.error ? `<small>${esc(j.error)}</small>` : ''}</li>`).join('')}</ol></div>`;
  }
  async function saveReports(list) {
    if (S.busy) { toast('A save is already running'); return; }
    S.busy = true;
    S.jobs = list.map((R) => ({ name: R.name, R, state: 'wait' }));
    renderJobs();
    for (const j of S.jobs) {
      j.state = 'run'; renderJobs();
      try {
        const R = j.R;
        const r = await fetch('/api/studio/save', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ fileName: R.name + '.' + (R.kind === 'sql' ? 'sql' : 'rdl'), text: S.texts[R.name], model: R.model }) });
        const x = await r.json().catch(() => null);
        if (!r.ok || !x?.id) throw new Error((x && x.error) || r.status + ' ' + r.statusText);
        j.state = 'ok'; j.id = x.id; S.saved[R.name] = x.id;
        onSaved?.([x.id]); // the menu gets it now
      } catch (e) { j.state = 'fail'; j.error = e.message; }
      renderJobs();
    }
    S.busy = false;
    const ok = S.jobs.filter((j) => j.state === 'ok').length, bad = S.jobs.length - ok;
    render();
    toast(ok + ' saved as report' + (ok === 1 ? '' : 's') + (bad ? ' · ' + bad + ' failed (see the list)' : '') + ' · see the menu');
  }

  // .zip of reports: read in the browser (stored or deflated entries)
  async function unzip(file) {
    const buf = new Uint8Array(await file.arrayBuffer()), dv = new DataView(buf.buffer);
    let e = buf.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('not a zip file');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = []; const dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = dec.decode(buf.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (!/\.(rdl|sql)$/i.test(name) || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), data = buf.subarray(start, start + csize);
      let bytes;
      if (method === 0) bytes = data;
      else if (method === 8) bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else continue;
      out.push(new File([bytes], name.split('/').pop()));
    }
    return out;
  }

function hl(sql){return esc(sql).replace(/(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^']|'')*')|(@\w+)|\b(SELECT|FROM|WHERE|INNER|LEFT|RIGHT|OUTER|JOIN|ON|GROUP|BY|ORDER|UNION|ALL|AS|AND|OR|NOT|IN|IS|NULL|CASE|WHEN|THEN|ELSE|END|DECLARE|SET|IF|BEGIN|EXISTS|CREATE|TABLE|VIEW|PROCEDURE|FUNCTION|RETURNS|RETURN|INSERT|INTO|DELETE|EXEC|GO|WITH|NOLOCK|SUM|COUNT|ISNULL|COALESCE|CAST|CONVERT|BETWEEN|DISTINCT|TOP|MERGE|USING|MATCHED|VALUES|UPDATE|TRAN|COMMIT|ROLLBACK|WHILE|TRY|CATCH|INDEX|CLUSTERED|DROP|GRANT|SCHEMA)\b/gi,(m,c,s,v,k)=>c?`<span class="cm">${c}</span>`:s?`<span class="str">${s}</span>`:v?`<span class="var">${v}</span>`:`<span class="kw">${k}</span>`)}
function renderList(){renderJobs();$('rlist').innerHTML=S.reports.map((r,i)=>`<button class="${i===S.cur?'on':''}" data-i="${i}"><span>${esc(r.name)}<br><small>${r.kind.toUpperCase()} · ${r.datasets.length} datasets · ${r.formulas.length} formulas</small></span>${S.saved[r.name]?'<span class="pill g">saved</span>':''}${r.findings.some(f=>f.sev==='high')?'<span class="pill o">security</span>':''}</button>`).join('');
  $('allbtn').innerHTML=S.reports.length?`<button class="btn pri" id="saveall" type="button">Save all ${S.reports.length} as reports</button>${S.reports.length>1?` <button class="btn" id="dlall" type="button">Download all ${S.reports.length} packs</button>`:''}`:'';
  const sa=$('saveall');if(sa)sa.onclick=()=>saveReports(S.reports);
  const b=$('dlall');if(b)b.onclick=()=>{const files=[];S.reports.forEach(r=>{const o=gen(r);Object.entries(o).forEach(([k,v])=>files.push([sid(r.name)+'/'+k,v]))});download(zip(files),'CLIQinteliQ_RDL_packs.zip')}}
function render(){renderList();const R=S.reports[S.cur];const M=$('main');
  if(!R){M.innerHTML=`<div class="empty"><h1>Turn SSRS reports into instant CLIQinteliQ data</h1><p>Attach one or many .rdl files (or the report's .sql). The studio reads every dataset, parameter, table layout and formula, flags security problems, and writes the SQL your DBA runs.</p>
    <div class="steps"><div><b>1 · Attach</b><span>.rdl or .sql, many at once</span></div><div><b>2 · Inspect</b><span>datasets, tables used, layout, formulas, security</span></div><div><b>3 · Model</b><span>dimensions, measures, ratios, date type</span></div><div><b>4 · Map</b><span>to a CLIQinteliQ dataset (sales, coll, tb …)</span></div><div><b>5 · Download</b><span>micro tables, refresh, validation, jobs, micro JSON</span></div></div>
    <button class="btn pri" type="button" id="choose">Choose files</button></div>`;const ch=$('choose');if(ch)ch.onclick=()=>$('file').click();return}
  const tabs=[['overview','Overview'],['security','Security',R.findings.length,R.findings.some(f=>f.sev==='high')],['datasets','Datasets',R.datasets.length],['layout','Layout',R.tablix.length+R.charts.length],['formulas','Formulas',R.formulas.length],['model','Model'],['map','CLIQinteliQ mapping'],['generate','Generate']];
  M.innerHTML=`<div class="row" style="justify-content:space-between;align-items:center"><div><h2>${esc(R.name)}</h2><span class="note">${R.kind.toUpperCase()} · main dataset <b>${esc(R.model.ds||'—')}</b></span></div><span class="row"><button class="btn pri" id="save1" type="button">Save as report</button><button class="btn" id="dl" type="button">Download SQL pack</button></span></div>
   <nav class="tabs" role="tablist">${tabs.map(([k,l,n,b])=>`<button role="tab" aria-selected="${S.tab===k}" class="${S.tab===k?'on':''}" data-tab="${k}">${l}${n!=null?`<span class="n${b?' bad':''}">${n}</span>`:''}</button>`).join('')}</nav><div id="pane"></div>`;
  $('dl').onclick=()=>dlOne(R);$('save1').onclick=()=>saveReports([R]);if(S.saved[R.name])M.querySelector('h2').insertAdjacentHTML('afterend',`<span class="pill g">saved as report · <a href="#/${esc(S.saved[R.name])}">open</a></span> `);
  M.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{S.tab=b.dataset.tab;render()});
  ({overview,security,datasets,layout,formulas,model,map,generate})[S.tab](R,$('pane'))}
function dlOne(R){const o=gen(R);download(zip(Object.entries(o)),`CLIQinteliQ_${sid(R.name)}_pack.zip`)}
function overview(R,P){const d=R.mainDs||{fields:[],tables:[]};const tables=[...new Set(R.datasets.filter(x=>!x.infra).flatMap(x=>x.tables))];
  P.innerHTML=`<div class="grid g4">${[['Datasets',R.datasets.length],['Fields in main dataset',d.fields.length],['Parameters',R.params.length],['Tables / matrices',R.tablix.length],['Charts',R.charts.length],['Formulas',R.formulas.length],['ERP tables',tables.length],['Security findings',R.findings.length]].map(([l,v])=>`<div class="card kpi"><span>${l}</span><b>${v}</b></div>`).join('')}</div>
  <div class="grid g2"><div class="card"><h3>ERP tables read</h3>${tables.map(t=>`<span class="pill">${esc(t)}</span>`).join('')||'<span class="note">none found</span>'}<h3 style="margin-top:14px">ERP functions</h3>${[...new Set(R.datasets.flatMap(x=>x.funcs))].map(t=>`<span class="pill o">${esc(t)}</span>`).join('')||'<span class="note">none</span>'}</div>
  <div class="card"><h3>What will be generated</h3><p class="note">Micro fact <code>rcq.${sid(R.name)}_Fact</code> and aggregate <code>rcq.${sid(R.name)}_Agg</code> with ${R.model.dims.length} dimensions × ${R.model.meas.length} measures, a month-by-month refresh, instant functions with the report's ${R.model.ratios.length} ratios, validation, an SQL Agent job${R.model.cliq!=='none'?` and the CLIQinteliQ <b>${R.model.cliq}</b> dataset`:''}.</p><p class="note">Date field <b>${esc(R.model.dateF||'—')}</b> (${R.model.dateMode}) · refresh parameters <b>${esc(R.model.fromP||'—')}</b> → <b>${esc(R.model.toP||'—')}</b></p></div></div>
  <div class="card"><h3>Parameters</h3><div class="scroll"><table><thead><tr><th>Name</th><th>Type</th><th>Multi-value</th><th>Hidden</th><th>Default</th><th>List from</th></tr></thead><tbody>${R.params.map(p=>`<tr><td>${esc(p.name)}</td><td>${p.type}</td><td>${p.multi?'yes':''}</td><td>${p.hidden?'yes':''}</td><td>${esc(p.def)}</td><td>${esc(p.list)}</td></tr>`).join('')}</tbody></table></div></div>`}
function security(R,P){P.innerHTML=`<div class="card">${R.findings.length?R.findings.map(f=>`<div class="find ${f.sev}"><i>${f.sev==='high'?'HIGH':f.sev==='med'?'MEDIUM':'LOW'}</i><p>${esc(f.t)}<small>${esc(f.d)}</small></p></div>`).join(''):'<p class="ok">No security findings.</p>'}</div>
  <div class="card"><h3>Data sources (passwords masked)</h3><table><thead><tr><th>Name</th><th>Connection</th></tr></thead><tbody>${R.sources.map(s=>`<tr><td>${esc(s.name)}</td><td class="mono">${esc(s.connect||s.ref||'shared')}</td></tr>`).join('')||'<tr><td colspan="2" class="note">none (plain SQL file)</td></tr>'}</tbody></table></div>`}
function datasets(R,P){P.innerHTML=R.datasets.map(d=>`<div class="card"><div class="row" style="justify-content:space-between"><h3>${esc(d.name)} ${d===R.mainDs?'<span class="pill g">main</span>':''}${d.infra?'<span class="pill o">infrastructure — not converted</span>':''}</h3><span class="note">source ${esc(d.source)} · ${d.fields.length} fields</span></div>
  <p class="note">Tables: ${d.tables.map(t=>`<span class="pill">${esc(t)}</span>`).join('')||'—'} Functions: ${d.funcs.map(t=>`<span class="pill o">${esc(t)}</span>`).join('')||'—'} Parameters: ${d.params.map(t=>`<span class="pill">@${esc(t)}</span>`).join('')||'—'}</p>
  <p class="note">Query columns${d.ordered?' (in SELECT order)':' (order not confirmed)'}: ${(d.qfields||d.fields).map(f=>`<span class="pill${d.secret.includes(f.name)?' o':''}">${esc(f.name)}</span>`).join('')}</p>${(d.calc||[]).length?`<p class="note">Calculated in the report: ${d.calc.map(f=>`<span class="pill g" title="${esc(f.value)}">${esc(f.name)}</span>`).join('')}</p>`:''}
  <details><summary class="note" style="cursor:pointer">SQL (${d.command.split('\n').length} lines)</summary><pre>${hl(d.command.trim())}</pre></details></div>`).join('')}
function layout(R,P){P.innerHTML=`<div class="card"><h3>Tables and matrices</h3><div class="scroll"><table><thead><tr><th>Name</th><th>Dataset</th><th>Row groups</th><th>Columns</th></tr></thead><tbody>${R.tablix.map(t=>`<tr><td>${esc(t.name)}</td><td>${esc(t.dataset)}</td><td>${t.groups.map(g=>g.exprs.map(x=>`<span class="pill g">${esc(fieldOf(x)||x)}</span>`).join('')).join(' › ')||'—'}</td><td class="note">${esc((t.rows[0]||[]).filter(Boolean).join(' · '))}</td></tr>`).join('')||'<tr><td colspan="4" class="note">none</td></tr>'}</tbody></table></div></div>
  <div class="card"><h3>Charts</h3><table><thead><tr><th>Name</th><th>Dataset</th><th>Category</th><th>Values</th></tr></thead><tbody>${R.charts.map(c=>`<tr><td>${esc(c.name)}</td><td>${esc(c.dataset)}</td><td>${c.cats.map(x=>`<span class="pill g">${esc(fieldOf(x)||x)}</span>`).join('')}</td><td class="mono">${esc(c.values.join('  '))}</td></tr>`).join('')||'<tr><td colspan="4" class="note">none</td></tr>'}</tbody></table></div>`}
function formulas(R,P){P.innerHTML=`<div class="card"><p class="note">Every expression in the report, converted to SQL (used in the instant functions) and JavaScript (for screens).</p><div class="scroll"><table><thead><tr><th>Uses</th><th>Column header</th><th>Expression</th><th>Meaning</th><th>SQL</th></tr></thead><tbody>${R.formulas.map(f=>`<tr><td>${f.n}</td><td>${esc(f.name)}</td><td class="mono">${esc(f.e)}</td><td>${esc(f.meaning)}</td><td class="mono">${esc(f.sql||'—')}</td></tr>`).join('')}</tbody></table></div></div>`}
function save(R){store.set('rdlstudio:'+R.name,R.model)}
function model(R,P){const m=R.model,d=R.datasets.find(x=>x.name===m.ds)||R.mainDs;const names=d?(d.qfields||d.fields).map(f=>f.name):[];
  P.innerHTML=`<div class="card"><div class="row">
    <label class="f" style="flex:1 1 200px">Main dataset<select id="m-ds">${R.datasets.filter(x=>!x.infra).map(x=>`<option ${x.name===m.ds?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="f" style="flex:1 1 160px">Date field<select id="m-date">${['',...names].map(n=>`<option ${n===m.dateF?'selected':''}>${esc(n)}</option>`).join('')}</select></label>
    <label class="f" style="flex:1 1 200px">Date stored as<select id="m-dm">${[['HBS','HBS integer (dbo.englishHBS)'],['DATE','date / datetime'],['YMD','yyyymmdd integer']].map(([v,l])=>`<option value="${v}" ${v===m.dateMode?'selected':''}>${l}</option>`).join('')}</select></label>
    <label class="f" style="flex:1 1 140px">From parameter<select id="m-fp">${['',...(d?d.params:[])].map(n=>`<option ${n===m.fromP?'selected':''}>${esc(n)}</option>`).join('')}</select></label>
    <label class="f" style="flex:1 1 140px">To parameter<select id="m-tp">${['',...(d?d.params:[])].map(n=>`<option ${n===m.toP?'selected':''}>${esc(n)}</option>`).join('')}</select></label>
    <label class="f" style="flex:1 1 160px">Second level (drill)<select id="m-sub">${['',...names].map(n=>`<option ${n===m.sub?'selected':''}>${esc(n)}</option>`).join('')}</select></label></div></div>
  <div class="card"><h3>Dimensions <span class="note">— one micro slice each (found from the report's groupings)</span></h3><div class="chk" id="m-dims">${names.map(n=>`<label><input type="checkbox" value="${esc(n)}" ${m.dims.includes(n)?'checked':''}>${esc(n)}</label>`).join('')}</div></div>
  <div class="card"><h3>Measures <span class="note">— summed (found from Sum() in the report)</span></h3><div class="chk" id="m-meas">${names.map(n=>`<label><input type="checkbox" value="${esc(n)}" ${m.meas.includes(n)?'checked':''}>${esc(n)}</label>`).join('')}</div></div>
  <div class="card"><h3>Latest value <span class="note">— shown per row as its latest (MAX) value, never summed: e.g. last bill time (app only)</span></h3><div class="chk" id="m-info">${names.map(n=>`<label><input type="checkbox" value="${esc(n)}" ${(m.info||[]).includes(n)?'checked':''}>${esc(n)}</label>`).join('')}</div></div>
  <div class="card"><h3>Ratios <span class="note">— the report's own, computed after summing</span></h3><table><thead><tr><th>Name</th><th>SQL</th></tr></thead><tbody>${m.ratios.map((r,i)=>`<tr><td><input type="text" data-r="${i}" value="${esc(r.name)}"></td><td class="mono">${esc(r.sql)}</td></tr>`).join('')||'<tr><td colspan="2" class="note">none in this report</td></tr>'}</tbody></table>
  <div class="row" style="margin-top:10px"><button class="btn" id="m-reset" type="button">Reset to detected</button></div></div>`;
  const upd=()=>{m.ds=$('m-ds').value;m.dateF=$('m-date').value;m.dateMode=$('m-dm').value;m.fromP=$('m-fp').value;m.toP=$('m-tp').value;m.sub=$('m-sub').value;
    m.dims=[...P.querySelectorAll('#m-dims input:checked')].map(x=>x.value);m.meas=[...P.querySelectorAll('#m-meas input:checked')].map(x=>x.value);m.info=[...P.querySelectorAll('#m-info input:checked')].map(x=>x.value);
    P.querySelectorAll('[data-r]').forEach(x=>{m.ratios[+x.dataset.r].name=sid(x.value)||'Ratio'});save(R)};
  P.querySelectorAll('select,input').forEach(x=>x.addEventListener('change',()=>{const dsChanged=x.id==='m-ds';upd();if(dsChanged){R.mainDs=R.datasets.find(y=>y.name===m.ds);R.model=defaultModel(R);save(R)}render()}));
  $('m-reset').onclick=()=>{R.model=defaultModel(R);save(R);render();toast('Reset to detected model')}}
function map(R,P){const m=R.model;const c=CLIQ[m.cliq]||CLIQ.none;const cur=m.cliqMap||cliqDefaults(R);
  P.innerHTML=`<div class="card"><div class="row"><label class="f" style="flex:1 1 320px">CLIQinteliQ dataset fed by this report<select id="c-ds">${Object.entries(CLIQ).map(([k,v])=>`<option value="${k}" ${k===m.cliq?'selected':''}>${esc(v.label)}</option>`).join('')}</select></label></div>
   <p class="note">Each output column must keep its name. Write an expression over the report's fields in [brackets]; Dt is the converted date. Aggregates (SUM, COUNT) are grouped by the other columns automatically.</p></div>
   ${c.f.length?`<div class="card"><div class="scroll"><table><thead><tr><th>Output column</th><th>Meaning</th><th>Expression</th></tr></thead><tbody>${c.f.map(([k,h])=>`<tr><td class="mono"><b>${k}</b></td><td class="note">${esc(h)}</td><td><input type="text" class="mono" data-k="${k}" value="${esc(cur[k]||'')}"></td></tr>`).join('')}</tbody></table></div>
   <div class="row" style="margin-top:10px"><button class="btn" id="c-reset" type="button">Reset to suggested</button></div></div>
   <div class="card"><h3>Preview</h3><pre>${hl(cliqView(R,`rcq.${sid(R.name)}_Fact`))}</pre></div>`:''}`;
  $('c-ds').onchange=e=>{m.cliq=e.target.value;m.cliqMap=null;save(R);render()};
  P.querySelectorAll('[data-k]').forEach(x=>x.addEventListener('change',()=>{m.cliqMap={...(m.cliqMap||cliqDefaults(R)),[x.dataset.k]:x.value};save(R);render()}));
  const rb=$('c-reset');if(rb)rb.onclick=()=>{m.cliqMap=null;save(R);render()}}
function generate(R,P){const o=gen(R);const names=Object.keys(o);if(S.file>=names.length)S.file=0;const cur=names[S.file];
  P.innerHTML=`<div class="files"><div class="card flist">${names.map((n,i)=>`<button class="${i===S.file?'on':''}" data-f="${i}">${esc(n)}<small>${(o[n].length/1024).toFixed(1)} KB · ${o[n].split('\n').length} lines</small></button>`).join('')}
    <div class="row" style="margin-top:10px"><button class="btn pri" id="g-zip" type="button">Download all (zip)</button><button class="btn" id="g-one" type="button">Download this file</button><button class="btn" id="g-copy" type="button">Copy</button></div></div>
    <div class="card"><h3 class="mono">${esc(cur)}</h3><pre>${/\.sql$/.test(cur)?hl(o[cur]):esc(o[cur])}</pre></div></div>`;
  P.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{S.file=+b.dataset.f;render()});
  $('g-zip').onclick=()=>dlOne(R);$('g-one').onclick=()=>download(new Blob([o[cur]],{type:'text/plain'}),cur);
  $('g-copy').onclick=()=>{navigator.clipboard?.writeText(o[cur]).then(()=>toast('Copied'),()=>toast('Copy is blocked here: use Download'))}}

async function addFiles(list){const flat=[];for(const f of list){if(/\.zip$/i.test(f.name)){try{flat.push(...await unzip(f))}catch(e){S.readErrors=S.readErrors.filter(x=>x.name!==f.name);S.readErrors.push({name:f.name,error:'could not read: '+e.message});toast(f.name+': '+e.message)}}else flat.push(f)}list=flat;let added=0;for(const f of list){try{const t=String(await f.text()).replace(/^\uFEFF/,'');const R=/\.sql$|\.txt$/i.test(f.name)&&!/<Report[\s>]/.test(t)?parseSqlFile(t,f.name):parseRdl(t,f.name);
    S.texts[R.name]=t;const i=S.reports.findIndex(r=>r.name===R.name);if(i>=0)S.reports[i]=R;else S.reports.push(R);S.readErrors=S.readErrors.filter(x=>x.name!==f.name);S.cur=S.reports.indexOf(R);added++}catch(e){S.readErrors=S.readErrors.filter(x=>x.name!==f.name);S.readErrors.push({name:f.name,error:'could not read: '+e.message});toast(f.name+': '+e.message)}}
  renderJobs();if(added){S.tab='overview';render();toast(added+' report'+(added>1?'s':'')+' read')}}
const drop=$('drop');drop.onclick=()=>$('file').click();drop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('file').click()}};
$('file').onchange=e=>{addFiles([...e.target.files]);e.target.value=''};
['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('on')}));
['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('on')}));
drop.addEventListener('drop',e=>addFiles([...e.dataTransfer.files]));
const dov=e=>e.preventDefault(),ddrop=e=>{if(!e.composedPath().includes(drop)){e.preventDefault();addFiles([...e.dataTransfer.files])}};document.addEventListener('dragover',dov);document.addEventListener('drop',ddrop);
$('rlist').onclick=e=>{const b=e.target.closest('[data-i]');if(b){S.cur=+b.dataset.i;S.file=0;render()}};

  render();
  return () => { document.removeEventListener('dragover', dov); document.removeEventListener('drop', ddrop); };
}
