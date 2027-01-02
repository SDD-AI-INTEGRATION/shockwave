import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import '../../apps/web/src/styles.css';import '../../apps/web/src/portfolio-snapshot.css';
import {Donut,PlotBar,StackBar} from '../../apps/web/src/restyle-charts';
import {DataTable} from '../../apps/web/src/ui';
const rows=[12,3,10,5,2,11,9,4,8,1,7,6].map(value=>({id:String(value),value,label:'Proyek '+value}));
function Fixture(){const[choice,choose]=useState('');return <main className="content">
<section aria-label="Chart QA" style={{display:'grid',gap:16}}>
 <div id="donut" style={{position:'relative',width:200,height:200}}><Donut interactive slices={[{name:'Aktif',value:75,color:'var(--green)',display:'75 proyek',onSelect:()=>choose('Aktif')},{name:'Selesai',value:25,color:'var(--blue)',display:'25 proyek',onSelect:()=>choose('Selesai')}]}/></div><output>{choice}</output>
 <div id="empty-donut" style={{position:'relative',width:100,height:100}}><Donut slices={[]}/></div>
 <div id="positive" style={{position:'relative',width:100,height:100}}><PlotBar value={60} min={-50} max={100} color="var(--focus)"/></div>
 <div id="negative" style={{position:'relative',width:100,height:100}}><PlotBar value={-30} min={-50} max={100} color="var(--amber)"/></div>
 <div id="stack" style={{position:'relative',width:240,height:20}}><StackBar segments={[{name:'A',value:25,color:'var(--green)'},{name:'B',value:75,color:'var(--blue)'}]}/></div>
</section><DataTable rows={rows} rowKey={r=>r.id} columns={[{id:'label',label:'Nama',sort:r=>r.label,render:r=>r.label},{id:'value',label:'Nilai',sort:r=>r.value,render:r=>r.value}]} renderAfter={ordered=><output id="ordered">{ordered.map(r=>r.value).join(',')}</output>}/>
</main>}
createRoot(document.getElementById('root')!).render(<Fixture/>);