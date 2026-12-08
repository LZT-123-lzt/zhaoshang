import {loadOpenAgent} from './agent-open.mjs';

const messages={
  40001:'接入标识不存在、已停用，或与 ACCESSKEY 不一致',
  40002:'ACCESSKEY 无效或已过期',
  40003:'签名错误：请检查 SecretKey 与服务器时钟',
  40004:'请求已过期：服务器时钟偏差超过 5 分钟',
  40005:'重复请求：Nonce 被重放',
  40006:'出口 IP 不在白名单：请将本机出口 IP 加入平台白名单',
  40007:'参数校验失败',
  40008:'任务不存在或无权访问',
  40009:'附件不符合要求',
  40010:'会话校验失败',
  40011:'任务状态不允许该操作'
};
const fail=message=>{console.error('检查失败：'+message);process.exit(1);};
const agent=loadOpenAgent();
if(!agent)fail('未检测到智能体接入配置，请先设置五项 MAI_OPEN_* 环境变量');
console.log('接入地址：'+agent.origin);
console.log('接入标识：'+process.env.MAI_OPEN_THIRD_PARTY_ID);
const started=Date.now();
try{
  await agent.query({session:'connectivity-check',demand:1});
  console.log('注意：探测请求被服务端接受，请人工核对返回数据');
}catch(e){
  const code=e.upstreamCode;
  if([40008,40010].includes(code))console.log(`鉴权、签名与白名单检查通过（${((Date.now()-started)/1000).toFixed(1)}s）`);
  else if(code)fail(messages[code]||`平台返回错误码 ${code}`);
  else fail(e.reason==='format'?'服务地址未返回 OpenAPI JSON，请核对 Base URL 是否为 OpenAPI 服务根地址':'网络不可达或请求超时');
}
const send=process.argv.indexOf('--send');
if(send<0)process.exit(0);
const question=(process.argv[send+1]||'').trim();
if(!question)fail('--send 后需要提供测试消息');
let last;
try{
  const t=Date.now();
  const created=await agent.start({userId:1,question,requestId:'check-'+t});
  console.log(`任务已创建（${((Date.now()-t)/1000).toFixed(1)}s），等待执行…`);
  for(let i=0;i<60;i++){
    const r=await agent.query(created);
    if(r.status==='completed'){console.log('智能体回复：'+r.reply.replace(/\s+/g,' ').slice(0,500));process.exit(0);}
    if(r.status==='failed')fail(r.reply);
    if(r.status!==last){console.log('状态：'+r.status);last=r.status;}
    await new Promise(resolve=>setTimeout(resolve,3000));
  }
  fail('等待超时：任务仍未结束，可稍后在平台查询');
}catch(e){
  const code=e.upstreamCode;
  fail(code?messages[code]||`平台返回错误码 ${code}`:e.reason==='format'?'服务返回格式异常':'网络错误：'+e.message);
}
