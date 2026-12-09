import {test} from 'node:test';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {chromium} from 'playwright-core';
import {migrate,hashPassword} from './db.mjs';
import {createApp} from './server.mjs';
import {createAgentAttachmentStore} from './agent-attachments.mjs';

test('浏览器发送附件和问题并展示未核实的归档状态',async()=>{
  const engine=new PGlite();await engine.waitReady;
  let browser,server;
  try{
    const query=(sql,args)=>!args&&sql.startsWith('CREATE TABLE user_group')?engine.exec(sql):engine.query(sql,args);
    const db={query,connect:async()=>({query,release(){}})};
    await migrate(db);
    const pass='browser-attachment-test-only';
    await db.query("INSERT INTO user_group(name) VALUES('附件测试组')");
    await db.query("INSERT INTO app_user(login,name,group_id,role,password_hash) VALUES('file-lead','附件测试账号',1,'lead',$1)",[hashPassword(pass)]);
    let sent;
    const openAgent={binding:'browser-file-test',start:async params=>{sent=params;return {session:'fixture-session',demand:1};},query:async()=>({status:'completed',reply:'合成答复'})};
    server=createApp(db,{openAgent,agentAttachments:createAgentAttachmentStore('https://workbench.example.test')}).listen(0,'127.0.0.1');
    await once(server,'listening');
    browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true});
    const p=await browser.newPage();
    await p.goto('http://127.0.0.1:'+server.address().port);
    await p.getByLabel('账号').fill('file-lead');await p.getByLabel('密码').fill(pass);await p.getByRole('button',{name:'登录'}).click();
    await p.locator('#archive-input').setInputFiles({name:'合成资料.txt',mimeType:'text/plain',buffer:Buffer.from('编号 A-42')});
    await p.getByText(/点击发送会交给智能体/).waitFor();
    await p.locator('#ask').fill('材料中的编号是什么？');
    await p.getByRole('button',{name:'发送',exact:true}).click();
    await p.getByText(/入库结果未独立核实/).waitFor();
    assert.equal(sent.attachment.file_name,'合成资料.txt');assert.match(sent.question,/材料中的编号是什么/);
    await p.reload();await p.getByText(/合成答复/).waitFor();
  }finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await engine.close();}
});

test('浏览器登录、建档、刷新持久化、编辑留痕',async()=>{
  const engine=new PGlite();await engine.waitReady;
  let browser,server;
  try {
    const query=(sql,args)=>!args&&sql.startsWith('CREATE TABLE user_group')?engine.exec(sql):engine.query(sql,args);
    const db={query,connect:async()=>({query,release(){}})};
    await migrate(db);
    const pass='browser-smoke-test-only';
    await db.query("INSERT INTO user_group(name) VALUES('浏览器测试组')");
    await db.query("INSERT INTO app_user(login,name,group_id,role,password_hash) VALUES('browser-lead','浏览器组长',1,'lead',$1)",[hashPassword(pass)]);
    server=createApp(db).listen(0,'127.0.0.1');await once(server,'listening');
    browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true});
    const p=await browser.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto('http://127.0.0.1:'+server.address().port);
    await p.getByLabel('账号').fill('browser-lead');await p.getByLabel('密码').fill(pass);await p.getByRole('button',{name:'登录'}).click();
    await p.getByRole('link',{name:'项目面板'}).click();await p.getByRole('button',{name:'新建项目'}).click();
    await p.getByLabel('项目名称',{exact:true}).fill('浏览器联调专用项目');
    await p.getByLabel('投资主体',{exact:true}).fill('联调主体');
    await p.getByLabel('来源城市').fill('株洲');await p.getByLabel('投资额（亿元）').fill('2.50');
    await p.getByRole('button',{name:'保存',exact:true}).click();
    await p.getByText('决策路径',{exact:true}).waitFor();await p.getByText('重点项目',{exact:true}).waitFor();await p.getByText('草稿',{exact:true}).waitFor();
    await p.reload();await p.locator('.ptitle').filter({hasText:'浏览器联调专用项目'}).waitFor();
    await p.getByRole('button',{name:'编辑',exact:true}).click();
    await p.getByLabel('投资额（亿元）').fill('5');await p.getByLabel('变更原因').fill('浏览器验证审计');await p.getByRole('button',{name:'保存',exact:true}).click();
    await p.getByText('重大项目',{exact:true}).waitFor();
    await p.getByRole('link',{name:'记录',exact:true}).click();
    await p.getByRole('button',{name:'字段变更'}).click();await p.getByText('落库结果',{exact:true}).waitFor();
    await p.getByRole('button',{name:'关闭',exact:true}).click();
    await p.getByRole('link',{name:'项目对话'}).click();await p.locator('#ask').fill('这个项目要上哪个会？');
    await p.getByRole('button',{name:'发送',exact:true}).click();await p.getByText(/当前环节：联席会/).waitFor();
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();if(server)await new Promise(r=>server.close(r));await engine.close();
  }
});
