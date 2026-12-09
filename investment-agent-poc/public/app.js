(() => {
'use strict';
const $=(s,root=document)=>root.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STAGES=['项目录入','项目研判','初步联系','深入沟通','上会','签约投产'];
const LEVELS=['一般项目','重点项目','重大项目'];
const INDUSTRIES=['新能源','装备制造','新材料'];
const RECOMMEND=['领导推荐','部门推荐','企业推荐','基金推荐'];
const ROLE_NAMES={member:'组员',lead:'组长',ops:'综合组',minister:'部长',executive:'委领导',admin:'系统管理员'};
const DECISION_COLORS={'一般项目':'p-gray','重点项目':'p-blue','重大项目':'p-red'};
const STAGE_COLORS=['#54D9D0','#2D8CEB','#97BDEE','#C6D8F3','#1F79D6','#0F1422'];
const PIE=['#2D8CEB','#54D9D0','#97BDEE'];
const CITY_COORDS={长沙:[695,481],株洲:[748,573],湘潭:[715,573],衡阳:[645,765],邵阳:[437,700],岳阳:[755,232],常德:[478,300],张家界:[237,293],益阳:[600,413],郴州:[755,1010],永州:[470,878],怀化:[148,625],娄底:[548,597],湘西:[95,467]};
const S={token:sessionStorage.getItem('investment_session'),user:null,groups:[],conv:null,project:null,detail:null,epoch:0,chatMode:'rules',agentAttachments:false,kbArchive:false,pendingFile:null,histExpanded:false,badges:{},convs:[]};
const readRoles=()=>['member','lead','ops','minister','executive'].includes(S.user?.role);
const kbRole=()=>['member','lead','ops','minister'].includes(S.user?.role);
const configRole=()=>['ops','minister'].includes(S.user?.role);

/* ---------- 通用工具 ---------- */
const time=x=>x?new Date(x).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';
const clock=x=>{if(!x)return '—';const d=new Date(x),p=n=>String(n).padStart(2,'0');return `${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;};
const day=x=>{if(!x)return '—';const s=String(x);if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s.slice(5,7)+'-'+s.slice(8,10);const d=new Date(x),p=n=>String(n).padStart(2,'0');return `${p(d.getMonth()+1)}-${p(d.getDate())}`;};
const money=x=>x==null?'—':Number(x)>=1?`${Number(x).toFixed(2)} 亿`:`${Math.round(Number(x)*10000)} 万`;
const pct=(a,b)=>b?Math.round(a/b*100):0;
const pname=v=>v&&String(v).trim()?v:'未命名项目';
const fileSize=b=>b==null?'—':b<1024?`${b} B`:b<1048576?`${Math.max(1,Math.round(b/1024))} KB`:`${(b/1048576).toFixed(2)} MB`;
const link=(href,label,cls='btn')=>`<a class="${cls}" href="${esc(href)}">${esc(label)}</a>`;
const pill=(t,c='p-blue')=>`<span class="pill ${c}">${esc(t)}</span>`;
const actBtn=(key,label,attrs='',cls='')=>`<button type="button" class="btn ${cls}" data-action="${key}" ${attrs}>${esc(label)}</button>`;
const opt=(list,selected)=>list.map(x=>{const [value,label]=Array.isArray(x)?x:[x,x];return `<option value="${esc(value)}" ${String(value)===String(selected??'')?'selected':''}>${esc(label)}</option>`;}).join('');
function listUrl(params,patch={}){
  const o=Object.fromEntries(params);
  for(const [k,v] of Object.entries(patch)){if(v===undefined||v===null||v==='')delete o[k];else o[k]=v;}
  const s=new URLSearchParams(o).toString();
  return '#/projects'+(s?'?'+s:'');
}
const panel=(title,right,body)=>`<section class="panel"><div class="phd"><div class="pt">${esc(title)}</div>${right?`<div class="pr">${right}</div>`:''}</div>${body}</section>`;

/* ---------- 图标 ---------- */
const SVG=(d,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">${d}</svg>`;
const I={
  chat:SVG('<path d="M21 12a8 8 0 0 1-8 8H8l-4 3v-6.5A8 8 0 1 1 21 12Z"/>'),
  chart:SVG('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  grid:SVG('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  check:SVG('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>'),
  book:SVG('<path d="M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z"/><path d="M8 3v18"/>'),
  doc:SVG('<path d="M6 2h8l4 4v16H6z"/><path d="M14 2v4h4M9 12h6M9 16h6"/>',16),
  up:SVG('<path d="M12 19V5M6 11l6-6 6 6"/>',17),
  clip:SVG('<path d="M21 12.5 12.5 21a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"/>',16),
  dl:SVG('<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',14),
  back:SVG('<path d="M15 19l-7-7 7-7"/>',15),
  pic:SVG('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 17 5-5 4 4 3-3 4 4"/>',16),
  pin:SVG('<path d="M9 3h6M10.5 3v6L8 12v2h8v-2l-2.5-3V3M12 14v7"/>',14)
};

/* ---------- 提示与请求 ---------- */
let toastTimer;
function toast(message){const e=$('#toast');e.textContent=message;e.classList.add('on');clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.classList.remove('on'),2600);}
function signOut(){sessionStorage.removeItem('investment_session');S.token=null;S.user=null;S.conv=null;S.project=null;S.pendingFile=null;S.detail=null;S.groups=[];S.badges={};S.epoch++;closeModal();showLogin();}
async function api(path,{method='GET',body,download=false}={}){
  const headers={};if(S.token)headers.Authorization=`Bearer ${S.token}`;
  if(body&&!(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body);}
  const r=await fetch('/api'+path,{method,headers,body,cache:'no-store'});
  if(r.ok&&download)return {blob:await r.blob(),name:r.headers.get('content-disposition')};
  const result=await r.json().catch(()=>({message:'接口返回无效'}));
  if(!r.ok){if(r.status===401&&path!=='/login')signOut();throw Object.assign(Error(result.message||'请求失败'),result);}
  return result;
}
function show(title,html,meta='',{chat=false,hideTopbar=false}={}){
  $('#ttl').textContent=title;$('#tmeta').textContent=meta;
  const main=$('#main');main.innerHTML=html;
  main.style.overflow=chat?'hidden':'auto';
  document.querySelector('.topbar').style.display=hideTopbar?'none':'flex';
}
function closeModal(){$('#modal').classList.remove('on');$('#modal-body').replaceChildren();}

/* ---------- 表单控件 ---------- */
const fieldId=name=>'f-'+name;
function input(name,label,v='',type='text',more=''){
  const id=fieldId(name);
  return `<div class="frow"><label for="${id}">${esc(label)}</label><input id="${id}" class="live-input" name="${name}" type="${type}" value="${esc(v)}" ${more}></div>`;
}
function select(name,label,list,v){
  const id=fieldId(name);
  return `<div class="frow"><label for="${id}">${esc(label)}</label><select id="${id}" class="live-input" name="${name}">${opt(list,v)}</select></div>`;
}
function textarea(name,label,more=''){
  const id=fieldId(name);
  return `<div class="frow"><label for="${id}">${esc(label)}</label><textarea id="${id}" class="live-input" name="${name}" ${more}></textarea></div>`;
}
function form(title,fields,save){
  $('#modal-title').textContent=title;
  $('#modal-body').innerHTML=`<form>${fields}<p class="live-error" role="alert"></p><div class="live-line" style="justify-content:flex-end">${actBtn('close','取消')}<button class="btn dark">保存</button></div></form>`;
  $('#modal').classList.add('on');
  const f=$('#modal form');
  f.onsubmit=async e=>{
    e.preventDefault();const b=e.submitter;b.disabled=true;
    try{await save(new FormData(f));closeModal();toast('已保存');await render();}
    catch(err){$('.live-error',f).textContent=err.message+(err.details?.missing?.length?'：'+err.details.missing.join('、'):'');}
    finally{b.disabled=false;}
  };
}

/* ---------- 侧栏 ---------- */
function side(){
  document.body.classList.remove('logged-out');
  const items=[
    ['home','对话',I.chat],
    ...(S.user.role==='admin'?[]:[['global','全局态势',I.chart]]),
    ...(S.user.role!=='admin'?[['projects','项目面板',I.grid],['todos','我的待办',I.check]]:[]),
    ...(kbRole()?[['kb','知识库',I.book]]:[])
  ];
  const seg=location.hash.split(/[/?]/)[1]||'home';
  $('#nav').innerHTML=items.map(([r,t,icon])=>`<a href="#/${r}" class="${seg===r?'active':''}">${icon}<span>${t}</span>${r==='todos'&&S.badges.todos?`<span class="badge">${S.badges.todos}</span>`:''}</a>`).join('');
  const initial=S.user.name.slice(0,1);
  $('#userbar').querySelector('.uname').textContent=S.user.name;
  $('#userbar').querySelector('.urole').textContent=roleNames();
  $('#userbar').querySelector('.avatar').textContent=initial;
}
const roleNames=()=>`${ROLE_NAMES[S.user.role]||S.user.role}${S.user.group_id?' · 本组':''}`;
const HIST_LIMIT=8;
async function history(){
  const u=S.user;const list=await api('/conversations');if(S.user!==u)return;
  S.convs=list;
  if(list.length<=HIST_LIMIT)S.histExpanded=false;
  const shown=S.histExpanded?list:list.slice(0,HIST_LIMIT);
  const more=list.length>HIST_LIMIT?`<button type="button" class="hist-more" data-action="toggle-hist">${S.histExpanded?'收起':`展开全部（${list.length}）`}</button>`:'';
  $('#history').innerHTML=list.length?shown.map(c=>`<div class="hist ${c.pinned?'pinned':''}">
    <a class="grp" href="#/chat/${c.id}${/^\d+$/.test(c.project_id||'')?'?project='+c.project_id:''}"><span>${esc(c.title)}</span><em>${day(c.created_at)}</em></a>
    <button type="button" class="pinbtn" data-action="pin-conv" data-id="${c.id}" title="${c.pinned?'取消置顶':'置顶对话'}" aria-label="${c.pinned?'取消置顶':'置顶对话'}">${I.pin}</button>
  </div>`).join('')+more:'<div class="grouphd" style="margin:6px 8px">暂无历史对话</div>';
}

/* ---------- 登录 ---------- */
function showLogin(){
  document.body.classList.add('logged-out');
  $('#nav').replaceChildren();$('#history').replaceChildren();
  $('#userbar').querySelector('.uname').textContent='未登录';$('#userbar').querySelector('.urole').textContent='—';
  show('招商 AI',`<div class="login-wrap"><form id="login" class="login-card">
    <div class="brand"><div class="logo">招</div><div><div class="bname">招商 AI</div><div class="bver">POC · 招商工作台</div></div></div>
    <h2>登录招商工作台</h2>
    <p class="login-hint">账号由部署命令创建；演示入口只使用虚构数据。</p>
    ${input('login','账号','','text','required autocomplete="username"')}
    ${input('password','密码','','password','required autocomplete="current-password"')}
    <p class="live-error" role="alert"></p>
    <button class="btn dark login-submit">登录</button>
    <div id="demo-zone"></div>
  </form></div>`,'',{hideTopbar:true});
  const loginForm=$('#login');
  const enter=async r=>{S.token=r.token;sessionStorage.setItem('investment_session',r.token);if(location.hash!=='#/home')window.history.replaceState(null,'','#/home');await boot();};
  loginForm.onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,submit=$('.login-submit',f);submit.disabled=true;try{await enter(await api('/login',{method:'POST',body:Object.fromEntries(new FormData(f))}));}catch(err){$('.live-error',f).textContent=err.message;}finally{submit.disabled=false;}};
  void api('/demo').then(({enabled})=>{
    const zone=$('#demo-zone');if(!enabled||!zone||S.token)return;
    const notice=document.createElement('p');notice.className='live-purpose';notice.textContent='仅供演示：数据可能被共同访问，重启后清空。请勿录入真实项目或上传敏感文件。';
    const button=document.createElement('button');button.type='button';button.className='btn';button.style.width='100%';button.textContent='进入全栈演示（含 10 条示例项目）';
    button.onclick=async()=>{button.disabled=true;try{await enter(await api('/demo/login',{method:'POST'}));}catch(err){notice.textContent=err.message;}finally{button.disabled=false;}};
    zone.replaceChildren(notice,button);
  }).catch(()=>{});
}

/* ---------- 首页 ---------- */
const prompts=[
  ['录入项目','说一句、传个 BP，自动抽字段入库','帮我录入一个项目：项目名称、投资方、投资额、用地需求、核心诉求，并自动分类','#2D8CEB',I.doc],
  ['研判报告','十维结论，每条结论带来源','帮我出一份研判报告，重点看产业契合度、股权结构和法律风险','#54D9D0',I.chart],
  ['政策匹配','按企业条件匹配可申报政策','帮我匹配这个项目可申报的政策，列出条款依据与申报要件','#97BDEE',I.book],
  ['上会材料','按投资额自动判层级并装配','这个项目要上哪个会？帮我按对应层级装配上会材料','#0F1422',I.check]
];
const modeNote=()=>S.chatMode==='open'?'智能体问答 · 输入将发送至智能体服务，请勿输入敏感信息':'本地规则问答 · Enter 发送 / Shift+Enter 换行';
const archiveEnabled=()=>Boolean(S.kbArchive)&&['member','lead','ops','minister'].includes(S.user?.role);
const archiveInput=`<input type="file" id="archive-input" accept=".md,.txt,.docx,.pdf" hidden>`;
const canSendFile=()=>Boolean(S.agentAttachments&&!S.project);
const archiveTools=()=>((canSendFile()||archiveEnabled())?`<button type="button" class="chat-tool" data-action="archive-file" aria-label="选择附件" title="选择附件">${I.clip}</button>`:'')+(archiveEnabled()?`<button type="button" class="chat-tool" data-action="archive-text" title="录入资料并存入知识库">${I.doc}</button>`:'');
const pendingFileCard=()=>{
  const f=S.pendingFile;if(!f)return '';
  return `<div class="archive-card"><div class="ac-main"><b>${esc(f.name)}</b><span>${fileSize(f.size)} · ${canSendFile()?'点击发送会交给智能体解析并尝试归档，可同时输入问题':'附件直传未启用：点发送会先存入知识库，再请助手读取分析'}</span></div><div class="ac-actions">${archiveEnabled()?'<button type="button" class="btn dark" data-action="archive-submit-file">仅存入知识库</button>':''}<button type="button" class="btn" data-action="archive-clear">移除</button></div></div>`;
};
function refreshArchiveSlot(){const slot=$('#archive-slot');if(slot)slot.innerHTML=pendingFileCard();const box=$('#ask');if(box)box.required=!(canSendFile()&&S.pendingFile);}
function composer({home=false}={}){
  const required=canSendFile()&&S.pendingFile?'':'required';
  if(home)return `<form id="chat-form" class="composer2"><textarea id="ask" name="text" rows="3" maxlength="2000" ${required} placeholder="说说你要办的事，比如：帮我录一个储能项目 / 这个项目要上哪个会"></textarea><div class="cbar">${(canSendFile()||archiveEnabled())?`<button type="button" class="tool" data-action="archive-file">${I.clip}附件</button>`:''}${archiveEnabled()?`<button type="button" class="tool" data-action="archive-text">${I.doc}录入资料</button>`:''}<span class="cbar-note">${modeNote()}</span><button class="send2" aria-label="发送" title="发送">${I.up}</button></div></form>${archiveInput}`;
  return `<form id="chat-form" class="inner">${archiveTools()}<input id="ask" name="text" maxlength="2000" placeholder="继续问…" autocomplete="off" ${required}><button class="send2" aria-label="发送" title="发送">${I.up}</button></form>${archiveInput}`;
}
function home(){
  if(S.user.role==='admin'){show('招商 AI',`<div class="page">${panel('管理账号','',`<p class="live-purpose">管理员不具备项目访问权限。账号维护通过部署命令执行。</p>`)}</div>`,'',{hideTopbar:true});return;}
  show('对话',`<div class="home2">
    <div class="greet">欢迎使用 招商 AI</div>
    <div class="h1b">问吧，招商的事交给我</div>
    ${composer({home:true})}
    <div class="archive-slot" id="archive-slot">${pendingFileCard()}</div>
    <div class="explore"><div class="etitle">试试这些</div><div class="ecards">${prompts.map(([name,desc,fill,color,icon])=>`<button type="button" class="ecard" data-action="fill" data-value="${esc(fill)}"><span class="eic" style="background:${color}14;color:${color}">${icon}</span><span class="et">${name}</span><span class="ed">${desc}</span></button>`).join('')}</div></div>
    <div class="foot2">AI 生成内容仅供参考，以系统台账与正式文件为准 · 全部问答留痕可审计</div>
  </div>`,'',{hideTopbar:true});
}

/* ---------- 对话 ---------- */
const mdBody=text=>window.MD?window.MD.render(text):esc(text);
const cardsHtml=cards=>cards.length?`<div class="ai-cards">${cards.map(c=>Number.isInteger(c.project_id)?`<a class="mini" href="#/project/${c.project_id}"><b>${esc(c.title)}</b>点击打开项目</a>`:'').join('')}</div>`:'';
const bubbleHtml=(text,user,cards=[])=>user
  ?`<div class="bubble user"><div class="md-body">${esc(text)}</div></div>`
  :`<div class="bubble ai md"><span class="who">招商助手</span><div class="md-body">${mdBody(text)}</div>${cardsHtml(cards)}</div>`;
async function chat(cid,params,epoch){
  const messages=cid?await api('/conversations/'+cid):[];if(epoch!==S.epoch)return;
  S.conv=cid||null;const pid=params.get('project');S.project=pid&&/^\d+$/.test(pid)?pid:null;
  show('对话',`<div class="chatview">
    <div class="chatwrap" id="chat-log">${messages.map(m=>m.data&&m.data.system==='kb_archive'?archiveMessageHtml(m.content):bubbleHtml(m.content,m.role==='user',m.data&&Array.isArray(m.data.cards)?m.data.cards:[])).join('')||`<div class="empty">${S.project?'项目对话：可以问「这个项目要上哪个会」「卡在哪个环节」。':'直接提问，或从左侧历史对话继续。'}</div>`}</div>
    <div class="chatbar"><div class="archive-slot" id="archive-slot">${pendingFileCard()}</div>${composer()}${S.project?`<div class="chat-scope">${link('#/project/'+S.project,'返回项目')}<span>当前对话只使用本项目台账，不发送到外部智能体。</span></div>`:''}</div>
  </div>`,S.project?'项目对话':'',{chat:true});
  const log=$('#chat-log');if(log)log.scrollTop=log.scrollHeight;
  if(cid)void resumeArchiveJobs(cid,epoch);
  if(cid&&S.chatMode==='open'&&!S.project)void pollChat(cid,epoch,false);
}
const archiveMessageHtml=text=>`<div class="archive-msg"><span class="arch-tag">知识库归档</span><span class="arch-text">${esc(text)}</span></div>`;
function archiveLabel(status,fileName){
  switch(status){
    case 'queued':return `收到《${fileName}》，正在存入知识库。`;
    case 'running':return `正在上传《${fileName}》…`;
    case 'stored':return `✅ 已存入知识库《${fileName}》，平台正在解析。`;
    case 'duplicate':return `知识库已有同名文件《${fileName}》，本次未覆盖。`;
    case 'retry_pending':return `《${fileName}》已暂存，稍后自动重试。`;
    case 'reconcile_pending':return `《${fileName}》上传结果待核对。`;
    case 'failed':return `《${fileName}》未存入知识库。`;
    default:return `《${fileName}》：${status}`;
  }
}
function appendArchiveCard(jobRef,fileName,status){
  const log=$('#chat-log');if(!log)return;
  let el=document.getElementById('archive-job-'+jobRef);
  if(!el){el=document.createElement('div');el.id='archive-job-'+jobRef;el.className='archive-msg';el.innerHTML='<span class="arch-tag">知识库归档</span><span class="arch-text"></span>';log.append(el);}
  el.querySelector('.arch-text').textContent=archiveLabel(status,fileName);
  el.dataset.status=status;
  log.scrollTop=log.scrollHeight;
}
async function ensureConversation(){
  if(S.conv)return String(S.conv);
  const out=await api('/conversations',{method:'POST',body:{title:'资料归档'}});
  S.conv=String(out.id);
  window.history.replaceState(null,'','#/chat/'+S.conv);
  await render();
  void history();
  return S.conv;
}
async function submitArchiveFile(){
  const file=S.pendingFile;if(!file)return;
  const conv=await ensureConversation();
  const fd=new FormData();fd.append('requestKey',crypto.randomUUID());fd.append('file',file);
  const out=await post('/conversations/'+conv+'/archive-jobs',fd);
  S.pendingFile=null;refreshArchiveSlot();
  appendArchiveCard(out.jobRef,out.fileName,'queued');
  toast('已提交，正在存入知识库');
  void pollArchiveJob(conv,out.jobRef);
}
async function submitArchiveText(title,text){
  const conv=await ensureConversation();
  const fd=new FormData();fd.append('requestKey',crypto.randomUUID());fd.append('title',title);fd.append('text',text);
  const out=await post('/conversations/'+conv+'/archive-jobs',fd);
  appendArchiveCard(out.jobRef,out.fileName,'queued');
  toast('已提交，正在存入知识库');
  void pollArchiveJob(conv,out.jobRef);
}
async function pollArchiveJob(conv,jobRef){
  for(let i=0;i<90;i++){
    await new Promise(resolve=>setTimeout(resolve,2000));
    if(String(S.conv)!==String(conv))return;
    let job;try{job=await api('/conversations/'+conv+'/archive-jobs/'+jobRef);}catch{return;}
    appendArchiveCard(jobRef,job.fileName,job.status);
    if(['stored','duplicate','failed'].includes(job.status)){
      document.getElementById('archive-job-'+jobRef)?.remove();
      await render();
      return;
    }
  }
}
async function resumeArchiveJobs(cid,epoch){
  if(!archiveEnabled())return;
  try{
    const jobs=await api('/conversations/'+cid+'/archive-jobs');
    if(epoch!==S.epoch)return;
    for(const job of jobs){
      if(['queued','running','retry_pending','reconcile_pending'].includes(job.status)){
        appendArchiveCard(job.jobRef,job.fileName,job.status);
        void pollArchiveJob(cid,job.jobRef);
      }
    }
  }catch{}
}
function openArchiveText(){
  $('#modal-title').textContent='录入资料并存入知识库';
  $('#modal-body').innerHTML=`<form>
    <div class="frow"><label for="a-title">标题</label><input id="a-title" class="live-input" maxlength="120" required placeholder="如：甲项目走访纪要-20261208"></div>
    <div class="frow"><label for="a-text">正文</label><textarea id="a-text" class="live-input" rows="8" required placeholder="粘贴资料正文…"></textarea></div>
    <div class="tlabel">预览</div><pre class="archive-preview" id="a-preview"></pre>
    <p class="live-hint">在此填写的资料只有点「存入知识库」后才会提交。</p>
    <p class="live-error" role="alert"></p>
    <div class="live-line" style="justify-content:flex-end">${actBtn('close','取消')}<button class="btn dark">存入知识库</button></div>
  </form>`;
  $('#modal').classList.add('on');
  const title=$('#a-title'),body=$('#a-text'),preview=$('#a-preview');
  const update=()=>{preview.textContent=`# ${title.value||'（标题）'}\n\n${body.value}`;};
  title.oninput=update;body.oninput=update;update();
  const form=$('#modal-body form');
  form.onsubmit=async e=>{
    e.preventDefault();const button=e.submitter;button.disabled=true;
    try{
      const t=title.value.trim(),text=body.value;
      if(!t||!text.trim())throw Error('标题和正文不能为空');
      await submitArchiveText(t,text);closeModal();
    }catch(err){$('.live-error',form).textContent=err.message;}
    finally{button.disabled=false;}
  };
}
async function pollChat(cid,epoch,knownPending){
  const f=$('#chat-form'),btn=$('.send2',f),status=chatStatus();
  btn.disabled=true;
  try{
    for(let i=0;i<60&&S.epoch===epoch;i++){
      const r=await api('/agent/chat/status',{method:'POST',body:{conversation_id:cid}});
      if(S.epoch!==epoch)return;
      if(r.reply){appendBubble('招商助手',r.reply,{cards:r.cards||[]});status.remove();return;}
      if(r.status==='idle'){if(knownPending)await render();status.remove();return;}
      knownPending=true;
      status.textContent=r.status==='unavailable'?'暂时无法查询，稍后自动重试…':'智能体正在处理，刷新后仍可继续查询…';
      await new Promise(resolve=>setTimeout(resolve,3000));
    }
    if(S.epoch===epoch)status.textContent='仍未取得答复。请刷新或重新打开该会话查询，不要重复发送。';
  }catch(e){if(S.epoch===epoch)status.textContent=e.message+'；请重新打开会话查询。';}
  finally{btn.disabled=false;}
}
function chatStatus(){
  let s=$('#chat-status');if(s)return s;
  s=document.createElement('p');s.id='chat-status';s.className='chat-status';s.setAttribute('role','status');
  const bar=$('.chatbar');if(bar)bar.prepend(s);return s;
}
function appendBubble(name,text,{user=false,cards=[]}={}){
  const log=$('#chat-log');if(!log)return;
  const hint=$('.empty',log);if(hint)hint.remove();
  const b=document.createElement('div');b.className='bubble '+(user?'user':'ai md');
  if(!user){const who=document.createElement('span');who.className='who';who.textContent=name;b.append(who);}
  const body=document.createElement('div');body.className='md-body';
  if(user)body.textContent=text;else body.innerHTML=mdBody(text);
  b.append(body);
  if(cards.length){
    const wrap=document.createElement('div');wrap.className='ai-cards';
    for(const c of cards){if(!Number.isInteger(c.project_id))continue;const a=document.createElement('a');a.className='mini';a.href='#/project/'+c.project_id;const t=document.createElement('b');t.textContent=c.title;a.append(t,'点击打开项目');wrap.append(a);}
    b.append(wrap);
  }
  log.append(b);log.scrollTop=log.scrollHeight;
}
const chatShell=()=>`<div class="chatview"><div class="chatwrap" id="chat-log"></div><div class="chatbar"><div class="archive-slot" id="archive-slot">${pendingFileCard()}</div>${composer()}</div></div>`;
async function waitArchiveJob(conv,jobRef,{timeout=90000}={}){
  const started=Date.now();
  while(Date.now()-started<timeout){
    await new Promise(r=>setTimeout(r,2000));
    if(String(S.conv)!==String(conv))throw Error('会话已切换，归档仍在后台继续');
    const job=await api('/conversations/'+conv+'/archive-jobs/'+jobRef);
    appendArchiveCard(jobRef,job.fileName,job.status);
    if(['stored','duplicate','failed'].includes(job.status))return job;
  }
  throw Error('归档超时，可稍后在该会话查看归档结果');
}
// 附件直传未启用时的一轮闭环：先存入平台知识库，再请助手从知识库检索并分析。
async function sendWithKbFile(f,q,file){
  const btn=$('.send2',f);if(btn?.disabled)return;if(btn)btn.disabled=true;
  const input=$('#ask',f);if(input)input.value='';
  try{
    if(S.project){S.conv=null;S.project=null;}
    const conv=await ensureConversation();
    if(!$('#chat-log')){location.hash='#/chat/'+conv;await render();}
    appendBubble('我',[q,'附件：'+file.name].filter(Boolean).join('\n'),{user:true});
    S.pendingFile=null;refreshArchiveSlot();
    toast('正在存入知识库…');
    const fd=new FormData();fd.append('requestKey',crypto.randomUUID());fd.append('file',file);
    const out=await post('/conversations/'+conv+'/archive-jobs',fd);
    appendArchiveCard(out.jobRef,out.fileName,'queued');
    const job=await waitArchiveJob(conv,out.jobRef);
    if(job.status==='failed')throw Error('知识库归档失败，请检查文件格式或稍后重试');
    toast(job.status==='duplicate'?'知识库已有同名文件，正在请助手读取':'已存入知识库，正在请助手读取分析…');
    await new Promise(r=>setTimeout(r,3000));
    const ask=[`附件《${job.fileName}》已存入知识库，请从知识库检索该文档并据此回答。`,q?`问题：${q}`:'请总结文档要点、关键结论与需要补充的信息。'].join('\n');
    const r=await api('/agent/chat',{method:'POST',body:{text:ask,conversation_id:conv}});
    if(r.intake)appendBubble('招商助手',r.intake.reply,{cards:r.intake.cards||[]});
    if(r.status==='running')await pollChat(conv,S.epoch,true);
    else if(r.reply)appendBubble('招商助手',r.reply,{cards:r.cards||[]});
  }catch(e){appendBubble('提示',e.message);}
  finally{if(btn)btn.disabled=false;}
}
async function sendChat(f){
  const box=$('#ask',f),q=box.value.trim(),pending=S.pendingFile,direct=canSendFile()?pending:null;
  if(!q&&!pending)return;
  if(pending&&!direct){
    if(archiveEnabled()){await sendWithKbFile(f,q,pending);return;}
    toast('附件直传未启用，且知识库归档未配置，请移除附件后再发送');return;
  }
  const file=direct;
  if(!$('#chat-log')){S.conv=null;S.project=null;show('对话',chatShell(),'',{chat:true});f=$('#chat-form');$('#ask',f).value=q;}
  const btn=$('.send2',f);if(btn?.disabled)return;
  const input=$('#ask',f);if(btn)btn.disabled=true;if(input)input.value='';
  let body={text:q,conversation_id:S.conv,context:S.project?{project_id:S.project}:{}};
  if(file){body=new FormData();body.append('text',q);body.append('attachment',file);if(S.conv)body.append('conversation_id',S.conv);}
  const epoch=S.epoch;
  appendBubble('我',file?[q,'附件：'+file.name].filter(Boolean).join('\n'):q,{user:true});
  try{
    const r=await api('/agent/chat',{method:'POST',body});
    if(epoch!==S.epoch)return;S.conv=r.conversation_id;
    if(file&&S.pendingFile===file){S.pendingFile=null;refreshArchiveSlot();}
    window.history.replaceState(null,'','#/chat/'+r.conversation_id+(S.project?'?project='+S.project:''));
    void history().catch(()=>{});
    if(r.intake)appendBubble('招商助手',r.intake.reply,{cards:r.intake.cards||[]});
    if(r.status==='running')await pollChat(S.conv,epoch,true);
    else if(r.reply)appendBubble('招商助手',r.reply,{cards:r.cards||[]});
  }catch(e){if(epoch===S.epoch){if(input&&!input.value)input.value=q;appendBubble('提示',e.message);}}
  finally{if(btn)btn.disabled=false;}
}

/* ---------- 图表 ---------- */
const yearSelect=(years,year,chart)=>{
  const list=[...new Set((years||[]).map(Number).filter(Number.isInteger).concat(Number(year)))].sort((a,b)=>b-a);
  return `<label class="yearpick"><select data-year="${chart}" aria-label="${chart==='stage'?'按项目进度分布年份':'按产业分布年份'}">${list.map(y=>`<option value="${y}" ${y===Number(year)?'selected':''}>${y}</option>`).join('')}</select></label>`;
};
function capsuleBars(items,w=470,h=186){
  const max=Math.max(...items.map(i=>i.v),1);
  const base=h-28,top=20,gap=w/items.length,bw=32;
  const body=items.map((it,i)=>{
    const bh=Math.max(7,(it.v/max)*(base-top));
    const x=gap*i+(gap-bw)/2,y=base-bh;
    return `<g class="capsule" data-href="${esc(it.go||'')}">
      <title>${esc(it.k)}：${it.v} 个</title>
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${bh.toFixed(1)}" rx="${bw/2}" fill="${it.c}"></rect>
      <text x="${(x+bw/2).toFixed(1)}" y="${(y-8).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#0F1422">${it.v}</text>
      <text x="${(x+bw/2).toFixed(1)}" y="${base+17}" text-anchor="middle" font-size="11" fill="#6B7488">${esc(it.k)}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px" role="img" aria-label="按项目进度分布">
    <line x1="0" y1="${base}" x2="${w}" y2="${base}" stroke="#EDF0F6"></line>${body}</svg>`;
}
function pie(items,size=128){
  const total=items.reduce((a,b)=>a+b.v,0)||1;let ang=-Math.PI/2;const R=size/2-2;
  const segs=items.map((it,i)=>{
    const a2=ang+2*Math.PI*it.v/total;
    const x1=size/2+R*Math.cos(ang),y1=size/2+R*Math.sin(ang),x2=size/2+R*Math.cos(a2),y2=size/2+R*Math.sin(a2);
    const big=(a2-ang)>Math.PI?1:0;
    const d=`M${size/2},${size/2} L${x1.toFixed(1)},${y1.toFixed(1)} A${R},${R} 0 ${big} 1 ${x2.toFixed(1)},${y2.toFixed(1)} Z`;
    const mid=(ang+a2)/2,tx=(Math.cos(mid)*7).toFixed(1),ty=(Math.sin(mid)*7).toFixed(1);ang=a2;
    return `<path class="slice" d="${d}" fill="${it.c||PIE[i%PIE.length]}" style="--tx:${tx}px;--ty:${ty}px"><title>${esc(it.k)}：${it.v} 个（${pct(it.v,total)}%）</title></path>`;
  }).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="按产业分布">${segs}<circle cx="${size/2}" cy="${size/2}" r="${R}" fill="none" stroke="#fff" stroke-width="2"></circle>
    <text x="${size/2}" y="${size/2+4}" text-anchor="middle" font-size="18" font-weight="700" fill="#0F1422">${total}</text></svg>`;
}
function hunanMap(origins){
  const by=Object.fromEntries(origins.map(o=>[o.city,o.count]));
  const center=[695,481];
  const flights=[['北京',330,30],['武汉',650,24],['上海',944,320],['苏州',944,210],['深圳',858,1010]].filter(f=>by[f[0]]).map(f=>{
    const mx=(f[1]+center[0])/2,my=(f[2]+center[1])/2-26;
    return `<path d="M${f[1]},${f[2]} Q${mx.toFixed(0)},${my.toFixed(0)} ${center[0]},${center[1]}" fill="none" stroke="#2D8CEB" stroke-opacity=".34" stroke-width="1.6" stroke-dasharray="4 4"></path>
      <circle cx="${f[1]}" cy="${f[2]}" r="3.2" fill="#2D8CEB" fill-opacity=".7"></circle>
      <text x="${f[1]}" y="${f[2]-9}" text-anchor="middle" font-size="15" fill="#3C4456">${f[0]} ${by[f[0]]}</text>`;
  }).join('');
  const dots=Object.entries(CITY_COORDS).map(([name,p])=>{
    const n=by[name]||0,isCs=name==='长沙',r=n?11+Math.min(18,n*1.9):5;
    return `<a href="${esc('#/projects?origin='+encodeURIComponent(name))}" style="cursor:pointer"><title>${esc(name)}：${n} 个项目</title>
      ${isCs?`<circle cx="${p[0]}" cy="${p[1]}" r="${r+14}" fill="none" stroke="#2D8CEB" stroke-opacity=".32" stroke-width="2"><animate attributeName="r" values="${r};${r+18};${r}" dur="2.8s" repeatCount="indefinite"></animate><animate attributeName="stroke-opacity" values=".4;0;.4" dur="2.8s" repeatCount="indefinite"></animate></circle>`:''}
      <circle cx="${p[0]}" cy="${p[1]}" r="${r}" fill="${isCs?'#2D8CEB':'#97BDEE'}" fill-opacity="${isCs?0.95:0.58}" stroke="#fff" stroke-width="2.5"></circle>
      ${n?`<text x="${p[0]}" y="${p[1]+5}" text-anchor="middle" font-size="${Math.max(14,r*0.9)}" font-weight="700" fill="#fff">${n}</text>`:''}
    </a>`;
  }).join('');
  return `<div class="mapbox"><img src="/hunan.jpg" alt="湖南省地图（示意）"><svg viewBox="0 0 920 1050" preserveAspectRatio="none">${flights}${dots}</svg></div>`;
}

/* ---------- 全局态势 ---------- */
async function globalView(params,epoch){
  const fallback=new Date().getFullYear();
  const cy=Number(params.get('cy'))||fallback,ty=Number(params.get('ty'))||fallback;
  const [o,orig,stageData,indData]=await Promise.all([
    api('/dashboard/overview'),api('/dashboard/origins'),
    api('/dashboard/distribution?year='+encodeURIComponent(cy)),
    api('/dashboard/distribution?year='+encodeURIComponent(ty))
  ]);
  if(epoch!==S.epoch)return;
  const years=[...new Set([...(stageData.years||[]),...(indData.years||[]),stageData.year,indData.year])].sort((a,b)=>b-a);
  const stageItems=STAGES.map((s,i)=>({k:s,v:stageData.stages?.[s]||0,go:'#/projects?stage='+encodeURIComponent(s),c:STAGE_COLORS[i%STAGE_COLORS.length]}));
  const indItems=INDUSTRIES.map((k,i)=>({k,v:indData.industries?.[k]||0,c:PIE[i%PIE.length]}));
  const inProvince=orig.filter(x=>Object.hasOwn(CITY_COORDS,x.city)).reduce((a,b)=>a+b.count,0);
  const outProvince=orig.filter(x=>!Object.hasOwn(CITY_COORDS,x.city)).reduce((a,b)=>a+b.count,0);
  const top3=[...orig].sort((a,b)=>b.count-a.count).slice(0,3);
  const maxTop=top3[0]?.count||1;
  const goal=o.target;
  const kpi1=goal
    ? `<div class="kpi"><div class="lab">年度目标</div><div class="val">${o.signedAmount??0}<small>/ ${goal} 亿元</small></div><div class="bar"><i style="width:${Math.min(100,pct(o.signedAmount??0,goal))}%"></i></div><div class="sub2">完成 ${pct(o.signedAmount??0,goal)}% · 签约 ${o.signed} 个项目</div></div>`
    : `<div class="kpi"><div class="lab">年度目标</div><div class="val">未配置<small>亿元</small></div><div class="bar"><i style="width:0%"></i></div><div class="sub2">可通过 DASHBOARD_TARGET 配置 · 已签约 ${o.signed} 个 / ${o.signedAmount??0} 亿元</div></div>`;
  const stalled=o.stalled?.[0];
  const stageBody=stageData.total
    ? `<div style="padding:10px 14px 6px">${capsuleBars(stageItems,470,186)}</div>`
    : `<div class="empty">该年份暂无项目</div>`;
  const indTotal=indData.industryTotal||0;
  const indBody=indTotal
    ? `<div class="piebox">${pie(indItems,128)}<div class="plg">${indItems.map(it=>`<a class="lg" href="${esc(listUrl(new URLSearchParams(),{ind:it.k}))}"><i style="background:${it.c}"></i><span>${esc(it.k)}</span><b>${it.v}</b><em>${pct(it.v,indTotal)}%</em></a>`).join('')}</div></div>`
    : `<div class="empty">该年份暂无项目</div>`;
  show('全局态势',`<div class="page">
    <div class="kpis">
      ${kpi1}
      <div class="kpi"><div class="lab">在谈项目</div><div class="val">${o.total}<small>个</small></div><div class="sub2">其中 &gt;2 亿 ${o.investOver} 个 · 涉基金 ${o.fundCount} 个</div></div>
      <div class="kpi"><div class="lab">需上联席会</div><div class="val">${o.meetingCount}<small>个</small></div><div class="sub2">重大 ${o.majorCount} 个 · 需上党工委 ${o.partyCount} 个</div></div>
      <div class="kpi"><div class="lab">超期预警</div><div class="val">${o.overdue}<small>个</small></div><div class="sub2">停留 ≥18 天 · 最长 ${o.maxDays} 天</div></div>
    </div>

    <div class="dash">
      <div class="panel" style="grid-area:bar">
        <div class="phd chart-hd"><div class="pt">按项目进度分布</div><div class="pr"><span class="chart-count">共 ${stageData.total} 个</span><span class="chart-hint">· 点柱跳转</span>${yearSelect(years,stageData.year,'stage')}</div></div>
        ${stageBody}
      </div>

      <div class="panel" style="grid-area:pie">
        <div class="phd chart-hd"><div class="pt">按产业分布</div><div class="pr"><span class="chart-count">共 ${indTotal} 个</span>${yearSelect(years,indData.year,'ind')}</div></div>
        ${indBody}
      </div>

      <div class="panel" style="grid-area:map;display:flex;flex-direction:column"><div class="phd"><div class="pt">项目来源地</div><div class="pr">省内 ${inProvince} · 省外 ${outProvince} · 覆盖 ${o.originsCount} 地</div></div>
        <div style="padding:0 10px">${hunanMap(orig)}</div>
        <div class="maplg"><i class="d1"></i>气泡＝来源项目数<i class="d2"></i>深蓝＝长沙（新区）<i class="d3"></i>虚线＝省外来源</div>
        <div class="topsrc"><div class="tshd">来源地前 3</div>${top3.map(x=>`<div class="tsrow"><span>${esc(x.city)}</span><i style="width:${pct(x.count,maxTop)}%"></i><b>${x.count}</b></div>`).join('')||'<div class="tsrow">暂无来源数据</div>'}</div>
        <div class="outbar">省外来源：${orig.filter(x=>!Object.hasOwn(CITY_COORDS,x.city)).map(x=>`${esc(x.city)} ${x.count}`).join(' · ')||'无'}</div>
      </div>

      <div class="panel" style="grid-area:list"><div class="phd"><div class="pt">重点在谈</div><div class="pr">投资额前 5 · 点击进入项目</div></div>
        <table><thead><tr><th>项目</th><th>投资额</th><th>来源地</th><th>项目进度</th><th>负责人</th><th>重点问题</th></tr></thead>
        <tbody>${o.top.map(p=>{const canClick=p.clickable!==false;return `<tr ${canClick?`data-href="#/project/${p.id}"`:'class="no-link" title="无权限查看该项目"'}><td><b>${esc(pname(p.name))}</b></td><td>${money(p.invest_amount)}</td><td>${esc(p.origin_city||'—')}</td><td>${esc(p.stage_label||p.stage)}</td><td>${esc(p.owner_name)}</td><td class="issue">${esc(p.issue||'按计划推进')}</td></tr>`;}).join('')||'<tr><td colspan="6"><div class="empty">暂无在谈项目</div></td></tr>'}</tbody></table>
      </div>
    </div>

    <div class="alerts" style="border:1px solid #E8EDF5;border-radius:12px;background:#fff">
      ${stalled?`<div class="alert" ${stalled.clickable===false?'':`data-href="#/project/${stalled.id}"`} ${stalled.clickable===false?'style="cursor:default"':''}><span class="pill p-red">超期</span>${esc(pname(stalled.name))} · ${esc(stalled.stage)}已 ${stalled.days} 天<span class="arrow">›</span></div>`:'<div class="alert"><span class="pill p-green">正常</span>暂无超期项目<span class="arrow">›</span></div>'}
      <div class="alert" data-href="#/projects?stage=上会"><span class="pill p-amber">待排期</span>${o.stageDist?.上会||0} 个项目待上会<span class="arrow">›</span></div>
      <div class="alert" data-href="${esc(listUrl(new URLSearchParams(),{fund:'1'}))}"><span class="pill p-blue">基金</span>${o.fundCount} 个涉基金项目<span class="arrow">›</span></div>
    </div>
  </div>`,`更新于 ${clock(new Date())} · 台账实时`);
}

/* ---------- 项目面板 ---------- */
async function projects(params,epoch){
  const p=new URLSearchParams(params);p.set('size',params.get('size')||'10');
  const r=await api('/projects?'+p);if(epoch!==S.epoch)return;
  const pages=Math.max(1,Math.ceil(r.total/r.size));
  const filter=(name,list)=>`<select name="${name}" aria-label="筛选">${opt(list,params.get(name))}</select>`;
  const checks=[['fund','涉基金'],['land','购地 >20 亩'],['over','超期']].map(([k,label])=>`<label class="chipx ${params.get(k)==='1'?'on':''}"><input type="checkbox" name="${k}" value="1" ${params.get(k)==='1'?'checked':''}>${label}</label>`).join('');
  const rows=r.items.map(x=>`<tr data-href="#/project/${x.id}">
    <td><b>${esc(pname(x.name))}</b>${x.terminate_reason?` ${pill('已终止','p-gray')}`:''}</td>
    <td>${money(x.invest_amount)}</td><td>${esc(x.group_name)}</td>
    <td>${esc(x.terminate_reason?'终止':(x.stage_label||x.stage))}${!x.terminate_reason&&x.draft?' <span class="pill p-amber" style="height:18px;font-size:10px">草稿</span>':''}</td><td>${x.days} 天</td>
    <td>${esc(x.owner_name)}${x.fund_flag?` <span class="pill p-blue" style="height:17px;font-size:10px">基金</span>`:''}</td>
    <td>${x.decision_ready===false?'<span class="pill p-gray">待判定</span>':`<span class="pill ${DECISION_COLORS[x.decision.type]||'p-gray'}">${esc(x.decision.type)} · ${esc(x.decision.path.join(' → '))}</span>`}</td></tr>`).join('');
  show('项目面板',`<div class="page">
    <form id="filters">
      <div class="toolbar">
        <input name="q" placeholder="搜索项目名称 / 负责人…" value="${esc(params.get('q')||'')}">
        <select name="sort" aria-label="排序">${opt([['','默认排序'],['inv','投资额从高到低'],['days','停留时间最长'],['name','名称排序']],params.get('sort'))}</select>
        <button class="btn dark">筛选</button>
        ${link('#/projects','重置')}
        ${S.user.role!=='executive'?actBtn('new-project','新建项目','','dark'):''}
        <input type="hidden" name="size" value="${esc(r.size)}">
        <div class="sp">${r.total} 个结果</div>
      </div>
      <div class="filters">
        ${params.get('origin')?`<a class="chipx on" href="${esc(listUrl(params,{origin:''}))}">来源地：${esc(params.get('origin'))} ✕</a>`:''}
        ${filter('stage',[['','全部项目进度'],...STAGES])}
        ${filter('ind',[['','全部产业'],...INDUSTRIES])}
        ${filter('type',[['','全部决策类型'],...LEVELS])}
        ${filter('amt',[['','全部投资额'],['s','≤5000 万'],['m','5000 万 – 2 亿'],['l','2 – 5 亿'],['x','≥5 亿']])}
        ${filter('rec',[['','全部推荐人'],...RECOMMEND])}
        ${filter('reserve',[['','在办项目'],['1','储备 / 终止'],['all','全部']])}
      ${filter('state',[['','全部状态'],['draft','草稿'],['formal','正式入库']])}
        ${checks}
      </div>
    </form>
    <div class="panel" style="overflow:auto">
      <table><thead><tr><th>项目名称</th><th>投资额</th><th>产业组</th><th>项目进度</th><th>停留</th><th>负责人</th><th>决策路径</th></tr></thead>
      <tbody>${rows||'<tr><td colspan="7"><div class="empty">没有符合条件的项目，试试放宽筛选</div></td></tr>'}</tbody></table>
      <div class="pager"><div class="pi">共 ${r.total} 条 · 第 ${r.page} / ${pages} 页 · 每页 ${r.size} 条</div>
        <div class="pbtn"><select data-action="size" aria-label="每页条数">${[10,20,40].map(n=>`<option value="${n}" ${r.size===n?'selected':''}>每页 ${n} 条</option>`).join('')}</select>
          ${r.page>1?link(listUrl(params,{page:r.page-1,size:r.size}),'上一页'):'<button class="btn" disabled>上一页</button>'}
          ${r.page<pages?link(listUrl(params,{page:r.page+1,size:r.size}),'下一页'):'<button class="btn" disabled>下一页</button>'}
        </div></div>
    </div>
  </div>`,'全域可见 · 共 '+r.total+' 个');
}

/* ---------- 项目详情 ---------- */
const KIND_COLORS={'建档':'p-gray','状态流转':'p-blue','对接记录':'p-green','字段变更':'p-amber','会议结论':'p-red','决策覆盖':'p-red'};
const tlItem=(e,i,total)=>`<button type="button" class="tlitem" data-action="event" data-id="${e.id}">
  <span class="tldate">${day(e.created_at)}</span>
  <span class="tldotwrap"><i class="tldot"></i>${i<total-1?'<span class="tlline"></span>':''}</span>
  <span class="tlbody"><span class="tlhead"><b>${esc(e.kind)}</b><span class="pill ${KIND_COLORS[e.kind]||'p-blue'}">${esc(e.actor)}</span></span>
    <span class="tldesc">${esc(e.reason)}</span><span class="tldoc">${clock(e.created_at)} · 查看详情 →</span></span>
</button>`;
async function detail(pid,params,epoch){
  const [p,events]=await Promise.all([api('/projects/'+pid),api('/projects/'+pid+'/timeline')]);if(epoch!==S.epoch)return;
  S.detail=p;S.project=String(p.id);
  const d=p.decision,si=STAGES.indexOf(p.stage);
  const decisionReady=p.decision_ready!==false;
  const tab=['record','docs'].includes(params.get('tab'))?params.get('tab'):'overview';
  const contacts=events.filter(e=>e.kind==='对接记录').length;
  const meets=p.meetings??0;
  const missing=[];
  if(!p.name)missing.push('项目名称');
  if(p.invest_amount===null||p.invest_amount===undefined)missing.push('投资额');
  if(!p.company_name)missing.push('投资主体');
  if(!p.industry)missing.push('产业');
  if(!p.origin_city)missing.push('来源地');
  if(!p.category)missing.push('项目分类');
  if(!p.apply_entity||p.apply_entity===p.company_name)missing.push('实施主体');
  if(p.fund_flag&&!p.fund_amount)missing.push('资金需求');
  const blank=pill('未填写','p-amber');
  const fields=[
    ['项目编号',p.code],['项目名称',p.name?esc(p.name):blank],['投资额',p.invest_amount===null||p.invest_amount===undefined?blank:money(p.invest_amount)],
    ['投资主体',p.company_name?esc(p.company_name):blank],['实施主体',p.apply_entity?esc(p.apply_entity):blank],
    ['产业',p.industry?esc(p.industry):blank],
    ['产业组 / 负责人',`${esc(p.group_name)} · ${esc(p.owner_name)}`],
    ['项目来源地',p.origin_city?`${esc(p.origin_city)}（投资方注册地）· 落地：新区`:blank],
    ['来源及推荐',`${esc(p.source_type)}${p.recommend_by?' · '+esc(p.recommend_by):''}`],
    ['用地',p.land_area>0?`${p.land_area} 亩`:'未填写（或租赁厂房）'],
    ['资金需求',p.fund_flag?money(p.fund_amount):'无需（未涉基金）'],
    ['是否涉基金',p.fund_flag?'是':'否'],
    ['项目分类',p.category?`${esc(p.category)}（录入时按投资额自动判定，可改）`:blank],
    ['过会 / 对接次数',`已过会 ${meets} 次 · 已对接 ${contacts} 次`],
    ['核心诉求',[p.policy_need?'政策（'+esc(p.policy_need)+'）':'',p.site_need?'场地（'+esc(p.site_need)+'）':'',p.scene_need?'场景（'+esc(p.scene_need)+'）':''].filter(Boolean).join('；')||'待补']
  ];
  const actions=[];
  if(!p.terminate_reason){
    if(p.permissions.edit)actions.push(actBtn('edit-project','编辑'));
    if(p.permissions.advance&&p.stage!==STAGES[STAGES.length-1]){
      if(p.stage==='初步联系')actions.push(actBtn('formalize','确认入库','','dark'));
      else actions.push(actBtn('advance','推进阶段'));
      actions.push(actBtn('terminate','终止'));
    }
    if(p.permissions.meeting&&p.stage==='上会')actions.push(d.current==='会议未通过'?actBtn('return','退回深入沟通'):(!d.signable?actBtn('meeting','登记会议结论'):''));
    if(p.permissions.override&&!['上会','签约投产'].includes(p.stage))actions.push(actBtn('override','覆盖决策'));
    if(['初步联系','深入沟通'].includes(p.stage)&&(p.permissions.advance||(S.user.role==='member'&&p.permissions.edit)))actions.push(actBtn('contact','登记对接'));
    if(p.permissions.advance)actions.push(actBtn('new-task','派发待办'));
  }else if(S.user.role==='minister')actions.push(actBtn('revive','复活项目'));
  actions.push(link('#/report/'+p.id,'研判报告'),link('#/chat?project='+p.id,'项目对话'));

  const meetRows=p.meeting_list||[];
  const requiredMeetings=d.type==='一般项目'?['内部决策']:d.path.filter(x=>x!=='项目签约');
  const meetStatus=level=>{
    if(level==='内部决策')return {cls:'p-gray',text:'无需上会'};
    const rows=meetRows.filter(m=>m.level===level);
    const failed=rows.find(m=>m.outcome==='不通过');
    if(failed)return {cls:'p-red',text:'不通过 '+day(failed.held_at)};
    const passed=rows.find(m=>m.outcome==='通过');
    if(passed)return {cls:'p-green',text:'通过 '+day(passed.held_at)};
    if(d.current===level)return {cls:'p-blue',text:'当前环节'};
    return {cls:'p-gray',text:'待排期'};
  };
  const meetbar=!decisionReady?`<div class="stagebar" style="margin:0 16px 14px">
    <div style="font-size:12.5px;color:#6B7488">上会节点</div>
    <span class="pill p-gray">待判定</span>
    <span class="sb2">补全投资额 / 用地 / 基金后再判定上会层级</span>
  </div>`:`<div class="stagebar" style="margin:0 16px 14px">
    <div style="font-size:12.5px;color:#6B7488">上会节点</div>
    ${requiredMeetings.map(level=>{const s=meetStatus(level);return `<span class="pill ${s.cls}">${esc(level)} · ${esc(s.text)}</span>`;}).join('')}
    <span class="sb2">${p.draft?'草稿阶段：上会层级为当前信息预览，确认入库后按流程推进':d.type==='一般项目'?'一般项目：由招商主体内部决策后签约':`需 ${requiredMeetings.length} 个会全部通过后方可签约`}</span>
  </div>`;
  const stepNow=s=>s==='上会'?(!decisionReady?'待判定':d.current==='项目签约'?'会议已全部通过':d.current==='会议未通过'?'会议未通过':'当前：'+d.current):('已停留 '+p.days+' 天');
  const steps=`<div class="panel"><div class="phd"><div class="pt">项目进度</div><div class="pr">进入本进度 ${p.days} 天 · 超期阈值 18 天</div></div>
    <div class="steps">${STAGES.map((s,i)=>`<div class="step ${i<si?'done':i===si?'now':''}"><div class="ln"></div><div class="dt"></div><div class="sc">${s}</div><div class="sd">${i<si?'已完成':i===si?stepNow(s):'—'}</div></div>`).join('')}</div>
    ${meetbar}</div>`;
  const rule=!decisionReady?`<div class="rule">
    <div style="font-size:12px;color:#6B7488">决策路径</div>
    <div class="lv"><span class="pill p-gray">待判定</span> · 补全投资额 / 用地 / 基金后生成</div>
    <div class="why">依据：关键参数未填写，系统不做推测</div>
    <button type="button" class="btn" style="margin-left:auto" data-action="override" disabled>覆盖</button>
  </div>`:`<div class="rule">
    <div style="font-size:12px;color:#6B7488">决策路径</div>
    <div class="lv"><span class="pill ${DECISION_COLORS[d.type]}">${esc(d.type)}</span> · ${esc(d.path.join(' → '))}${d.overridden?'（人工覆盖）':''}${p.draft?' <span class="pill p-amber" style="height:18px;font-size:10px">草稿预览</span>':''}</div>
    <div class="why">依据：${esc(d.basis||'不触发联席会条件')} · 当前环节：${esc(d.current)}</div>
    <button type="button" class="btn" style="margin-left:auto" data-action="override" ${p.permissions.override&&!['上会','签约投产'].includes(p.stage)?'':'disabled'}>覆盖</button>
  </div>`;
  const overview=`${steps}
    <div class="two">
      <div class="panel"><div class="phd"><div class="pt">项目情况</div><div class="pr">字段 ${fields.length} 项</div></div>
        <table><tbody>${fields.map(([k,v])=>`<tr><td style="width:130px;color:#8B93A7">${k}</td><td>${v}</td></tr>`).join('')}</tbody></table></div>
      <div style="display:flex;flex-direction:column;gap:12px">
        <div class="side-note"><b style="color:#0F1422">权限范围</b><br>${S.user.role==='member'||S.user.role==='lead'?'本组（'+esc(p.group_name)+'）可见；部长、综合组、委领导可见全量。':'全域可见；操作留痕可审计。'}</div>
        <div class="side-note"><b style="color:#0F1422">待补 ${missing.length} 项</b><br>${missing.length?missing.join('、')+'<br><span style="color:#1B6FC9;cursor:pointer" data-action="edit-project">现在补 →</span>':'无，字段已齐'}</div>
        <div class="side-note"><b style="color:#0F1422">下一步</b><br>${p.terminate_reason?'项目已终止：'+esc(p.terminate_reason):p.stage==='项目录入'?'补全项目名称、投资额等基础信息，推进到项目研判':p.stage==='项目研判'?'生成并确认研判报告，转入初步联系':p.stage==='初步联系'?'完成对接后点「确认入库」，进入正式台账':p.stage==='深入沟通'?'补齐上会材料缺项，提报排期':p.stage==='上会'?'会后落实待办，推进签约':'归档并跟踪投产'}</div>
      </div>
    </div>`;
  const record=`<div class="panel"><div class="phd"><div class="pt">全流程记录</div><div class="pr">共 ${events.length} 个节点 · 点击查看记录详情</div></div>
    <div class="tl">${events.map((e,i)=>tlItem(e,i,events.length)).join('')||'<div class="empty">暂无记录</div>'}</div></div>`;
  const m=p.materials||{items:[],missing:[],configured:false};
  const docs=`<div class="panel"><div class="phd"><div class="pt">上会材料</div><div class="pr">${m.configured?`已齐 ${6-m.missing.length}/6`:'清单未配置完整，不能提报'}</div></div>
    ${m.items.map(x=>`<div class="docrow"><div class="dicon">${I.doc}</div><div><div class="dname">${esc(x.label)}</div><div class="dsub">${x.file_name?esc(x.file_name):'未上传'}</div></div>
      <div style="margin-left:auto;display:flex;gap:14px;font-size:12px">
        ${x.file_name?`<span class="dact" data-action="material-download" data-code="${esc(x.code)}">下载</span>`:pill('缺失','p-amber')}
        ${p.permissions.edit&&!p.terminate_reason&&!['上会','签约投产'].includes(p.stage)?`<span class="dact" data-action="material-upload" data-code="${esc(x.code)}">上传</span>`:''}
      </div></div>`).join('')||'<div class="empty">材料清单尚未配置</div>'}
    <div class="side-note" style="margin:12px 16px">六项材料齐备后方可从上会阶段推进签约；缺失项由综合组或部长在知识库中登记。</div></div>`;

  show(pname(p.name),`<div class="page">
    <div class="phead"><div>
      <div class="ptitle">${esc(pname(p.name))}</div>
      <div class="pmeta"><span>投资额 ${p.invest_amount===null||p.invest_amount===undefined?'未填写':money(p.invest_amount)}</span><span>投资主体 ${p.company_name?esc(p.company_name):'未填写'}</span><span>${esc(p.group_name)} · ${esc(p.owner_name)}</span><span>项目分类：${p.category?esc(p.category):'未填写'}</span><span>来源地：${p.origin_city?esc(p.origin_city):'未填写'}</span></div>
      ${missing.length?`<div style="margin-top:8px;display:flex;gap:8px;align-items:center"><span class="pill p-amber">待补 ${missing.length} 项</span><span style="font-size:12px;color:#8B93A7">${missing.join('、')} · 点「编辑」补齐并留痕</span></div>`:''}
    </div><span class="pill ${p.terminate_reason?'p-gray':p.draft?'p-amber':'p-blue'}" style="margin-left:auto;height:24px;font-size:11.5px">${p.terminate_reason?'已终止 · '+esc(p.terminate_reason):p.draft?'草稿':'在谈 · '+esc(p.stage_label||p.stage)}</span></div>
    ${rule}
    <div class="tabs">
      <a class="tab ${tab==='overview'?'on':''}" href="#/project/${p.id}">概况</a>
      <a class="tab ${tab==='record'?'on':''}" href="#/project/${p.id}?tab=record">记录</a>
      <a class="tab ${tab==='docs'?'on':''}" href="#/project/${p.id}?tab=docs">上会材料</a>
    </div>
    ${tab==='record'?record:tab==='docs'?docs:overview}
    <div class="btnrow" style="border:0;padding:0">${link('#/projects','← 返回列表')}${actions.join('')}<span style="margin-left:auto;font-size:11.5px;color:#9AA3B5">状态变更与字段修改均写入时间线与审计日志</span></div>
  </div>`,`${p.code} · ${p.group_name} · ${p.owner_name}`);
}

/* ---------- 研判报告 ---------- */
async function reportView(pid,epoch){
  const p=await api('/projects/'+pid);const r=p.report?await api('/reports/'+p.report.id):null;if(epoch!==S.epoch)return;
  S.detail=p;
  const actions=[link('#/project/'+pid,'← 返回项目')];
  if(p.permissions.edit&&!p.terminate_reason)actions.push(actBtn('generate','生成新版'));
  if(r?.status==='待确认'&&p.permissions.edit)actions.push(actBtn('submit-report','提交审核','',`data-id="${r.id}"`));
  if(r?.status==='待审核'&&S.user.role==='minister')actions.push(actBtn('confirm-report','确认报告','',`data-id="${r.id}"`));
  if(r?.status==='已确认'&&S.user.role!=='executive')actions.push(actBtn('report-download','下载 DOCX','',`data-id="${r.id}"`));
  let body;
  if(!r){
    body=`<div class="live-line" id="report-status">尚未生成报告</div><div class="banner">报告基于系统台账快照与规则生成；缺少来源的事实标为待核，待确认报告不能对外下载。</div>`;
  }else{
    const secs=r.content.sections;
    body=`<div class="live-line" id="report-status">版本 v${r.version} · ${esc(r.status)} · 生成 ${time(r.created_at)}</div>
      <div class="banner">AI 生成内容，经部长确认后方可对外；带「待核」标记的内容不得直接引用。</div>
      <div class="report" style="margin-top:14px">
        <div class="rtoc"><b>研判报告目录</b>${secs.map((s,i)=>`<div class="${i===0?'on':''}">${i+1}. ${esc(s.title)}</div>`).join('')}</div>
        <div>
          <div class="rt">${esc(r.content.title)}</div>
          <div class="rmeta">引用 ${secs.length} 条 · 待核 ${secs.filter(s=>s.source==='待核'||s.body==='待核').length} 条 · 版本 v${r.version} · ${esc(p.owner_name)}</div>
          ${secs.map(s=>`<div class="h2s">${esc(s.title)}</div><div class="rtxt">${esc(s.body)}</div><div class="srcbox" style="margin:6px 0 0;padding:7px 12px"><span class="srchd" style="margin:0">来源：${esc(s.source)}</span></div>`).join('')}
        </div>
      </div>`;
  }
  show('研判报告 · '+pname(p.name),`<div class="page"><div class="live-line">${actions.join('')}</div>${body}</div>`,esc(p.code));
}
async function runReport(){
  const p=S.detail,epoch=S.epoch,target=$('#report-status');
  const j=await api('/reports',{method:'POST',body:{project_id:p.id}});
  for(let i=0;i<60&&epoch===S.epoch;i++){
    const r=await api('/jobs/'+j.job_id);if(r.status==='done'){await render();return;}
    if(r.status==='failed')throw Error('生成任务失败，请重试');
    if(target)target.textContent='正在生成 · '+r.status;
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  if(epoch===S.epoch&&target)target.textContent='任务仍在处理，可稍后刷新查看。';
}

/* ---------- 待办 ---------- */
async function todos(epoch){
  const ts=await api('/todos');if(epoch!==S.epoch)return;
  const open=ts.filter(t=>t.status!=='已完成').length;
  const statusPill=s=>s==='逾期'?pill(s,'p-red'):s==='已完成'?pill(s,'p-green'):s==='进行中'?pill(s,'p-blue'):pill(s,'p-gray');
  show('我的待办',`<div class="page"><div class="panel"><div class="phd"><div class="pt">待办</div><div class="pr">按到期时间排序 · 共 ${open} 条未完成</div></div>
    <table><tbody>${ts.map(t=>`<tr data-href="#/project/${t.project_id}">
      <td style="width:96px">${statusPill(t.display_status)}</td>
      <td>${esc(t.title)}</td><td style="width:110px;color:#8B93A7;white-space:nowrap">${day(t.due_date||t.due_at)}</td><td style="width:220px;color:#8B93A7">${esc(t.project_name||'')}</td>
      <td style="width:88px;text-align:right">${t.status!=='已完成'?actBtn('complete-task','完成',`data-id="${t.id}"`):'<span class="dact muted">已完成</span>'}</td></tr>`).join('')||'<tr><td colspan="5"><div class="empty">暂无待办</div></td></tr>'}</tbody></table></div></div>`,`共 ${ts.length} 条`);
}

/* ---------- 知识库 ---------- */
async function kb(kind,epoch){
  if(!['policy','carrier'].includes(kind)){
    let items=[],readError='';
    try{items=await api('/kb/items');}catch(e){readError=e.message||'读取平台知识库失败';}
    if(epoch!==S.epoch)return;
    show('知识库',`<div class="page">
      <div class="panel">
        <div class="phd"><div class="pt">平台知识库 · 招商知识库</div><div class="pr"><a class="btn" href="#/kb">刷新</a></div></div>
        <div class="doclist">${items.map(f=>`<div class="docrow2"><div class="dicon">${I.doc}</div><div><div class="fname">${esc(f.name)}</div><div class="fmeta">${esc(f.fileType||'文件')}${f.status?' · '+esc(f.status):''}${f.createdAt?' · '+esc(String(f.createdAt).slice(0,16).replace('T',' ')):''}</div></div></div>`).join('')||'<div class="empty">平台知识库暂无文件</div>'}</div>
        ${readError?`<p class="live-error" role="alert">${esc(readError)}</p>`:''}
      </div>
    </div>`,`${items.length} 份文件`);
    return;
  }
  const r=await api('/kb/files?lib='+kind);if(epoch!==S.epoch)return;
  const isPolicy=kind==='policy';
  show(isPolicy?'政策库':'载体库',`<div class="page">
    <div style="display:flex;gap:8px;align-items:center">${link('#/kb','← 返回知识库')}<div style="margin-left:auto;display:flex;gap:8px">${actBtn('upload-kb','＋ 上传文档',`data-code="${kind}"`,'dark')}</div></div>
    <div class="panel">
      <div class="upbar"><div class="pt" style="font-size:13.5px;font-weight:600">${isPolicy?'政策文件':'载体文件'}</div><div class="hint">${isPolicy?'按层级分类，支持 PDF / Word / Excel':'含台账、单体信息表、图纸与合同模板'}</div></div>
      <div class="doclist">${r.map(f=>`<div class="docrow2"><div class="dicon">${I.doc}</div><div><div class="fname">${esc(f.name)}</div><div class="fmeta">${esc(f.type)} · ${fileSize(f.size_bytes)} · ${esc(f.uploader)} · ${time(f.uploaded_at)}${f.note?' · '+esc(f.note):''}</div></div><div class="fact"><span data-action="kb-download" data-id="${f.id}">下载</span></div></div>`).join('')||'<div class="empty">暂无文件</div>'}</div>
    </div>
    <div class="drop" data-action="upload-kb" data-code="${kind}">把文件拖到这里，或点击上传（记录文件名、类型、上传人与时间）</div>
  </div>`,`${r.length} 份文件`);
}

/* ---------- 项目表单 ---------- */
function projectForm(p){
  const b=p||{};const groups=S.groups;const grp=b.group_id||S.user.group_id||groups[0]?.id;
  const hidden=S.user.role==='member'||S.user.role==='lead';
  form(p?'编辑项目':'新建项目',
    `${input('name','项目名称',b.name,'text','required maxlength="120"')}
    ${p?'':input('company_name','投资主体',b.company_name,'text','required maxlength="200"')}
    ${select('industry','产业',INDUSTRIES,b.industry)}
    ${input('origin_city','来源城市',b.origin_city,'text','required maxlength="32"')}
    ${select('source_type','来源',['主动挖掘','领导交办'],b.source_type)}
    ${select('recommend_by','推荐来源',[['','无'],...RECOMMEND],b.recommend_by)}
    ${input('invest_amount','投资额（亿元）',b.invest_amount,'number','required min="0.01" step="0.01"')}
    ${input('land_area','用地（亩）',b.land_area??0,'number','required min="0" step="0.01"')}
    ${select('fund_flag','是否涉基金',[['false','否'],['true','是']],String(b.fund_flag??false))}
    ${input('fund_amount','基金（亿元，涉基金必填）',b.fund_amount,'number','min="0.01" step="0.01"')}
    ${input('apply_entity','实施主体',b.apply_entity,'text','maxlength="200"')}
    ${select('category','分类',p?['一类','二类','三类']:[['','按金额规则自动判定'],'一类','二类','三类'],b.category)}
    ${p?textarea('reason','变更原因','required maxlength="200"'):`${hidden?'':select('group_id','产业组',groups.map(g=>[g.id,g.name]),grp)}${S.user.role==='member'?'':select('owner_id','负责人',(groups.find(x=>x.id===Number(grp))?.owners||[]).map(u=>[u.id,u.name]),S.user.id)}<label class="live-field checkbox"><span><input name="allow_duplicate" type="checkbox" value="1"> 核对同名提示后，仍确认新建</span></label>`}`,
    async f=>{
      const data=Object.fromEntries(f);data.fund_flag=data.fund_flag==='true';
      if(!data.category)delete data.category;
      if(data.allow_duplicate==='1')data.allow_duplicate=true;
      if(p)data.version=p.version;
      const out=await api(p?'/projects/'+p.id:'/projects',{method:p?'PATCH':'POST',body:data});
      if(!p)location.hash='#/project/'+out.id;
    });
  const groupSelect=$('[name="group_id"]');
  if(groupSelect)groupSelect.onchange=()=>{$('[name="owner_id"]').innerHTML=opt((groups.find(x=>x.id===Number(groupSelect.value))?.owners||[]).map(u=>[u.id,u.name]));};
}

/* ---------- 下载 ---------- */
async function download(path,filename){
  const r=await api(path,{download:true});const u=URL.createObjectURL(r.blob);const a=document.createElement('a');
  a.href=u;const utf=r.name?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  a.download=utf?decodeURIComponent(utf):r.name?.match(/filename="([^"]+)"/)?.[1]||filename;
  a.click();setTimeout(()=>URL.revokeObjectURL(u),10000);
}

/* ---------- 路由 ---------- */
async function render(){
  if(!S.user){showLogin();return;}
  const epoch=++S.epoch;side();
  const [path,qs]=location.hash.slice(1).split('?');const [,section,raw]=path.split('/');
  const params=new URLSearchParams(qs||'');const n=raw&&/^\d+$/.test(raw)?Number(raw):null;
  try{
    if(section==='projects')await projects(params,epoch);
    else if(section==='project'&&n)await detail(n,params,epoch);
    else if(section==='report'&&n)await reportView(n,epoch);
    else if(section==='global')await globalView(params,epoch);
    else if(section==='todos')await todos(epoch);
    else if(section==='kb')await kb(raw,epoch);
    else if(section==='chat')await chat(n,params,epoch);
    else home();
  }catch(e){
    if(epoch!==S.epoch||!S.user)return;
    if(e.code===40301||e.code===40401){
      toast(e.message);
      if(location.hash!=='#/home')location.hash='#/home';
      else home();
      return;
    }
    show('无法打开页面',`<div class="page"><p class="live-error" role="alert">${esc(e.message)}</p>${link('#/home','返回首页')}</div>`, '',{});
  }
}

/* ---------- 事件处理 ---------- */
const post=(url,body)=>api(url,{method:'POST',body});
async function handle(el){
  const action=el.dataset.action,code=el.dataset.code,n=el.dataset.id,p=S.detail,base=p?'/projects/'+p.id:'';
  switch(action){
    case 'close':closeModal();break;
    case 'toggle-hist':S.histExpanded=!S.histExpanded;void history();break;
    case 'fill':{const box=$('#ask');if(box){box.value=el.dataset.value;box.focus();}break;}
    case 'archive-file':{if(!canSendFile()&&!archiveEnabled()){toast('附件接入尚未启用');break;}const input=$('#archive-input');if(input)input.click();break;}
    case 'archive-text':if(!archiveEnabled()){toast('知识库归档尚未启用');break;}openArchiveText();break;
    case 'archive-clear':S.pendingFile=null;refreshArchiveSlot();break;
    case 'archive-submit-file':await submitArchiveFile();break;
    case 'new-project':S.groups=await api('/groups');projectForm();break;
    case 'edit-project':projectForm(p);break;
    case 'advance':case 'return':case 'revive':case 'terminate':
      form('变更项目状态',`${action==='terminate'?select('terminate_reason','终止原因',['企业放弃','条件不符','不可抗力','其他']):''}${textarea('reason','操作原因','required maxlength="200"')}`,f=>post(base+'/advance',{...Object.fromEntries(f),action:action==='advance'?'next':action}));
      break;
    case 'formalize':form('确认入库（初步联系 → 深入沟通）',textarea('reason','确认说明','required maxlength="200" placeholder="例如：已完成首次对接，企业诉求与落地方案确认，同意转入正式台账"'),f=>post(base+'/formalize',Object.fromEntries(f)));break;
    case 'override':form('覆盖决策（不得降低必经层级）',select('type','目标类型',LEVELS,p.decision.type)+select('three_major','是否三重一大 / 主任会议提请',[['false','否'],['true','是']],String(p.three_major))+textarea('reason','覆盖原因','required maxlength="200"'),f=>post(base+'/decision/override',{...Object.fromEntries(f),three_major:f.get('three_major')==='true'}));break;
    case 'meeting':form('登记 · '+p.decision.current,select('outcome','会议结论',['通过','不通过'])+textarea('minutes','会议纪要','required maxlength="10000"'),f=>post(base+'/meetings',{...Object.fromEntries(f),level:p.decision.current}));break;
    case 'contact':form('登记对接',textarea('note','对接记录','required maxlength="200"'),f=>post(base+'/contact',Object.fromEntries(f)));break;
    case 'new-task':form('派发待办给项目负责人',input('title','待办事项','','text','required maxlength="200"')+input('due_at','截止日期','','date','required'),f=>post(base+'/todos',Object.fromEntries(f)));break;
    case 'complete-task':await api('/todos/'+n,{method:'PATCH',body:{status:'已完成'}});await render();break;
    case 'pin-conv':{
      const conv=(S.convs||[]).find(x=>x.id===Number(n));
      await api('/conversations/'+n,{method:'PATCH',body:{pinned:!conv?.pinned}});
      await history();toast(conv?.pinned?'已取消置顶':'已置顶对话');break;
    }
    case 'generate':await runReport();break;
    case 'submit-report':case 'confirm-report':await post('/reports/'+n+'/review',{action:action==='submit-report'?'submit':'confirm'});await render();break;
    case 'report-download':await download('/reports/'+n+'/download','研判报告.docx');break;
    case 'event':{
      const e=await api(base+'/timeline/'+n);
      const dialog=Array.isArray(e.dialog)?e.dialog:[];
      const shownData=Object.fromEntries(Object.entries(e.data||{}).filter(([k])=>k!=='dialog'));
      $('#modal-title').textContent=e.kind;
      $('#modal-body').innerHTML=`<div class="tmeta">${esc(e.actor)} · ${time(e.created_at)} · 事件编号 #${e.id}</div>
        <div class="tgrid">
          <div><div class="tlabel">当时的对话</div>
            <div class="chat-mini">${dialog.map(d=>`<div class="tb ${d.role==='user'?'u':'a'}"><span class="who">${esc(d.role==='user'?e.actor:'招商 AI')}</span>${esc(d.text)}</div>`).join('')||'<div class="trow">该节点未保存对话记录</div>'}</div></div>
          <div><div class="tlabel">落库结果</div>
            <div class="trow"><span>类型</span><b>${esc(e.kind)}</b></div>
            <div class="trow"><span>操作人</span><b>${esc(e.actor)}</b></div>
            <div class="trow"><span>时间</span><b>${time(e.created_at)}</b></div>
            <div class="trow"><span>说明</span><b>${esc(e.reason)}</b></div>
            <pre class="json">${esc(JSON.stringify(shownData,null,2))}</pre></div>
        </div>
        <div class="live-line" style="justify-content:flex-end">${actBtn('close','关闭')}</div>`;
      $('#modal').classList.add('on');break;
    }
    case 'material-upload':form('上传上会材料',`<div class="frow"><label for="f-file">选择文件</label><input id="f-file" class="live-input" type="file" name="file" required accept=".pdf,.docx,.xlsx,.txt,.csv"></div>`,f=>post(base+'/materials/'+encodeURIComponent(code),f));break;
    case 'material-download':await download(base+'/materials/'+encodeURIComponent(code),'上会材料');break;
    case 'upload-kb':form('上传知识库文件',input('type','分类','','text','required maxlength="60"')+input('note','备注','','text','maxlength="500"')+`<div class="frow"><label for="f-file">文件</label><input id="f-file" class="live-input" type="file" name="file" required accept=".pdf,.docx,.xlsx,.txt,.csv"></div>`,f=>{f.append('lib',code);return post('/kb/files',f);});break;
    case 'kb-download':await download('/kb/files/'+n+'/download','知识库文件');break;
    case 'config':{
      const ls=await api('/material-items');const needed=[...ls];while(needed.length<6)needed.push({code:'',label:''});
      form('配置上会材料',needed.map((x,i)=>`<div class="live-grid">${input('c'+i,'材料编码 '+(i+1),x.code,'text','required maxlength="32"')}${input('l'+i,'材料名称 '+(i+1),x.label,'text','required maxlength="120"')}</div>`).join(''),f=>api('/material-items',{method:'PUT',body:{items:needed.map((_,i)=>({code:f.get('c'+i),label:f.get('l'+i)}))}}));
      break;
    }
  }
}
document.addEventListener('submit',e=>{
  if(e.target.id==='filters'){e.preventDefault();const pairs=[...new FormData(e.target)].filter(([,v])=>String(v).trim()!=='');location.hash=listUrl(new URLSearchParams(pairs));}
  if(e.target.id==='chat-form'){e.preventDefault();sendChat(e.target);}
});
document.addEventListener('change',e=>{
  if(e.target.id==='archive-input'){
    const file=e.target.files&&e.target.files[0];e.target.value='';
    if(!file)return;
    if(!/\.(md|txt|docx|pdf)$/i.test(file.name)){toast('仅支持 md / txt / docx / pdf 文件');return;}
    if(!canSendFile()&&!/\.(md|docx|pdf)$/i.test(file.name)){toast('无公网附件直传时，知识库归档仅支持 md / docx / pdf');return;}
    if(file.size>5*1024*1024){toast('文件不能超过 5 MB');return;}
    S.pendingFile=file;refreshArchiveSlot();
    if(!canSendFile())toast('附件直传未启用：发送时会先存入知识库，再请助手读取分析');
    return;
  }
  if(e.target.dataset.year){
    const key=e.target.dataset.year==='stage'?'cy':'ty';
    const params=new URLSearchParams(location.hash.split('?')[1]||'');
    params.set(key,e.target.value);
    location.hash='#/global?'+params.toString();
    return;
  }
  if(e.target.closest('#filters')){const f=$('#filters');const pairs=[...new FormData(f)].filter(([,v])=>String(v).trim()!=='');location.hash=listUrl(new URLSearchParams(pairs));return;}
  if(e.target.dataset.action==='size'){const params=new URLSearchParams(location.hash.split('?')[1]||'');location.hash=listUrl(params,{size:e.target.value,page:1});}
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape')closeModal();
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.target.id==='ask'){e.preventDefault();e.target.form.requestSubmit();}
});
document.addEventListener('click',async e=>{
  if(e.target.closest('[data-act="newchat"]')||e.target.closest('[data-action="newchat"]')){S.conv=null;S.project=null;location.hash='#/home';return;}
  if(e.target.closest('#userbar')&&S.user){try{await post('/logout');}catch(err){toast(err.message);}finally{signOut();}return;}
  const a=e.target.closest('[data-action]');
  if(a&&!a.disabled&&!['SELECT','INPUT','TEXTAREA','LABEL','OPTION'].includes(a.tagName)){
    a.disabled=true;
    try{await handle(a);}catch(err){toast(err.message);}finally{a.disabled=false;}
    return;
  }
  const hrefEl=e.target.closest('[data-href]');
  if(hrefEl&&hrefEl.dataset.href)location.hash=hrefEl.dataset.href;
});
window.addEventListener('hashchange',()=>{S.pendingFile=null;void render();});

async function boot(){
  if(!S.token){showLogin();return;}
  try{
    S.user=await api('/me');S.chatMode='rules';S.agentAttachments=false;S.kbArchive=false;
    if(!location.hash||location.hash==='#')window.history.replaceState(null,'','#/home');
    if(S.user.role!=='admin'){const settings=await api('/agent/settings');S.chatMode=settings.mode;S.agentAttachments=settings.attachments===true;}
    if(S.user.role!=='admin'){try{S.kbArchive=Boolean((await api('/kb/archive/settings')).enabled);}catch{S.kbArchive=false;}}
    side();
    await Promise.all([render(),history()]);
    if(S.user.role!=='admin')api('/todos').then(ts=>{S.badges.todos=ts.filter(t=>t.status!=='已完成').length;side();}).catch(()=>{});
  }catch(e){if(!S.user)showLogin();else toast(e.message);}
}
boot();
})();
