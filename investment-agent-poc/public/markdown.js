/* 本地极简 Markdown 渲染：标题、加粗、斜体、行内代码、代码块、表格、列表、引用、链接。
   所有内容先转义再拼装标签，不执行任何 HTML，避免外部智能体回复注入。 */
(function(root){
'use strict';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function inline(text){
  let s=esc(text);
  s=s.replace(/`([^`\n]+)`/g,(m,a)=>`<code>${a}</code>`);
  s=s.replace(/\*\*([^*\n]+)\*\*/g,(m,a)=>`<strong>${a}</strong>`);
  s=s.replace(/__([^_\n]+)__/g,(m,a)=>`<strong>${a}</strong>`);
  s=s.replace(/(^|[^*])\*([^*\n]+)\*/g,(m,p,a)=>`${p}<em>${a}</em>`);
  s=s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,(m,t,u)=>`<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`);
  return s;
}

const isTableSep=line=>/^\s*\|?[\s:|-]+\|?\s*$/.test(line)&&line.includes('-')&&line.includes('|');
const isTableStart=(lines,i)=>lines[i].includes('|')&&i+1<lines.length&&isTableSep(lines[i+1]);
const isListLine=line=>/^\s*(?:[-*+·]|\d+[.)、])\s+/.test(line);
const isBlockStart=(lines,i)=>{
  const line=lines[i];
  if(!line.trim())return true;
  if(/^```/.test(line))return true;
  if(/^#{1,6}\s+/.test(line))return true;
  if(isListLine(line))return true;
  if(/^>\s?/.test(line))return true;
  if(/^(\*\*\*|---|___)\s*$/.test(line))return true;
  if(isTableStart(lines,i))return true;
  return false;
};

function splitRow(line){
  let s=line.trim();
  if(s.startsWith('|'))s=s.slice(1);
  if(s.endsWith('|'))s=s.slice(0,-1);
  return s.split('|').map(c=>c.trim());
}

function renderTable(lines,i){
  const head=splitRow(lines[i]);
  const rows=[];
  let j=i+2;
  while(j<lines.length&&lines[j].trim()&&lines[j].includes('|')){
    rows.push(splitRow(lines[j]));
    j++;
  }
  const cells=(tag,list)=>list.map(c=>`<${tag}>${inline(c)}</${tag}>`).join('');
  const body=rows.length?`<tbody>${rows.map(r=>`<tr>${cells('td',r)}</tr>`).join('')}</tbody>`:'';
  return {html:`<div class="md-table"><table><thead><tr>${cells('th',head)}</tr></thead>${body}</table></div>`,next:j};
}

function renderList(lines,i){
  const ordered=/^\s*\d+[.)、]\s+/.test(lines[i]);
  const items=[];
  let j=i;
  while(j<lines.length){
    const m=/^\s*(?:[-*+·]|\d+[.)、])\s+(.*)$/.exec(lines[j]);
    if(!m)break;
    items.push(m[1]);
    j++;
  }
  const tag=ordered?'ol':'ul';
  return {html:`<${tag}>${items.map(t=>`<li>${inline(t)}</li>`).join('')}</${tag}>`,next:j};
}

function render(source){
  const lines=String(source??'').replace(/\r\n?/g,'\n').split('\n');
  const out=[];
  let i=0;
  while(i<lines.length){
    const line=lines[i];
    if(!line.trim()){i++;continue;}
    if(/^```/.test(line)){
      const code=[];
      i++;
      while(i<lines.length&&!/^```/.test(lines[i])){code.push(lines[i]);i++;}
      if(i<lines.length)i++;
      out.push(`<pre class="md-pre"><code>${esc(code.join('\n'))}</code></pre>`);
      continue;
    }
    const heading=/^(#{1,6})\s+(.*)$/.exec(line);
    if(heading){
      const level=Math.min(6,heading[1].length+2);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i++;
      continue;
    }
    if(isTableStart(lines,i)){
      const table=renderTable(lines,i);
      out.push(table.html);
      i=table.next;
      continue;
    }
    if(/^(\*\*\*|---|___)\s*$/.test(line)){out.push('<hr>');i++;continue;}
    if(/^>\s?/.test(line)){
      const quoted=[];
      while(i<lines.length&&/^>\s?/.test(lines[i])){quoted.push(lines[i].replace(/^>\s?/,''));i++;}
      out.push(`<blockquote>${quoted.map(inline).join('<br>')}</blockquote>`);
      continue;
    }
    if(isListLine(line)){
      const list=renderList(lines,i);
      out.push(list.html);
      i=list.next;
      continue;
    }
    const paragraph=[];
    while(i<lines.length&&lines[i].trim()&&!isBlockStart(lines,i)){paragraph.push(inline(lines[i]));i++;}
    out.push(`<p>${paragraph.join('<br>')}</p>`);
  }
  return out.join('\n');
}

root.MD={render,inline};
})(typeof window!=='undefined'?window:globalThis);
