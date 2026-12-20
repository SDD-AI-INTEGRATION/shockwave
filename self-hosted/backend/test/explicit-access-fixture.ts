import type {Pool} from 'pg';
import {menuOptions} from '../src/menu-access.js';

// Only synthetic test identities receive explicit assigned-project permissions.
// Production never auto-assigns an ungrouped account.
export async function configureFixtureAccess(pool:Pool){
  for(const role of ['pm','viewer']){
    await pool.query("INSERT INTO access_groups(name,menus,can_edit,can_approve,master_unit_id) VALUES($1,$2,$3,$3,(SELECT id FROM master_units WHERE code='PMO'))",
      ['Synthetic '+role,menuOptions.map(([id])=>id),role==='pm']);
  }
}
