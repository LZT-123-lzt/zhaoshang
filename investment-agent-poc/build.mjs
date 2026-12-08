import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
for(const f of ['server.mjs','rules.mjs','db.mjs','intake.mjs','kb-archive.mjs','kb-check.mjs','migrate.mjs','account.mjs','seed.mjs','public/markdown.js','public/app.js','integration.test.mjs','agent-open.mjs','agent-attachments.mjs','agent-open.test.mjs','agent-check.mjs','demo.mjs'])execFileSync(process.execPath,['--check',f],{stdio:'inherit'});
for(const file of ['public/index.html','public/app.css','public/markdown.js','public/hunan.jpg','db/001_initial.sql'])if(!readFileSync(file).length)throw Error(`Empty file: ${file}`);
console.log('后端及浏览器脚本语法、静态资源完整性检查通过。');
