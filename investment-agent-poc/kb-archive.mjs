// 平台知识库归档适配器与后台 Worker。
// 平台契约以目标环境确认结果为准：接口路径、Multipart 字段、成功判定均可通过环境变量覆盖。
import {createHash} from 'node:crypto';
import {tx} from './db.mjs';
const first=async(db,sql,args=[])=>(await db.query(sql,args)).rows[0];

export const MAX_KB_BYTES=5*1024*1024;
export const KB_EXTENSIONS=['.md','.docx','.pdf'];
export const KB_MIME={'.md':'text/markdown','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.pdf':'application/pdf'};

const fail=(reason,message,extra={})=>Object.assign(new Error(message),{reason,...extra});

export function sanitizeFileName(name){
  let value=String(name||'').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim();
  value=value.replace(/^\.+/,'').slice(0,180);
  if(!value)throw fail('invalid','文件名无效');
  return value;
}
export function fileExtension(name){
  const m=/\.[A-Za-z0-9]+$/.exec(String(name||''));
  return m?m[0].toLowerCase():'';
}
export function fileNameKey(name,caseInsensitive=false){
  const value=String(name||'').normalize('NFC').trim();
  const index=value.lastIndexOf('.');
  const normalized=index>0?value.slice(0,index)+value.slice(index).toLowerCase():value;
  return caseInsensitive?normalized.toLowerCase():normalized;
}

async function readJson(response,max=2*1024*1024){
  if(!response.body)throw fail('contract','知识库接口返回空响应');
  const reader=response.body.getReader();const chunks=[];let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.length;if(size>max){void reader.cancel().catch(()=>{});throw fail('contract','知识库接口返回内容过大');}
      chunks.push(Buffer.from(value));
    }
  }finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail('contract','知识库接口返回非 JSON');}
}
const businessCode=body=>body&&typeof body.code!=='undefined'?Number(body.code):null;
const businessOk=body=>{const code=businessCode(body);return code===null||code===0||code===200;};

