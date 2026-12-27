import React from 'react';
import {createRoot} from 'react-dom/client';
import {WeeklyLogbook,useWeeklyLogbook} from '../../apps/web/src/weekly-logbook';
import '../../apps/web/src/styles.css';
const operations={project:{start:'2027-01-01',end:'2027-02-05'},phases:[{items:[{uid:'qa-wbs',name:'Synthetic WBS'}]}],report:{kendala:[{id:'K-1',wk:1,uraian:'Repeated issue',status:'Open',pic:'Old PIC',tindakan:'Old action'},{id:'K-1',wk:2,uraian:'Repeated issue',status:'Open',pic:'Old PIC',tindakan:'Old action'},{id:'K-2',wk:1,uraian:'Repeated issue',status:'Open'},{id:'K-3',wk:0,uraian:'Older issue',status:'Open'}],weeks:{'0':{ket:'Old note'},'1':{ket:'<p><b>Legacy HTML note</b><img src="data:image/png;base64,AAAAAAAA"/></p>',note:{'qa-wbs':{done:'Old WBS note',next:'Next step'}}}}}};
function Fixture(){
 const params=new URLSearchParams(location.search),base=Number(params.get('week')??2),editable=params.get('readonly')!=='true';
 const logbook=useWeeklyLogbook('P1',base,{latest:!params.has('week'),statusWeek:base,maxWeek:5});
 const week=logbook.week??base,date=new Date(Date.UTC(2027,0,1+week*7)).toISOString().slice(0,10);
 return <WeeklyLogbook week={week} weekDate={date} projectStart="2027-01-01" projectEnd="2027-02-05" maxWeek={5} title="Log Book" editable={editable} canCreate={editable} historyEditable={editable} deleteEditable={editable&&params.get('nodelete')!=='true'} operations={operations} logbook={logbook} notify={()=>{}}/>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);