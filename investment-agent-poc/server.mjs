import express from 'express';
import multer from 'multer';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
import {Document, Packer, Paragraph, HeadingLevel} from 'docx';
import {pool,tx,digest,verifyPassword} from './db.mjs';
import {loadOpenAgent} from './agent-open.mjs';
import {MAX_AGENT_FILE,validateAgentFile,createAgentAttachmentStore,attachmentPrompt} from './agent-attachments.mjs';
import {loadKbArchive,processKbArchive,sanitizeFileName,fileExtension,KB_EXTENSIONS,KB_MIME,MAX_KB_BYTES} from './kb-archive.mjs';
import {extractProject} from './intake.mjs';
import {STAGES,LEVELS,DRAFT_STAGES,groupRole,canView,canEdit,canAdvance,decision,category} from './rules.mjs';
const err=(status,code,msg,details)=>Object.assign(Error(msg),{status,code,details});
const requireThat=(condition,error)=>{if(!condition) throw error;};
const bad=msg=>err(400,40001,msg), denied=()=>err(403,40301,'没有权限执行此操作'), missing=()=>err(404,40401,'记录不存在'), conflict=msg=>err(409,40901,msg);
const first=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const all=async(db,sql,args=[]) => (await db.query(sql,args)).rows;
const audit=(db,u,action,type,id,detail={})=>db.query('INSERT INTO audit_log(actor_id,action,object_type,object_id,detail) VALUES($1,$2,$3,$4,$5)',[u?.id??null,action,type,id,detail]);
const event=(db,p,u,kind,reason,data={})=>db.query('INSERT INTO project_event(project_id,kind,actor_id,reason,data) VALUES($1,$2,$3,$4,$5)',[p.id,kind,u.id,reason,data]);
const id=x=>{const n=Number(x);requireThat(Number.isSafeInteger(n)&&n>0&&n<=2147483647,bad('无效编号')); return n;};
const text=(s,max=200)=>{requireThat(typeof s==='string'&&s.trim().length>0&&s.trim().length<=max,bad('必填内容缺失或超长')); return s.trim();};
const opt=(s,max)=>s==null||s===''?null:text(s,max);
const decimal=(x,min)=>{requireThat((typeof x==='string'||typeof x==='number')&&/^\d{1,8}(\.\d{1,2})?$/.test(String(x))&&Number(x)>=min,bad('金额/面积无效，最多两位小数'));return Number(x);};
const roles=(u,...list)=> requireThat(list.includes(u.role),denied());
const ownScope=u=> groupRole(u)?{sql:'p.group_id=$1',args:[u.group_id]}: {sql:['ops','minister','executive'].includes(u.role)?'true':'false',args:[]};
const projectSql=`SELECT p.*,c.name AS company_name,g.name AS group_name,u.name AS owner_name,
 greatest(0, floor(extract(epoch FROM now()-p.stage_at)/86400))::integer AS days FROM project p LEFT JOIN company c ON c.id=p.company_id JOIN user_group g ON g.id=p.group_id JOIN app_user u ON u.id=p.owner_id`;
