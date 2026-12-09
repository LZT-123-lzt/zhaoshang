export const STAGES=['项目录入','项目研判','初步联系','深入沟通','上会','签约投产'];
export const DRAFT_STAGES=['项目录入','项目研判','初步联系'];
export const FORMAL_STAGES=['深入沟通','上会','签约投产'];
export const LEVELS=['一般项目','重点项目','重大项目'];
export const groupRole=u=>['member','lead'].includes(u.role);
export const canView=(u,p)=>groupRole(u)?u.group_id===p.group_id:['ops','minister','executive'].includes(u.role);
export const canEdit=(u,p)=>canView(u,p)&&(u.role==='member'?u.id===p.owner_id:['lead','ops','minister'].includes(u.role));
export const canAdvance=(u,p)=>canView(u,p)&&['lead','minister'].includes(u.role);
export function decision(p, meetings=[]) {
  const invest=Number(p.invest_amount), land=Number(p.land_area), fund=Boolean(p.fund_flag);
  const hits=[invest>2?'投资额 > 2 亿元':null,land>20?'用地 > 20 亩':null,fund?'涉基金':null].filter(Boolean);
  const major=[invest>=5?'投资额 ≥ 5 亿元':null,land>=50?'用地 ≥ 50 亩':null,fund&&Number(p.fund_amount)>=0.5?'基金 ≥ 5000 万元':null].filter(Boolean);
  const computed=major.length?LEVELS[2]:hits.length?LEVELS[1]:LEVELS[0];
  const type=p.decision_override||computed;
  const path=type===LEVELS[0]?['内部决策']:['联席会','主任会'];
  if(type===LEVELS[2]||type===LEVELS[1]&&p.three_major) path.push('党工委');
  const missing=path.find(x=>!meetings.some(m=>m.level===x&&m.outcome==='通过'));
  const failed=meetings.some(m=>m.outcome==='不通过');
  return {type,computed,path:[...path,'项目签约'],basis:[...new Set([...hits,...major])].join('；')||'不触发联席会条件',overridden:Boolean(p.decision_override),current:failed?'会议未通过':missing||'项目签约',signable:!missing&&!failed&&!p.terminate_reason&&['上会','签约投产'].includes(p.stage)};
}
export const category=n=>n>=2?'一类':n>=1?'二类':'三类';
