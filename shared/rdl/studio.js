// CLIQinteliQ RDL Studio engine (from CLIQinteliQ_RDL_Studio.html), shared by the browser and the server.
// Reads .rdl / .sql, flags security problems, builds the micro model and writes the SQL pack.
// ENV.DOMParser: window.DOMParser in the browser, @xmldom/xmldom on the server. ENV.store: model memory.
import { resultColumns, selectItems, columnKind } from './sqlColumns.js';
export const ENV = { DOMParser: typeof DOMParser !== 'undefined' ? DOMParser : null, store: { get: () => null, set: () => {} } };
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const sid=s=>String(s).replace(/\W+/g,'_').replace(/^(\d)/,'_$1');
export const br=s=>'['+String(s).replace(/]/g,']]')+']';

/* =================== parsing =================== */
const mask=s=>String(s||'').replace(/(password|pwd)\s*=\s*[^;"&]*/gi,'$1=***');
const SECRET=/(pwd|password|passwd|secret|productkey|^sqlp$)/i;
const INFRA=/sys\.master_files|hostdetails|sys\.databases/i;
const SQLKW=new Set(['select','where','on','as','the','sys','values','set','top']);
function sqlMeta(cmd){
  // commented-out SQL (e.g. --declare @intFromDate ...) is not part of the query: no phantom parameters or tables
  cmd=String(cmd||'').replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g,m=>m[0]==="'"?m:' ');
  const tables=[...new Set([...cmd.matchAll(/\b(?:from|join)\s+((?:\[?\w+\]?\.)?\[?[A-Za-z_]\w*\]?)/gi)].map(m=>m[1].replace(/[\[\]]/g,'').split('.').pop()))].filter(t=>!SQLKW.has(t.toLowerCase())&&!/^#/.test(t)).sort();
  const funcs=[...new Set([...cmd.matchAll(/\b(dbo\.\w+)\s*\(/gi)].map(m=>m[1]))].sort();
  const fshort=new Set(funcs.map(f=>f.split('.').pop().toLowerCase()));for(let i=tables.length-1;i>=0;i--)if(fshort.has(tables[i].toLowerCase()))tables.splice(i,1);
  const used=[...new Set([...cmd.matchAll(/@(\w+)/g)].map(m=>m[1]))];
  const declared=new Set([...cmd.matchAll(/declare\s+@(\w+)/gi),...cmd.matchAll(/,\s*@(\w+)\s+(?:int|nvarchar|varchar|date|datetime|decimal|bit|bigint|money|numeric)/gi)].map(m=>m[1].toLowerCase()));
  return {tables,funcs,params:used.filter(u=>!declared.has(u.toLowerCase())),hbs:/englishhbs/i.test(cmd),nolock:/with\s*\(\s*nolock\s*\)/i.test(cmd),innerItem:/inner\s+join\s+itemproperties\b/i.test(cmd)};
}
const childs=(el,name)=>el?[...el.childNodes].filter(c=>c.nodeType===1&&c.localName===name):[];
const child=(el,name)=>childs(el,name)[0]||null;
const txt=(el,name,d='')=>{const c=child(el,name);return c?c.textContent:d};
const all=(el,name)=>el?[...el.getElementsByTagNameNS('*',name)]:[];
function parseRdl(text,fname){
  const doc=new ENV.DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length) throw new Error('not valid XML');
  const root=doc.documentElement;if(root.localName!=='Report')throw new Error('not an SSRS report (no <Report> root)');
  const R={name:fname.replace(/\.[^.]+$/,''),kind:'rdl',sources:[],params:[],datasets:[],tablix:[],charts:[],exprs:new Map,code:'',findings:[]};
  for(const d of all(root,'DataSource')){const cs=all(d,'ConnectString')[0];const raw=cs?cs.textContent:'';
    R.sources.push({name:d.getAttribute('Name'),connect:mask(raw),shared:!!child(d,'DataSourceReference'),ref:txt(d,'DataSourceReference')});
    if(/password\s*=\s*"?\s*&\s*Parameters!/i.test(raw)||/Parameters!\w+\.Value\s*$/i.test(raw)&&/password/i.test(raw))R.findings.push({sev:'high',t:`Data source ${d.getAttribute('Name')} takes the SQL login and password from report parameters`,d:'They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.'});
    else if(/password\s*=\s*[^;"&]+/i.test(raw))R.findings.push({sev:'high',t:`Data source ${d.getAttribute('Name')} stores a password inside the .rdl`,d:'Anyone who can download the report can read it. Use a shared data source.'});}
  for(const p of all(root,'ReportParameter')){const dv=all(p,'DefaultValue')[0];const vv=all(p,'ValidValues')[0];
    // every property of the SSRS "Report Parameter Properties" dialog: General (type, blank/null, multiple,
    // visible/hidden/internal), Available Values (ValidValues) and Default Values (DefaultValue)
    const dvRef=dv?all(dv,'DataSetReference')[0]:null;const promptEl=child(p,'Prompt');
    R.params.push({name:p.getAttribute('Name'),type:txt(p,'DataType','String'),multi:txt(p,'MultiValue')==='true',hidden:txt(p,'Hidden')==='true',prompt:txt(p,'Prompt'),
      nullable:txt(p,'Nullable')==='true',allowBlank:txt(p,'AllowBlank')==='true',internal:!promptEl,
      defs:dv&&!dvRef?[...all(dv,'Value')].map(v=>v.getAttribute('xsi:nil')==='true'?null:v.textContent):[],
      defFrom:dvRef?{dataset:txt(dvRef,'DataSetName'),valueField:txt(dvRef,'ValueField')}:null,
      def:dv?[...all(dv,'Value')].map(v=>v.textContent).join(', '):'',list:vv?(all(vv,'DataSetName')[0]||{}).textContent||'static':'',
      valueField:vv?(all(vv,'ValueField')[0]||{}).textContent||'':'',labelField:vv?(all(vv,'LabelField')[0]||{}).textContent||'':'',
      staticValues:vv&&!all(vv,'DataSetName').length?all(vv,'ParameterValue').map(x=>({value:txt(x,'Value'),label:txt(x,'Label')||txt(x,'Value')})):[]})}
  for(const d of all(root,'DataSet')){const q=child(d,'Query');if(!q)continue;const cmd=txt(q,'CommandText');
    const fields=childs(child(d,'Fields'),'Field').map(f=>({name:f.getAttribute('Name'),col:txt(f,'DataField')||'',value:txt(f,'Value')}));
    const qp=all(q,'QueryParameter').map(x=>({name:x.getAttribute('Name'),value:txt(x,'Value')}));
    const ds={name:d.getAttribute('Name'),source:txt(q,'DataSourceName'),type:txt(q,'CommandType','Text'),command:cmd,fields,qparams:qp,...sqlMeta(cmd)};
    ds.secret=fields.filter(f=>SECRET.test(f.name)).map(f=>f.name);ds.infra=INFRA.test(cmd)||ds.secret.length>0;
    if(ds.secret.length)R.findings.push({sev:'high',t:`Dataset ${ds.name} returns ${ds.secret.join(', ')} to the report`,d:'Secrets travel to every viewer of the report. Select only the columns the report needs.'});
    if(ds.innerItem)R.findings.push({sev:'med',t:`Dataset ${ds.name} INNER JOINs ItemProperties`,d:'Sales of items missing in the item master are silently dropped. The generated fact keeps them via the reconciliation check.'});
    if(ds.nolock)R.findings.push({sev:'low',t:`Dataset ${ds.name} reads WITH (NOLOCK)`,d:'Fine for dashboards; totals can move while invoices are being saved. The validation script compares closed periods only.'});
    if(/\bin\s*\(\s*@\w+\s*\)/i.test(cmd))R.findings.push({sev:'low',t:`Dataset ${ds.name} uses IN (@param)`,d:'Rewritten in the procedure to accept All or a comma list through dbo.fnSplit.'});
    orderFields(ds,R);R.datasets.push(ds)}
  for(const t of all(root,'Tablix')){const groups=all(child(t,'TablixRowHierarchy')||t,'Group').map(g=>({name:g.getAttribute('Name'),exprs:all(g,'GroupExpression').map(e=>e.textContent)}));
    const colGroups=all(child(t,'TablixColumnHierarchy'),'Group').map(g=>({name:g.getAttribute('Name'),exprs:all(g,'GroupExpression').map(e=>e.textContent)}));
    const rows=all(t,'TablixRow').map(r=>all(r,'TablixCell').map(c=>{const v=all(c,'Value').map(x=>x.textContent).join(' ');return v}));
    R.tablix.push({name:t.getAttribute('Name'),dataset:txt(t,'DataSetName'),groups:groups.filter(g=>g.exprs.length),colGroups:colGroups.filter(g=>g.exprs.length),rows})}
  for(const c of all(root,'Chart')){R.charts.push({name:c.getAttribute('Name'),dataset:txt(c,'DataSetName'),cats:all(child(c,'ChartCategoryHierarchy')||c,'GroupExpression').map(e=>e.textContent),values:all(c,'Y').map(y=>y.textContent)})}
  for(const v of all(root,'Value')){const s=v.textContent;if(s&&s.startsWith('=')){const k=s.replace(/\s+/g,' ');R.exprs.set(k,(R.exprs.get(k)||0)+1)}}
  for(const g of all(root,'GroupExpression')){const k=g.textContent.replace(/\s+/g,' ');if(k.startsWith('='))R.exprs.set(k,(R.exprs.get(k)||0)+1)}
  const code=all(root,'Code')[0];R.code=code?code.textContent:'';
  return finish(R);
}
function splitTop(s){const out=[];let d=0,q=false,cur='';for(const ch of s){if(ch==="'")q=!q;if(!q){if(ch==='(')d++;if(ch===')')d--}if(ch===','&&d===0&&!q){out.push(cur);cur=''}else cur+=ch}if(cur.trim())out.push(cur);return out}
function selectCols(text){text=text.replace(/\r\n?/g,'\n');const lines=text.split('\n');let start=-1,best=-1;
  lines.forEach((l,i)=>{if(/^\s{0,2}SELECT\b/i.test(l)){const seg=lines.slice(i).join('\n').split(/^\s{0,2}FROM\b/im)[0];if(seg.includes(';'))return;const n=(seg.match(/\bAS\b/gi)||[]).length+splitTop(seg).length;if(n>best){best=n;start=i}}});
  if(start<0)return [];const list=lines.slice(start).join('\n').replace(/^\s*SELECT\s+(DISTINCT\s+)?(TOP\s+\d+\s+)?/i,'').split(/^\s{0,2}FROM\b/im)[0];
  return splitTop(list).map(it=>{const s=it.replace(/--.*$/gm,'').trim();const m=s.match(/\bAS\s+\[([^\]]+)\]\s*$/i)||s.match(/\bAS\s+(\w+)\s*$/i)||s.match(/^\[?([^\]=]+?)\]?\s*=/)||s.match(/(\w+)\]?\s*$/);return {col:m?m[1].trim():'col',expr:s}}).filter(f=>f.expr)}
function orderFields(ds,R){const q=ds.fields.filter(f=>f.col);const calc=ds.fields.filter(f=>!f.col);ds.calc=calc;
  const rc=resultColumns(ds.command);const al=(rc&&q.every(f=>rc.some(c=>c.toLowerCase()===f.col.toLowerCase()))?rc:selectCols(ds.command).map(a=>a.col)).map(c=>c.toLowerCase()); // app addition: read the final SELECT's columns first
  if(al.length===q.length&&q.every(f=>al.includes(f.col.toLowerCase()))){ds.qfields=[...q].sort((a,b)=>al.indexOf(a.col.toLowerCase())-al.indexOf(b.col.toLowerCase()));ds.ordered=true}
  else{ds.qfields=q;ds.ordered=false;if(R&&!ds.infra&&q.length)R.findings.push({sev:'med',t:`Dataset ${ds.name}: column order could not be confirmed from the SQL`,d:`The fact table uses the report's field order (${al.length} columns found in the SELECT, ${q.length} fields in the report). Check that #raw in the refresh procedure lists columns in the query's SELECT order before running.`})}}
function parseSqlFile(text,fname){
  const R={name:fname.replace(/\.[^.]+$/,''),kind:'sql',sources:[],params:[],datasets:[],tablix:[],charts:[],exprs:new Map,code:'',findings:[]};
  text=text.replace(/\r\n?/g,'\n');const lines=text.split('\n');let start=-1,best=-1;
  lines.forEach((l,i)=>{if(/^SELECT\b/i.test(l)){const seg=lines.slice(i).join('\n').split(/^FROM\b/im)[0];if(seg.includes(';'))return;const n=(seg.match(/\bAS\b/gi)||[]).length+splitTop(seg).length;if(n>best){best=n;start=i}}});
  let fields=[];
  if(start>=0){const seg=lines.slice(start).join('\n');const list=seg.replace(/^SELECT\s+(TOP\s+\d+\s+)?/i,'').split(/^FROM\b/im)[0];
    fields=splitTop(list).map(it=>{const s=it.replace(/--.*$/gm,'').trim();let m=s.match(/\bAS\s+\[([^\]]+)\]\s*$/i)||s.match(/\bAS\s+(\w+)\s*$/i);let name=m?m[1]:(s.match(/(\w+)\]?\s*$/)||[])[1]||'col';return {name:sid(name),col:name,expr:s}}).filter(f=>f.expr)}
  const ds={name:'Query',source:'ERP',type:'Text',command:text,fields,qparams:[],...sqlMeta(text)};ds.secret=fields.filter(f=>SECRET.test(f.name)).map(f=>f.name);ds.infra=false;
  for(const p of ds.params)R.params.push({name:p,type:/date|from|to\b/i.test(p)?'DateTime':'String',multi:/name|branch|supplier|div|dep/i.test(p),hidden:false,prompt:'',def:'',list:''});
  fields.forEach(f=>{if(/^\s*\(?\s*SUM\s*\(/i.test(f.expr))R.exprs.set(`=Sum(Fields!${f.name}.Value)`,1)});
  if(ds.nolock)R.findings.push({sev:'low',t:'Query reads WITH (NOLOCK)',d:'Fine for dashboards; the validation script compares closed periods.'});
  if(ds.innerItem)R.findings.push({sev:'med',t:'Query INNER JOINs ItemProperties',d:'Sales of items missing in the item master are silently dropped.'});
  if(/\bin\s*\(\s*@\w+\s*\)/i.test(text))R.findings.push({sev:'low',t:'Query uses IN (@param)',d:'Rewritten in the procedure to accept All or a comma list.'});
  ds.qfields=fields;ds.calc=[];ds.ordered=true;R.datasets.push(ds);return finish(R);
}

/* =================== expressions → SQL / JS =================== */
function explain(e){let m;
  if(m=e.match(/^=Sum\(Fields!(\w+)\.Value\)\s*\/\s*Sum\(Fields!(\w+)\.Value\)$/i))return `ratio Σ ${m[1]} ÷ Σ ${m[2]}`;
  if(m=e.match(/^=Sum\(Fields!(\w+)\.Value\)$/i))return `total Σ ${m[1]}`;
  if(m=e.match(/^=Fields!(\w+)\.Value$/i))return `column ${m[1]}`;
  if(/Parameters!|Globals!|User!/.test(e))return 'heading / parameter';
  if(/CountDistinct\(/i.test(e))return 'distinct count';if(/Count\(/i.test(e))return 'count';if(/Avg\(/i.test(e))return 'average';
  if(/IIf\(|Switch\(/i.test(e))return 'conditional';return 'row expression'}
function toSql(e){if(/Parameters!|Globals!|User!|Format\(|Today\(/.test(e))return null;let s=e.replace(/^=/,'');
  s=s.replace(/CountDistinct\(Fields!(\w+)\.Value\)/gi,'COUNT(DISTINCT [$1])').replace(/Sum\(/gi,'SUM(').replace(/Avg\(/gi,'AVG(').replace(/Count\(/gi,'COUNT(').replace(/Max\(/gi,'MAX(').replace(/Min\(/gi,'MIN(')
    .replace(/Fields!(\w+)\.Value/g,'[$1]').replace(/IIf\(([^,()]+),([^,()]+),([^,()]+)\)/gi,'CASE WHEN $1 THEN $2 ELSE $3 END').replace(/\bAnd\b/g,'AND').replace(/\bOr\b/g,'OR').replace(/<>/g,'<>').replace(/&/g,'+');
  s=s.replace(/\/\s*(SUM\(\[\w+\]\)|\[\w+\])/g,'/ NULLIF($1, 0)');return s}
function toJs(e){if(/Parameters!|Globals!|User!|Format\(|Today\(/.test(e))return null;let s=e.replace(/^=/,'');
  s=s.replace(/Sum\(Fields!(\w+)\.Value\)/gi,"sum(r,'$1')").replace(/CountDistinct\(Fields!(\w+)\.Value\)/gi,"cdist(r,'$1')").replace(/Count\(Fields!(\w+)\.Value\)/gi,'r.length').replace(/Avg\(Fields!(\w+)\.Value\)/gi,"sum(r,'$1')/r.length").replace(/Fields!(\w+)\.Value/g,"row['$1']");
  return '(r,row)=>'+s}
function finish(R){
  const fm=new Map;R.datasets.forEach(d=>d.fields.forEach(f=>fm.set(f.name,d.name)));
  R.mainDs=[...R.datasets].filter(d=>!d.infra).sort((a,b)=>score(R,b)-score(R,a))[0]||R.datasets[0];
  R.formulas=[...R.exprs].map(([e,n])=>({e,n,meaning:explain(e),sql:toSql(e),js:toJs(e),name:headerFor(R,e)})).sort((a,b)=>b.n-a.n);
  const saved=ENV.store.get('rdlstudio:'+R.name);R.model=saved&&saved.ds===R.mainDs?.name?saved:defaultModel(R);return R}
function score(R,d){return d.fields.length+R.tablix.filter(t=>t.dataset===d.name).length*10+R.charts.filter(c=>c.dataset===d.name).length*5+(d.params.some(p=>/date|from/i.test(p))?20:0)}
function headerFor(R,e){for(const t of R.tablix){const hdr=t.rows[0]||[];for(const r of t.rows.slice(1)){const i=r.findIndex(v=>v.replace(/\s+/g,' ')===e);if(i>=0&&hdr[i]&&!hdr[i].startsWith('='))return hdr[i].trim()}}return ''}
const fieldOf=e=>(String(e).match(/^=Fields!(\w+)\.Value$/)||[])[1];
function defaultModel(R){const d=R.mainDs;if(!d)return {};
  const names=(d.qfields||d.fields).map(f=>f.name);
  const meas=[...new Set(R.formulas.map(f=>(f.e.match(/^=Sum\(Fields!(\w+)\.Value\)$/i)||[])[1]).filter(x=>x&&names.includes(x)))];
  if(!meas.length)d.fields.forEach(f=>{if(f.expr&&/^\s*\(?\s*SUM\s*\(/i.test(f.expr))meas.push(f.name)});
  // app addition: how the SQL computes each column (SUM/COUNT = measure, MAX = latest value, ROW_NUMBER = layout only)
  const items=selectItems(d.command),kind=Object.fromEntries((d.qfields||d.fields).map(f=>[f.name,columnKind(items,f.col||f.name)]));
  names.forEach(n=>{if(kind[n]==='sum'&&!meas.includes(n))meas.push(n)});
  const used=new Set(R.formulas.flatMap(f=>[...String(f.e).matchAll(/Fields!(\w+)\.Value/g)].map(x=>x[1])));
  const info=names.filter(n=>kind[n]==='max'&&!meas.includes(n)&&used.has(n));
  const gcount=new Map;const inner=new Map;
  R.tablix.filter(t=>t.dataset===d.name||!t.dataset).forEach(t=>{t.groups.forEach((g,i)=>g.exprs.forEach(x=>{const f=fieldOf(x);if(f&&names.includes(f)){gcount.set(f,(gcount.get(f)||0)+1);if(i>0)inner.set(f,(inner.get(f)||0)+1)}}))});
  R.charts.filter(c=>c.dataset===d.name).forEach(c=>c.cats.forEach(x=>{const f=fieldOf(x);if(f&&names.includes(f))gcount.set(f,(gcount.get(f)||0)+1)}));
  let dims=[...gcount.keys()].filter(f=>!meas.includes(f)&&!info.includes(f)&&kind[f]!=='rownum'&&!/^all_?/i.test(f));
  if(!dims.length)dims=names.filter(n=>/name$/i.test(n)&&!meas.includes(n)&&!info.includes(n)).slice(0,12);
  if(!dims.length)dims=names.filter(n=>!meas.includes(n)&&!/^all_?|date|qty|amt|total|rate|cash|^sl$|id$|code$|invno|^size$|colou?r|style/i.test(n)).slice(0,12);
  const sub=[...inner].filter(x=>!/^all_?/i.test(x[0])).sort((a,b)=>b[1]-a[1])[0];
  const dateF=names.find(n=>/^date$/i.test(n))||names.find(n=>/date/i.test(n))||'';
  const ratios=R.formulas.filter(f=>/^=Sum\(Fields!\w+\.Value\)\s*\/\s*Sum\(Fields!\w+\.Value\)$/i.test(f.e)).map((f,i)=>({name:sid(f.name||('Ratio'+(i+1))).replace(/_+$/,'').replace(/__+/g,'_')||('Ratio'+(i+1)),sql:f.sql,e:f.e}));
  const has=k=>meas.find(x=>x.toLowerCase()===k.toLowerCase());const inv=has('InvTotal'),gst=has('GstAmt'),cost=has('PurRate')||has('CostValue')||has('Cost');
  if(inv&&gst&&cost){const ex=`(SUM([${inv}]) - SUM([${gst}]))`;ratios.push({name:'SalesExGst',sql:ex,e:'auto'},{name:'TrueGP',sql:`${ex} - SUM([${cost}])`,e:'auto'},{name:'TrueGM_pct',sql:`(${ex} - SUM([${cost}])) / NULLIF(${ex}, 0)`,e:'auto'},{name:'TrueMarkup_pct',sql:`(${ex} - SUM([${cost}])) / NULLIF(SUM([${cost}]), 0)`,e:'auto'})}
  const seen=new Set,sqls=new Set;for(let i=ratios.length-1;i>=0;i--){const k=ratios[i].sql.replace(/\s+/g,'');if(sqls.has(k))ratios.splice(i,1);else sqls.add(k)}
  ratios.forEach(r=>{let n=r.name;while(seen.has(n))n+='_2';seen.add(n);r.name=n});
  const fromP=d.params.find(p=>/from|start/i.test(p))||d.params.find(p=>/date/i.test(p))||'';const toP=d.params.find(p=>/(^|_)to|end/i.test(p)&&p!==fromP)||'';
  return {ds:d.name,dims,info,sub:sub?sub[0]:(dims.length===1&&/site|branch|store/i.test(dims[0])?'':(names.find(n=>/site|branch|store/i.test(n)&&!/code|^all|number|no$/i.test(n))||'')),meas,ratios,dateF,dateMode:d.hbs?'HBS':'DATE',fromP,toP,days:3,cliq:guessCliq(d,names),cliqMap:null}}
/* CLIQinteliQ dataset contracts (output names are fixed) */
const CLIQ={
 none:{label:'No CLIQinteliQ dataset (micro tables only)',f:[]},
 sales:{label:'sales — store × category × month',mode:'scope',wm:'month',f:[['store','store code'],['cat','category code'],['month','YYYY-MM'],['sales','net sales ex-GST (SUM)'],['cogs','cost (SUM)'],['md','discount / markdown (SUM)'],['sh','shrink (SUM)']]},
 coll:{label:'coll — daily store collections',mode:'upsert',wm:'date',f:[['date','YYYY-MM-DD'],['store','store code'],['sales','SUM'],['cash','SUM'],['card','SUM'],['upi','SUM'],['deposited','SUM'],['depositDate','YYYY-MM-DD']]},
 payables:{label:'payables — open supplier invoices',mode:'replace',wm:'',f:[['id','unique id'],['vendor','supplier name'],['msme','0/1'],['inv','invoice no'],['invDate','YYYY-MM-DD'],['terms','credit days'],['amt','outstanding']]},
 storeExp:{label:'storeExp — store expenses × month',mode:'scope',wm:'month',f:[['store',''],['month','YYYY-MM'],['rent','SUM'],['staff','SUM'],['power','SUM'],['hk','SUM'],['rm','SUM'],['mkt','SUM'],['pay','SUM'],['pack','SUM'],['oth','SUM']]},
 tb:{label:'tb — trial balance × month',mode:'scope',wm:'month',f:[['month','YYYY-MM'],['code',''],['name',''],['grp',''],['nature','Asset/Liability/Equity/Income/Expense'],['opening',''],['debit','SUM'],['credit','SUM'],['closing','']]},
 pos:{label:'pos — purchase orders',mode:'replace',wm:'',f:[['po',''],['vendor',''],['cat',''],['season',''],['placed','YYYY-MM-DD'],['due','YYYY-MM-DD'],['value',''],['received','']]},
 vouchers:{label:'vouchers — voucher queue',mode:'upsert',wm:'date',f:[['no',''],['type',''],['narration',''],['maker',''],['amount',''],['date','YYYY-MM-DD'],['status','']]},
 vendors:{label:'vendors — supplier master',mode:'replace',wm:'',f:[['name',''],['msme','0/1']]},
 stores:{label:'stores — store master',mode:'replace',wm:'',f:[['code',''],['name',''],['city',''],['state',''],['fmt',''],['sqft',''],['openMonth','YYYY-MM'],['closeMonth','YYYY-MM'],['project','']]},
};
function guessCliq(d,names){const low=names.map(n=>n.toLowerCase());const has=(...k)=>k.every(x=>low.some(n=>n.includes(x)));
  if(has('invtotal','gstamt'))return 'sales';if(has('cash','card'))return 'coll';if(has('debit','credit'))return 'tb';if(has('vend')&&has('due'))return 'payables';return 'none'}
function cliqDefaults(R){const m=R.model,d=R.mainDs,n=d?(d.qfields||d.fields).map(f=>f.name):[];const f=k=>n.find(x=>x.toLowerCase()===k.toLowerCase())||n.find(x=>x.toLowerCase().includes(k.toLowerCase()));
  if(m.cliq==='sales'){const la=`CAST([${f('LDiscAmt')}] AS DECIMAL(19,4))`;const disc=f('LDiscAmt')&&f('LDiscType')?`SUM(CASE WHEN [${f('LDiscType')}] = 'P' AND ${la} > 0 AND ${la} < 99.5 THEN ABS([${f('InvTotal')}]) / (1 - ${la} / 100.0) - ABS([${f('InvTotal')}]) WHEN [${f('LDiscType')}] = 'A' THEN ${la} ELSE 0 END * SIGN([${f('InvTotal')}]))`:'0';
    return {store:`[${f('SiteCode')||f('Site')||'SiteCode'}]`,cat:`[${f('Department')||f('Category')||'Department'}]`,month:'CONVERT(CHAR(7), Dt, 126)',sales:`SUM([${f('InvTotal')}] - [${f('GstAmt')||'GstAmt'}])`,cogs:`SUM([${f('PurRate')||f('Cost')||'PurRate'}])`,md:disc,sh:'0'}}
  const o={};(CLIQ[m.cliq]||CLIQ.none).f.forEach(([k])=>{const x=f(k);o[k]=k==='month'?'CONVERT(CHAR(7), Dt, 126)':k==='date'?'CONVERT(CHAR(10), Dt, 126)':x?(/SUM/.test((CLIQ[m.cliq].f.find(z=>z[0]===k)||[])[1])?`SUM([${x}])`:`[${x}]`):"''"});return o}

/* =================== SQL generation =================== */
const SQLT={DateTime:'DATETIME',Integer:'INT',Float:'DECIMAL(19,4)',Boolean:'BIT',String:'NVARCHAR(MAX)'};
function procSql(R,d){
  const pt=new Map(R.params.map(p=>[p.name.toLowerCase(),p]));
  const args=d.params.map(p=>{const q=pt.get(p.toLowerCase());const t=q?SQLT[q.type]||'NVARCHAR(MAX)':(/date/i.test(p)?'DATETIME':'NVARCHAR(MAX)');return `@${p} ${t}${t.startsWith('NVARCHAR')?" = N'All'":' = NULL'}`});
  let body=d.command.trim();
  for(const p of d.params)body=body.replace(new RegExp('([A-Za-z_][\\w.\\[\\]]*)\\s+IN\\s*\\(\\s*@'+p+'\\s*\\)','gi'),(m,c)=>`(@${p} = N'All' OR CAST(${c} AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@${p}, ',')))`);
  const pn=`rcq.usp_${sid(R.name)}_${sid(d.name)}`;
  return `/* ---------- ${d.name}: the report query unchanged (fields: ${d.fields.map(f=>f.name).join(', ')}) ---------- */
IF OBJECT_ID('${pn}', 'P') IS NOT NULL DROP PROCEDURE ${pn};
GO
CREATE PROCEDURE ${pn}
    ${args.join(',\n    ')}
AS
BEGIN
SET NOCOUNT ON;
${body}
END
GO
`}
function dtExpr(m,col){const c=br(col);
  if(m.dateMode==='HBS')return `CASE WHEN ISNUMERIC(${c}) = 1 AND LEN(${c}) = 8 AND LEFT(${c}, 2) IN ('19', '20') THEN CONVERT(DATE, ${c}, 112) WHEN ISNUMERIC(${c}) = 1 AND ISDATE(CAST((CAST(${c} AS INT) / 416 + 1950) * 10000 + ((CAST(${c} AS INT) % 416) / 32) * 100 + CAST(${c} AS INT) % 32 AS CHAR(8))) = 1 THEN CONVERT(DATE, CAST((CAST(${c} AS INT) / 416 + 1950) * 10000 + ((CAST(${c} AS INT) % 416) / 32) * 100 + CAST(${c} AS INT) % 32 AS CHAR(8)), 112) WHEN ISNUMERIC(${c}) = 1 THEN NULL ELSE CONVERT(DATE, ${c}) END`;
  if(m.dateMode==='YMD')return `CONVERT(DATE, CAST(${c} AS CHAR(8)), 112)`;return `CONVERT(DATE, ${c})`}
function ratioOverAgg(r){return r.sql}
function gen(R){
  const m=R.model,d=R.datasets.find(x=>x.name===m.ds)||R.mainDs,N=sid(R.name),F=`rcq.${N}_Fact`,A=`rcq.${N}_Agg`,P=`rcq.usp_${N}_${sid(d.name)}`;
  const QF=d.qfields||d.fields;const fields=QF.map(f=>f.name);const meas=m.meas.filter(x=>fields.includes(x));const dims=m.dims.filter(x=>fields.includes(x));const sub=fields.includes(m.sub)?m.sub:'';
  const typ=f=>meas.includes(f)?'DECIMAL(19,4) NULL':f===m.dateF?'NVARCHAR(40) NULL':'NVARCHAR(400) NULL';
  const today=new Date().toISOString().slice(0,10);
  const out={};const erpDs=R.datasets.filter(x=>!x.infra&&x.command.trim());
  const ratiosAgg=m.ratios.filter(r=>r.sql&&[...r.sql.matchAll(/\[(\w+)\]/g)].every(x=>meas.includes(x[1])));
  const sumCols=meas.map(x=>`CAST(SUM(${br(x)}) AS DECIMAL(19,4)) AS ${br(x)}`).join(', ');
  const aggSel=(dimName,expr,subExpr)=>`SELECT Dt, N'${dimName}', ISNULL(CAST(${expr} AS NVARCHAR(400)), N'NA'), ${subExpr}, ${meas.map(x=>`SUM(${br(x)})`).join(', ')}${meas.length?', ':''}COUNT(*)\n      FROM ${F} WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt${expr.startsWith('N')?'':', '+expr}${subExpr.startsWith('N')?'':', '+subExpr}`;
  const subE=sub?`ISNULL(CAST(${br(sub)} AS NVARCHAR(400)), N'')`:"N''";
  const aggParts=[aggSel('_ALL',"N'All'","N''"),...dims.map(x=>aggSel(x,br(x),x===sub?"N''":subE))];
  out[`10_rcq_${N}_micro.sql`]=`/* =====================================================================
   CLIQinteliQ RDL Studio — ${R.name}.${R.kind}   (generated ${today})
   RUN ON: the ERP database, as a DBA. SQL Server 2008 or later. Only schema rcq is touched.
   Micro model for no-wait dashboards:
     ${F}   every row of ${d.name}, with a real date column Dt         (refreshed by date range)
     ${A}    day × dimension × member${sub?' × '+sub:''} with all measures      (what screens read)
     rcq.fn_${N}_By(@Dim, @From, @To)      instant totals + report ratios for any dimension
     rcq.fn_${N}_BySub(@Dim, @From, @To)   the same split by ${sub||'(none)'}
     ${P}   the report query unchanged (baseline for validation)
     rcq.usp_${N}_Refresh   loads Fact + Agg month by month: EXEC rcq.usp_${N}_Refresh @Days = 3
   Dimensions: ${dims.join(', ')||'(none)'} · measures: ${meas.join(', ')||'(none)'} · date: ${m.dateF} (${m.dateMode})
   ===================================================================== */
SET NOCOUNT ON;
GO
IF SCHEMA_ID('rcq') IS NULL EXEC('CREATE SCHEMA rcq');
GO
IF OBJECT_ID('rcq.RefreshLog', 'U') IS NULL
CREATE TABLE rcq.RefreshLog(LogId INT IDENTITY(1,1) PRIMARY KEY, Report NVARCHAR(100) NOT NULL, FromDate DATE NULL, ToDate DATE NULL,
  FactRows INT NULL, AggRows INT NULL, Ms INT NULL, Status NVARCHAR(10) NOT NULL, Message NVARCHAR(400) NULL, At DATETIME NOT NULL DEFAULT(GETDATE()));
GO

/* ---------- report queries as procedures ---------- */
${erpDs.map(x=>procSql(R,x)).join('\n')}
/* ---------- micro fact: every row of ${d.name} ---------- */
IF OBJECT_ID('${F}', 'U') IS NULL
CREATE TABLE ${F}(
  ${QF.map(f=>`${br(f.name)} ${typ(f.name)}`).join(',\n  ')},
  Dt DATE NULL,
  LoadedAt DATETIME NOT NULL DEFAULT(GETDATE()));
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_${N}_Fact_Dt' AND object_id = OBJECT_ID('${F}'))
  CREATE CLUSTERED INDEX IX_${N}_Fact_Dt ON ${F}(Dt);
GO

/* ---------- micro aggregate: day × dimension × member ---------- */
IF OBJECT_ID('${A}', 'U') IS NULL
CREATE TABLE ${A}(
  Dt DATE NOT NULL, Dim NVARCHAR(40) NOT NULL, Member NVARCHAR(400) NOT NULL, Sub NVARCHAR(400) NOT NULL,
  ${meas.map(x=>`${br(x)} DECIMAL(19,4) NULL`).join(',\n  ')}${meas.length?',':''}
  Lines INT NOT NULL);
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_${N}_Agg' AND object_id = OBJECT_ID('${A}'))
  CREATE CLUSTERED INDEX IX_${N}_Agg ON ${A}(Dim, Dt, Member);
GO

/* ---------- refresh: month by month, delete + insert, one transaction per month ---------- */
IF OBJECT_ID('rcq.usp_${N}_Refresh', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_${N}_Refresh;
GO
CREATE PROCEDURE rcq.usp_${N}_Refresh @From DATE = NULL, @To DATE = NULL, @Days INT = 3
AS
BEGIN
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @t0 DATETIME, @d1 DATE, @d2 DATE, @f DATETIME, @t DATETIME, @rows INT, @agg INT, @hbsBase INT;
SET @t0 = GETDATE(); SET @rows = 0; SET @agg = 0;
IF @To IS NULL SET @To = CONVERT(DATE, GETDATE());
IF @From IS NULL SET @From = DATEADD(DAY, -@Days, @To);
SET @hbsBase = 0; -- ERP dates (englishHBS): (year - 1950) * 416 + month * 32 + day, decoded inline above
CREATE TABLE #raw(
  ${QF.map(f=>`${br(f.name)} ${typ(f.name)}`).join(',\n  ')});
SET @d1 = @From;
BEGIN TRY
WHILE @d1 <= @To
BEGIN
  SET @d2 = ${m.toP?'DATEADD(DAY, -1, DATEADD(MONTH, 1, DATEADD(DAY, 1 - DAY(@d1), @d1)))':'@d1;   -- the report takes one date: one day at a time'};
  IF @d2 > @To SET @d2 = @To;
  SET @f = @d1; SET @t = @d2;
  TRUNCATE TABLE #raw;
  INSERT INTO #raw EXEC ${P} ${[m.fromP&&`@${m.fromP} = @f`,m.toP&&`@${m.toP} = @t`].filter(Boolean).join(', ')};
  BEGIN TRAN;
    DELETE FROM ${F} WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO ${F}(${QF.map(f=>br(f.name)).join(', ')}, Dt)
    SELECT ${QF.map(f=>br(f.name)).join(', ')}, ${m.dateF?dtExpr(m,m.dateF):'@d1'} FROM #raw;
    SET @rows = @rows + @@ROWCOUNT;
    DELETE FROM ${A} WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO ${A}(Dt, Dim, Member, Sub, ${meas.map(br).join(', ')}${meas.length?', ':''}Lines)
    ${aggParts.join('\n    UNION ALL\n    ')};
    SET @agg = @agg + @@ROWCOUNT;
  COMMIT;
  SET @d1 = DATEADD(DAY, 1, @d2);
END
INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status) VALUES(N'${N}', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'OK');
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK;
  INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status, Message) VALUES(N'${N}', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'FAILED', LEFT(ERROR_MESSAGE(), 400));
  DECLARE @msg NVARCHAR(400); SET @msg = ERROR_MESSAGE(); RAISERROR(@msg, 16, 1);
END CATCH
END
GO

/* ---------- instant results: totals + the report's own ratios for any dimension ---------- */
IF OBJECT_ID('rcq.fn_${N}_By', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_${N}_By;
GO
CREATE FUNCTION rcq.fn_${N}_By(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member${meas.length?', '+sumCols:''}, SUM(Lines) AS Lines${ratiosAgg.map(r=>`,\n       ${r.sql} AS ${br(r.name)}`).join('')}
  FROM ${A} WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member;
GO
IF OBJECT_ID('rcq.fn_${N}_BySub', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_${N}_BySub;
GO
CREATE FUNCTION rcq.fn_${N}_BySub(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, Sub${meas.length?', '+sumCols:''}, SUM(Lines) AS Lines${ratiosAgg.map(r=>`,\n       ${r.sql} AS ${br(r.name)}`).join('')}
  FROM ${A} WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member, Sub;
GO
${cliqView(R,F)}
/* ---------- read access for the dashboard login ---------- */
IF DATABASE_PRINCIPAL_ID('cliq_reader') IS NOT NULL
BEGIN
  GRANT SELECT ON SCHEMA::rcq TO cliq_reader;
  GRANT EXECUTE ON SCHEMA::rcq TO cliq_reader;
END
GO
/* First load (example: this financial year), then the job keeps it current:
   EXEC rcq.usp_${N}_Refresh @From = '${new Date().getMonth()>=3?new Date().getFullYear():new Date().getFullYear()-1}-04-01';
   Examples:  SELECT * FROM rcq.fn_${N}_By(N'${dims[0]||'_ALL'}', '2026-10-01', '2026-10-31') ORDER BY ${meas[0]?br(meas[0])+' DESC':'Member'};
              SELECT * FROM rcq.fn_${N}_By(N'_ALL', '2026-10-01', '2026-10-31');   -- headline totals */
`;
  out[`11_rcq_${N}_agent_job.sql`]=`/* CLIQinteliQ — SQL Agent job for ${N}. RUN ON: the ERP server, as sysadmin (msdb). Change @db to your ERP database.
   Every 15 minutes: refresh the last 2 days. Nightly at 02:15: refresh the last 35 days (late edits, returns). */
USE msdb;
GO
DECLARE @db SYSNAME; SET @db = N'${'ERP_DATABASE_NAME'}';
IF EXISTS (SELECT 1 FROM msdb.dbo.sysjobs WHERE name = N'CLIQ ${N} refresh') EXEC msdb.dbo.sp_delete_job @job_name = N'CLIQ ${N} refresh';
EXEC msdb.dbo.sp_add_job @job_name = N'CLIQ ${N} refresh', @enabled = 1, @description = N'CLIQinteliQ micro tables for ${R.name}';
EXEC msdb.dbo.sp_add_jobstep @job_name = N'CLIQ ${N} refresh', @step_name = N'recent', @subsystem = N'TSQL', @database_name = @db,
     @command = N'IF DATEPART(HOUR, GETDATE()) = 2 AND DATEPART(MINUTE, GETDATE()) < 30 EXEC rcq.usp_${N}_Refresh @Days = 35; ELSE EXEC rcq.usp_${N}_Refresh @Days = 2;';
EXEC msdb.dbo.sp_add_jobschedule @job_name = N'CLIQ ${N} refresh', @name = N'every 15 minutes', @freq_type = 4, @freq_interval = 1,
     @freq_subday_type = 4, @freq_subday_interval = 15, @active_start_time = 000500;
EXEC msdb.dbo.sp_add_jobserver @job_name = N'CLIQ ${N} refresh';
GO
`;
  const mm=new Date();mm.setDate(1);mm.setMonth(mm.getMonth()-1);const lf=mm.toISOString().slice(0,10);const lt=new Date(mm.getFullYear(),mm.getMonth()+1,0);const lts=lt.getFullYear()+'-'+String(lt.getMonth()+1).padStart(2,'0')+'-'+String(lt.getDate()).padStart(2,'0');
  out[`12_rcq_${N}_validate.sql`]=`/* CLIQinteliQ — validation for ${N}. RUN ON: the ERP database after the first refresh. Read-only (temp tables). Set a CLOSED period. */
SET NOCOUNT ON;
DECLARE @From DATE, @To DATE, @f DATETIME, @t DATETIME;
SET @From = '${m.toP?lf:lts}'; SET @To = '${lts}'; SET @f = @From; SET @t = @To;${m.toP?'':'   -- the report takes one date: validate one closed day'}

PRINT '=== 1. Fact = report procedure (row count and every measure) ===';
CREATE TABLE #rpt(${QF.map(f=>`${br(f.name)} ${typ(f.name)}`).join(', ')});
INSERT INTO #rpt EXEC ${P} ${[m.fromP&&`@${m.fromP} = @f`,m.toP&&`@${m.toP} = @t`].filter(Boolean).join(', ')};
SELECT CASE WHEN r.n = f.n${meas.map(x=>` AND ABS(ISNULL(r.${br(x)},0) - ISNULL(f.${br(x)},0)) < 1`).join('')} THEN 'PASS' ELSE 'CHECK' END AS result,
       r.n AS report_rows, f.n AS fact_rows${meas.map(x=>`, r.${br(x)} AS report_${sid(x)}, f.${br(x)} AS fact_${sid(x)}`).join('')}
  FROM (SELECT COUNT(*) n${meas.map(x=>`, SUM(${br(x)}) ${br(x)}`).join('')} FROM #rpt) r
 CROSS JOIN (SELECT COUNT(*) n${meas.map(x=>`, SUM(${br(x)}) ${br(x)}`).join('')} FROM ${F} WHERE Dt BETWEEN @From AND @To) f;

PRINT '=== 2. Every dimension in Agg adds up to the fact ===';
SELECT a.Dim, CASE WHEN ${meas.length?meas.map(x=>`ABS(ISNULL(a.${br(x)},0) - ISNULL(f.${br(x)},0)) < 1`).join(' AND '):'a.Lines = f.n'} AND a.Lines = f.n THEN 'PASS' ELSE 'CHECK' END AS result, a.Lines AS agg_lines, f.n AS fact_lines
  FROM (SELECT Dim, SUM(Lines) Lines${meas.map(x=>`, SUM(${br(x)}) ${br(x)}`).join('')} FROM ${A} WHERE Dt BETWEEN @From AND @To GROUP BY Dim) a
 CROSS JOIN (SELECT COUNT(*) n${meas.map(x=>`, SUM(${br(x)}) ${br(x)}`).join('')} FROM ${F} WHERE Dt BETWEEN @From AND @To) f
 ORDER BY a.Dim;

PRINT '=== 3. Dates converted (no NULL Dt, all inside the period) ===';
SELECT CASE WHEN SUM(CASE WHEN Dt IS NULL THEN 1 ELSE 0 END) = 0 THEN 'PASS' ELSE 'CHECK' END AS result, SUM(CASE WHEN Dt IS NULL THEN 1 ELSE 0 END) AS null_dates, MIN(Dt) AS first_day, MAX(Dt) AS last_day
  FROM ${F} WHERE Dt BETWEEN @From AND @To OR Dt IS NULL;

PRINT '=== 4. Speed: last refreshes and the instant query ===';
SELECT TOP 5 FromDate, ToDate, FactRows, AggRows, Ms, Status, Message, At FROM rcq.RefreshLog WHERE Report = N'${N}' ORDER BY LogId DESC;
DECLARE @q0 DATETIME; SET @q0 = GETDATE();
SELECT * INTO #probe FROM rcq.fn_${N}_By(N'${dims[0]||'_ALL'}', @From, @To);
SELECT DATEDIFF(MILLISECOND, @q0, GETDATE()) AS instant_query_ms, (SELECT COUNT(*) FROM #probe) AS members;
${d.innerItem?`
PRINT '=== 5. Value the report drops (items missing in ItemProperties) — compare with your sales register ===';
SELECT SUM(fact.v) AS report_value FROM (SELECT SUM(${br(meas.find(x=>/inv|total|sales|amt/i.test(x))||meas[0]||'Lines')}) v FROM ${F} WHERE Dt BETWEEN @From AND @To) fact;
`:''}`;
  if(m.cliq&&m.cliq!=='none'){const c=CLIQ[m.cliq];
    out[`13_dashboard_${N}_jobs.sql`]=`/* CLIQinteliQ — pull job for dataset "${m.cliq}" from ${N}. RUN ON: the DASHBOARD tenant database. Created DISABLED. */
SET NOCOUNT ON;
MERGE pool.SyncJob AS t USING (VALUES
 (N'ANAND — ${m.cliq} from ${N}', N'sql', N'${m.cliq}', N'ANAND', N'SELECT * FROM rcq.vw_cliq_${m.cliq}_${N}${c.wm==='month'?" WHERE month >= CONVERT(CHAR(7), DATEADD(MONTH, -1, CAST(LEFT(@since, 7) + ''-01'' AS DATE)), 126)":c.wm==='date'?" WHERE date >= CONVERT(CHAR(10), DATEADD(DAY, -2, CAST(@since AS DATE)), 126)":''}', N'${c.mode}', 900, ${c.wm?`N'${c.wm}'`:'NULL'}, 0, N'from RDL Studio: ${R.name}')
) AS s(Name, Kind, Dataset, SourceName, CommandText, LoadMode, IntervalSeconds, WatermarkField, IsEnabled, Notes) ON t.Name = s.Name
WHEN MATCHED THEN UPDATE SET Kind = s.Kind, Dataset = s.Dataset, SourceName = s.SourceName, CommandText = s.CommandText, LoadMode = s.LoadMode, IntervalSeconds = s.IntervalSeconds, WatermarkField = s.WatermarkField, Notes = s.Notes
WHEN NOT MATCHED THEN INSERT(Name, Kind, Dataset, SourceName, CommandText, LoadMode, IntervalSeconds, WatermarkField, IsEnabled, Notes)
  VALUES(s.Name, s.Kind, s.Dataset, s.SourceName, s.CommandText, s.LoadMode, s.IntervalSeconds, s.WatermarkField, s.IsEnabled, s.Notes);
GO
`}
  out[`${N}_formulas.json`]=JSON.stringify({report:R.name,dataset:d.name,dims,sub,measures:meas,ratios:m.ratios,formulas:R.formulas.map(f=>({uses:f.n,name:f.name,expression:f.e,meaning:f.meaning,sql:f.sql,js:f.js}))},null,2);
  out[`micro-export-${N}.js`]=`#!/usr/bin/env node
/* CLIQinteliQ micro files for ${N}: one small gzip JSON per month from ${A}, for screens that must open instantly.
   npm i mssql   ·   set MICRO_SQL_SERVER, MICRO_SQL_PORT, MICRO_SQL_DB, MICRO_SQL_USER, MICRO_SQL_PASSWORD (read-only login, e.g. cliq_reader)
   node micro-export-${N}.js [months=2] [outDir=./micro]      → micro/${N}/YYYY-MM.json.gz + micro/${N}/index.json
   Format: {"cols":["Dt","Dim","Member","Sub",${meas.map(x=>JSON.stringify(x)).join(',')},"Lines"],"rows":[[...],...]} */
const sql = require('mssql'), zlib = require('zlib'), fs = require('fs'), path = require('path');
const months = +(process.argv[2] || 2), out = path.resolve(process.argv[3] || './micro', '${N}');
(async () => {
  const pool = await sql.connect({ server: process.env.MICRO_SQL_SERVER, port: +(process.env.MICRO_SQL_PORT || 1433), database: process.env.MICRO_SQL_DB,
    user: process.env.MICRO_SQL_USER, password: process.env.MICRO_SQL_PASSWORD, options: { encrypt: process.env.MICRO_SQL_ENCRYPT !== '0', trustServerCertificate: true }, requestTimeout: 120000 });
  fs.mkdirSync(out, { recursive: true });
  const idx = fs.existsSync(path.join(out, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'index.json'))) : { report: '${N}', months: {} };
  for (let k = months - 1; k >= 0; k--) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k);
    const ym = d.toISOString().slice(0, 7), from = ym + '-01', to = new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
    const r = await pool.request().input('f', sql.Date, from).input('t', sql.Date, to)
      .query("SELECT CONVERT(CHAR(10), Dt, 126) AS Dt, Dim, Member, Sub${meas.map(x=>', '+br(x)).join('')}, Lines FROM ${A} WHERE Dt BETWEEN @f AND @t ORDER BY Dim, Dt");
    const cols = ['Dt', 'Dim', 'Member', 'Sub', ${meas.map(x=>JSON.stringify(x)).join(', ')}${meas.length?', ':''}'Lines'];
    const body = JSON.stringify({ report: '${N}', month: ym, cols, rows: r.recordset.map(x => cols.map(c => x[c] == null ? null : (typeof x[c] === 'number' ? Math.round(x[c] * 100) / 100 : x[c]))) });
    const gz = zlib.gzipSync(body, { level: 9 }); fs.writeFileSync(path.join(out, ym + '.json.gz'), gz);
    idx.months[ym] = { rows: r.recordset.length, bytes: gz.length, at: new Date().toISOString() };
    console.log(ym, r.recordset.length, 'rows', gz.length, 'bytes');
  }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(idx, null, 1)); await pool.close();
})().catch(e => { console.error(e.message); process.exit(1); });
`;
  out[`${N}_README.md`]=readme(R,out);
  out[`${N}_analysis.md`]=analysisMd(R);
  return out;
}
function cliqView(R,F){const m=R.model;if(!m.cliq||m.cliq==='none')return '';const c=CLIQ[m.cliq];const map=m.cliqMap||cliqDefaults(R);const N=sid(R.name);
  const cols=c.f.map(([k])=>`${map[k]||"''"} AS ${br(k)}`);const grp=c.f.map(([k])=>map[k]||"''").filter(x=>!/^\s*(SUM|COUNT|MIN|MAX|AVG)\s*\(/i.test(x)&&!/^\s*('.*'|\d+(\.\d+)?)\s*$/.test(x));
  return `/* ---------- CLIQinteliQ dataset "${m.cliq}" from the micro fact (column names are the contract) ---------- */
IF OBJECT_ID('rcq.vw_cliq_${m.cliq}_${N}', 'V') IS NOT NULL DROP VIEW rcq.vw_cliq_${m.cliq}_${N};
GO
CREATE VIEW rcq.vw_cliq_${m.cliq}_${N} AS
SELECT ${cols.join(',\n       ')}
  FROM ${F}${grp.length&&cols.some(x=>/SUM\(|COUNT\(/i.test(x))?`\n GROUP BY ${grp.join(', ')}`:''};
GO
`}
function analysisMd(R){return [`# ${R.name}.${R.kind} — analysis (CLIQinteliQ RDL Studio)`,'',
  `Datasets ${R.datasets.length} · parameters ${R.params.length} · tables/matrices ${R.tablix.length} · charts ${R.charts.length} · expressions ${R.exprs.size}`,'',
  '## Security findings',...(R.findings.length?R.findings.map(f=>`- **[${f.sev}] ${f.t}** — ${f.d}`):['- none']),'',
  '## Data sources (passwords masked)',...R.sources.map(s=>`- ${s.name}: \`${s.connect||s.ref}\``),'',
  '## Parameters','| Name | Type | Multi | Visibility | Blank / null | Default | List from |','|---|---|---|---|---|---|---|',...R.params.map(p=>`| ${p.name} | ${p.type} | ${p.multi?'yes':''} | ${p.internal?'internal':p.hidden?'hidden':'visible'} | ${[p.allowBlank?'blank':'',p.nullable?'null':''].filter(Boolean).join(', ')} | ${p.defFrom?'all/first of '+p.defFrom.dataset+'.'+p.defFrom.valueField:p.def} | ${p.list} |`),'',
  '## Datasets',...R.datasets.flatMap(d=>[`### ${d.name}${d.infra?' (infrastructure — not converted)':''}`,`Source ${d.source} · tables ${d.tables.join(', ')} · functions ${d.funcs.join(', ')||'—'} · parameters ${d.params.join(', ')||'—'}`,`Fields: ${d.fields.map(f=>f.name).join(', ')}`,'```sql',d.command.trim(),'```','']),
  '## Layout',...R.tablix.map(t=>`- ${t.name} (${t.dataset}): groups ${t.groups.map(g=>g.exprs.join(' ')).join(' › ')||'—'}`),...R.charts.map(c=>`- chart ${c.name} (${c.dataset}): by ${c.cats.join(', ')}; values ${c.values.join(', ')}`),'',
  '## Formulas','| Uses | Name | Expression | SQL |','|---|---|---|---|',...R.formulas.map(f=>`| ${f.n} | ${f.name} | \`${f.e.replace(/\|/g,'¦')}\` | \`${(f.sql||'—').replace(/\|/g,'¦')}\` |`)].join('\n')}
function readme(R,out){const N=sid(R.name);return `# ${R.name} → CLIQinteliQ (micro model)

| # | File | Run on |
|---|---|---|
| 1 | 10_rcq_${N}_micro.sql | ERP database (DBA) — procedures, micro fact + aggregate, refresh, instant functions${R.model.cliq!=='none'?', CLIQinteliQ view':''} |
| 2 | EXEC rcq.usp_${N}_Refresh @From = 'YYYY-04-01' | ERP database — first load |
| 3 | 12_rcq_${N}_validate.sql | ERP database — PASS/CHECK: fact = report, aggregate = fact, dates, speed |
| 4 | 11_rcq_${N}_agent_job.sql | ERP server (sysadmin) — refresh every 15 min, 35 days nightly |
${out[`13_dashboard_${N}_jobs.sql`]?`| 5 | 13_dashboard_${N}_jobs.sql | Dashboard database — pull job for "${R.model.cliq}" (disabled until 3 passes) |\n`:''}| opt | micro-export-${N}.js | Node — monthly gzip JSON micro files from the aggregate |

Instant queries: \`SELECT * FROM rcq.fn_${N}_By(N'<dimension>', @From, @To)\` · dimensions: ${R.model.dims.join(', ')}, _ALL.

## Security findings
${R.findings.map(f=>`- [${f.sev}] ${f.t}. ${f.d}`).join('\n')||'- none'}
`}


/* =================== zip (store) =================== */
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=b=>{let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0};
function zip(files){const enc=new TextEncoder,parts=[],cd=[];let off=0;
  for(const [name,data] of files){const nb=enc.encode(name),db=typeof data==='string'?enc.encode(data):data,crc=crc32(db);
    const h=new DataView(new ArrayBuffer(30));h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,0,true);h.setUint16(10,0,true);h.setUint16(12,0x5921,true);h.setUint32(14,crc,true);h.setUint32(18,db.length,true);h.setUint32(22,db.length,true);h.setUint16(26,nb.length,true);
    parts.push(new Uint8Array(h.buffer),nb,db);
    const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(12,0,true);c.setUint16(14,0x5921,true);c.setUint32(16,crc,true);c.setUint32(20,db.length,true);c.setUint32(24,db.length,true);c.setUint16(28,nb.length,true);c.setUint32(42,off,true);
    cd.push(new Uint8Array(c.buffer),nb);off+=30+nb.length+db.length}
  const cdl=cd.reduce((s,x)=>s+x.length,0),e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cdl,true);e.setUint32(16,off,true);
  const all=[...parts,...cd,new Uint8Array(e.buffer)];const outb=new Uint8Array(all.reduce((s,x)=>s+x.length,0));let p=0;for(const x of all){outb.set(x,p);p+=x.length}return outb}

export { parseRdl, parseSqlFile, gen, defaultModel, cliqDefaults, cliqView, CLIQ, fieldOf, procSql, zip, crc32 };

/** Read a file the way the Studio does: .sql/.txt without <Report> = plain query, otherwise RDL. */
export function readReport(text, fileName) {
  text = String(text).replace(/^\uFEFF/, '');
  return /\.sql$|\.txt$/i.test(fileName) && !/<Report[\s>]/.test(text) ? parseSqlFile(text, fileName) : parseRdl(text, fileName);
}
