import {pool,tx,hashPassword} from './db.mjs';
const [login,displayName,role,group]=process.argv.slice(2);
const {ACCOUNT_PASSWORD:password}=process.env;
if(!/^[a-zA-Z0-9_.-]{1,64}$/.test(login||'')||!displayName?.trim()||displayName.length>40||!['member','lead','ops','minister','executive','admin'].includes(role)||!password||password.length<12||password.length>128||password.trim()!==password||(['member','lead'].includes(role)&&!group?.trim())||(group?.length||0)>40){
  throw Error('用法：提供 ACCOUNT_PASSWORD（12–128 字符，无首尾空格），运行 npm run account -- <登录名> <显示名> <member|lead|ops|minister|executive|admin> [组名]');
}
const db=pool();
try { await tx(db,async c=>{
  if(group)await c.query('INSERT INTO user_group(name) VALUES($1) ON CONFLICT DO NOTHING',[group]);
  const r=await c.query('INSERT INTO app_user(login,name,role,group_id,password_hash) VALUES($1,$2,$3,(SELECT id FROM user_group WHERE name=$4),$5) RETURNING id',[login.toLowerCase(),displayName,role,group||null,hashPassword(password)]);
  await c.query("INSERT INTO audit_log(action,object_type,object_id,detail) VALUES('account.provision','user',$1,$2)",[r.rows[0].id,{role,source:'deployment_cli'}]);
});console.log('账号已创建'); } finally {await db.end();}
