// 演示用种子数据：只写入虚构项目与账号，供 `npm run dev` 的全栈演示入口使用。
// 内存数据库每次启动都是全新的，因此这里不做幂等判断；请勿对正式库执行本文件。
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {hashPassword,tx,pool} from './db.mjs';
import {category} from './rules.mjs';

const GROUPS=[
  ['新能源分局',[['ny-liming','李明','lead'],['ny-wangfang','王芳','member'],['ny-zhangwei','张伟','member'],['ny-liuyang','刘洋','member']]],
  ['装备制造分局',[['zb-chenjing','陈静','lead'],['zb-zhoutao','周涛','member'],['zb-huanglei','黄磊','member'],['zb-xuqian','徐倩','member']]],
  ['新材料分局',[['xc-zhaomin','赵敏','lead'],['xc-sunjie','孙杰','member'],['xc-wudi','吴迪','member'],['xc-zhengshuang','郑爽','member']]]
];

const MATERIALS=[
  ['PROJECT_PROPOSAL','项目建议书'],
  ['DIRECTOR_REPORT','项目情况汇报（主任会）'],
  ['INVEST_AGREEMENT','投资合作协议（初稿）'],
  ['FAIR_REVIEW','公平竞争审查表'],
  ['CONTRACT_APPROVAL','合同审批表'],
  ['MEETING_ACCESS','过会接入表']
];

