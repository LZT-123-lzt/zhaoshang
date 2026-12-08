import {pool,migrate} from './db.mjs';
const db=pool();
try { await migrate(db); console.log('数据库迁移完成'); } finally { await db.end(); }
