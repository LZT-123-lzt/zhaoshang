import pg from 'pg';
import {readFile,readdir} from 'node:fs/promises';
import {createHash, randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
export function pool() {
  if (!process.env.DATABASE_URL) throw Error('请配置当前工程专用的 DATABASE_URL');
  return new pg.Pool({connectionString: process.env.DATABASE_URL});
}
export async function tx(db, run) {
  const c=await db.connect();
  try { await c.query('BEGIN'); const out=await run(c); await c.query('COMMIT'); return out; }
  catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
const MIGRATIONS=new URL('./db/',import.meta.url);
export async function migrate(db) {
  return tx(db,async c=>{
    await c.query('SELECT pg_advisory_xact_lock(397120)');
    await c.query('CREATE TABLE IF NOT EXISTS app_migration(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const files=(await readdir(MIGRATIONS)).filter(f=>/^\d{3}_.+\.sql$/.test(f)).sort();
    for(const file of files){
      const version=file.slice(0,3);
      if ((await c.query('SELECT version FROM app_migration WHERE version=$1',[version])).rows.length) continue;
      const sql=await readFile(new URL(file,MIGRATIONS),'utf8');
      for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean)) await c.query(statement);
      await c.query('INSERT INTO app_migration(version) VALUES($1)',[version]);
    }
  });
}
export const digest=s=>createHash('sha256').update(s).digest('hex');
export function hashPassword(password,salt=randomBytes(16).toString('hex')) { return salt+':'+scryptSync(password,salt,64).toString('hex'); }
export function verifyPassword(password,hash) {
  const expected=Buffer.from(hash||DUMMY); const actual=Buffer.from(hashPassword(password,expected.toString().split(':')[0]));
  return actual.length===expected.length && timingSafeEqual(actual,expected) && Boolean(hash);
}
const DUMMY=hashPassword('not-used');
