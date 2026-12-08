import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {loadKbArchive} from './kb-archive.mjs';

let adapter;
try{adapter=loadKbArchive();}catch(e){console.error('知识库配置无效：'+e.message);process.exit(1);}
if(!adapter){console.error('未配置知识库归档：请设置 MAI_KB_BASE_URL / MAI_KB_ID / MAI_KB_TOKEN');process.exit(1);}
try{
  const names=await adapter.listNames();
  console.log(`知识库列表读取成功：共 ${names.length} 个文件`);
  for(const name of names.slice(0,10))console.log(' - '+name);
  const at=process.argv.indexOf('--upload');
  if(at>=0){
    const file=process.argv[at+1];
    if(!file)throw Object.assign(new Error('--upload 后需要文件路径'),{reason:'invalid'});
    const bytes=await readFile(file);
    const out=await adapter.upload({name:path.basename(file),bytes});
    console.log(`上传成功：${path.basename(file)} → ${out.itemId}`);
  }
}catch(e){
  console.error('检查失败：'+(e.reason?`[${e.reason}] `:'')+e.message);
  process.exit(1);
}
