import {parseArgs} from 'node:util';
import {once} from 'node:events';
import {PGlite} from '@electric-sql/pglite';
import {migrate} from './db.mjs';
import {seedDemo} from './seed.mjs';
import {loadKbArchive,processKbArchive} from './kb-archive.mjs';
import {createApp,processReport} from './server.mjs';

const {values}=parseArgs({options:{host:{type:'string'},port:{type:'string'}}});
const port=Number(values.port??process.env.PORT??3000);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('预览端口无效');
const engine=new PGlite();
await engine.waitReady;
// Serialize operations so a single in-process connection cannot interleave transactions.
let gate=Promise.resolve();
function acquire(){let release;const next=new Promise(r=>{release=r;});const prior=gate;gate=prior.then(()=>next);return prior.then(()=>release);}
const query=(sql,params)=>params===undefined&&sql.startsWith('CREATE TABLE user_group')?engine.exec(sql):engine.query(sql,params);
const db={
  async query(...args){const release=await acquire();try{return await query(...args);}finally{release();}},
  async connect(){const release=await acquire();return {query,release};}
};
await migrate(db);
// 演示种子：3 个分局、12 名成员、10 条项目及其会议/材料/待办/知识库记录。
const demoUser=await seedDemo(db);
const kbArchive=loadKbArchive();
const app=createApp(db,{openAgent:null,demoUser,dashboardTarget:60,kbArchive});
const server=app.listen(port,values.host??'127.0.0.1');
await once(server,'listening');
let busy=false;
const worker=setInterval(async()=>{
  if(busy)return;
  busy=true;try{await processReport(db);}catch(e){console.error('演示报告任务执行失败',e.message);}finally{busy=false;}
},1000);
const kbWorker=setInterval(()=>processKbArchive(db,kbArchive).catch(e=>console.error('演示知识库归档失败',e.message)),2000);
console.log(`招商工作台全栈演示已启动 · 端口 ${port} · 内存数据库 · 已载入 10 条演示项目 · 本地规则问答`);
function stop(){clearInterval(worker);clearInterval(kbWorker);server.close(async()=>{const release=await acquire();try{await engine.close();}finally{release();}});}
process.once('SIGTERM',stop);process.once('SIGINT',stop);
