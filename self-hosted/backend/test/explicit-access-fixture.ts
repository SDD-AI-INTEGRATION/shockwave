import type {Pool} from 'pg';
import {menuOptions} from '../src/menu-access.js';

// Only synthetic test identities receive explicit assigned-project permissions.
// Production never auto-assigns an ungrouped account.
export async function configureFixtureAccess(pool:Pool){
  for(const role of ['pm','viewer']){
    const {rows:[group]}=await pool.query('INSERT INTO access_groups(name,menus,can_edit,can_approve) VALUES($1,$2,$3,$3) RETURNING id',
      ['Synthetic '+role,menuOptions.map(([id])=>id),role==='pm']);
    await pool.query('UPDATE users SET access_group_id=$1 WHERE role=$2 AND access_group_id IS NULL',[group.id,role]);
  }
}