// 10 个项目：字段口径与原型一致（亿元 / 亩 / 五阶段），决策层级由 rules.mjs 计算。
const PROJECTS=[
  {name:'湖南中储新能源储能系统项目',company:'湖南中储新能源有限公司',industry:'新能源',origin:'长沙',recommend:'领导推荐',
   invest:1.28,land:18,fund:false,stage:'深入沟通',days:12,owner:'ny-wangfang',
   policy:'设备投资补贴 10%、市级储能项目奖励 3%',site:'标准厂房 8000 ㎡，层高 7.5m 以上',scene:'园区光储充一体化示范场景',
   applyEntity:'湖南中储新能源有限公司',contacts:['现场考察麓谷智造园 B3 栋，企业对承重提出疑问，已当面答复','电话沟通上下游配套，希望园区开放储能示范场景'],
   materials:['PROJECT_PROPOSAL','DIRECTOR_REPORT']},
  {name:'长沙精工智能装备基地',company:'长沙精工智能装备有限公司',industry:'装备制造',origin:'深圳',recommend:'部门推荐',
   invest:3.60,land:8,fund:false,stage:'上会',days:5,owner:'zb-zhoutao',
   policy:'首台（套）奖励 5%、技改设备投资补贴 8%',site:'装备制造产业园 A 区 6000 ㎡，层高 9m',scene:'园区智能产线改造示范',
   applyEntity:'长沙精工智能装备有限公司',contacts:['首次对接：确认订单与产能匹配，核心零部件自制率 65%','补交投资强度与税收测算'],
   materials:['PROJECT_PROPOSAL','DIRECTOR_REPORT','INVEST_AGREEMENT','FAIR_REVIEW']},
  {name:'麓谷新材料中试平台',company:'麓谷新材料中试平台有限公司',industry:'新材料',origin:'湘潭',recommend:'企业推荐',
   invest:0.86,land:0,fund:false,stage:'初步联系',days:21,owner:'xc-sunjie',
   policy:'中试设备投资 20% 补助（最高 300 万）',site:'新材料中试基地 3000 ㎡，承重 1200kg/㎡',scene:'园区新材料检测共享平台',
   applyEntity:'麓谷新材料中试平台有限公司',contacts:['电话确认中试放大计划与危化品许可进度'],
   materials:['PROJECT_PROPOSAL']},
  {name:'湘江储能电芯二期',company:'湘江储能电芯有限公司',industry:'新能源',origin:'长沙',recommend:'基金推荐',
   invest:6.20,land:0,fund:true,fundAmount:0.80,stage:'深入沟通',days:9,owner:'ny-zhangwei',
   policy:'新区新能源装备三年行动、省级先进储能奖励',site:'新能源产业园 2 号厂房 5000 ㎡，层高 9m',scene:'园区储能电站并网测试场景',
   applyEntity:'湘江储能电芯（湖南）有限公司（新设）',contacts:['现场对接基金方案：湘江产业基金拟跟投 0.8 亿元','确认租赁厂房与 2027 年一季度投产节奏'],
   materials:['PROJECT_PROPOSAL','DIRECTOR_REPORT']},
  {name:'湖南恒达精密制造',company:'湖南恒达精密制造有限公司',industry:'装备制造',origin:'株洲',recommend:'领导推荐',
   invest:0.42,land:9,fund:false,stage:'项目研判',days:18,owner:'zb-huanglei',
   policy:'市级智能装备首台（套）奖励',site:'标准厂房 B1 3000 ㎡，层高 7m',scene:'园区精密加工共享产线',
   applyEntity:'湖南恒达精密制造有限公司',contacts:[],materials:[]},
  {name:'中电科（长沙）智能传感项目',company:'中电科（长沙）智能传感有限公司',industry:'装备制造',origin:'北京',recommend:'部门推荐',
   invest:2.35,land:12,fund:false,stage:'上会',days:7,owner:'zb-xuqian',
   policy:'省级首台（套）保险补偿 80%、新区技改补贴',site:'麓谷重装厂房 12000 ㎡，层高 12m',scene:'园区智能传感中试场景',
   applyEntity:'中电科（长沙）智能传感有限公司',contacts:['央企配套资质核验完成，确认军工订单占比','补齐环评与能耗指标'],
   materials:['PROJECT_PROPOSAL','DIRECTOR_REPORT','INVEST_AGREEMENT','FAIR_REVIEW','CONTRACT_APPROVAL','MEETING_ACCESS'],
   meetings:['联席会']},
  {name:'湖南时代新材扩产项目',company:'株洲时代新材料科技股份有限公司',industry:'新材料',origin:'长沙',recommend:'企业推荐',
   invest:1.05,land:15,fund:false,stage:'初步联系',days:8,owner:'xc-wudi',
   policy:'新材料首批次应用保险补偿 80%',site:'危化品专用厂房 1500 ㎡，层高 7m',scene:'园区新材料检测共享平台',
   applyEntity:'株洲时代新材料科技股份有限公司',contacts:['首次联系：确认原料供应稳定性与三废处理方案'],
   materials:['PROJECT_PROPOSAL']},
  {name:'长沙比亚迪零部件配套基地',company:'长沙市比亚迪汽车零部件有限公司',industry:'装备制造',origin:'长沙',recommend:'基金推荐',
   invest:4.80,land:35,fund:false,stage:'签约投产',days:0,owner:'zb-chenjing',
   policy:'市级智能装备首台（套）奖励、园区租金减免',site:'购地 35 亩自建厂房，承重 2000kg/㎡',scene:'园区新能源汽车配套场景',
   applyEntity:'长沙市比亚迪汽车零部件有限公司',contacts:['签约前完成投资强度与税收贡献测算','签署投资合作协议（供地型）'],
   materials:['PROJECT_PROPOSAL','DIRECTOR_REPORT','INVEST_AGREEMENT','FAIR_REVIEW','CONTRACT_APPROVAL','MEETING_ACCESS'],
   meetings:['联席会','主任会']},
  {name:'湘投新能源集中式储能电站',company:'湖南湘投新能源有限公司',industry:'新能源',origin:'长沙',recommend:'领导推荐',
   invest:8.50,land:55,fund:true,fundAmount:1.20,stage:'上会',days:15,owner:'ny-liming',
   policy:'新区新能源装备三年行动第 3 条、市级储能奖励',site:'购地 55 亩，建设 100MW/200MWh 储能电站',scene:'区域电网调峰示范场景',
   applyEntity:'湘投新能源（湖南）有限公司（新设）',contacts:['现场踏勘选址，确认接入条件','基金方案已过投委会，待主任会一并审议'],
   materials:['PROJECT_PROPOSAL','DIRECTOR_REPORT','INVEST_AGREEMENT','FAIR_REVIEW','CONTRACT_APPROVAL'],
   meetings:['联席会','主任会','党工委']},
  {name:'长沙金鹰重工智能产线',company:'长沙金鹰重工有限公司',industry:'装备制造',origin:'岳阳',recommend:'部门推荐',
   invest:1.62,land:25,fund:false,stage:'深入沟通',days:26,owner:'zb-zhoutao',
   policy:'新区工业企业技术改造补贴 8%',site:'购地 25 亩，层高 12m 重装厂房',scene:'园区智能产线改造示范',
   applyEntity:'长沙金鹰重工有限公司',contacts:['第一次面谈确认用地价格区间','企业对投资强度条款提出异议，待复谈'],
   materials:['PROJECT_PROPOSAL','DIRECTOR_REPORT']}
];

