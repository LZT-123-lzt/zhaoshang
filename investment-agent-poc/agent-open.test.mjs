import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {once} from 'node:events';
import {PGlite} from '@electric-sql/pglite';
import {loadOpenAgent,signOpenRequest} from './agent-open.mjs';
import {createApp} from './server.mjs';
import {createAgentAttachmentStore,validateAgentFile} from './agent-attachments.mjs';
import {migrate,hashPassword} from './db.mjs';

const base={MAI_OPEN_BASE_URL:'https://agent.example.test/api/open/',MAI_OPEN_THIRD_PARTY_ID:'agent-test',MAI_OPEN_ACCESS_KEY:'test-access',MAI_OPEN_SECRET_KEY:'test-secret',MAI_OPEN_INSTANCE:'isolated-test-1'};
const response=(data,code=200,status=200)=>Response.json({code,data},{status});

test('官方示例签名、缺失配置和传输保护',async()=>{
  const args={path:'/api/open/demand/create',accessKey:'AK_demo_001',secretKey:'SK_demo_secret',timestamp:'1722757920123',nonce:'a1b2c3d4e5f6789012345678abcdef01',body:Buffer.from('{"third_party_id":"demo-tp","biz_user_id":"u1","content":"你好"}')};
  assert.equal(signOpenRequest(args),'b4b34c51c666614be2aa9f86a4a277fe60a0658748606e57e73a8d80b433e606');
  assert.equal(loadOpenAgent({}),null);
  assert.throws(()=>loadOpenAgent({MAI_OPEN_BASE_URL:'https://agent.example.test'}),/不完整/);
  for(const url of ['http://agent.example.test','https://x:y@agent.example.test','https://agent.example.test/api/open?x=y','https://agent.example.test/other'])assert.throws(()=>loadOpenAgent({...base,MAI_OPEN_BASE_URL:url}),/HTTPS/);
  const insecure=loadOpenAgent({...base,MAI_OPEN_BASE_URL:'http://agent.example.test',MAI_OPEN_ALLOW_HTTP:'1'},async()=>Response.json({code:40003,data:null},{status:401}));
  assert.equal(insecure.origin,'http://agent.example.test');
  await assert.rejects(insecure.start({userId:1,question:'HTTP 连通测试',requestId:'r2'}),e=>e.reason==='rejected'&&e.upstreamCode===40003);
  const a=loadOpenAgent(base,async(url,{redirect,signal})=>{assert.equal(redirect,'error');assert.ok(signal instanceof AbortSignal);return Response.redirect('https://other.example.test/');});
  await assert.rejects(a.start({userId:1,question:'仅测试',requestId:'r1'}));
});