export function loadKbArchive(env=process.env,{fetcher=fetch}={}){
  const base=env.MAI_KB_BASE_URL, kb=env.MAI_KB_ID, token=env.MAI_KB_TOKEN;
  if(!base&&!kb&&!token)return null;
  if(!base||!kb||!token)throw new Error('知识库归档配置不完整（MAI_KB_BASE_URL / MAI_KB_ID / MAI_KB_TOKEN）');
  let url;try{url=new URL(base);}catch{throw new Error('知识库接入地址无效');}
  const allowHttp=env.MAI_KB_ALLOW_HTTP==='1';
  if(!(url.protocol==='https:'||(allowHttp&&url.protocol==='http:'))||url.username||url.password||url.search||url.hash||!['/',''].includes(url.pathname))throw new Error('知识库接入只允许服务根地址的 HTTPS 地址；测试环境 HTTP 需设置 MAI_KB_ALLOW_HTTP=1');
  if(!/^[\w.-]{1,100}$/.test(kb))throw new Error('MAI_KB_ID 格式无效');
  if(!/^[\x21-\x7e]{1,512}$/.test(token))throw new Error('MAI_KB_TOKEN 格式无效');

  const origin=url.origin;
  const listPath=(env.MAI_KB_LIST_PATH||'/api/knowledge-base/{kb}/items').replace('{kb}',encodeURIComponent(kb));
  const uploadPath=(env.MAI_KB_UPLOAD_PATH||'/api/knowledge-base/{kb}/items/upload').replace('{kb}',encodeURIComponent(kb));
  const fileField=env.MAI_KB_FILE_FIELD||'file';
  const pageSize=Math.max(1,Math.min(200,Number(env.MAI_KB_PAGE_SIZE||50)));
  const maxPages=Math.max(1,Math.min(200,Number(env.MAI_KB_MAX_PAGES||50)));
  const caseInsensitive=env.MAI_KB_NAME_INSENSITIVE==='1';
  let extra={};
  if(env.MAI_KB_EXTRA_FIELDS){try{extra=JSON.parse(env.MAI_KB_EXTRA_FIELDS);}catch{throw new Error('MAI_KB_EXTRA_FIELDS 不是合法 JSON');}}
  const auth={Authorization:`Bearer ${token}`};
  const timeout=Number(env.MAI_KB_TIMEOUT_MS||20000);

  async function getListPage(page){
    const target=new URL(origin+listPath);
    target.searchParams.set('page',String(page));
    target.searchParams.set('page_size',String(pageSize));
    let response;
    try{response=await fetcher(target,{headers:auth,redirect:'error',signal:AbortSignal.timeout(timeout)});}
    catch{throw fail('network','知识库列表请求失败');}
    if(response.status===401||response.status===403)throw fail('auth','知识库列表凭据无效或权限不足',{status:response.status});
    if(!response.ok)throw fail('network',`知识库列表返回 HTTP ${response.status}`,{status:response.status});
    const body=await readJson(response);
    if(!businessOk(body))throw fail(businessCode(body)===401||businessCode(body)===403?'auth':'contract',`知识库列表业务码 ${businessCode(body)}`);
    const data=body.data??body;
    const items=Array.isArray(data?.items)?data.items:Array.isArray(data?.list)?data.list:Array.isArray(data)?data:null;
    if(!items)throw fail('contract','知识库列表返回格式无法识别');
    return {items,data};
  }

  return {
    origin,
    fileKey:name=>fileNameKey(name,caseInsensitive),
    async listNames(){
      const names=[];
      for(let page=1;page<=maxPages;page++){
        const {items,data}=await getListPage(page);
        for(const item of items){
          const name=item?.name??item?.file_name??item?.filename??item?.title;
          if(typeof name==='string'&&name)names.push(name);
        }
        const declared=data?.total_pages??data?.pages??(data?.total?Math.ceil(Number(data.total)/pageSize):null);
        if(declared){if(page>=Number(declared))break;}
        else if(items.length<pageSize)break;
        if(!items.length)break;
      }
      return names;
    },
    async listItems(){
      const {items}=await getListPage(1);
      return items.map(item=>{
        const name=item?.name??item?.file_name??item?.filename??item?.title??'';
        return {
          name:typeof name==='string'?name:'',
          status:item?.upload_status_label??item?.status_label??'',
          fileType:item?.file_type??'',
          createdAt:item?.created_at??item?.uploaded_at??''
        };
      }).filter(x=>x.name);
    },
    async upload({name,bytes,mime}){
      const form=new FormData();
      form.append(fileField,new Blob([bytes],{type:mime||'application/octet-stream'}),name);
      for(const [key,value] of Object.entries(extra||{}))form.append(key,String(value));
      let response;
      try{response=await fetcher(origin+uploadPath,{method:'POST',headers:auth,body:form,redirect:'error',signal:AbortSignal.timeout(Math.max(timeout,60000))});}
      catch{throw fail('upload_unknown','知识库上传网络异常，结果待核对');}
      if(response.status===401||response.status===403)throw fail('auth','知识库上传凭据无效或权限不足',{status:response.status});
      if(response.status>=500)throw fail('upload_unknown',`知识库上传返回 HTTP ${response.status}，结果待核对`,{status:response.status});
      if(!response.ok)throw fail('rejected',`知识库上传被拒绝（HTTP ${response.status}）`);
      const body=await readJson(response);
      if(!businessOk(body))throw fail('rejected',`知识库上传业务码 ${businessCode(body)}`);
      const data=body.data??body;
      if(data&&typeof data.succeeded_count!=='undefined'&&Number(data.succeeded_count)!==1)throw fail('rejected','知识库上传未返回单文件成功');
      const itemId=data?.item_id??data?.id??data?.file_id??data?.items?.[0]?.id??null;
      // 平台上传为异步解析：成功时可能尚无 item_id（parse_status=processing），以 success/accepted/status 判定。
      const accepted=Boolean(data&&(data.success===true||data.accepted===true||data.status===2||data.parse_status==='processing'));
      if(itemId!==null&&itemId!==undefined)return {itemId:String(itemId)};
      if(accepted)return {itemId:''};
      throw fail('upload_unknown','知识库上传响应缺少文件标识，结果待核对');
    }
  };
}

