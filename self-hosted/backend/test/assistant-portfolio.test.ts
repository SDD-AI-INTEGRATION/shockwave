import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolioRights,portfolioResult,parsePortfolio,pillarOf} from '../src/assistant-portfolio.js';
import type {User} from '../src/security.js';
import type {ProjectHealth} from '../src/insights.js';
import type {Menu} from '../src/menu-access.js';
const date='2026-12-29';
const projects=Array.from({length:217},(_,i)=>({id:String(i),code:'P'+i,name:'Example '+i,
  pillar:'Managed Services',status:i===0?'completed':'active',progress:0,days_late:0,days_to_end:2,
  start_date:'2026-01-01',end_date:'2026-12-31',week:2,risks:{high:0},actual:null})) as unknown as ProjectHealth[];
const extras=new Map(projects.map(p=>[p.id,{pillar:'Infrastruktur & Jaringan',contract:String(Number(p.id)+1000)}]));
const query='Top 5 proyek pilar infra dengan kontrak porsi paling banyak dan buatkan PDF.';
function user(name:string,menus:Menu[]):User{
  return {role:name==='Admin'?'admin':name==='Viewer'?'viewer':'pm',id:'test',name,email:'test@example.invalid',
    access_group:{id:'group',name,menus,edit:false,approve:false,pmoDepartment:name.includes('PMO'),
    pmoAuthority:name==='Staff PMO'?'staff':name==='Manager PMO'?'manager':'none',dataScope:'assigned_pm_sales',
    permissions:Object.fromEntries(menus.map(m=>[m,['read']]))}};
}
for(const name of ['Admin','Staff PMO','Manager PMO','PM','Sales','Finance','Viewer','Disabled']){
  test('portfolio contract permissions: '+name,()=>{
    const menus:Menu[]=name==='Disabled'?['finance']:['assistant','dashboard'];
    if(name==='Finance')menus.push('finance');
    const rights=portfolioRights(user(name,menus));
    const result=portfolioResult(parsePortfolio(query)!,projects,extras,rights,date);
    if(['Admin','Staff PMO','Finance'].includes(name)){
      assert.equal(result.sources.length,5);
      assert.equal(result.sources[0],'P216');
      assert.match(result.answer,/1216/);
    }else{
      assert.equal(result.mode,'insufficient');
      assert.doesNotMatch(result.answer,/1216/);
    }
  });
}
const admin=portfolioRights(user('Admin',[]));
const ask=(q:string)=>portfolioResult(parsePortfolio(q)!,projects,extras,admin,date);
test('exclude completed and distinguish unknown from stale',()=>{
  for(const q of ['Proyek mana yang progresnya di bawah 50% tetapi kontraknya segera berakhir?',
    'Proyek mana yang sudah berjalan 3 bulan tetapi progresnya masih 0%?',
    'Proyek mana yang berpotensi gagal selesai tepat waktu?']){
    assert.equal(ask(q).sources.length,216);
    assert.ok(!ask(q).sources.includes('P0'));
  }
  for(const q of ['Tampilkan seluruh proyek yang belum diperbarui selama 14 hari','Tampilkan proyek yang mengalami penurunan progres dibanding minggu lalu']){
    assert.equal(ask(q).mode,'insufficient');
  }
  assert.equal(ask('Bandingkan performa ketiga pilar tahun ini').sources.length,217);
  assert.equal(pillarOf('Software Development'),'Software Development');
  assert.equal(parsePortfolio('Ringkas rapat terbaru'),null);
});
test('confirmed weekly drop, scoped history and empty export',()=>{
  const p=projects[1];
  const data=new Map([[p.id,{logs:['2026-11-01'],ops:{phases:[{tasks:[{actual:{1:50,2:40},weight:100,start:1,duration:4}]}]}}]]) as unknown as Parameters<typeof portfolioResult>[2];
  const result=(q:string)=>portfolioResult(parsePortfolio(q)!,[p],data,admin,date);
  assert.deepEqual(result('penurunan progres dibanding minggu lalu').sources,['P1']);
  assert.deepEqual(result('belum diperbarui selama 14 hari').sources,['P1']);
  assert.equal(result(query).mode,'insufficient');
});
