import {readFile} from 'node:fs/promises';
import type {Pool} from 'pg';
import {transaction} from '../src/db.js';

const directory=new URL('../../database/',import.meta.url);

// Historical fixtures apply the original SQL, but must participate in the
// production migration lock: extensions are shared across all test schemas.
export async function applyHistoricalMigrations(pool:Pool,files:string[]){
  await transaction(pool,async client=>{
    await client.query('SELECT pg_advisory_xact_lock(736492018)');
    await client.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
    for(const name of files){
      await client.query(await readFile(new URL(name,directory),'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)',[name]);
    }
  });
}