const RECEIPT={
  queued:fileName=>`收到《${fileName}》，正在存入知识库。`,
  stored:fileName=>`✅ 已存入知识库\n《${fileName}》\n平台正在解析，解析完成后可提问。`,
  duplicate:fileName=>`知识库已有同名文件《${fileName}》，本次未覆盖或重复上传。若是新版，请改名后重新提交。`,
  retry_pending:fileName=>`《${fileName}》已暂存，暂未入库；恢复后将尝试补传。`,
  reconcile_pending:fileName=>`《${fileName}》上传结果待核对，请稍后查看或联系管理员。`,
  failed:fileName=>`《${fileName}》未存入知识库。请检查格式或联系管理员后重新提交。`
};
const receiptText=(status,fileName)=> (RECEIPT[status]||RECEIPT.failed)(fileName);

async function settle(db,job,status,{itemId=null,error=null,nextAt=null}={}){
  await tx(db,async c=>{
    const clear=['stored','duplicate','failed'].includes(status);
    await c.query(`UPDATE kb_archive_job SET status=$1,platform_item_id=COALESCE($2,platform_item_id),last_error=$3,next_at=COALESCE($4,next_at),updated_at=now()${clear?',file_data=NULL,text_content=NULL':''} WHERE id=$5`,[status,itemId,error?String(error).slice(0,280):null,nextAt,job.id]);
    if(job.receipt_status!==status){
      await c.query("INSERT INTO message(conversation_id,role,content,data) VALUES($1,'assistant',$2,$3)",[job.conversation_id,receiptText(status,job.file_name),{system:'kb_archive',job_ref:String(job.id),status,file_name:job.file_name}]);
      await c.query('UPDATE kb_archive_job SET receipt_status=$1 WHERE id=$2',[status,job.id]);
    }
  });
}

// 处理一条归档任务；返回 true 表示本轮领取并处理了任务。
export async function processKbArchive(db,adapter){
  if(!adapter)return false;
  const job=await tx(db,async c=>{
    const row=await first(c,"SELECT * FROM kb_archive_job WHERE status IN ('queued','retry_pending') AND next_at<=now() ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1");
    if(!row)return null;
    await c.query("UPDATE kb_archive_job SET status='running',attempts=attempts+1,updated_at=now() WHERE id=$1",[row.id]);
    return {...row,attempts:row.attempts+1};
  });
  if(!job)return false;
  try{
    const names=await adapter.listNames();
    if(names.some(name=>adapter.fileKey(name)===job.norm_name)){await settle(db,job,'duplicate');return true;}
    const bytes=job.kind==='file'?(job.file_data?Buffer.from(job.file_data):null):Buffer.from(job.text_content||'','utf8');
    if(!bytes||!bytes.length){await settle(db,job,'failed',{error:'暂存内容缺失'});return true;}
    const out=await adapter.upload({name:job.file_name,bytes,mime:job.mime||''});
    await settle(db,job,'stored',{itemId:out.itemId});
  }catch(e){
    let status='retry_pending';
    if(e.reason==='upload_unknown')status='reconcile_pending';
    else if(['rejected','contract','invalid'].includes(e.reason))status='failed';
    if(status==='retry_pending'&&job.attempts>=5)status='failed';
    const delay=Math.min(300000,Math.pow(3,job.attempts)*15000);
    await settle(db,job,status,{error:e.message,nextAt:new Date(Date.now()+delay)});
  }
  return true;
}
