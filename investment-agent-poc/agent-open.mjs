import {createHash, createHmac, randomBytes} from 'node:crypto';

const PATHS={create:'/api/open/demand/create',query:'/api/open/demand/query'};
const TERMINAL=new Set([20,90,99]), ACTIVE=new Set([0,10,11,12,16]);
const hash=value=>createHash('sha256').update(value).digest('hex');
const configKeys=['MAI_OPEN_BASE_URL','MAI_OPEN_THIRD_PARTY_ID','MAI_OPEN_ACCESS_KEY','MAI_OPEN_SECRET_KEY','MAI_OPEN_INSTANCE'];
const error=(reason,code)=>Object.assign(new Error('智能体服务调用未成功'),{reason,upstreamCode:code});

export function signOpenRequest({path,accessKey,secretKey,timestamp,nonce,body}){
  return createHmac('sha256',secretKey).update(['POST',path,accessKey,timestamp,nonce,hash(body)].join('\n')).digest('hex');
}
function safeOrigin(value,allowHttp=false){
  let url;
  try{url=new URL(value);}catch{throw new Error('智能体接入需要有效的服务地址');}
  const protocolOk=url.protocol==='https:'||(allowHttp&&url.protocol==='http:');
  if(!protocolOk||url.username||url.password||url.search||url.hash||!['/','/api/open','/api/open/'].includes(url.pathname))throw new Error(allowHttp?'智能体接入地址无效（仅支持服务根地址或 /api/open 基址）':'智能体接入只允许 HTTPS 地址；POC 临时使用 HTTP 需显式设置 MAI_OPEN_ALLOW_HTTP=1');
  return url.origin;
}
async function readJson(response){
  if(!response.body||!/^application\/json\b/i.test(response.headers.get('content-type')||'')) throw error('format');
  const reader=response.body.getReader();let size=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1024*1024){void reader.cancel().catch(()=>{});throw error('format');}chunks.push(Buffer.from(value));}}
  finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw error('format');}
}
const refOk=d=>typeof d?.session_code==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(d.session_code)&&Number.isSafeInteger(d.demand_id)&&d.demand_id>0;

export function loadOpenAgent(env=process.env, fetcher=fetch){
  if(!configKeys.some(k=>env[k]))return null;
  if(!configKeys.every(k=>typeof env[k]==='string'&&env[k].trim()&&env[k]===env[k].trim()))throw new Error('智能体接入配置不完整');
  const [base,thirdPartyId,accessKey,secretKey,instance]=configKeys.map(k=>env[k]);
  const origin=safeOrigin(base,env.MAI_OPEN_ALLOW_HTTP==='1');
  if(!/^[\w.-]{1,128}$/.test(thirdPartyId)||!/^[\w.-]{1,128}$/.test(accessKey)||!/^[\x21-\x7e]{1,256}$/.test(secretKey)||!/^[\w.-]{8,128}$/.test(instance))throw new Error('智能体接入配置格式无效');
  const binding=hash(JSON.stringify([origin,thirdPartyId,instance]));
  const actor=userId=>'iw_'+hash(JSON.stringify([instance,userId])).slice(0,40);
  async function post(path,payload){
    const body=Buffer.from(JSON.stringify({third_party_id:thirdPartyId,...payload}),'utf8');
    const timestamp=String(Date.now()),nonce=randomBytes(16).toString('hex');
    const headers={'Content-Type':'application/json; charset=utf-8','X-Access-Key':accessKey,'X-Timestamp':timestamp,'X-Nonce':nonce,'X-Signature':signOpenRequest({path,accessKey,secretKey,timestamp,nonce,body})};
    let response,out;
    try{
      response=await fetcher(origin+path,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(12000)});
      out=await readJson(response);
    }catch(e){throw e.reason==='format'?e:error('network');}
    if(!response.ok||out?.code!==200||!out.data){const code=Number.isInteger(out?.code)?out.code:undefined;throw error('rejected',code);}
    return out.data;
  }
  return {
    binding,
    origin,
    async start({userId,question,session,requestId,attachment}){
      const out=await post(PATHS.create,{biz_user_id:actor(userId),content:question,biz_demand_id:requestId,sync:false,stream_output:false,...(session?{session_code:session}:{}),...(attachment?{attachments:[attachment]}:{})});
      if(!refOk(out)||(session&&out.session_code!==session))throw error('format');
      return {session:out.session_code,demand:out.demand_id};
    },
    async query({session,demand}){
      const out=await post(PATHS.query,{session_code:session,demand_id:demand});
      if(!refOk(out)||out.session_code!==session||out.demand_id!==demand||!(TERMINAL.has(out.status)||ACTIVE.has(out.status))||out.finished!==TERMINAL.has(out.status))throw error('format');
      if(!out.finished)return {status:'running'};
      if(out.status!==20)return {status:'failed',reply:out.status===90?'智能体任务已中断。':'智能体任务执行失败，请稍后重试。'};
      const summary=typeof out.result_summary==='string'?out.result_summary.trim():'', parts=Array.isArray(out.actions)?out.actions.filter(x=>x?.action_name==='text').map(x=>x.action_detail?.execution_result).filter(x=>typeof x==='string'):[];
      const reply=(summary||parts.join('\n').trim()||(out.outputs?.length?'智能体已完成，但当前工作台仅显示文本，不提供产出文件下载。':'智能体已完成，但没有返回文本答复。')).slice(0,16000);
      return {status:'completed',reply};
    }
  };
}
