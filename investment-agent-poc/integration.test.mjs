import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {PGlite} from '@electric-sql/pglite';
import {migrate,hashPassword} from './db.mjs';
import {decision} from './rules.mjs';
import {loadKbArchive,processKbArchive} from './kb-archive.mjs';
import {createApp,processReport} from './server.mjs';

let engine, db, server, url, users={}, kbServer, kbAdapter;
const kbState={names:[],uploads:0,fail:false};
const password='poc-isolated-testing-password';
before(async()=>{
  engine=new PGlite();await engine.waitReady;
  const query=(sql,args)=>!args&&sql.startsWith('CREATE TABLE user_group')?engine.exec(sql):engine.query(sql,args);
  db={query,connect:async()=>({query,release(){}})};
  await migrate(db);await migrate(db);
  await db.query("INSERT INTO user_group(name) VALUES('A组'),('B组')");
  const hash=hashPassword(password);
  for(const [login,role,g] of [['lead','lead',1],['member','member',1],['outsider','member',2],['ops','ops',null],['minister','minister',null],['viewer','executive',null],['admin','admin',null]]){
    await db.query('INSERT INTO app_user(login,name,role,group_id,password_hash) VALUES($1,$1,$2,$3,$4)',[login,role,g,hash]);
  }
  kbServer=createServer(async(req,res)=>{
    if((req.headers.authorization||'')!=='Bearer test-kb-token'){res.writeHead(401,{'content-type':'application/json'});res.end(JSON.stringify({code:401,message:'unauthorized'}));return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);const raw=Buffer.concat(chunks);
    const path=new URL(req.url,'http://local').pathname;
    if(req.method==='GET'&&path.endsWith('/items')){
      res.writeHead(200,{'content-type':'application/json'});
      res.end(JSON.stringify({code:200,data:{items:kbState.names.map((name,index)=>({id:'doc-'+(index+1),name})),total:kbState.names.length,total_pages:1}}));return;
    }
    if(req.method==='POST'&&path.endsWith('/upload')){
      if(kbState.fail){res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({code:500,message:'boom'}));return;}
      const match=/filename="([^"]+)"/.exec(raw.toString('utf8'));
      kbState.names.push(match?match[1]:'upload.bin');kbState.uploads++;
      res.writeHead(200,{'content-type':'application/json'});
      res.end(JSON.stringify({code:200,data:{succeeded_count:1,item_id:'item-'+kbState.uploads}}));return;
    }
    res.writeHead(404,{'content-type':'application/json'});res.end(JSON.stringify({code:404,message:'not found'}));
  });
  kbServer.listen(0,'127.0.0.1');await once(kbServer,'listening');
  kbAdapter=loadKbArchive({MAI_KB_BASE_URL:'http://127.0.0.1:'+kbServer.address().port,MAI_KB_ID:'kb-test',MAI_KB_TOKEN:'test-kb-token',MAI_KB_ALLOW_HTTP:'1'});
  server=createApp(db,{kbArchive:kbAdapter}).listen(0,'127.0.0.1');await once(server,'listening');url='http://127.0.0.1:'+server.address().port;
  for(const who of ['lead','member','outsider','ops','minister','viewer','admin']){const r=await request('/login',{method:'POST',body:{login:who,password},status:200});users[who]=r.token;}
});
after(async()=>{if(server)await new Promise(r=>server.close(r));if(kbServer)await new Promise(r=>kbServer.close(r));if(engine)await engine.close();});
async function request(path,{who,method='GET',body,status=200,binary=false}={}){
  const headers=who?{authorization:'Bearer '+users[who]}:{};
  if(body&&!(body instanceof FormData)){headers['content-type']='application/json';body=JSON.stringify(body);}
  const res=await fetch(url+'/api'+path,{method,headers,body});const out=binary?Buffer.from(await res.arrayBuffer()):await res.json();
  assert.equal(res.status,status,`${method} ${path}: ${binary?out.length:JSON.stringify(out)}`);return out;
}
const write=(path,who,body,status=200,method='POST')=>request(path,{who,method,body,status});
const read=(path,who,status)=>request(path,{who,status});
const sample=(title='设备项目')=>({name:title,company_name:'测试投资主体',industry:'装备制造',origin_city:'株洲',source_type:'领导交办',recommend_by:'部门推荐',invest_amount:2,land_area:20,fund_flag:false});
const file=(name='文件.txt',data='验收附件')=>{const f=new FormData();f.set('file',new Blob([data],{type:'text/plain'}),name);return f;};

