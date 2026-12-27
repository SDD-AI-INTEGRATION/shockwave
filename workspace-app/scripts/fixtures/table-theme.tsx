import React from 'react';
import {createRoot} from 'react-dom/client';
import {WeeklyGantt,type Metrics} from '../../apps/web/src/weekly-report';
import {MonthlyInvoice} from '../../apps/web/src/snapshot-project-detail';
import {DataTable} from '../../apps/web/src/ui';
import '../../apps/web/src/styles.css';
const metrics:Metrics={dates:['2027-01-01','2027-01-08'],plan:[0,100],actual:[0,60],week:1,gantt:[{id:'phase',code:'1',name:'QA phase',rows:[{id:'task',code:'1.1',name:'QA task',weight:100,plan:[0,100],actual:[0,60]}]}]};
createRoot(document.getElementById('root')!).render(<main>
  <div id="regular"><DataTable rows={[{id:'qa',name:'Synthetic value'}]} rowKey={row=>row.id} columns={[{id:'name',label:'Nama',render:row=>row.name}]} /></div>
  <div id="gantt"><WeeklyGantt metrics={metrics}/></div>
  <div id="invoice"><MonthlyInvoice year={2027} values={['1000000',...Array(11).fill(null)]}/></div>
  <article className="paper risk-paper" id="paper"><table><thead><tr><th>Preview neutral header</th></tr></thead><tbody><tr><td>QA data</td></tr></tbody></table><WeeklyGantt compact metrics={metrics}/></article>
</main>);