const DAY=86400000;

export async function seedDemo(db){
  return tx(db,c=>seed(c));
}

async function seed(c,{password,ministerLogin='demo'}={}){
  const makeHash=password?()=>hashPassword(password):()=>hashPassword(randomBytes(24).toString('hex'));
  const users={};
  for(const [groupName,people] of GROUPS){
    const {rows:[group]}=await c.query('INSERT INTO user_group(name) VALUES($1) RETURNING id',[groupName]);
    for(const [login,name,role] of people){
      const {rows:[user]}=await c.query('INSERT INTO app_user(login,name,group_id,role,password_hash) VALUES($1,$2,$3,$4,$5) RETURNING id',[login,name,group.id,role,makeHash()]);
      users[login]={id:user.id,groupId:group.id,groupName};
    }
  }
  const {rows:[demo]}=await c.query('INSERT INTO app_user(login,name,role,password_hash) VALUES($1,$2,$3,$4) RETURNING id',[ministerLogin,'王局','minister',makeHash()]);
  const demoUser=demo.id;

  for(const [code,label] of MATERIALS){
    await c.query('INSERT INTO material_item(code,label,enabled) VALUES($1,$2,true) ON CONFLICT(code) DO UPDATE SET enabled=true',[code,label]);
  }

  const now=Date.now();
  for(const p of PROJECTS){
    const owner=users[p.owner];
    const createdAt=new Date(now-(p.days+40)*DAY);
    const stageAt=new Date(now-p.days*DAY);
    const formalAt=['深入沟通','上会','签约投产'].includes(p.stage)?stageAt:null;
    const sourceType=p.recommend==='领导推荐'?'领导交办':'主动挖掘';
    const fundAmount=p.fund?p.fundAmount:null;
    const {rows:[company]}=await c.query('INSERT INTO company(name) VALUES($1) RETURNING id',[p.company]);
    const {rows:[project]}=await c.query(`INSERT INTO project(name,company_id,industry,group_id,owner_id,created_by,source_type,recommend_by,origin_city,invest_amount,land_area,fund_flag,fund_amount,apply_entity,policy_need,site_need,scene_need,category,stage,created_at,updated_at,stage_at,formal_at)
      VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19,$20,$21) RETURNING id`,
      [p.name,company.id,p.industry,owner.groupId,owner.id,sourceType,p.recommend,p.origin,p.invest,p.land,p.fund,fundAmount,p.applyEntity,p.policy,p.site,p.scene,category(p.invest),p.stage,createdAt,stageAt,formalAt]);
    const pid=project.id;
    const at=days=>new Date(createdAt.getTime()+days*DAY);
    const event=(kind,reason,data,days,actor=owner.id)=>c.query('INSERT INTO project_event(project_id,kind,actor_id,reason,data,created_at) VALUES($1,$2,$3,$4,$5,$6)',[pid,kind,actor,reason,data,at(days)]);
    const stageIndex=['项目录入','项目研判','初步联系','深入沟通','上会','签约投产'].indexOf(p.stage);

    await event('建档','首次录入（演示种子）',{to:'项目录入'},0);
    if(stageIndex>=1)await event('状态流转','录入完成，进入项目研判',{from:'项目录入',to:'项目研判'},3);
    if(stageIndex>=2)await event('状态流转','研判报告确认，转入初步联系',{from:'项目研判',to:'初步联系'},6);
    if(p.contacts[0])await event('对接记录',p.contacts[0],{},12);
    if(p.contacts[1])await event('对接记录',p.contacts[1],{},18);
    if(stageIndex>=3)await event('状态流转','初步联系完成，确认入库',{from:'初步联系',to:'深入沟通'},20);
    if(stageIndex>=4)await event('状态流转','上会材料齐备，提报上会',{from:'深入沟通',to:'上会'},26);
    if(stageIndex>=5)await event('状态流转','签约完成，转入投产跟踪',{from:'上会',to:'签约投产'},32);

    for(const code of p.materials||[]){
      const label=(MATERIALS.find(([value])=>value===code)||[])[1]||code;
      await c.query('INSERT INTO project_material(project_id,code,file_name,file_data,updated_by) VALUES($1,$2,$3,$4,$5)',[pid,code,label+'-'+p.name+'.pdf',Buffer.from('演示文件：'+label+'（'+p.name+'）'),owner.id]);
    }
    for(const [index,level] of (p.meetings||[]).entries()){
      await c.query("INSERT INTO meeting(project_id,cycle,level,outcome,minutes,operator,held_at) VALUES($1,1,$2,'通过',$3,$4,$5)",[pid,level,'原则同意，按会议要求补充投资强度与税收测算后推进。',demoUser,at(27+index)]);
      await event('会议结论',`${level}通过：原则同意，按要求补充投资强度与税收测算`,{level,outcome:'通过'},27+index,demoUser);
    }
  }

  const tasks=[
    ['长沙精工智能装备基地','补齐「合同审批表」「过会接入表」两项上会材料',1],
    ['湘投新能源集中式储能电站','确认主任会与党工委会议排期',2],
    ['湘江储能电芯二期','跟踪湘江产业基金 0.8 亿元跟投方案',5],
    ['长沙金鹰重工智能产线','与投资方复谈用地价格与投资强度条款',7]
  ];
  for(const [name,title,due] of tasks){
    const {rows:[project]}=await c.query('SELECT id FROM project WHERE name=$1',[name]);
    if(project)await c.query('INSERT INTO task(project_id,owner_id,title,due_at) VALUES($1,$2,$3,current_date+$4::integer)',[project.id,demoUser,title,due]);
  }

  const files=[
    ['policy','新区新能源装备产业三年行动方案（2025）.pdf','新区 · 产业政策','含设备投资补贴条款','政策库演示文件'],
    ['policy','市级先进储能项目奖励办法.docx','市级 · 奖励办法','按固定资产投资 3% 奖励','政策库演示文件'],
    ['policy','园区载体租金减免细则.pdf','新区 · 载体政策','前两年租金减免 50%','政策库演示文件'],
    ['carrier','园区载体台账（2026-11）.xlsx','台账 · 全量','含面积、层高、承重','载体库演示文件'],
    ['carrier','麓谷智造园 B3 栋 载体信息表.xlsx','单体 · 8000 ㎡','承重 1500kg/㎡','载体库演示文件'],
    ['carrier','标准厂房租赁合同模板.docx','模板 · 合同','供地型与租赁型两版','载体库演示文件']
  ];
  for(const [lib,name,type,note,data] of files){
    await c.query('INSERT INTO knowledge_file(lib,name,type,note,file_data,uploader) VALUES($1,$2,$3,$4,$5,$6)',[lib,name,type,note,Buffer.from(data),demoUser]);
  }
  return demoUser;
}

// 直接执行 `node seed.mjs`：把同一套演示数据写入已迁移的正式 PostgreSQL（空库）。
// 仅用于本机演示/联调；账号密码来自 ACCOUNT_PASSWORD，不要写入仓库或对话。
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const password=process.env.ACCOUNT_PASSWORD;
  if(typeof password!=='string'||password.length<12||password.length>128||password.trim()!==password){
    throw Error('写入前请设置 ACCOUNT_PASSWORD（12–128 字符，无首尾空格）');
  }
  if(!process.env.DATABASE_URL)throw Error('请配置当前工程专用的 DATABASE_URL');
  const db=pool();
  try{
    const existing=(await db.query('SELECT count(*)::int AS n FROM project')).rows[0].n;
    if(existing>0)throw Error(`目标库已有 ${existing} 条项目，拒绝重复写入；请使用空库或先备份清理`);
    await tx(db,c=>seed(c,{password,ministerLogin:'minister'}));
    console.log('已写入本地演示数据：3 个分局、12 名成员、1 名部长（login=minister）、10 条项目及会议/材料/待办/知识库');
  }finally{await db.end();}
}

