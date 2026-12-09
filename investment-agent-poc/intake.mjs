// 从对话文本中抽取项目字段：只认文本里明确写出的信息。
// 识别不到就返回空值，绝不按注册资本、名称或默认值推测，避免捏造项目信息。
import {category} from './rules.mjs';

const CITY_NAMES=['长沙','株洲','湘潭','衡阳','邵阳','岳阳','常德','张家界','益阳','郴州','永州','怀化','娄底','湘西',
  '深圳','北京','上海','苏州','武汉','广州','东莞','佛山','杭州','南京','成都','西安','合肥','宁波','青岛','天津','重庆'];

const INDUSTRY_KEYWORDS={
  '新能源':['新能源','储能','电池','电芯','锂电','光伏','风电','氢能','充电桩','正极','负极','电解液','燃料电池','BMS'],
  '装备制造':['装备','智能装备','自动化','机器人','机床','产线','生产线','设备','机械','重工','零部件','智能制造','数控','传感','灯塔工厂','研发中心'],
  '新材料':['新材料','材料','合金','薄膜','碳','石墨烯','陶瓷','复合材料','线材','涂层','粉体','半导体']
};

const CUT_FIELDS=/(?:。|；|;|\s)+(?:负责人|项目内容|企业简介|公司简介|核心诉求|投资额|用地需求|项目来源|联系人)[:：]?[\s\S]*$/;
const INSTRUCTION=/^(?:帮我|请|麻烦|我要|我想|需要)?\s*(?:录入|新建|创建|添加|登记|补录|建个|建一个)/;
const QUESTION=/^(?:如何|怎么|怎样|哪些|哪个|能否|能不能|可以|是否|请问)/;
const TEMPLATE_KEYS=/项目名称|投资方|投资额|用地需求|核心诉求|自动分类/;

function parseAmount(raw,unit){
  const n=Number(raw);
  if(!Number.isFinite(n))return null;
  return Math.round((unit==='万'?n/10000:n)*100)/100;
}
function firstAmount(text,re){
  const m=re.exec(text);
  return m?parseAmount(m[1],m[2]):null;
}
function industryOf(text){
  let best=null,bestScore=0;
  for(const [industry,words] of Object.entries(INDUSTRY_KEYWORDS)){
    let score=0;
    for(const word of words){
      let from=0,hit=0;
      while((from=text.indexOf(word,from))>=0){hit++;from+=word.length;}
      score+=hit*word.length;
    }
    if(score>bestScore){best=industry;bestScore=score;}
  }
  return best;
}
function cityOf(text){
  const focused=/(?:注册地|注册在|注册于|总部位于|企业地址|所在地)[^。；;\n]{0,24}/.exec(text);
  for(const scope of [focused?.[0],text]){
    if(!scope)continue;
    let best=null,bestIndex=scope.length;
    for(const city of CITY_NAMES){
      const index=scope.indexOf(city);
      if(index>=0&&index<bestIndex){best=city;bestIndex=index;}
    }
    if(best)return best;
  }
  return null;
}
function cleanName(value){
  return String(value).replace(CUT_FIELDS,'').replace(/[，,。；;：:\s]+$/,'').trim();
}
function validName(value){
  const name=value.replace(/\s+/g,' ').trim();
  if(name.length<4||name.length>120)return '';
  if(/[？?]/.test(name))return '';
  if(INSTRUCTION.test(name)||TEMPLATE_KEYS.test(name)||QUESTION.test(name))return '';
  return name;
}

// 返回结构固定，未识别字段为 null（名称可能为空字符串）。
export function extractProject(text){
  const source=typeof text==='string'?text.trim():'';
  let name='';
  const labeled=/(?:项目名称|项目名)\s*[:：]\s*([^\n\r]{4,200})/.exec(source);
  if(labeled)name=validName(cleanName(labeled[1]));
  if(!name){
    const guessed=/([\u4e00-\u9fa5A-Za-z0-9（）()·]{4,60}?(?:项目|基地|中心|平台|工厂|产线|电站|产业园))/.exec(source);
    if(guessed)name=validName(cleanName(guessed[1]));
  }

  const companyMatch=/([\u4e00-\u9fa5A-Za-z0-9（）()·]{2,40}?(?:股份有限公司|有限责任公司|集团有限公司|有限公司))/.exec(source);
  const company=companyMatch?companyMatch[1]:null;
  const applier=/(?:实施主体|项目公司)\s*[:：]\s*([^\n，,。；;]{2,60})/.exec(source);

  const invest=firstAmount(source,/(?:合同)?投资(?:额|总额)[^0-9\n]{0,14}?(\d+(?:\.\d{1,2})?)\s*(亿|万)?元?/)
    ??firstAmount(source,/(?:总投资|拟投资|计划投资|投资规模)[^\d\n]{0,14}?(\d+(?:\.\d{1,2})?)\s*(亿|万)?元?/);

  const landMatch=/(\d+(?:\.\d{1,2})?)\s*亩/.exec(source);
  const landArea=landMatch?Math.round(Number(landMatch[1])*100)/100:0;

  const areaMatch=/(\d+(?:\.\d{1,2})?)\s*(?:平方米|㎡|平米)/.exec(source);
  let siteNeed=null;
  if(landArea>0)siteNeed=`购置约 ${landArea} 亩工业用地`;
  else if(areaMatch)siteNeed=`${/租赁|租用|租/.test(source)?'租赁':'使用'}约 ${areaMatch[1]} 平方米场地`;

  const needsText=/(?:核心诉求|诉求)[^\n:：]{0,12}[:：]\s*([^\n]{0,400})/.exec(source)?.[1]||'';
  const clauses=needsText.split(/[；;。]|，(?=并|同时|以及|还)/).map(s=>s.replace(/^(?:并|同时|以及|还)/,'').trim()).filter(Boolean);
  const policyNeed=clauses.find(c=>/(补贴|政策|奖励|人才|落户|税收|租金|扶持)/.test(c))||null;
  const sceneNeed=clauses.find(c=>/(场景|医院|临床|对接|示范|试点)/.test(c))||null;

  const explicitCategory=/(?:项目分类|分类)\s*[:：]\s*(一类|二类|三类)/.exec(source)?.[1]||null;

  const fundA=/(?:股权|基金|融资|跟投|增资)[^\d\n]{0,10}(\d+(?:\.\d{1,2})?)\s*(亿|万)?元?/.exec(source);
  const fundB=/(\d+(?:\.\d{1,2})?)\s*(亿|万)?元?的?(?:股权|基金|融资|跟投)/.exec(source);
  const fundAmount=fundA?parseAmount(fundA[1],fundA[2]):fundB?parseAmount(fundB[1],fundB[2]):null;

  const ownerMatch=/负责人\s*[:：]\s*([\u4e00-\u9fa5]{2,4})/.exec(source);
  const ownerName=ownerMatch?ownerMatch[1]:null;

  return {
    name,
    company,
    applyEntity:applier?applier[1].trim():null,
    industry:industryOf(source),
    origin_city:cityOf(source),
    invest_amount:invest,
    land_area:landArea,
    fund_flag:fundAmount!==null&&fundAmount>0,
    fund_amount:fundAmount!==null&&fundAmount>0?fundAmount:null,
    category:explicitCategory??(invest===null?null:category(invest)),
    policy_need:policyNeed,
    site_need:siteNeed,
    scene_need:sceneNeed,
    ownerName
  };
}