test('OpenAPI 会话续聊、暂停后查询、响应隔离及失败处理',async()=>{
  const db0=new PGlite();await db0.waitReady;
  const query=(sql,args)=>!args&&sql.startsWith('CREATE TABLE user_group')?db0.exec(sql):db0.query(sql,args);
  const db={query,connect:async()=>({query,release(){}})};
  let listener;
  try{
    await migrate(db);
    await db.query("INSERT INTO user_group(name) VALUES('接口测试组')");
    const pass='open-test-password'; const ph=hashPassword(pass);
    await db.query("INSERT INTO app_user(login,name,group_id,role,password_hash) VALUES('alice','用户甲',1,'lead',$1),('bob','用户乙',1,'member',$1)",[ph]);
    const requests=[],nonces=new Set();let next=100, creates=0,downloadPath;const counts=new Map();
    const attachments=createAgentAttachmentStore('https://workbench.example.test');
    const agent=loadOpenAgent(base,async(url,req)=>{
      const parsed=new URL(url);assert.equal(parsed.origin,'https://agent.example.test');assert.equal(req.method,'POST');
      const key=req.headers['X-Access-Key'],ts=req.headers['X-Timestamp'],nonce=req.headers['X-Nonce'];
      assert.equal(key,base.MAI_OPEN_ACCESS_KEY);assert.match(ts,/^\d{13}$/);assert.match(nonce,/^[0-9a-f]{32}$/);assert.ok(!nonces.has(nonce));nonces.add(nonce);
      const sha=createHash('sha256').update(req.body).digest('hex');
      const expect=createHmac('sha256',base.MAI_OPEN_SECRET_KEY).update(`POST\n${parsed.pathname}\n${key}\n${ts}\n${nonce}\n${sha}`).digest('hex');
      assert.equal(req.headers['X-Signature'],expect);assert.ok(!req.body.includes(base.MAI_OPEN_SECRET_KEY));assert.ok(!Object.values(req.headers).includes(base.MAI_OPEN_SECRET_KEY));
      const body=JSON.parse(req.body);assert.equal(body.third_party_id,base.MAI_OPEN_THIRD_PARTY_ID);
      requests.push(body);
      if(parsed.pathname==='/api/open/demand/create'){
        creates++;assert.match(body.biz_user_id,/^iw_[0-9a-f]{40}$/);assert.equal(body.sync,false);assert.equal(body.stream_output,false);
        assert.equal(body.display_name,undefined);assert.equal(body.ext,undefined);
        if(body.attachments){
          assert.equal(body.attachments.length,1);
          const {file_url,file_name,mime_type}=body.attachments[0],source=new URL(file_url);
          assert.equal(source.origin,'https://workbench.example.test');assert.equal(file_name,'合成资料.txt');assert.equal(mime_type,'text/plain');
          assert.match(body.content,/用户问题/);assert.match(body.content,/请简要说明这份附件的内容/);
          downloadPath=source.pathname;
          const download=await fetch(`http://127.0.0.1:${listener.address().port}`+downloadPath);
          assert.equal(download.status,200);assert.equal(download.headers.get('cache-control'),'private, no-store');assert.equal(await download.text(),'合成正文：编号 A-42');
        }
        if(body.content==='测试拒绝')return response(null,40003,401);
        return response({session_code:body.session_code||'REMOTE_SESSION_'+next,demand_id:next++});
      }
      assert.equal(parsed.pathname,'/api/open/demand/query');
      const count=(counts.get(body.demand_id)||0)+1;counts.set(body.demand_id,count);
      const identity={session_code:body.session_code,demand_id:body.demand_id};
      if(count===1)return response({...identity,status:10,finished:false});
      if(body.demand_id===101)return response({...identity,status:90,finished:true,error_message:'UPSTREAM_RAW_ERROR'});
      return response({...identity,status:20,finished:true,result_summary:'远端文本结果',actions:[{action_name:'thinking',action_detail:{execution_result:'NO_TRACE'}}],outputs:[{output_detail:{view_url:'https://agent.example.test/?token=NO_FILE_TOKEN'}}]});
    });
    listener=createApp(db,{openAgent:agent,agentAttachments:attachments}).listen(0,'127.0.0.1');await once(listener,'listening');
    const root=`http://127.0.0.1:${listener.address().port}/api`;
    async function request(path,token,body,status=200){
      const headers={};if(token)headers.Authorization='Bearer '+token;
      const payload=body instanceof FormData?body:body?JSON.stringify(body):undefined;
      if(body&&!(body instanceof FormData))headers['content-type']='application/json';
      const r=await fetch(root+path,{method:body?'POST':'GET',headers,body:payload});const data=await r.json();
      assert.equal(r.status,status,JSON.stringify(data));return data;
    }
    const alice=(await request('/login',null,{login:'alice',password:pass})).token,bob=(await request('/login',null,{login:'bob',password:pass})).token;
    assert.deepEqual(await request('/agent/settings',alice),{mode:'open',attachments:true});
    const started=await request('/agent/chat',alice,{text:'首轮中文',session_code:'客户端注入',attachments:[{file_url:'https://ignored.example.test'}]},202);
    assert.deepEqual(Object.keys(started).sort(),['conversation_id','mode','status']);assert.equal(started.status,'running');assert.equal(requests[0].session_code,undefined);
    const cid=started.conversation_id;
    await request('/agent/chat/status',bob,{conversation_id:cid},404);
    await request('/agent/chat',alice,{text:'不应新建任务',conversation_id:cid},409);
    const status=()=>request('/agent/chat/status',alice,{conversation_id:cid});
    assert.equal((await status()).status,'running');assert.deepEqual(await status(),{status:'completed',reply:'远端文本结果'});assert.deepEqual(await status(),{status:'idle'});
    assert.deepEqual((await request('/conversations/'+cid,alice)).map(x=>x.content),['首轮中文','远端文本结果']);
    await request('/agent/chat',alice,{text:'续聊',conversation_id:cid},202);
    assert.equal(requests[3].session_code,'REMOTE_SESSION_100');assert.equal(requests[3].biz_user_id,requests[0].biz_user_id);
    await status();assert.match((await status()).reply,/中断/);
    const fail=await request('/agent/chat',alice,{text:'测试拒绝',conversation_id:cid});assert.equal(fail.status,'failed');assert.doesNotMatch(fail.reply,/40003|test-access/);
    const p=await request('/projects',alice,{name:'不得发送的台账',company_name:'测试投资主体',industry:'装备制造',origin_city:'株洲',source_type:'主动挖掘',invest_amount:1},201);
    const local=await request('/agent/chat',alice,{text:'这个项目要上哪个会？',context:{project_id:p.id}});assert.equal(local.mode,'rules');assert.match(local.reply,/内部决策/);
    const localFollow=await request('/agent/chat',alice,{conversation_id:local.conversation_id,text:'再查一次决策'});assert.equal(localFollow.mode,'rules');assert.match(localFollow.reply,/内部决策/);
    assert.equal((await request('/conversations',alice)).find(x=>x.id===local.conversation_id).project_id,String(p.id));
    assert.equal(creates,3);assert.equal(requests[0].attachments,undefined);assert.equal(JSON.stringify(requests).includes('不得发送的台账'),false);
    const form=(id,q='')=>{const f=new FormData();f.append('attachment',new Blob(['合成正文：编号 A-42']),'合成资料.txt');f.append('text',q);if(id)f.append('conversation_id',id);return f;};
    await request('/agent/chat',alice,form(local.conversation_id),409);
    await request('/agent/chat',bob,form(cid),404);
    const sent=await request('/agent/chat',alice,form(undefined,'请简要说明这份附件的内容，并给出编号'),202);
    assert.ok(downloadPath);assert.equal((await fetch(root.replace(/\/api$/,'')+downloadPath)).status,404);
    const statusFor=()=>request('/agent/chat/status',alice,{conversation_id:sent.conversation_id});
    assert.equal((await statusFor()).status,'running');assert.match((await statusFor()).reply,/入库结果未独立核实/);
    const history=await request('/conversations/'+sent.conversation_id,alice);
    assert.match(history[0].content,/合成资料\.txt/);assert.equal(history[0].data.open,undefined);
    assert.doesNotMatch(JSON.stringify(history),/open-attachment|REMOTE_SESSION_/);
    const invalid=new FormData();invalid.append('attachment',new Blob(['不是真正的 PDF']),'无效.pdf');
    await request('/agent/chat',alice,invalid,400);
    await request('/agent/chat',null,form(),401);
    const fileOnly=await request('/agent/chat',alice,form(),202);
    const fileOnlyHistory=await request('/conversations/'+fileOnly.conversation_id,alice);
    assert.equal(fileOnlyHistory[0].content,'附件：合成资料.txt');
    assert.equal(creates,5);
  }finally{if(listener)await new Promise(r=>listener.close(r));await db0.close();}
});

test('临时附件只允许受控格式、短时访问和有限内存',()=>{
  assert.throws(()=>createAgentAttachmentStore('http://host.example'),/HTTPS/);
  assert.equal(validateAgentFile({originalname:'无效.pdf',buffer:Buffer.from('not pdf')}),null);
  const file=validateAgentFile({originalname:'测试.txt',buffer:Buffer.from('0123')});
  let time=0;
  const store=createAgentAttachmentStore('https://host.example',{now:()=>time,ttl:1000,maxBytes:4});
  const item=store.stage(file),[, ,key,alias]=new URL(item.attachment.file_url).pathname.split('/');
  assert.equal(store.get(key,alias),file);assert.equal(store.get(key,'bad.txt'),null);assert.equal(store.stage(file),null);
  time=1001;assert.equal(store.get(key,alias),null);store.stage(file).release();
});