async function project(db,u,pid,lock=false) {
  const p=await first(db,projectSql+' WHERE p.id=$1'+(lock?' FOR UPDATE OF p':''),[id(pid)]);
  requireThat(p,missing()); requireThat(canView(u,p),denied()); return p;
}
const meetings=(db,p)=>all(db,'SELECT level,outcome,held_at FROM meeting WHERE project_id=$1 AND cycle=$2 ORDER BY id',[p.id,p.cycle]);
async function materialState(db,p) {
  const items=await all(db,`SELECT m.code,m.label,pm.file_name FROM material_item m LEFT JOIN project_material pm ON m.code=pm.code AND pm.project_id=$1 WHERE m.enabled ORDER BY m.code`,[p.id]);
  return {configured:items.length===6,items,missing:items.filter(x=>!x.file_name).map(x=>x.label)};
}
const MEETING_LABEL={'内部决策':'内部决策','联席会':'招商引资联席会','主任会':'主任会议','党工委':'党工委会议','项目签约':'待签约'};
const stageLabel=(p,d)=>p.stage!=='上会'?p.stage:d.current==='项目签约'?'待签约':d.current==='会议未通过'?'会议未通过':MEETING_LABEL[d.current]||d.current;
function present(p,u,meet=[]) {
  const {id,name,industry,group_name,owner_name,owner_id,group_id,company_name,source_type,recommend_by,origin_city,apply_entity,category,stage,terminate_reason,days,version}=p;
  const d=decision(p,meet);
  return {id,code:'PRJ-'+new Date(p.created_at).getUTCFullYear()+'-'+String(id).padStart(3,'0'),name,industry,group_name,owner_name,owner_id,group_id,company_name,source_type,recommend_by,origin_city,apply_entity,category,stage,stage_label:stageLabel(p,d),draft:DRAFT_STAGES.includes(stage),formal_at:p.formal_at??null,terminate_reason,days,version,three_major:p.three_major,cycle:p.cycle,created_at:p.created_at,updated_at:p.updated_at,stage_at:p.stage_at,policy_need:p.policy_need,site_need:p.site_need,scene_need:p.scene_need,invest_amount:p.invest_amount===null?null:Number(p.invest_amount),land_area:Number(p.land_area),fund_flag:p.fund_flag,fund_amount:p.fund_amount===null?null:Number(p.fund_amount),meetings:meet.length,decision_ready:!(p.invest_amount===null&&Number(p.land_area)===0&&!p.fund_flag),decision:d,permissions:{edit:canEdit(u,p),advance:canAdvance(u,p),meeting:u.role==='minister',override:u.role==='minister'}};
}
function values(b,p={},allowBlank=false) {
  const g=k=>Object.hasOwn(b,k)?b[k]:p[k];
  const given=k=>{const v=g(k);return v===undefined||v===null||String(v).trim()===''?null:v;};
  const name=allowBlank?String(g('name')??'').trim().slice(0,120):text(g('name'),120);
  const industryRaw=given('industry'), industry=industryRaw===null?null:text(industryRaw,32);
  requireThat(industry===null||['新能源','装备制造','新材料'].includes(industry),bad('请选择产业'));
  const originRaw=given('origin_city'), origin_city=originRaw===null?null:text(originRaw,32);
  const source_type=text(g('source_type')??'主动挖掘',16), recommend_by=opt(g('recommend_by'),16);
  requireThat(['主动挖掘','领导交办'].includes(source_type)&&(!recommend_by||['领导推荐','部门推荐','企业推荐','基金推荐'].includes(recommend_by))&&(source_type!=='领导交办'||recommend_by),bad('请选择来源及推荐人'));
  const investRaw=given('invest_amount'), invest_amount=investRaw===null?null:decimal(investRaw,0.01);
  const landRaw=given('land_area'), land_area=landRaw===null?0:decimal(landRaw,0);
  const fund_flag=g('fund_flag')??false;
  requireThat(typeof fund_flag==='boolean',bad('是否涉基金必须为布尔值'));
  if(fund_flag)requireThat(given('fund_amount')!==null,bad('涉基金请填写基金金额'));
  const fund_amount=fund_flag?decimal(g('fund_amount'),0.01):null;
  const catRaw=given('category'), cat=catRaw??(invest_amount===null?null:category(invest_amount));
  requireThat(cat===null||['一类','二类','三类'].includes(cat),bad('项目分类无效'));
  return {name,industry,origin_city,source_type,recommend_by,invest_amount,land_area,fund_flag,fund_amount,category:cat,apply_entity:opt(g('apply_entity'),200),policy_need:opt(g('policy_need'),2000),site_need:opt(g('site_need'),2000),scene_need:opt(g('scene_need'),2000)};
}
async function newProject(c,u,b,{allowBlank=false,dialog=null}={}) {
  roles(u,'member','lead','ops','minister'); const v=values(b,{},allowBlank);
  const group_id=groupRole(u)?u.group_id:id(b.group_id);
  const owner_id=u.role==='member'?u.id:id(b.owner_id??u.id);
  requireThat(await first(c,'SELECT 1 FROM app_user WHERE id=$1 AND group_id=$2 AND active',[owner_id,group_id]),bad('负责人必须属于目标组且有效'));
  const companyName=b.company_name?text(b.company_name,200):null;
  requireThat(companyName||allowBlank,bad('请填写投资主体'));
  let dup=null,companyId=null;
  if(companyName){
    // Serialize duplicate checks for the normalized project/company pair.
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[JSON.stringify([group_id,companyName.toLowerCase(),v.name.toLowerCase()])]);
    if(v.name)dup=await first(c,'SELECT p.id FROM project p JOIN company c2 ON c2.id=p.company_id WHERE p.group_id=$1 AND lower(c2.name)=lower($2) AND lower(p.name)=lower($3) LIMIT 1',[group_id,companyName,v.name]);
    if(dup&&b.allow_duplicate!==true) throw err(409,40903,'同组已有同名项目，请核对后明确确认新建',{id:dup.id});
    const comp=await first(c,'INSERT INTO company(name) VALUES($1) RETURNING id',[companyName]);
    companyId=comp.id;
  }
  const fields={...v,group_id,owner_id,company_id:companyId,created_by:u.id}; const keys=Object.keys(fields);
  const result=await first(c,`INSERT INTO project(${keys.join(',')}) VALUES (${keys.map((_,i)=>'$'+(i+1)).join(',')}) RETURNING id`,Object.values(fields));
  await event(c,result,u,'建档',dup?'确认同名新建':'首次录入',{to:'项目录入',...(dialog?{dialog}:{})}); await audit(c,u,'project.create','project',result.id); return project(c,u,result.id);
}
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:1,fields:4},defParamCharset:'utf8'}).single('file');
// 对话录入：只写入文本中明确出现的信息；识别不到的字段留空，不做任何推测。
async function projectFromChat(c,u,question){
  if(!['member','lead','ops','minister'].includes(u.role))return {created:false,reply:'当前账号为只读权限，不能通过对话建档。',cards:[]};
  const x=extractProject(question);
  const hasData=Boolean(x.name||x.company||x.industry||x.origin_city||x.invest_amount!==null||x.land_area>0||x.fund_flag);
  if(!hasData&&/(?:如何|怎么|怎样|哪些|能否|能不能|需要准备|流程|步骤)/.test(question)){
    return {created:false,reply:'可以按「录入项目：项目名称：…；投资额：…亿元；用地：…亩」发我。没有提供的字段会保持空白，不会推测或补造。',cards:[]};
  }
  const groupHint=/(?:产业组|分局)\s*[:：]\s*([\u4e00-\u9fa5]{2,20})/.exec(question)?.[1]||(/(新能源分局|装备制造分局|新材料分局)/.exec(question)?.[1]);
  const group=groupRole(u)
    ?await first(c,'SELECT id,name FROM user_group WHERE id=$1',[u.group_id])
    :(groupHint?await first(c,'SELECT id,name FROM user_group WHERE name=$1',[groupHint]):null)
      ||(x.industry?await first(c,"SELECT id,name FROM user_group WHERE name LIKE '%'||$1||'%' ORDER BY id LIMIT 1",[x.industry]):null)
      ||await first(c,'SELECT id,name FROM user_group ORDER BY id LIMIT 1');
  if(!group)return {created:false,reply:'系统中还没有可用产业组，无法建档，请联系综合组先创建分局。',cards:[]};
  const namedOwner=!groupRole(u)&&x.ownerName?await first(c,'SELECT id FROM app_user WHERE group_id=$1 AND name=$2 AND active',[group.id,x.ownerName]):null;
  const ownerId=groupRole(u)?u.id:namedOwner?.id||(await first(c,"SELECT id FROM app_user WHERE group_id=$1 AND active AND role IN ('lead','member') ORDER BY (role='lead') DESC,id LIMIT 1",[group.id]))?.id;
  if(!ownerId)return {created:false,reply:`${group.name} 暂无可用负责人，无法建档。`,cards:[]};
  if(x.name&&x.company){
    const dup=await first(c,'SELECT p.id,p.name FROM project p JOIN company c2 ON c2.id=p.company_id WHERE p.group_id=$1 AND lower(c2.name)=lower($2) AND lower(p.name)=lower($3) LIMIT 1',[group.id,x.company,x.name]);
    if(dup)return {created:false,reply:`已存在同名项目：${dup.name}（#${dup.id}），本次未重复建档；可在项目详情核对字段后编辑。`,cards:[{project_id:dup.id,title:dup.name}]};
  }
  try{
    await c.query('SAVEPOINT chat_intake');
    const created=await newProject(c,u,{
      name:x.name,company_name:x.company,industry:x.industry,origin_city:x.origin_city,source_type:'主动挖掘',
      invest_amount:x.invest_amount,land_area:x.land_area,fund_flag:x.fund_flag,fund_amount:x.fund_amount,
      apply_entity:x.applyEntity,policy_need:x.policy_need,site_need:x.site_need,scene_need:x.scene_need,
      category:x.category,group_id:group.id,owner_id:ownerId
    },{allowBlank:true});
    await c.query('RELEASE SAVEPOINT chat_intake');
    const d=decision(created,[]),code='PRJ-'+new Date(created.created_at).getUTCFullYear()+'-'+String(created.id).padStart(3,'0');
    const investText=created.invest_amount===null?'未填写':`${Number(created.invest_amount).toFixed(2)} 亿元`;
    const landText=Number(created.land_area)>0?`${Number(created.land_area)} 亩`:'未填写';
    const fundText=created.fund_flag?`${Number(created.fund_amount).toFixed(2)} 亿元`:'未填写 / 未涉基金';
    const unknown=created.invest_amount===null&&Number(created.land_area)===0&&!created.fund_flag;
    const categoryText=created.category?`${created.category}${x.category&&x.category===created.category?'（按本轮指定）':''}`:'未填写';
    const groupNote=!groupRole(u)&&!x.industry&&!groupHint?'（系统默认，未指定产业组）':(groupRole(u)&&!x.industry?'（产业未识别，暂挂该组）':'');
    const ownerNote=!groupRole(u)&&!namedOwner?'（默认承接，可在编辑中改派）':'';
    const needs=[created.policy_need?'政策（'+created.policy_need+'）':'',created.site_need?'场地（'+created.site_need+'）':'',created.scene_need?'场景（'+created.scene_need+'）':''].filter(Boolean).join('；');
    const lines=[
      created.name?`已按对话创建项目：${created.name}`:'已创建空白项目（没有填写任何推测信息）',
      `项目编号 ${code} · ${created.group_name}${groupNote} · 负责人 ${created.owner_name}${ownerNote}`,
      `项目名称：${created.name||'未填写'} · 投资主体：${created.company_name||'未填写'}`,
      `项目分类：${categoryText} · 产业：${created.industry||'未填写'} · 来源地：${created.origin_city||'未填写'}`,
      `投资额：${investText} · 用地：${landText} · 涉基金：${fundText}`,
      needs?`核心诉求：${needs}`:null,
      unknown?'决策层级：信息不足，待补全投资额 / 用地 / 基金后再判定':`决策类型：${d.type}（${d.path.join(' → ')}，按已填信息判定）`,
      '当前状态：草稿（项目录入），初步联系完成并确认入库后才进入正式台账。',
      '未识别到的字段保持空白，没有推测或补造；可点击卡片进入详情补全，修改会留痕。'
    ].filter(Boolean);
    const reply=lines.join('\n');
    await c.query("UPDATE project_event SET data=data||jsonb_build_object('dialog',$1::jsonb) WHERE project_id=$2 AND kind='建档'",[JSON.stringify([{role:'user',text:question},{role:'assistant',text:reply}]),created.id]);
    return {created:true,reply,cards:[{project_id:created.id,title:created.name||'未命名项目（待补全）'}]};
  }catch(e){
    await c.query('ROLLBACK TO SAVEPOINT chat_intake');
    return {created:false,reply:'建档失败：'+e.message+'。可在项目面板手动新建。',cards:[]};
  }
}
function fileInput(req) {
  const f=req.file; requireThat(f?.size&&/\.(pdf|docx|xlsx|txt|csv)$/i.test(f.originalname),bad('请选择非空的 PDF、DOCX、XLSX、TXT 或 CSV 文件（上限 10 MB）'));
  return [text(f.originalname,200),f.buffer];
}
export function createApp(db,{dashboardTarget=null,openAgent=null,demoUser=null,kbArchive=null,agentAttachments=null}={}) {
  const app=express(); app.disable('x-powered-by');
  app.use((req,res,next)=>{res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}); if(req.path.startsWith('/api/'))res.set('Cache-Control','no-store');next();});
  app.use(express.json({limit:'64kb'}));
  app.get('/health',async(req,res)=>{await db.query('SELECT 1');res.json({ok:true});});
  app.get('/open-attachment/:key/:alias',(req,res)=>{
    res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; sandbox"});
    const file=agentAttachments?.get(req.params.key,req.params.alias);
    if(!file)return res.sendStatus(404);
    return res.attachment(req.params.alias).type('application/octet-stream').send(file.bytes);
  });
  const runs=new Map();
  app.post('/api/login',async(req,res)=>{
    const login=text(req.body?.login,64).toLowerCase(), password=text(req.body?.password,128); const key=req.ip;
    const now=Date.now(); if(runs.size>1000) for(const [k,v] of runs) if(v.until<now) runs.delete(k);
    if(runs.size>2000&&!runs.has(key)) throw err(429,42901,'登录尝试过多');
    let hit=runs.get(key); if(!hit||hit.until<now) {hit={count:0,until:now+60000};runs.set(key,hit);} if(++hit.count>12) throw err(429,42901,'登录尝试过多');
    const u=await first(db,'SELECT id,password_hash FROM app_user WHERE login=$1 AND active',[login]);
    requireThat(verifyPassword(password,u?.password_hash),err(401,40101,'账号或密码错误'));
    const token=randomBytes(32).toString('hex');
    await tx(db,async c=>{await c.query("INSERT INTO auth_session(digest,user_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",[digest(token),u.id]);await audit(c,u,'login','user',u.id);});
    res.json({token});
  });
  if(demoUser!==null){
    app.get('/api/demo',(_req,res)=>res.json({enabled:true}));
    app.post('/api/demo/login',async(req,res)=>{
      const token=randomBytes(32).toString('hex');
      await tx(db,async c=>{
        await c.query('DELETE FROM auth_session WHERE expires_at<=now() AND user_id=$1',[demoUser]);
        await c.query("INSERT INTO auth_session(digest,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",[digest(token),demoUser]);
      });
      res.json({token});
    });
  }else app.get('/api/demo',(_req,res)=>res.json({enabled:false}));
  app.use('/api',async(req,res,next)=>{
    const m=/^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization')||''); requireThat(m,err(401,40101,'请登录'));
    req.sessionDigest=digest(m[1]); req.user=await first(db,'SELECT u.id,u.name,u.role,u.group_id FROM auth_session s JOIN app_user u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires_at>now() AND u.active',[req.sessionDigest]);
    requireThat(req.user,err(401,40101,'登录已过期')); next();
  });
  app.post('/api/logout',async(req,res)=>{await db.query('DELETE FROM auth_session WHERE digest=$1',[req.sessionDigest]);res.json({ok:true});});
  app.get('/api/me',(req,res)=>res.json(req.user));
  app.get('/api/groups',async(req,res)=>{
    const u=req.user; roles(u,'member','lead','ops','minister');
    res.json(await all(db,`SELECT g.id,g.name,coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name) ORDER BY a.id) FILTER (WHERE a.id IS NOT NULL),'[]') AS owners FROM user_group g LEFT JOIN app_user a ON a.group_id=g.id AND a.active WHERE ($1::integer IS NULL OR g.id=$1) GROUP BY g.id ORDER BY g.id`,[groupRole(u)?u.group_id:null]));
  });
  app.get('/api/projects',async(req,res)=>{
    const u=req.user, s=ownScope(u), q=req.query, args=s.args, cond=[s.sql];
    const param=(sql,v)=>{args.push(v);cond.push(sql.replaceAll('?',`$${args.length}`));};
    for(const [key,col] of Object.entries({stage:'stage',ind:'industry',rec:'recommend_by',origin:'origin_city'})) if(q[key]) param('p.'+col+'=?',text(q[key],64));
    if(q.q) param("(strpos(lower(p.name),lower(?))>0 OR strpos(lower(u.name),lower(?))>0)",text(q.q,120));
    if(q.fund==='1') cond.push('p.fund_flag'); if(q.land==='1') cond.push('p.land_area>20'); if(q.over==='1') cond.push("p.stage_at<=now()-interval '18 days' AND p.terminate_reason IS NULL AND p.stage<>'签约投产'");
    if(q.reserve==='1') cond.push('p.terminate_reason IS NOT NULL'); else if(q.reserve!=='all') cond.push('p.terminate_reason IS NULL');
    if(q.state==='draft') cond.push("p.stage IN ('项目录入','项目研判','初步联系')");
    else if(q.state==='formal') cond.push("p.stage IN ('深入沟通','上会','签约投产')");
    const ranges={s:'p.invest_amount<0.5',m:'p.invest_amount>=0.5 AND p.invest_amount<2',l:'p.invest_amount>=2 AND p.invest_amount<5',x:'p.invest_amount>=5'}; if(Object.hasOwn(ranges,q.amt))cond.push(ranges[q.amt]);
    const order={inv:'p.invest_amount DESC NULLS LAST,p.id DESC',days:'p.stage_at ASC,p.id DESC',name:'p.name ASC,p.id DESC'}[q.sort]||'p.id DESC';
    let rows=await all(db,projectSql+' WHERE '+cond.join(' AND ')+' ORDER BY '+order,args); if(q.type) rows=rows.filter(p=>decision(p).type===q.type);
    const size=Math.min(100,id(q.size||40)), pageNo=id(q.page||1);
    const pageRows=rows.slice((pageNo-1)*size,pageNo*size);
    const meetBy={};
    if(pageRows.length){
      const ids=pageRows.map(p=>p.id);
      const meetRows=await all(db,`SELECT m.project_id,m.level,m.outcome,m.held_at FROM meeting m JOIN project p ON p.id=m.project_id AND m.cycle=p.cycle WHERE m.project_id IN (${ids.map((_,i)=>'$'+(i+1)).join(',')}) ORDER BY m.id`,ids);
      for(const m of meetRows)(meetBy[m.project_id]||(meetBy[m.project_id]=[])).push(m);
    }
    const items=pageRows.map(p=>present(p,u,meetBy[p.id]||[]));
    if(items.length) await audit(db,u,'project.list','project',null,{count:items.length}); res.json({items,total:rows.length,page:pageNo,size});
  });
  app.post('/api/projects',async(req,res)=>{ const p=await tx(db,c=>newProject(c,req.user,req.body||{})); res.status(201).json(present(p,req.user)); });
  app.get('/api/projects/:id',async(req,res)=>{
    const u=req.user,p=await project(db,u,req.params.id); await audit(db,u,'project.view','project',p.id);
    const meet=await meetings(db,p);
    res.json({...present(p,u,meet),materials:await materialState(db,p),meeting_list:meet,report:await first(db,'SELECT id,version,status FROM report WHERE project_id=$1 ORDER BY version DESC LIMIT 1',[p.id])||null});
  });
  app.patch('/api/projects/:id',async(req,res)=>{
    const u=req.user,b=req.body||{}, reason=text(b.reason);
    const result=await tx(db,async c=>{
      const p=await project(c,u,req.params.id,true); requireThat(canEdit(u,p),denied()); requireThat(!p.terminate_reason,conflict('已终止项目不可编辑'));
      requireThat(Number(b.version)===p.version,conflict('数据已更新，请刷新重试'));
      const v=values(b,p); const keys=Object.keys(v).filter(k=>String(v[k]??'')!==String(['invest_amount','land_area','fund_amount'].includes(k)&&p[k]!==null?Number(p[k]):p[k]??''));
      if(!keys.length)return present(p,u,await meetings(c,p));
      const ruleKeys=['invest_amount','land_area','fund_flag','fund_amount']; const ruleChanged=keys.some(k=>ruleKeys.includes(k));
      requireThat(!ruleChanged||!['上会','签约投产'].includes(p.stage),conflict('上会或签约后不得直接修改决策参数，请先按流程退回'));
      const params=keys.map(k=>v[k]); await c.query(`UPDATE project SET ${keys.map((k,i)=>k+'=$'+(i+1)).join(',')},updated_at=now(),version=version+1${ruleChanged?',decision_override=NULL':''} WHERE id=$${keys.length+1}`,[...params,p.id]);
      for(const k of keys) await event(c,p,u,'字段变更',reason,{field:k,before:p[k],after:v[k],dialog:[{role:'user',text:`修改 ${k}：${p[k]??'未填写'} → ${v[k]??'未填写'}。原因：${reason}`},{role:'assistant',text:'已保存字段变更并写入变更记录。'}]});
      await audit(c,u,'project.update','project',p.id,{keys,reason}); const updated=await project(c,u,p.id); return present(updated,u,await meetings(c,updated));
    }); res.json(result);
  });
  app.get('/api/projects/:id/decision',async(req,res)=>{const p=await project(db,req.user,req.params.id);res.json(decision(p,await meetings(db,p)));});
  app.post('/api/projects/:id/decision/override',async(req,res)=>{
    const u=req.user,b=req.body||{};roles(u,'minister');requireThat(typeof b.reason==='string'&&b.reason.trim(),err(422,42201,'决策覆盖必须填写理由'));const reason=text(b.reason);
    const result=await tx(db,async c=>{
      const p=await project(c,u,req.params.id,true), current=decision(p);const type=b.type, three_major=b.three_major??p.three_major;
      requireThat(LEVELS.includes(type)&&typeof three_major==='boolean',bad('决策类型或三重一大标记无效'));
      requireThat(!p.terminate_reason&&!['上会','签约投产'].includes(p.stage),conflict('仅上会前可覆盖决策层级'));
      requireThat(LEVELS.indexOf(type)>=LEVELS.indexOf(current.computed),conflict('不可绕过必经会议'));
      await c.query('UPDATE project SET decision_override=$1,three_major=$2,version=version+1,updated_at=now() WHERE id=$3',[type,three_major,p.id]);
      await event(c,p,u,'决策覆盖',reason,{before:current.type,after:type,three_major,dialog:[{role:'user',text:`覆盖决策：${current.type} → ${type}。原因：${reason}`},{role:'assistant',text:'已保存决策覆盖并记入审计日志。'}]});await audit(c,u,'decision.override','project',p.id,{type,three_major,reason});return decision({...p,three_major,decision_override:type});
    });res.json(result);
  });
  app.get('/api/material-items',async(req,res)=>{roles(req.user,'ops','minister');res.json(await all(db,'SELECT code,label FROM material_item WHERE enabled ORDER BY code'));});
  app.put('/api/material-items',async(req,res)=>{
    const u=req.user;roles(u,'ops','minister'); const items=req.body?.items;
    requireThat(Array.isArray(items)&&items.length===6,bad('必须配置六项材料'));
    const clean=items.map(x=>({code:text(x?.code,32),label:text(x?.label,120)}));
    requireThat(new Set(clean.map(x=>x.code)).size===6&&new Set(clean.map(x=>x.label)).size===6&&clean.every(x=>/^[A-Z0-9_]+$/.test(x.code)),bad('材料编码及名称必须唯一，编码仅支持大写字母、数字、下划线'));
    requireThat(clean.some(x=>x.code==='CONTRACT_APPROVAL'&&x.label==='合同审批表')&&clean.some(x=>x.code==='MEETING_ACCESS'&&x.label==='过会接入表'),bad('须保留两项已明确的材料'));
    await tx(db,async c=>{await c.query('LOCK TABLE material_item IN SHARE ROW EXCLUSIVE MODE');await c.query('UPDATE material_item SET enabled=false');for(const x of clean){await c.query('INSERT INTO material_item(code,label) VALUES($1,$2) ON CONFLICT(code) DO UPDATE SET enabled=true WHERE material_item.label=excluded.label',[x.code,x.label]);}requireThat((await first(c,'SELECT count(*)::int AS n FROM material_item WHERE enabled')).n===6,conflict('已有材料编码不可更改含义'));await audit(c,u,'material.configure','material',null,{items:clean});});res.json({ok:true});
  });
  app.post('/api/projects/:id/materials/:code',upload,async(req,res)=>{
    const u=req.user;const [name,data]=fileInput(req);const result=await tx(db,async c=>{
      const p=await project(c,u,req.params.id,true);requireThat(canEdit(u,p),denied());requireThat(!p.terminate_reason&&!['上会','签约投产'].includes(p.stage),conflict('当前节点不可改上会材料'));
      const code=text(req.params.code,32);requireThat(await first(c,'SELECT 1 FROM material_item WHERE code=$1 AND enabled',[code]),bad('材料项无效'));
      await c.query('INSERT INTO project_material VALUES($1,$2,$3,$4,$5) ON CONFLICT(project_id,code) DO UPDATE SET file_name=excluded.file_name,file_data=excluded.file_data,updated_by=excluded.updated_by',[p.id,code,name,data,u.id]);
      await audit(c,u,'material.upload','project',p.id,{code,name});return materialState(c,p);
    });res.json(result);
  });
  app.get('/api/projects/:id/materials/:code',async(req,res)=>{const p=await project(db,req.user,req.params.id);const f=await first(db,'SELECT file_name,file_data FROM project_material WHERE project_id=$1 AND code=$2',[p.id,text(req.params.code,32)]);requireThat(f,missing());await audit(db,req.user,'material.download','project',p.id,{code:req.params.code});res.attachment(f.file_name).type('application/octet-stream').send(Buffer.from(f.file_data));});
  app.post('/api/projects/:id/contact',async(req,res)=>{
    const u=req.user, b=req.body||{};await tx(db,async c=>{const p=await project(c,u,req.params.id,true);requireThat(canAdvance(u,p)||(u.role==='member'&&canEdit(u,p)),denied());requireThat(!p.terminate_reason&&['初步联系','深入沟通'].includes(p.stage),conflict('当前阶段不能记录对接'));const note=text(b.note,200);await event(c,p,u,'对接记录',note,{dialog:[{role:'user',text:note},{role:'assistant',text:'已记录对接并归档到项目档案。'}]});await audit(c,u,'contact.create','project',p.id);});res.json({ok:true});
  });
  app.post('/api/projects/:id/meetings',async(req,res)=>{
    const u=req.user,b=req.body||{};roles(u,'minister');const outcome=text(b.outcome,8),minutes=text(b.minutes,10000);requireThat(['通过','不通过'].includes(outcome),bad('请选择会议结论'));
    const result=await tx(db,async c=>{const p=await project(c,u,req.params.id,true),d=decision(p,await meetings(c,p));requireThat(!p.terminate_reason&&p.stage==='上会'&&d.path.slice(0,-1).includes(d.current)&&b.level===d.current,conflict('按当前会议顺序录入结论'));await c.query('INSERT INTO meeting(project_id,cycle,level,outcome,minutes,operator) VALUES($1,$2,$3,$4,$5,$6)',[p.id,p.cycle,d.current,outcome,minutes,u.id]);await event(c,p,u,'会议结论',outcome,{level:d.current,minutes,dialog:[{role:'user',text:`登记「${d.current}」会议结论：${outcome}。纪要：${minutes}`},{role:'assistant',text:'已记录会议结论并写入时间线。'}]});await audit(c,u,'meeting.record','project',p.id,{level:d.current,outcome});return decision(p,await meetings(c,p));});res.json(result);
  });
  app.post('/api/projects/:id/advance',async(req,res)=>{
    const u=req.user,b=req.body||{},reason=text(b.reason); const action=b.action||'next';
    const result=await tx(db,async c=>{
      const p=await project(c,u,req.params.id,true); requireThat(canAdvance(u,p),denied());
      let stage=p.stage, terminated=p.terminate_reason, cycle=p.cycle, resetFormal=false;
      switch(action){
        case 'revive':roles(u,'minister');requireThat(terminated,conflict('仅终止项目可以复活'));stage=STAGES[0];terminated=null;cycle++;resetFormal=true;break;
        case 'terminate':requireThat(!terminated&&['企业放弃','条件不符','不可抗力','其他'].includes(b.terminate_reason),bad('请选择终止原因'));terminated=b.terminate_reason;break;
        case 'return':roles(u,'minister');requireThat(!terminated&&stage===STAGES[4]&&(await meetings(c,p)).some(m=>m.outcome==='不通过'),conflict('仅会议不通过时可退回'));stage=STAGES[3];cycle++;break;
        case 'next': {
          requireThat(!terminated&&stage!==STAGES[5],conflict('当前节点不可推进'));const d=decision(p,await meetings(c,p));
          if(stage===STAGES[0])requireThat(String(p.name||'').trim(),conflict('请先补全项目名称再进入项目研判'));
          if(stage===STAGES[1])requireThat(await first(c,"SELECT 1 FROM report WHERE project_id=$1 AND status='已确认' AND content->>'project_version'=$2 AND version=(SELECT max(version) FROM report WHERE project_id=$1)",[p.id,String(p.version)]),conflict('最新研判报告须经部长确认'));
          if(stage===STAGES[2])throw conflict('初步联系完成后请点「确认入库」，由组长确认进入正式台账');
          if(stage===STAGES[3]){await c.query('LOCK TABLE material_item IN SHARE MODE');const ms=await materialState(c,p);requireThat(ms.configured&&!ms.missing.length,err(409,40902,ms.configured?'上会材料未齐备':'上会材料清单尚未配置完整',ms));}
          if(stage===STAGES[4]) requireThat(d.signable,conflict('须完成全部必经会议和纪要方可签约'));
          stage=STAGES[STAGES.indexOf(stage)+1];break;
        }
        default:throw bad('操作无效');
      }
      await c.query('UPDATE project SET stage=$1,terminate_reason=$2,cycle=$3,formal_at=CASE WHEN $5::boolean THEN NULL ELSE formal_at END,version=version+1,updated_at=now(),stage_at=now() WHERE id=$4',[stage,terminated,cycle,p.id,resetFormal]);
      const actionBase=action==='terminate'?`终止项目（${terminated}）`:action==='revive'?'复活项目：重新回到项目录入':action==='return'?'退回深入沟通':'推进到下一阶段';
      await event(c,p,u,'状态流转',reason,{from:p.stage,to:terminated?'终止':stage,action,terminate_reason:terminated,dialog:[{role:'user',text:`${actionBase}。原因：${reason}`},{role:'assistant',text:`已完成：${p.stage} → ${terminated?'终止':stage}，并写入时间线。`}]});await audit(c,u,'project.advance','project',p.id,{action,stage,reason});const updated=await project(c,u,p.id);return present(updated,u,await meetings(c,updated));
    });res.json(result);
  });
  app.post('/api/projects/:id/formalize',async(req,res)=>{
    const u=req.user,b=req.body||{},reason=opt(b.reason,200)||'初步联系完成，确认入库';
    const result=await tx(db,async c=>{
      const p=await project(c,u,req.params.id,true);
      requireThat(canAdvance(u,p),denied());
      requireThat(!p.terminate_reason,conflict('已终止项目不可确认入库'));
      requireThat(p.stage===STAGES[2],conflict('仅「初步联系」阶段可以确认入库'));
      requireThat(await first(c,"SELECT 1 FROM project_event WHERE project_id=$1 AND kind='对接记录' AND created_at>=$2",[p.id,p.stage_at]),conflict('至少录入一条本阶段对接记录'));
      await c.query('UPDATE project SET stage=$1,formal_at=now(),stage_at=now(),version=version+1,updated_at=now() WHERE id=$2',[STAGES[3],p.id]);
      await event(c,p,u,'正式入库',reason,{from:STAGES[2],to:STAGES[3],dialog:[{role:'user',text:`确认入库：${reason}`},{role:'assistant',text:'已确认入库：初步联系 → 深入沟通，项目进入正式台账。'}]});
      await audit(c,u,'project.formalize','project',p.id,{reason});
      const updated=await project(c,u,p.id);return present(updated,u,await meetings(c,updated));
    });res.json(result);
  });
  app.get('/api/projects/:id/timeline',async(req,res)=>{const p=await project(db,req.user,req.params.id);res.json(await all(db,'SELECT e.id,e.kind,e.reason,e.data,e.created_at,a.name AS actor FROM project_event e JOIN app_user a ON a.id=e.actor_id WHERE e.project_id=$1 ORDER BY e.created_at DESC,e.id DESC',[p.id]));});
  app.get('/api/projects/:id/timeline/:nodeId',async(req,res)=>{
    const p=await project(db,req.user,req.params.id);
    const e=await first(db,'SELECT e.id,e.kind,e.reason,e.data,e.created_at,a.name AS actor FROM project_event e JOIN app_user a ON a.id=e.actor_id WHERE e.project_id=$1 AND e.id=$2',[p.id,id(req.params.nodeId)]);
    requireThat(e,missing());
    const data=e.data||{};
    let dialog=Array.isArray(data.dialog)?data.dialog:null;
    if(!dialog){
      const fmt=v=>v===null||v===undefined||v===''?'未填写':String(v);
      switch(e.kind){
        case '建档': dialog=[{role:'user',text:`录入项目：${p.name||'未命名项目'}`},{role:'assistant',text:'已建档为草稿（项目录入）。'}];break;
        case '状态流转': dialog=[{role:'user',text:e.reason},{role:'assistant',text:`已按流程流转到「${data.to||'下一节点'}」并留痕。`}];break;
        case '对接记录': dialog=[{role:'user',text:e.reason},{role:'assistant',text:'已记录对接并回填项目档案。'}];break;
        case '会议结论': dialog=[{role:'user',text:`登记${data.level||''}会议结论：${data.outcome||''}。纪要：${e.reason}`},{role:'assistant',text:'已记录会议结论并写入时间线。'}];break;
        case '字段变更': dialog=[{role:'user',text:`修改 ${data.field}：${fmt(data.before)} → ${fmt(data.after)}。原因：${e.reason}`},{role:'assistant',text:'已保存字段变更并写入变更记录。'}];break;
        case '决策覆盖': dialog=[{role:'user',text:`覆盖决策：${data.before} → ${data.after}。原因：${e.reason}`},{role:'assistant',text:'已保存决策覆盖并记入审计日志。'}];break;
        default: dialog=[{role:'user',text:e.reason},{role:'assistant',text:'已处理并留痕。'}];
      }
    }
    res.json({...e,dialog});
  });
  app.get('/api/dashboard/overview',async(req,res)=>{
    roles(req.user,'member','lead','ops','minister','executive');const u=req.user;const rows=await all(db,projectSql+' WHERE p.terminate_reason IS NULL');
    const group=key=>Object.fromEntries([...new Set(rows.map(p=>p[key]).filter(v=>v!==null))].map(v=>[v,rows.filter(p=>p[key]===v).length]));
    const amount=list=>Number(list.reduce((a,p)=>a+Number(p.invest_amount||0),0).toFixed(2));
    const active=rows.filter(p=>p.stage!=='签约投产');
    const signed=rows.filter(p=>p.stage==='签约投产');
    const stalled=rows.filter(p=>p.days>=18&&p.stage!=='签约投产').sort((a,b)=>b.days-a.days);
    const brief=p=>({id:p.id,name:p.name,industry:p.industry,origin_city:p.origin_city,owner_name:p.owner_name,owner_id:p.owner_id,group_id:p.group_id,stage:p.stage,days:p.days,invest_amount:p.invest_amount===null?null:Number(p.invest_amount),type:decision(p).type});
    const clickable=p=>u.role==='member'?p.owner_id===u.id:canView(u,p);
    const top=active.slice().sort((a,b)=>Number(b.invest_amount||0)-Number(a.invest_amount||0)).slice(0,5);
    const topIds=top.map(p=>p.id);
    const missingBy={},meetBy={};
    if(topIds.length){
      const placeholders=topIds.map((_,i)=>'$'+(i+1)).join(',');
      const found=await all(db,`SELECT p.id,count(*) FILTER (WHERE pm.file_name IS NULL)::int AS missing FROM project p JOIN material_item m ON m.enabled LEFT JOIN project_material pm ON pm.project_id=p.id AND pm.code=m.code WHERE p.id IN (${placeholders}) GROUP BY p.id`,topIds);
      for(const row of found)missingBy[row.id]=row.missing;
      const meetRows=await all(db,`SELECT m.project_id,m.level,m.outcome,m.held_at FROM meeting m JOIN project p ON p.id=m.project_id AND m.cycle=p.cycle WHERE m.project_id IN (${placeholders}) ORDER BY m.id`,topIds);
      for(const m of meetRows)(meetBy[m.project_id]||(meetBy[m.project_id]=[])).push(m);
    }
    const issue=p=>{
      if(p.days>=18)return `已停留 ${p.days} 天，需调度`;
      if(p.stage==='上会'){
        const miss=missingBy[p.id]||0;
        if(miss>0)return `上会材料缺 ${miss} 项`;
        const d=decision(p,meetBy[p.id]||[]);
        if(d.current==='项目签约')return '会议已通过，待签约';
        if(d.current==='会议未通过')return '会议未通过，待研究';
        return `待上${MEETING_LABEL[d.current]||d.current}`;
      }
      if(p.stage==='项目录入')return '草稿待完善';
      if(p.stage==='项目研判')return '研判中（草稿）';
      if(p.stage==='初步联系')return '待确认入库';
      if(p.fund_flag)return `基金 ${Number(p.fund_amount).toFixed(2)} 亿元待落实`;
      if(p.stage==='深入沟通')return '待提报上会';
      return '按计划推进';
    };
    res.json({target:dashboardTarget,signed:signed.length,signedAmount:amount(signed),total:rows.length,totalInvest:amount(rows),stageDist:group('stage'),indDist:group('industry'),overdue:stalled.length,
      investOver:rows.filter(p=>Number(p.invest_amount||0)>2).length,fundCount:rows.filter(p=>p.fund_flag).length,
      meetingCount:active.filter(p=>decision(p).type!=='一般项目').length,majorCount:active.filter(p=>decision(p).type==='重大项目').length,
      partyCount:active.filter(p=>decision(p).path.includes('党工委')).length,
      maxDays:rows.reduce((max,p)=>Math.max(max,p.days||0),0),originsCount:new Set(rows.map(p=>p.origin_city).filter(Boolean)).size,
      top:top.map(p=>{const d=decision(p,meetBy[p.id]||[]);return {...brief(p),stage_label:stageLabel(p,d),issue:issue(p),clickable:clickable(p)};}),
      stalled:stalled.slice(0,3).map(p=>({...brief(p),clickable:clickable(p)}))});
  });
  app.get('/api/dashboard/origins',async(req,res)=>{roles(req.user,'member','lead','ops','minister','executive');res.json(await all(db,'SELECT origin_city AS city,count(*)::int AS count FROM project WHERE terminate_reason IS NULL AND origin_city IS NOT NULL GROUP BY origin_city ORDER BY count DESC,city'));});
  app.get('/api/dashboard/distribution',async(req,res)=>{
    roles(req.user,'member','lead','ops','minister','executive');
    const nowYear=new Date().getFullYear();
    const requested=Number(req.query.year);
    const year=Number.isInteger(requested)&&requested>=2000&&requested<=2100?requested:nowYear;
    const yearRows=await all(db,'SELECT DISTINCT extract(year FROM created_at)::int AS y FROM project ORDER BY y DESC');
    const years=[...new Set([nowYear,nowYear-1,nowYear-2,...yearRows.map(r=>r.y)])].sort((a,b)=>b-a);
    const rows=await all(db,`SELECT stage,industry,count(*)::int AS count FROM project
      WHERE terminate_reason IS NULL AND extract(year FROM created_at)=$1
      GROUP BY stage,industry`,[year]);
    const stages=Object.fromEntries(['项目录入','项目研判','初步联系','深入沟通','上会','签约投产'].map(s=>[s,0]));
    const industries=Object.fromEntries(['新能源','装备制造','新材料'].map(s=>[s,0]));
    for(const r of rows){if(Object.hasOwn(stages,r.stage))stages[r.stage]+=r.count;if(Object.hasOwn(industries,r.industry))industries[r.industry]+=r.count;}
    const total=Object.values(stages).reduce((a,b)=>a+b,0);
    const industryTotal=Object.values(industries).reduce((a,b)=>a+b,0);
    res.json({year,years,total,industryTotal,stages,industries});
  });
  app.post('/api/reports',async(req,res)=>{const u=req.user,b=req.body||{};const j=await tx(db,async c=>{const p=await project(c,u,b.project_id,true);requireThat(canEdit(u,p),denied());requireThat(!p.terminate_reason,conflict('终止项目不可生成报告'));const existing=await first(c,"SELECT id FROM job WHERE project_id=$1 AND status IN ('pending','running')",[p.id]);if(existing)return existing;const j=await first(c,'INSERT INTO job(project_id,requester,snapshot) VALUES($1,$2,$3) RETURNING id',[p.id,u.id,present(p,u,await meetings(c,p))]);await audit(c,u,'report.generate','project',p.id);return j;});res.status(202).json({job_id:j.id});});
  app.get('/api/jobs/:id',async(req,res)=>{const j=await first(db,'SELECT id,status,project_id,report_id FROM job WHERE id=$1',[id(req.params.id)]);requireThat(j,missing());await project(db,req.user,j.project_id);res.json(j);});
  async function readReport(req){const r=await first(db,'SELECT id,project_id,version,status,content,created_at FROM report WHERE id=$1',[id(req.params.id)]);requireThat(r,missing());await project(db,req.user,r.project_id);return r;}
  app.get('/api/reports/:id',async(req,res)=>res.json(await readReport(req)));
  app.post('/api/reports/:id/review',async(req,res)=>{const r=await readReport(req),u=req.user,action=req.body?.action;await tx(db,async c=>{const p=await project(c,u,r.project_id,true);requireThat(!p.terminate_reason,conflict('项目已终止'));const submit=action==='submit';if(submit)requireThat(canEdit(u,p),denied());else {roles(u,'minister');requireThat(action==='confirm',bad('无效审核动作'));}const updated=await first(c,'UPDATE report SET status=$1,confirmed_by=$2 WHERE id=$3 AND status=$4 RETURNING status',[submit?'待审核':'已确认',submit?null:u.id,r.id,submit?'待确认':'待审核']);requireThat(updated,conflict('报告状态已变化'));await audit(c,u,submit?'report.submit':'report.confirm','report',r.id);});res.json({ok:true});});
  app.get('/api/reports/:id/download',async(req,res)=>{const r=await readReport(req);roles(req.user,'member','lead','ops','minister');requireThat(r.status==='已确认',conflict('报告未确认，不能对外导出'));const doc=new Document({sections:[{children:[new Paragraph({text:r.content.title,heading:HeadingLevel.TITLE}),...r.content.sections.flatMap(s=>[new Paragraph({text:s.title,heading:HeadingLevel.HEADING_1}),new Paragraph(s.body+' ['+s.source+']')])]}]});await audit(db,req.user,'report.download','report',r.id);res.attachment(`report-${r.id}-v${r.version}.docx`).send(await Packer.toBuffer(doc));});
  app.get('/api/todos',async(req,res)=>{const s=ownScope(req.user);const args=[...s.args,req.user.id];res.json(await all(db,`SELECT t.*,to_char(t.due_at,'YYYY-MM-DD') AS due_date,p.name AS project_name,CASE WHEN t.status<>'已完成' AND t.due_at<current_date THEN '逾期' ELSE t.status END AS display_status FROM task t JOIN project p ON p.id=t.project_id WHERE ${s.sql} AND t.owner_id=$${args.length} ORDER BY t.due_at NULLS LAST,t.id`,args));});
  app.post('/api/projects/:id/todos',async(req,res)=>{const u=req.user,b=req.body||{};const t=await tx(db,async c=>{const p=await project(c,u,req.params.id,true);requireThat(canAdvance(u,p),denied());requireThat(!p.terminate_reason,conflict('项目已终止'));const due=text(b.due_at,10);requireThat(/^\d{4}-\d{2}-\d{2}$/.test(due),bad('日期格式应为 YYYY-MM-DD'));const t=await first(c,'INSERT INTO task(project_id,owner_id,title,due_at) VALUES($1,$2,$3,$4) RETURNING id',[p.id,p.owner_id,text(b.title,200),due]);await audit(c,u,'task.create','task',t.id);return t;});res.status(201).json(t);});
  app.patch('/api/todos/:id',async(req,res)=>{const u=req.user;requireThat(req.body?.status==='已完成',bad('仅支持完成操作'));await tx(db,async c=>{const t=await first(c,'SELECT id,project_id,owner_id FROM task WHERE id=$1 FOR UPDATE',[id(req.params.id)]);requireThat(t,missing());await project(c,u,t.project_id);requireThat(t.owner_id===u.id,denied());await c.query("UPDATE task SET status='已完成' WHERE id=$1",[t.id]);await audit(c,u,'task.complete','task',t.id);});res.json({ok:true});});
  const lib=s=>{requireThat(['policy','carrier'].includes(s),bad('无效知识库'));return s;};
  app.get('/api/kb/summary',async(req,res)=>{roles(req.user,'member','lead','ops','minister');res.json(await all(db,'SELECT lib,count(*)::int AS count,max(uploaded_at) AS latest FROM knowledge_file GROUP BY lib'));});
  app.get('/api/kb/files',async(req,res)=>{roles(req.user,'member','lead','ops','minister');res.json(await all(db,'SELECT f.id,f.lib,f.name,f.type,f.note,f.uploaded_at,octet_length(f.file_data) AS size_bytes,u.name AS uploader FROM knowledge_file f JOIN app_user u ON u.id=f.uploader WHERE lib=$1 ORDER BY f.id DESC LIMIT 100',[lib(req.query.lib)]));});
  app.post('/api/kb/files',upload,async(req,res)=>{const u=req.user;roles(u,'member','lead','ops','minister');const [name,data]=fileInput(req);const f=await tx(db,async c=>{const f=await first(c,'INSERT INTO knowledge_file(lib,name,type,note,file_data,uploader) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[lib(req.body.lib),name,text(req.body.type,60),opt(req.body.note,500),data,u.id]);await audit(c,u,'kb.upload','knowledge_file',f.id);return f;});res.status(201).json(f);});
  app.get('/api/kb/files/:id/download',async(req,res)=>{roles(req.user,'member','lead','ops','minister');const f=await first(db,'SELECT id,name,file_data FROM knowledge_file WHERE id=$1',[id(req.params.id)]);requireThat(f,missing());await audit(db,req.user,'kb.download','knowledge_file',f.id);res.attachment(f.name).type('application/octet-stream').send(Buffer.from(f.file_data));});
  const chatProject=(c,conv)=>first(c,"SELECT data->>'project_id' AS project_id FROM message WHERE conversation_id=$1 AND role='user' AND data ? 'project_id' ORDER BY id LIMIT 1",[conv]);
  app.get('/api/conversations',async(req,res)=>res.json(await all(db,"SELECT c.id,c.title,c.created_at,c.pinned_at,(c.pinned_at IS NOT NULL) AS pinned,(SELECT m.data->>'project_id' FROM message m WHERE m.conversation_id=c.id AND m.role='user' AND m.data ? 'project_id' ORDER BY m.id LIMIT 1) AS project_id FROM conversation c WHERE c.user_id=$1 ORDER BY c.pinned_at DESC NULLS LAST,c.id DESC LIMIT 30",[req.user.id])));
  app.patch('/api/conversations/:id',async(req,res)=>{
    const u=req.user,b=req.body||{};requireThat(typeof b.pinned==='boolean',bad('置顶状态无效'));
    const cid=id(req.params.id);
    await tx(db,async c=>{
      requireThat(await first(c,'SELECT id FROM conversation WHERE id=$1 AND user_id=$2',[cid,u.id]),missing());
      await c.query('UPDATE conversation SET pinned_at=CASE WHEN $1::boolean THEN now() ELSE NULL END WHERE id=$2',[b.pinned,cid]);
      await audit(c,u,b.pinned?'conversation.pin':'conversation.unpin','conversation',cid);
    });
    res.json({ok:true,pinned:b.pinned});
  });
  app.get('/api/conversations/:id',async(req,res)=>{const c=await first(db,'SELECT id FROM conversation WHERE id=$1 AND user_id=$2',[id(req.params.id),req.user.id]);requireThat(c,missing());const scope=await chatProject(db,c.id);if(scope)await project(db,req.user,scope.project_id);res.json(await all(db,"SELECT role,content,data - 'open' AS data FROM message WHERE conversation_id=$1 ORDER BY id",[c.id]));});
  const chatRoles=['member','lead','ops','minister','executive'];
  const ownedConversation=(c,u,conv,lock=false)=>first(c,'SELECT id FROM conversation WHERE id=$1 AND user_id=$2'+(lock?' FOR UPDATE':''),[id(conv),u.id]);
  const archiveRoles=['member','lead','ops','minister'];
  app.get('/api/kb/archive/settings',(req,res)=>{roles(req.user,...chatRoles);res.json({enabled:Boolean(kbArchive)});});
  app.get('/api/kb/items',async(req,res)=>{
    roles(req.user,...chatRoles);
    requireThat(kbArchive,err(503,50301,'知识库归档尚未配置'));
    try{res.json(await kbArchive.listItems());}
    catch(e){
      if(e.reason==='auth')throw err(401,40102,'知识库登录已失效，请重新登录平台');
      throw err(502,50210,'知识库读取失败：'+(e.message||''));
    }
  });
  app.post('/api/conversations',async(req,res)=>{
    const u=req.user;roles(u,...chatRoles);
    const title=req.body?.title?text(req.body.title,120):'资料归档';
    const c=await first(db,'INSERT INTO conversation(user_id,title) VALUES($1,$2) RETURNING id',[u.id,title]);
    await audit(db,u,'conversation.create','conversation',c.id,{source:'archive'});res.status(201).json({id:c.id});
  });
  app.post('/api/conversations/:id/archive-jobs',upload,async(req,res)=>{
    const u=req.user;roles(u,...archiveRoles);
    requireThat(kbArchive,err(503,50301,'知识库归档尚未配置'));
    const cid=id(req.params.id);
    requireThat(await first(db,'SELECT id FROM conversation WHERE id=$1 AND user_id=$2',[cid,u.id]),missing());
    const requestKey=text(req.body?.requestKey,64);
    requireThat(/^[A-Za-z0-9_-]{8,64}$/.test(requestKey),bad('requestKey 格式无效'));
    let kind,name,mime,bytes,textContent=null;
    if(req.file){
      kind='file';name=sanitizeFileName(req.file.originalname);
      const ext=fileExtension(name);
      requireThat(KB_EXTENSIONS.includes(ext),bad('仅支持 md / docx / pdf 文件'));
      requireThat(req.file.size>0&&req.file.size<=MAX_KB_BYTES,bad('文件不能超过 5 MB'));
      mime=KB_MIME[ext]||req.file.mimetype||'application/octet-stream';bytes=req.file.buffer;
    }else{
      kind='text';
      const title=text(req.body?.title,120),body=text(req.body?.text,1000000);
      name=sanitizeFileName(title+'.md');mime=KB_MIME['.md'];
      textContent=`# ${title}\n\n${body}\n`;bytes=Buffer.from(textContent,'utf8');
      requireThat(bytes.length<=MAX_KB_BYTES,bad('录入内容不能超过 5 MB'));
    }
    const sha=createHash('sha256').update(bytes).digest('hex');
    const norm=kbArchive.fileKey(name);
    const result=await tx(db,async c=>{
      const existing=await first(c,'SELECT * FROM kb_archive_job WHERE conversation_id=$1 AND request_key=$2',[cid,requestKey]);
      if(existing){
        requireThat(existing.kind===kind&&existing.sha256===sha&&existing.norm_name===norm,conflict('同一请求标识对应了不同资料，请更换 requestKey'));
        return {job:existing,created:false};
      }
      const job=await first(c,`INSERT INTO kb_archive_job(conversation_id,user_id,request_key,kind,file_name,norm_name,size_bytes,sha256,mime,file_data,text_content,status)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'queued') RETURNING *`,
        [cid,u.id,requestKey,kind,name,norm,bytes.length,sha,mime,kind==='file'?bytes:null,textContent]);
      await c.query("INSERT INTO message(conversation_id,role,content,data) VALUES($1,'assistant',$2,$3)",[cid,`收到《${name}》，正在存入知识库。`,{system:'kb_archive',job_ref:String(job.id),status:'queued',file_name:name}]);
      await c.query("UPDATE kb_archive_job SET receipt_status='queued' WHERE id=$1",[job.id]);
      await audit(c,u,'kb.archive.request','kb_archive_job',job.id,{kind,name});
      return {job,created:true};
    });
    res.status(result.created?202:200).json({jobRef:String(result.job.id),status:result.job.status,fileName:result.job.file_name});
  });
  const archiveView=row=>({jobRef:String(row.id),kind:row.kind,fileName:row.file_name,sizeBytes:row.size_bytes,status:row.status,reason:row.status==='failed'?'处理失败，请检查格式或联系管理员':null,retryable:['retry_pending','reconcile_pending'].includes(row.status),updatedAt:row.updated_at});
  app.get('/api/conversations/:id/archive-jobs',async(req,res)=>{
    const u=req.user;roles(u,...chatRoles);const cid=id(req.params.id);
    requireThat(await first(db,'SELECT id FROM conversation WHERE id=$1 AND user_id=$2',[cid,u.id]),missing());
    res.json((await all(db,'SELECT id,kind,file_name,size_bytes,status,updated_at FROM kb_archive_job WHERE conversation_id=$1 ORDER BY id DESC LIMIT 20',[cid])).map(archiveView));
  });
  app.get('/api/conversations/:id/archive-jobs/:jobId',async(req,res)=>{
    const u=req.user;roles(u,...chatRoles);const cid=id(req.params.id);
    requireThat(await first(db,'SELECT id FROM conversation WHERE id=$1 AND user_id=$2',[cid,u.id]),missing());
    const row=await first(db,'SELECT id,kind,file_name,size_bytes,status,updated_at FROM kb_archive_job WHERE id=$1 AND conversation_id=$2',[id(req.params.jobId),cid]);
    requireThat(row,missing());res.json(archiveView(row));
  });
  const latestOpen=(c,conv)=>first(c,"SELECT id,data,created_at FROM message WHERE conversation_id=$1 AND role='user' AND data ? 'open' ORDER BY id DESC LIMIT 1",[conv]);
  const setOpen=(c,id,open)=>c.query("UPDATE message SET data=data || jsonb_build_object('open',$1::jsonb) WHERE id=$2",[JSON.stringify(open),id]);
  const multipartChat=multer({storage:multer.memoryStorage(),limits:{fileSize:MAX_AGENT_FILE,files:1,fields:2,fieldSize:8192},defParamCharset:'utf8'}).single('attachment');
  const attachmentEnabled=u=>Boolean(agentAttachments&&openAgent&&archiveRoles.includes(u.role));
  const unverifiedArchive='该轮附件的入库结果未独立核实，智能体回复不代表已入库或已可检索。';
  const inProgress=x=>['submitting','running'].includes(x?.status);
  const recentSubmission=x=>Date.now()-new Date(x.created_at).getTime()<45000;
  function progress(row){const status=row?.data.open?.status;return inProgress(row?.data.open)?{status}:null;}
  app.get('/api/agent/settings',(req,res)=>{roles(req.user,...chatRoles);res.json({mode:openAgent?'open':'rules',attachments:attachmentEnabled(req.user)});});
  app.post('/api/agent/chat/status',async(req,res)=>{
    const u=req.user,conv=id(req.body?.conversation_id);roles(u,...chatRoles);
    requireThat(await ownedConversation(db,u,conv),missing());
    const row=await latestOpen(db,conv),open=row?.data.open;
    if(!inProgress(open))return res.json({status:'idle'});
    if(open.status==='submitting'&&recentSubmission(row))return res.json({status:'submitting'});
    let result;
    if(open.status==='submitting'||!openAgent||open.binding!==openAgent.binding){result={status:'failed',reply:'无法继续查询该轮智能体请求，请检查接入配置后再发送。'};}
    else{
      try{result=await openAgent.query(open);}catch(e){
        const final=[40001,40002,40003,40004,40006,40007,40008,40010].includes(e.upstreamCode);
        if(!final)return res.json({status:'unavailable'});
        result={status:'failed',reply:'智能体无法查询该轮请求，请联系管理员检查接入配置。'};
      }
    }
    if(result.status==='running')return res.json(result);
    if(row.data.attachmentName)result={...result,reply:`${result.reply}\n\n${unverifiedArchive}`};
    const saved=await tx(db,async c=>{
      requireThat(await ownedConversation(c,u,conv,true),missing());
      const current=await latestOpen(c,conv);
      if(current?.id!==row.id||current.data.open.status!==open.status)return false;
      await setOpen(c,row.id,{...open,status:result.status});
      await c.query("INSERT INTO message(conversation_id,role,content) VALUES($1,'assistant',$2)",[conv,result.reply]);
      await audit(c,u,'agent.open.finish','conversation',conv,{status:result.status});return true;
    });res.json(saved?result:{status:'idle'});
  });
  app.post('/api/agent/chat',(req,res,next)=>{
    if(!req.is('multipart/form-data'))return next();
    roles(req.user,...archiveRoles);
    if(!attachmentEnabled(req.user))return res.status(503).json({code:50302,message:'智能体附件接入尚未启用'});
    return multipartChat(req,res,next);
  },async(req,res)=>{
    const u=req.user,b=req.body||{};roles(u,...chatRoles);
    const multipart=req.is('multipart/form-data'),file=multipart?validateAgentFile(req.file):null;
    if(multipart)requireThat(file,bad('请选择有效的 MD、TXT、PDF 或 DOCX 文件（单份不超过 5 MB）'));
    const input=file&&[undefined,''].includes(b.text?.trim?.())?'':text(b.text,2000);
    const question=input||'请简要说明这份附件的内容。';
    const scope=b.conversation_id?await (async()=>{const c=await ownedConversation(db,u,b.conversation_id);requireThat(c,missing());return chatProject(db,c.id);})():null;
    const requestedProject=b.context?.project_id||null;
    requireThat(!scope||!requestedProject||id(requestedProject)===id(scope.project_id),conflict('请为其他项目开启新对话'));
    const projectId=scope?.project_id||requestedProject;
    if(file)requireThat(!projectId,conflict('项目对话不向外部发送附件，请开启普通对话'));
    // Project-scoped facts, attachments, prior messages and project identifiers stay local.
    if(openAgent&&!projectId){
      const staged=file?agentAttachments.stage(file):null;
      if(file&&!staged)return res.status(503).json({code:50303,message:'附件通道繁忙，请稍后再发送'});
      let keepUntilExpiry=false;
      try{
      const reserved=await tx(db,async c=>{
        let conv=b.conversation_id?await ownedConversation(c,u,b.conversation_id,true):null;
        requireThat(!b.conversation_id||conv,missing());
        if(!conv)conv=await first(c,'INSERT INTO conversation(user_id,title) VALUES($1,$2) RETURNING id',[u.id,question.slice(0,100)]);
        requireThat(!await chatProject(c,conv.id),conflict('项目会话仅支持本地问答'));
        const previous=await latestOpen(c,conv.id);
        if(progress(previous))return {conv:conv.id,existing:true};
        const previousOpen=previous?.data.open;
        const session=previousOpen?.binding===openAgent.binding?previousOpen.session:undefined;
        const requestId=randomBytes(16).toString('hex');
        const messageText=file?[input,`附件：${file.name}`].filter(Boolean).join('\n'):question;
        const {id:message}=await first(c,"INSERT INTO message(conversation_id,role,content,data) VALUES($1,'user',$2,$3) RETURNING id",[conv.id,messageText,{...(file?{attachmentName:file.name}:{}),open:{status:'submitting',binding:openAgent.binding,session}}]);
        await audit(c,u,'agent.open.request','conversation',conv.id);
        return {conv:conv.id,message,session,requestId};
      });
      if(reserved.existing)return res.status(409).json({code:40901,message:'上一轮智能体请求还未结束，请先查看该轮结果'});
      // 智能体模式同样先落地本地台账：仅当消息明确包含录入意图时尝试建档，避免普通问答产生空白项目。
      let intake=null;
      if(/项目名称|录入项目|新建项目|帮我录|建档/.test(question)){
        try{
          intake=await tx(db,async c2=>{
            const out=await projectFromChat(c2,u,question);
            if(!out?.created)return null;
            await c2.query("INSERT INTO message(conversation_id,role,content,data) VALUES($1,'assistant',$2,$3)",[reserved.conv,out.reply,{system:'project_intake',cards:out.cards}]);
            return out;
          });
        }catch(e){console.error('chat intake failed',e.message);}
      }
      // 对话录入由本地台账闭环：已成功建档的这轮不再转交外部智能体，避免出现“已写入/未接入台账”两种相互矛盾的回答。
      if(intake?.created){
        await tx(db,async c2=>{
          await ownedConversation(c2,u,reserved.conv,true);
          await setOpen(c2,reserved.message,{status:'completed',local:true});
          await audit(c2,u,'agent.intake.local','conversation',reserved.conv,{project_id:intake.cards[0]?.project_id});
        });
        return res.json({conversation_id:reserved.conv,mode:'local',status:'completed',intake:{reply:intake.reply,cards:intake.cards}});
      }
      let remote;
      try{remote=await openAgent.start({userId:u.id,question:file?attachmentPrompt(input):question,session:reserved.session,requestId:reserved.requestId,...(staged?{attachment:staged.attachment}:{})});}
      catch(e){
        keepUntilExpiry=e.reason!=='rejected';
        const reply=e.upstreamCode===40009?'平台未接收附件，请检查附件能力和下载地址。':e.reason==='rejected'?'智能体拒绝了请求，请联系管理员检查接入配置。':file?'未能确认智能体是否收到附件，请先核对入库结果，不要立即重复发送。':'未能确认智能体是否已收到请求，请稍后查看或手动重试。';
        await tx(db,async c=>{
          await ownedConversation(c,u,reserved.conv,true);
          await setOpen(c,reserved.message,{status:'failed',binding:openAgent.binding,session:reserved.session});
          await c.query("INSERT INTO message(conversation_id,role,content) VALUES($1,'assistant',$2)",[reserved.conv,reply]);
          await audit(c,u,'agent.open.finish','conversation',reserved.conv,{status:'failed',reason:e.reason,...(e.upstreamCode?{code:e.upstreamCode}:{})});
        });return res.json({conversation_id:reserved.conv,mode:'open',status:'failed',reply,cards:[],...(intake?{intake:{reply:intake.reply,cards:intake.cards}}:{})});
      }
      // OpenAPI v1.6 pulls and mounts the file during create, before returning success.
      await setOpen(db,reserved.message,{status:'running',binding:openAgent.binding,...remote});
      return res.status(202).json({conversation_id:reserved.conv,mode:'open',status:'running',...(intake?{intake:{reply:intake.reply,cards:intake.cards}}:{})});
      }finally{if(!keepUntilExpiry)staged?.release();}
    }
    const body=await tx(db,async c=>{
      let conv=b.conversation_id?await ownedConversation(c,u,b.conversation_id,true):null;
      requireThat(!b.conversation_id||conv,missing());
      const bound=conv?await chatProject(c,conv.id):null;
      requireThat(!bound||!requestedProject||id(requestedProject)===id(bound.project_id),conflict('请为其他项目开启新对话'));
      const target=bound?.project_id||projectId;
      const p=target?await project(c,u,target):null;
      if(p&&conv)requireThat(!await latestOpen(c,conv.id),conflict('请为该项目开启新对话'));
      if(!conv)conv=await first(c,'INSERT INTO conversation(user_id,title) VALUES($1,$2) RETURNING id',[u.id,question.slice(0,100)]);
      await c.query("INSERT INTO message(conversation_id,role,content,data) VALUES($1,'user',$2,$3)",[conv.id,question,p?{project_id:p.id}:{}]);
      let reply='当前为规则问答：可查看当前项目的决策路径，或查询上会项目。未接入外部模型或工商数据。',cards=[];
      const intake=!p&&/项目名称|录入项目|新建项目|帮我录|建档/.test(question)?await projectFromChat(c,u,question):null;
      if(intake){reply=intake.reply;cards=intake.cards;}
      else if(/录入|建档/.test(question)){reply='可以按「录入项目：项目名称：…；投资额：…亿元；用地：…亩」发我，我会建档；没有提供的字段会保持空白，不会推测。';}
      else if(/哪些|几个|列表/.test(question)&&/上会/.test(question)) {const s=ownScope(u);const rows=await all(c,projectSql+` WHERE ${s.sql} AND p.stage='上会' AND p.terminate_reason IS NULL ORDER BY p.id DESC LIMIT 10`,s.args);reply=rows.length?'以下是权限范围内最近的上会项目（最多 10 条）。':'权限范围内没有上会项目。';cards=rows.map(x=>({project_id:x.id,title:x.name}));}
      else if(/会|决策/.test(question)){if(p){const d=decision(p,await meetings(c,p));reply=`${d.type}：${d.path.join(' → ')}。当前环节：${d.current}。依据：${d.basis}。`;cards=[{project_id:p.id,title:p.name}];await audit(c,u,'agent.decision','project',p.id);}else reply='请先从项目面板选择项目，再打开项目对话。';}
      await c.query("INSERT INTO message(conversation_id,role,content,data) VALUES($1,'assistant',$2,$3)",[conv.id,reply,{cards}]);return {conversation_id:conv.id,reply,cards,mode:'rules'};
    });res.json(body);
  });
  app.use('/api',(req,res)=>res.status(404).json({code:40401,message:'接口不存在'}));
  app.use(express.static(fileURLToPath(new URL('./public/',import.meta.url)),{dotfiles:'deny'}));
  app.use((e,req,res,next)=>{if(res.headersSent)return next(e);if(e.code==='LIMIT_FILE_SIZE')return res.status(413).json({code:40001,message:'文件大小超过限制'});if(e instanceof multer.MulterError || ['23502','23503','23505','23514','22001','22007','22008'].includes(e.code))return res.status(400).json({code:40001,message:'输入违反数据约束或上传格式有误'});const status=e.status||500;if(status>=500)console.error('request failed',req.method,req.route?.path||req.path,e);res.status(status).json({code:Number(e.code)|| (status===500?50010:40001),message:status>=500?'服务暂时不可用':e.message,details:e.details});});
  return app;
}
export async function processReport(db) {
  return tx(db,async c=>{
    const j=await first(c,"SELECT * FROM job WHERE status='pending' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1");if(!j)return false;
    await c.query("UPDATE job SET status='running' WHERE id=$1",[j.id]);
    await c.query('SAVEPOINT build_report');
    try{
      const p=j.snapshot; const verified=(title,body,source='项目台账快照')=>({title,body,source});const pending=title=>verified(title,'暂无可核验资料，待核','待核');
      const sections=[verified('项目及投资主体',(p.name||'未命名项目')+'；投资主体：'+(p.company_name||'待补')),verified('产业契合度','申报产业：'+(p.industry||'待补')+'；契合度结论待核'),pending('股权结构'),pending('法律风险'),p.industry==='装备制造'?verified('市场规模','不适用','行业裁剪规则'):pending('市场规模'),p.industry==='新能源'?verified('当地业务','不适用','行业裁剪规则'):pending('当地业务'),verified('投资与基金',`投资 ${p.invest_amount??'待补'} 亿元；${p.fund_flag?'涉基金 '+p.fund_amount+' 亿元':'不涉基金'}`),verified('用地与载体',`需求 ${p.land_area} 亩；载体匹配待核`),pending('政策适配'),verified('决策路径',p.decision.path.join(' → '),'服务端规则引擎')];
      const version=(await first(c,'SELECT coalesce(max(version),0)+1 AS v FROM report WHERE project_id=$1',[j.project_id])).v;
      const r=await first(c,'INSERT INTO report(project_id,version,content,created_by) VALUES($1,$2,$3,$4) RETURNING id',[j.project_id,version,{title:'研判报告 · '+(p.name||'未命名项目'),sections,mode:'rules',project_version:p.version},j.requester]);
      await c.query("UPDATE job SET status='done',report_id=$1 WHERE id=$2",[r.id,j.id]);
    }catch(e){await c.query('ROLLBACK TO SAVEPOINT build_report');await c.query("UPDATE job SET status='failed' WHERE id=$1",[j.id]);console.error('report generation failed',e);}
    return true;
  });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const db=pool(); const target=process.env.DASHBOARD_TARGET?decimal(process.env.DASHBOARD_TARGET,0):null;
  const kbArchive=loadKbArchive();
  const openAgent=loadOpenAgent();
  if(process.env.MAI_OPEN_ATTACHMENT_ORIGIN&&openAgent&&!openAgent.origin.startsWith('https://'))throw new Error('发送对话附件要求智能体接入地址使用 HTTPS');
  const agentAttachments=openAgent?createAgentAttachmentStore(process.env.MAI_OPEN_ATTACHMENT_ORIGIN):null;
  const app=createApp(db,{dashboardTarget:target,openAgent,kbArchive,agentAttachments});
  const interval=setInterval(()=>processReport(db).catch(e=>console.error('report worker',e.message)),1000);interval.unref();
  const kbInterval=setInterval(()=>processKbArchive(db,kbArchive).catch(e=>console.error('kb archive worker',e.message)),2000);kbInterval.unref();
  app.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log('招商智能体服务已启动'));
}