test('决策数值边界与三重一大会议链',()=>{
  const d=(a,l,f=false,m=null,t=false)=>decision({invest_amount:a,land_area:l,fund_flag:f,fund_amount:m,three_major:t});
  assert.deepEqual(d(2,20).path,['内部决策','项目签约']);
  assert.equal(d(2.01,20).type,'重点项目');assert.equal(d(2,20.01).type,'重点项目');
  assert.deepEqual(d(1,0,true,.49,true).path,['联席会','主任会','党工委','项目签约']);
  for(const x of [d(5,0),d(1,50),d(1,0,true,.5)])assert.deepEqual([x.type,...x.path],['重大项目','联席会','主任会','党工委','项目签约']);
});
test('原型前端资源及鉴权',async()=>{
  const r=await fetch(url);assert.equal(r.status,200);assert.match(await r.text(),/招商 AI · 工作台/);assert.match(r.headers.get('content-security-policy'),/script-src 'self'/);
  for(const asset of ['/app.js','/app.css','/hunan.jpg'])assert.equal((await fetch(url+asset)).status,200);
  await read('/projects',undefined,401);assert.ok(Array.isArray(await read('/kb/files?lib=policy','lead',200)));await read('/kb/files?lib=policy','viewer',403);
});
test('建档、查重、组间隔离、字段审计与并发版本',async()=>{
  const p=await write('/projects','lead',sample(),201);assert.equal(p.decision.type,'一般项目');
  assert.equal((await write('/projects','lead',sample(),409)).code,40903);
  const duplicate=await write('/projects','lead',{...sample(),allow_duplicate:true},201);assert.notEqual(duplicate.id,p.id);
  assert.equal((await read('/projects/'+p.id,'outsider',403)).code,40301);assert.equal((await read('/projects?origin=株洲','outsider')).total,0);
  await read('/projects/'+p.id,'admin',403);await write('/projects/'+p.id,'viewer',{reason:'不允许',version:p.version},403,'PATCH');
  await write('/projects/'+p.id,'member',{reason:'不允许',version:p.version},403,'PATCH');
  assert.equal((await write('/projects/'+p.id,'lead',{version:p.version,invest_amount:2.5},400,'PATCH')).code,40001);
  const u=await write('/projects/'+p.id,'lead',{version:p.version,invest_amount:2.5,reason:'企业更新投资额'},200,'PATCH');assert.equal(u.decision.type,'重点项目');
  await write('/projects/'+p.id,'lead',{version:p.version,invest_amount:3,reason:'旧版本'},409,'PATCH');
  const log=await read('/projects/'+p.id+'/timeline','lead');assert.equal(log.filter(x=>x.kind==='字段变更').length,1);
  const node=await read('/projects/'+p.id+'/timeline/'+log[0].id,'lead');assert.equal(node.reason,'企业更新投资额');
  assert.ok((await read('/dashboard/origins','viewer')).some(x=>x.city==='株洲'));assert.equal((await read('/projects?origin=株洲','viewer')).total,2);
  await write('/projects/'+p.id+'/decision/override','ops',{type:'重大项目',reason:'范围外'},403);
  await write('/projects/'+p.id+'/decision/override','minister',{type:'重大项目'},422);
  await write('/projects/'+p.id+'/decision/override','minister',{type:'一般项目',reason:'不允许绕过联席会'},409);
  const d=await write('/projects/'+p.id+'/decision/override','minister',{type:'重点项目',reason:'主任会议提请',three_major:true});assert.ok(d.path.includes('党工委'));
});
test('报告审核、材料配置拦截、逐会审批、待办及终止复活',async()=>{
  const p=await write('/projects','lead',{...sample('主流程项目'),invest_amount:5},201);const b='/projects/'+p.id;
  assert.equal(p.stage,'项目录入');assert.equal(p.draft,true);
  const adv=(who,extra={},status=200)=>write(b+'/advance',who,{reason:'验收阶段',...extra},status);
  assert.equal((await adv('lead')).stage,'项目研判');
  assert.equal((await adv('lead',{},409)).code,40901);
  const j=await write('/reports','lead',{project_id:p.id},202);
  assert.equal(await processReport(db),true);const job=await read('/jobs/'+j.job_id,'lead');assert.equal(job.status,'done');
  const report='/reports/'+job.report_id;const snapshot=await read(report,'lead');assert.equal(snapshot.content.sections.length,10);assert.ok(snapshot.content.sections.some(s=>s.body==='不适用'));
  await read(report,'outsider',403);await read(report+'/download','lead',409);
  await write(report+'/review','lead',{action:'submit'});await write(report+'/review','ops',{action:'confirm'},403);await write(report+'/review','minister',{action:'confirm'});
  const doc=await request(report+'/download',{who:'lead',binary:true});assert.equal(doc.subarray(0,2).toString(),'PK');await read(report+'/download','viewer',403);
  assert.equal((await adv('lead')).stage,'初步联系');
  const blocked=await adv('lead',{},409);assert.match(blocked.message,/确认入库/);
  await write(b+'/contact','lead',{note:'完成首次联系'});
  await write(b+'/formalize','ops',{},403);
  const formal=await write(b+'/formalize','lead',{reason:'初步联系完成，确认入库'});
  assert.equal(formal.stage,'深入沟通');assert.equal(formal.draft,false);
  const tl=await read(b+'/timeline','lead');
  const nodeDetail=await read(b+'/timeline/'+tl[0].id,'lead');
  assert.ok(Array.isArray(nodeDetail.dialog)&&nodeDetail.dialog.length>=2);
  assert.equal(nodeDetail.dialog[0].role,'user');
  const unset=await adv('lead',{},409);assert.equal(unset.code,40902);assert.equal(unset.details.configured,false);
  const items=[{code:'CONTRACT_APPROVAL',label:'合同审批表'},{code:'MEETING_ACCESS',label:'过会接入表'},...[1,2,3,4].map(i=>({code:'TEST_'+i,label:'测试材料 '+i}))];
  assert.equal((await read('/material-items','ops')).length,2);
  await write('/material-items','ops',{items},200,'PUT');
  for(const x of items.slice(0,4))await write(b+'/materials/'+x.code,'ops',file());
  const four=await adv('lead',{},409);assert.equal(four.code,40902);assert.equal(four.details.missing.length,2);
  for(const x of items.slice(4))await write(b+'/materials/'+x.code,'ops',file());
  assert.equal((await adv('lead')).stage,'上会');await adv('lead',{},409);
  assert.equal((await read(b,'lead')).stage_label,'招商引资联席会');
  await write(b+'/meetings','lead',{level:'联席会',outcome:'通过',minutes:'已审阅'},403);
  await write(b+'/meetings','minister',{level:'党工委',outcome:'通过',minutes:'已审阅'},409);
  for(const level of ['联席会','主任会','党工委'])await write(b+'/meetings','minister',{level,outcome:'通过',minutes:'已审阅'});
  assert.equal((await read(b+'/decision','lead')).signable,true);assert.equal((await adv('lead')).stage,'签约投产');
  const task=await write(b+'/todos','lead',{title:'测试待办',due_at:'2030-01-01'},201);assert.ok((await read('/todos','lead')).some(t=>t.id===task.id));
  await write('/todos/'+task.id,'minister',{status:'已完成'},403,'PATCH');await write('/todos/'+task.id,'lead',{status:'已完成'},200,'PATCH');
  const p2=await write('/projects','lead',sample('储备项目'),201);const base='/projects/'+p2.id;
  assert.ok((await read('/projects?state=draft&size=100','lead')).items.some(x=>x.id===p2.id));
  assert.ok(!(await read('/projects?state=formal&size=100','lead')).items.some(x=>x.id===p2.id));
  assert.ok((await read('/projects?state=formal&size=100','lead')).items.some(x=>x.id===p.id));
  await write(base+'/advance','lead',{action:'terminate',terminate_reason:'企业放弃',reason:'申请人撤回'});
  assert.ok((await read('/projects?reserve=1','lead')).items.some(p=>p.id===p2.id));
  await write(base+'/advance','lead',{action:'revive',reason:'重新评估'},403);
  assert.equal((await write(base+'/advance','minister',{action:'revive',reason:'重新评估'})).stage,'项目录入');
});
test('知识文件与规则问答真实持久化',async()=>{
  const data=file('产业说明.txt','政策验收数据');data.set('lib','policy');data.set('type','示例政策');
  const r=await write('/kb/files','ops',data,201);const list=await read('/kb/files?lib=policy','ops');assert.equal(list[0].name,'产业说明.txt');
  const raw=await request('/kb/files/'+r.id+'/download',{who:'ops',binary:true});assert.equal(raw.toString(),'政策验收数据');
  const answer=await write('/agent/chat','lead',{text:'哪些项目卡在上会？'});assert.equal(answer.mode,'rules');assert.equal((await read('/conversations/'+answer.conversation_id,'lead')).length,2);await read('/conversations/'+answer.conversation_id,'outsider',404);
  const persisted=(await db.query('SELECT count(*)::int AS n FROM audit_log')).rows[0];assert.ok(persisted.n>0);
  await write('/logout','outsider',undefined);await read('/me','outsider',401);
});
test('对话录入自动建档并回填决策字段',async()=>{
  const text='录入项目：项目名称：对话录入口径测试项目 负责人：xx 项目内容：计划在长沙购置约30亩工业用地，请求给予约4000万的股权投资。企业简介：对话录入口径测试有限公司，注册资本3906.36万元。';
  const before=await read('/projects?size=100','lead');
  const answer=await write('/agent/chat','lead',{text});
  assert.match(answer.reply,/已按对话创建项目/);
  assert.equal(answer.cards.length,1);
  const after=await read('/projects?size=100','lead');
  assert.equal(after.total,before.total+1);
  const p=after.items.find(x=>x.id===answer.cards[0].project_id);
  assert.equal(p.name,'对话录入口径测试项目');
  assert.equal(p.land_area,30);assert.equal(p.fund_flag,true);
  assert.equal(p.company_name,'对话录入口径测试有限公司');
  assert.equal(p.invest_amount,null);
  assert.ok(['重点项目','重大项目'].includes(p.decision.type));
  const again=await write('/agent/chat','lead',{text});
  assert.match(again.reply,/已存在同名项目/);
  assert.equal((await read('/projects?size=100','lead')).total,after.total);
});
test('空白建档不推测项目信息',async()=>{
  const template='帮我录入一个项目：项目名称、投资方、投资额、用地需求、核心诉求，并自动分类';
  const before=await read('/projects?size=100','lead');
  const answer=await write('/agent/chat','lead',{text:template});
  assert.match(answer.reply,/已创建空白项目/);
  const list=await read('/projects?size=100','lead');
  assert.equal(list.total,before.total+1);
  const p=list.items.find(x=>x.id===answer.cards[0].project_id);
  assert.equal(p.name,'');assert.equal(p.invest_amount,null);assert.equal(p.company_name,null);
  assert.equal(p.industry,null);assert.equal(p.origin_city,null);
  const n=list.total;
  const guide=await write('/agent/chat','lead',{text:'如何录入项目？'});
  assert.equal(guide.cards.length,0);
  assert.equal((await read('/projects?size=100','lead')).total,n);
  const mBefore=await read('/projects?size=100','minister');
  const mAnswer=await write('/agent/chat','minister',{text:template});
  assert.match(mAnswer.reply,/系统默认/);assert.match(mAnswer.reply,/默认承接/);
  assert.equal((await read('/projects?size=100','minister')).total,mBefore.total+1);
});
test('对话录入识别合同投资额、指定分类与场地诉求',async()=>{
  const text=['帮我录入一个项目：项目名称、投资方、投资额、用地需求、核心诉求，并自动分类',
    '项目分类：二类',
    '项目名称：精准医疗体外诊断试剂研发生产基地项目',
    '合同投资额（亿元）：2.8',
    '投资方名称：广州瑞康生物技术有限公司',
    '投资方简介：成立于2015年8月，注册资本8000万元。',
    '基本情况：企业拟在麓谷租赁约3000平方米标准厂房，建设GMP洁净车间。诉求：希望园区协助对接本地三甲医院开展临床合作，并提供高层次人才落户补贴。'].join('\n');
  const answer=await write('/agent/chat','lead',{text});
  assert.match(answer.reply,/已按对话创建项目/);
  const list=await read('/projects?size=100','lead');
  const p=list.items.find(x=>x.id===answer.cards[0].project_id);
  assert.equal(p.invest_amount,2.8);
  assert.equal(p.category,'二类');
  assert.equal(p.land_area,0);
  assert.match(p.site_need||'',/3000/);
  assert.match(p.policy_need||'',/人才|补贴/);
  assert.match(p.scene_need||'',/医院|临床/);
  assert.equal(p.stage,'项目录入');assert.equal(p.draft,true);
  assert.match(answer.reply,/草稿（项目录入）/);
});
test('组长组员可看全局态势与知识库但不可越权',async()=>{
  users.outsider=(await request('/login',{method:'POST',body:{login:'outsider',password},status:200})).token;
  const bp=await write('/projects','outsider',{...sample('B组大额项目'),invest_amount:9},201);
  const leadOv=await read('/dashboard/overview','lead');
  assert.ok(leadOv.top.some(x=>x.clickable===true));
  assert.equal(leadOv.top.find(x=>x.id===bp.id).clickable,false);
  const memberOv=await read('/dashboard/overview','member');
  assert.equal(memberOv.top.find(x=>x.id===bp.id).clickable,false);
  assert.ok(memberOv.top.every(x=>x.clickable===false));
  const summary=await read('/kb/summary','member');assert.ok(Array.isArray(summary));
  const files=await read('/kb/files?lib=policy','lead');assert.ok(Array.isArray(files));
  const data=file('组员上传.txt','组员上传内容');data.set('lib','policy');data.set('type','组员政策');
  const up=await write('/kb/files','member',data,201);assert.ok(up.id>0);
  const raw=await request('/kb/files/'+up.id+'/download',{who:'member',binary:true});assert.equal(raw.toString(),'组员上传内容');
  await request('/kb/files/'+up.id,{who:'member',method:'DELETE',status:404});
});
test('全局态势按年份统计项目进度与产业分布',async()=>{
  const year=new Date().getFullYear();
  const chart=await read('/dashboard/distribution?year='+year,'lead');
  assert.equal(chart.year,year);assert.ok(chart.years.includes(year));
  assert.ok(chart.total>0);
  assert.equal(Object.values(chart.stages).reduce((a,b)=>a+b,0),chart.total);
  assert.equal(Object.values(chart.industries).reduce((a,b)=>a+b,0),chart.industryTotal);
  assert.ok(chart.industryTotal>0);
  assert.ok(chart.industries['装备制造']>=1);
  const empty=await read('/dashboard/distribution?year=2001','lead');
  assert.equal(empty.total,0);
  await read('/dashboard/distribution?year='+year,'admin',403);
});
test('历史对话置顶排序与归属校验',async()=>{
  const a=await write('/agent/chat','lead',{text:'哪些项目卡在上会？'});
  const cid=a.conversation_id;
  await write('/conversations/'+cid,'lead',{pinned:true},200,'PATCH');
  let list=await read('/conversations','lead');
  assert.equal(list[0].id,cid);assert.equal(list[0].pinned,true);
  await write('/conversations/'+cid,'member',{pinned:true},404,'PATCH');
  await write('/conversations/'+cid,'lead',{pinned:false},200,'PATCH');
  list=await read('/conversations','lead');
  assert.equal(list.find(x=>x.id===cid).pinned,false);
});
test('知识库归档：文字/文件上传、查重、回执与幂等',async()=>{
  kbState.names.length=0;kbState.uploads=0;kbState.fail=false;
  const textArchive=(key,title,text)=>{const f=new FormData();f.set('requestKey',key);f.set('title',title);f.set('text',text);return f;};
  const conv=await write('/agent/chat','lead',{text:'哪些项目卡在上会？'});
  const cid=conv.conversation_id;
  const first=await write('/conversations/'+cid+'/archive-jobs','lead',textArchive('req-text-0001','Archive Note 01','纪要正文 ABC-123'),202);
  assert.equal(first.status,'queued');
  assert.equal(await processKbArchive(db,kbAdapter),true);
  assert.equal((await read('/conversations/'+cid+'/archive-jobs/'+first.jobRef,'lead')).status,'stored');
  const messages=await read('/conversations/'+cid,'lead');
  assert.ok(messages.some(m=>m.data&&m.data.system==='kb_archive'&&m.data.status==='stored'));
  const repeat=await write('/conversations/'+cid+'/archive-jobs','lead',textArchive('req-text-0001','Archive Note 01','纪要正文 ABC-123'),200);
  assert.equal(repeat.jobRef,first.jobRef);
  const duplicate=await write('/conversations/'+cid+'/archive-jobs','lead',textArchive('req-text-0002','Archive Note 01','另一份正文'),202);
  assert.equal(await processKbArchive(db,kbAdapter),true);
  assert.equal((await read('/conversations/'+cid+'/archive-jobs/'+duplicate.jobRef,'lead')).status,'duplicate');
  const fileForm=new FormData();fileForm.set('requestKey','req-file-0001');fileForm.set('file',new Blob(['验收附件内容'],{type:'text/markdown'}),'acceptance.md');
  const fileJob=await write('/conversations/'+cid+'/archive-jobs','lead',fileForm,202);
  assert.equal(await processKbArchive(db,kbAdapter),true);
  assert.equal((await read('/conversations/'+cid+'/archive-jobs/'+fileJob.jobRef,'lead')).status,'stored');
  assert.equal(kbState.uploads,2);
  assert.ok(kbState.names.includes('acceptance.md'));
  kbState.fail=true;
  const failed=await write('/conversations/'+cid+'/archive-jobs','lead',textArchive('req-text-0003','Archive Note 02','失败正文'),202);
  assert.equal(await processKbArchive(db,kbAdapter),true);
  assert.equal((await read('/conversations/'+cid+'/archive-jobs/'+failed.jobRef,'lead')).status,'reconcile_pending');
  kbState.fail=false;
  await write('/conversations/'+cid+'/archive-jobs','outsider',textArchive('req-text-0004','Other','x'),404);
});
test('对话 Markdown 渲染：表格/加粗/列表且不执行 HTML',async()=>{
  await import('./public/markdown.js');
  const source='已检索到 **3 份**：\n\n| # | 文档 | 主要内容 |\n|---|---|---|\n| 1 | a.docx | **项目录入**与研判 |\n| 2 | b.docx | 政策匹配 |\n\n- 第一条\n- 第二条\n\n<script>alert(1)</script>';
  const html=globalThis.MD.render(source);
  assert.match(html,/已检索到 <strong>3 份<\/strong>/);
  assert.match(html,/<div class="md-table"><table>/);
  assert.match(html,/<th>文档<\/th>/);
  assert.match(html,/<td>1<\/td>/);
  assert.match(html,/<td>a\.docx<\/td>/);
  assert.match(html,/<strong>项目录入<\/strong>/);
  assert.match(html,/<li>第一条<\/li>/);
  assert.ok(!html.includes('|---|'));
  assert.ok(!html.includes('**'));
  assert.ok(!html.includes('<script>'));
  assert.match(html,/&lt;script&gt;/);
});
test('智能体模式对话也写入项目面板并留本地回执',async()=>{
  const openAgent={binding:'intake-test',start:async()=>({session:'intake-session',demand:1}),query:async()=>({status:'completed',reply:'智能体答复'})};
  const app2=createApp(db,{openAgent});
  const srv=app2.listen(0,'127.0.0.1');await once(srv,'listening');
  try{
    const base2='http://127.0.0.1:'+srv.address().port;
    const token=(await (await fetch(base2+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'lead',password})})).json()).token;
    const headers={authorization:'Bearer '+token,'content-type':'application/json'};
    const before=await (await fetch(base2+'/api/projects?size=100',{headers:{authorization:'Bearer '+token}})).json();
    const text='录入项目：项目名称：智能体模式建档测试项目。企业简介：智能体模式建档测试有限公司。投资额：2.5亿元，用地：30亩。';
    const res=await fetch(base2+'/api/agent/chat',{method:'POST',headers,body:JSON.stringify({text})});
    assert.equal(res.status,200);
    const body=await res.json();
    assert.equal(body.mode,'local');assert.equal(body.status,'completed');
    assert.ok(body.intake,'智能体模式应返回本地建档回执');
    assert.match(body.intake.reply,/已按对话创建项目/);
    const after=await (await fetch(base2+'/api/projects?size=100',{headers:{authorization:'Bearer '+token}})).json();
    assert.equal(after.total,before.total+1);
    const created=after.items.find(p=>p.name==='智能体模式建档测试项目');
    assert.ok(created);assert.equal(created.invest_amount,2.5);assert.equal(created.land_area,30);
    const conv=await (await fetch(base2+'/api/conversations/'+body.conversation_id,{headers:{authorization:'Bearer '+token}})).json();
    assert.ok(conv.some(m=>m.data&&m.data.system==='project_intake'));
  }finally{await new Promise(r=>srv.close(r));}
});
