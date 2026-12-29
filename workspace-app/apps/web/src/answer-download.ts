import {downloadFile} from './download';

export type AnswerFormat='PDF'|'Excel'|'Word'|'CSV';
type Block={kind:'note'|'title'|'header'|'row';cells:string[]};
type Point={label:string;value:number;display:string};

function numeric(raw:string){
  const rp=/^Rp [\d.,-]+ juta \(Rp (-?[\d.]+)\)$/.exec(raw);
  if(rp)return {value:Number(rp[1].replace(/\./g,'')),fmt:'"Rp" #,##0;[Red]("Rp" #,##0);"-"',money:true};
  if(/^-?\d+(?:,\d+)?%$/.test(raw))return {value:Number(raw.slice(0,-1).replace(',','.'))/100,fmt:'0.00%',money:false};
  return null;
}
function report(text:string,references:string[]){
  const blocks:Block[]=[];
  let heading='',table=false;
  for(const raw of text.replace(/\\([*|\-])/g,'$1').split(/\r?\n/)){
    const line=raw.replace(/\*\*/g,'').trim();
    if(!line||/^\|[\s:|-]+\|$/.test(line))continue;
    if(line.startsWith('|')&&line.endsWith('|')){
      blocks.push({kind:table?'row':'header',cells:line.slice(1,-1).split('|').map(s=>s.trim())});
      table=true;
    }else{
      table=false;
      const title=raw.trim().startsWith('**')||/^#{1,3} /.test(line);
      const label=line.replace(/^#{1,3} /,'');
      if(title&&!heading&&!label.startsWith('Ringkasan'))heading=label;
      blocks.push({kind:title?'title':'note',cells:[label]});
    }
  }
  if(!blocks.length)throw new Error('Jawaban kosong tidak dapat diekspor.');
  if(references.length){
    blocks.push({kind:'title',cells:['Referensi proyek']});
    for(let i=0;i<references.length;i+=8)blocks.push({kind:'note',cells:[references.slice(i,i+8).join(' · ')]});
  }
  const title=(heading||blocks[0].cells[0]).split(' · ').slice(0,2).join(' · ').slice(0,72);
  const stamp=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Jakarta'});
  const name='Shockwave-'+(title.replace(/[^a-zA-Z0-9]+/g,'-').slice(0,55).replace(/-$/,'')||'Laporan')+'-'+stamp;
  return {blocks,title,name,stamp};
}
const priorityColors=['#b42336','#c36a09','#2065a0','#08816c','#66758a'];
function distributions(blocks:Block[]){
  return blocks.flatMap(b=>{
    if(b.kind!=='note'||! /^(Kelengkapan sumber|Distribusi pilar|Distribusi status) · /.test(b.cells[0]))return [];
    const [label,...entries]=b.cells[0].split(' · ');
    const values=entries.flatMap(v=>{
      const m=/^(.+) (\d+)(?:\/(\d+))?$/.exec(v);
      return m?[{label:m[1],value:Number(m[2]),total:Number(m[3])}]:[];
    });
    const sum=values.reduce((n,v)=>n+v.value,0);
    return [{label,values:values.map(v=>({...v,total:v.total||sum}))}];
  });
}
function plot(blocks:Block[]){
  const points:Point[]=[];
  const labels=['P1','P2','P3','P4','Belum diklasifikasi'];
  const priorities=blocks.some(b=>b.kind==='header'&&b.cells[1]==='Prioritas');
  if(priorities){
    for(const label of labels){
      const value=blocks.filter(b=>b.kind==='row'&&b.cells[1]===label).length;
      points.push({label,value,display:String(value)});
    }
  }else for(const b of blocks){
    if(b.kind==='header'&&points.length)break;
    if(b.kind!=='row')continue;
    const display=b.cells.at(-1)||'',n=numeric(display);
    if(!n||n.value<0)continue;
    points.push({label:b.cells[0],value:n.value,display:display.split(' (')[0]});
    if(points.length===10)break;
  }
  if(!points.length||new Set(points.map(p=>p.label)).size!==points.length)return;
  const max=Math.max(...points.map(p=>p.value));
  if(!max)return;
  const canvas=document.createElement('canvas');
  canvas.width=1200;canvas.height=82+points.length*48;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  ctx.fillStyle='#f2f7fb';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#153457';ctx.font='bold 24px Arial';
  ctx.fillText(priorities?'Distribusi prioritas · jumlah proyek':'Perbandingan nilai · '+points.length+' baris pertama dengan nilai tersedia',28,41);
  ctx.font='22px Arial';
  points.forEach((p,i)=>{
    const y=72+48*i;
    ctx.fillStyle='#153457';ctx.fillText(p.label,28,y+17,260);
    ctx.fillStyle='#d8e6ed';ctx.fillRect(304,y,610,21);
    ctx.fillStyle=priorities?priorityColors[i]:'#007e83';ctx.fillRect(304,y,610*p.value/max,21);
    ctx.fillStyle='#153457';ctx.fillText(p.display,938,y+18,245);
  });
  return {image:canvas.toDataURL('image/png'),height:canvas.height};
}

export async function downloadAnswer(text:string,references:string[],format:AnswerFormat){
  const {blocks,title,name,stamp}=report(text,references);
  if(format==='CSV'){
    const csv=blocks.map(b=>b.cells.map(v=>{
      const raw=numeric(v)?.money?String(numeric(v)!.value):v;
      return '"'+(/^[\s]*[=+@-]/.test(raw)?"'":'')+raw.replace(/"/g,'""')+'"';
    }).join(',')).join('\r\n');
    return downloadFile(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}),name+'.csv');
  }
  const chart=plot(blocks);
  const groups=distributions(blocks);
  const priorityTable=blocks.find(b=>b.kind==='header'&&b.cells[1]==='Prioritas');
  const executive=!!priorityTable&&blocks.some(b=>b.cells[0]==='Ringkasan eksekutif');
  const selected:Block[]=[];
  if(priorityTable){
    for(let i=blocks.indexOf(priorityTable)+1;blocks[i]?.kind==='row';i++)selected.push(blocks[i]);
  }
  const cards=[['Proyek ditampilkan',selected.length],['P1 · Mendesak',selected.filter(b=>b.cells[1]==='P1').length],['P2 · Tindak lanjut',selected.filter(b=>b.cells[1]==='P2').length],['Data perlu diperiksa',selected.filter(b=>b.cells[2]?.includes('Verifikasi data')).length]];
  const board=blocks.some(b=>b.cells[0]==='Bahan rapat direksi');
  const frontTitle=board?'Ringkasan direksi':executive?'Tinjauan manajemen':'Rencana operasional';
  const overview=blocks.filter(b=>b.kind==='note'&&/^(Cakupan |\d+ proyek diperiksa|Keputusan yang diperlukan|Fokus rapat|Kontrak porsi snapshot|Prioritas pertama|Keterangan minggu ini tersedia)/.test(b.cells[0]));
  const brand='SHOCKWAVE    /    PMO                                    '+stamp;
  if(format==='Excel'){
    const ExcelJS=(await import('exceljs')).default;
    const book=new ExcelJS.Workbook();
    const sheet=book.addWorksheet(title.replace(/[^\w .-]/g,' ').trim().slice(0,31)||'Laporan',{views:[{state:'frozen',ySplit:2}]});
    const width=Math.max(3,...blocks.map(b=>b.cells.length));
    for(let i=1;i<=width;i++)sheet.getColumn(i).width=i===1?25:i===2?46:25;
    const banner=(value:string,color:string,size:number)=>{
      const r=sheet.addRow([value]);sheet.mergeCells(r.number,1,r.number,width);
      r.height=24+Math.floor(value.length/90)*16;
      const cell=r.getCell(1);cell.font={name:'Calibri',bold:true,size,color:{argb:'FFFFFFFF'}};
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:color}};
      cell.alignment={vertical:'middle',indent:1,wrapText:true};
    };
    banner(brand,'FF163454',10);banner(title,'FF007E83',16);
    let totals=new Map<number,{first:number;last:number;sum:number}>();
    function subtotal(){
      if(!totals.size)return;
      const row=sheet.addRow(['Total tabel']);
      for(const [col,t] of totals){
        const key=sheet.getColumn(col).letter;
        const cell=row.getCell(col);
        cell.value={formula:'SUM('+key+t.first+':'+key+t.last+')',result:t.sum};
        cell.numFmt='"Rp" #,##0';
      }
      row.font={bold:true,color:{argb:'FF007E83'}};row.height=23;totals=new Map();
    }
    for(const b of blocks){
      if(b.kind!=='row')subtotal();
      if(b.kind==='title'){banner(b.cells[0],'FF284B6B',11);continue;}
      const r=sheet.addRow(b.cells);
      if(b.kind==='note')sheet.mergeCells(r.number,1,r.number,width);
      r.height=Math.min(400,23+Math.floor(Math.max(...b.cells.map((v,i)=>v.length/(b.kind==='note'?82:i===1?40:21))))*15);
      r.eachCell((cell,col)=>{
        const head=b.kind==='header';
        cell.alignment={vertical:'middle',wrapText:true};
        cell.font={bold:head,color:{argb:head?'FFFFFFFF':'FF18334F'}};
        cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:head?'FF007E83':r.number%2?'FFF0F6FA':'FFFFFFFF'}};
        const raw=b.cells[col-1]||'',n=b.kind==='row'?numeric(raw):null;
        if(n){
          cell.value=n.value;cell.numFmt=n.fmt;
          if(n.money){
            const t=totals.get(col)??{first:r.number,last:r.number,sum:0};
            t.last=r.number;t.sum+=n.value;totals.set(col,t);
          }
        }else if(b.kind==='row'&&col>1&&/^\d{1,9}$/.test(raw))cell.value=Number(raw);
      });
    }
    subtotal();
    const summary=book.addWorksheet(sheet.name.toLowerCase()==='ikhtisar'?'Ikhtisar laporan':'Ikhtisar');
    summary.columns=[{width:36},{width:22},{width:48}];
    summary.addRow(['SHOCKWAVE / PMO',stamp]);
    summary.addRow(['Indikator','Jumlah','Proporsi']);
    const rows=priorityTable?selected:blocks.filter(b=>b.kind==='row');
    const ref="'"+sheet.name+"'!";
    if(priorityTable){
      const tracker=book.addWorksheet('Rencana tindakan',{views:[{state:'frozen',ySplit:1}]});
      tracker.columns=[{width:25},{width:22},{width:70},{width:24},{width:22},{width:20}];
      tracker.addRow(['Kode','Prioritas','Rekomendasi','PIC','Target','Status']);
      for(const b of rows){
        const row=tracker.addRow([b.cells[0],b.cells[1],b.cells[priorityTable.cells.indexOf('Tindakan')]||b.cells[4],b.cells[5]?.split(' · PIC aksi ')[1]||'','','Belum dikonfirmasi']);
        row.getCell(6).dataValidation={type:'list',allowBlank:true,formulae:['"Belum dikonfirmasi,Belum mulai,Dalam proses,Terhambat,Selesai"'],showErrorMessage:true,error:'Pilih status dari daftar.'};
        row.height=Math.max(50,Math.ceil((b.cells[4]?.length||0)/55)*17);row.alignment={wrapText:true,vertical:'middle'};
      }
      if(tracker.rowCount>1){
        tracker.addConditionalFormatting({ref:'F2:F'+tracker.rowCount,rules:['Terhambat','Dalam proses','Selesai'].map((label,i)=>({
          type:'expression' as const,priority:i+1,formulae:['$F2="'+label+'"'],style:{fill:{type:'pattern' as const,pattern:'solid' as const,bgColor:{argb:['FFFADADD','FFFFE7AF','FFBEF4DB'][i]}}}
        }))});
        sheet.addConditionalFormatting({ref:'B1:B'+sheet.rowCount,rules:['P1','P2','P3','P4'].map((label,i)=>({
          type:'expression' as const,priority:i+1,formulae:['$B1="'+label+'"'],style:{font:{bold:true,color:{argb:'FF'+priorityColors[i].slice(1)}}}
        }))});
      }
      tracker.autoFilter='A1:F'+tracker.rowCount;
      tracker.getRow(1).font={bold:true,color:{argb:'FF007E83'}};
      for(const key of ['P1','P2','P3','P4','Belum diklasifikasi']){
        summary.addRow([key,{formula:'COUNTIF('+ref+'B1:B'+sheet.rowCount+',"'+key+'")',result:rows.filter(b=>b.cells[1]===key).length}]);
      }
      for(let i=3;i<=7;i++){
        const v=rows.filter(b=>b.cells[1]===['P1','P2','P3','P4','Belum diklasifikasi'][i-3]).length;
        summary.getCell('C'+i).value={formula:'IFERROR(REPT("|",ROUND(B'+i+'/$B$8*30,0)),"")',result:'|'.repeat(Math.round(30*v/Math.max(1,rows.length)))};
      }
      summary.addRow(['Total proyek',{formula:'SUM(B3:B7)',result:rows.length}]);
    }else{
      summary.addRow(['Proyek unik',new Set(rows.map(b=>b.cells[0])).size]);
      summary.addRow(['Referensi unik',new Set(references).size]);
    }
    summary.eachRow((r,i)=>{
      r.height=24;r.font={bold:i<=2,color:{argb:i<=2?'FFFFFFFF':'FF163454'}};
      r.eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:i<=2?'FF163454':'FFF0F6FA'}}});
    });
    if(priorityTable){
      for(let i=3;i<=7;i++)summary.getCell('C'+i).font={bold:true,color:{argb:'FF'+priorityColors[i-3].slice(1)}};
      book.calcProperties.fullCalcOnLoad=true;
    }
    if(groups.length){
      const dash=book.addWorksheet('Profil portofolio',{views:[{state:'frozen',ySplit:1}]});
      dash.columns=[{width:36},{width:18},{width:18},{width:18},{width:42}];
      for(const group of groups){
        const top=dash.addRow([group.label,'Jumlah','Cakupan','Proporsi','Distribusi']);
        top.font={bold:true,color:{argb:'FFFFFFFF'}};
        top.eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF163454'}}});
        for(const v of group.values){
          const i=dash.rowCount+1;
          const ratio=v.total?v.value/v.total:0;
          const r=dash.addRow([v.label,v.value,v.total,{formula:'IFERROR(B'+i+'/C'+i+',0)',result:ratio},{formula:'REPT("|",ROUND(D'+i+'*30,0))',result:'|'.repeat(Math.round(ratio*30))}]);
          r.getCell(4).numFmt='0.00%';
          r.getCell(5).font={bold:true,color:{argb:'FF007E83'}};
          r.height=22;
        }
      }
    }
    if(chart&&!priorityTable){
      const id=book.addImage({base64:chart.image,extension:'png'});
      summary.addImage(id,{tl:{col:0,row:summary.rowCount+1},ext:{width:600,height:chart.height/2}});
    }
    const data=await book.xlsx.writeBuffer();
    return downloadFile(new Blob([new Uint8Array(data)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name+'.xlsx');
  }
  if(format==='Word'){
    const {Document,Paragraph,TextRun,ImageRun,Table,TableRow,TableCell,Packer,WidthType,PageOrientation}=await import('docx');
    const children:(InstanceType<typeof Paragraph>|InstanceType<typeof Table>)[]=[];
    const para=(value:string,size:number,bold=false,color='18334F')=>new Paragraph({spacing:{before:50,after:60},children:[new TextRun({text:value,size,bold,color,font:'Calibri'})]});
    children.push(para(brand,19,true,'007E83'),para(priorityTable?frontTitle:title,34,true));
    if(priorityTable)children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[new TableRow({children:cards.map(([label,n],i)=>new TableCell({shading:{fill:i===1?'FCE5E5':'E5F1F4'},children:[para(String(label),16,true),para(String(n),23,true)]}))})]}));
    if(executive)overview.forEach(b=>children.push(para(b.cells[0],17)));
    if(chart)children.push(new Paragraph({children:[new ImageRun({type:'png',data:Uint8Array.from(atob(chart.image.split(',')[1]),c=>c.charCodeAt(0)),transformation:{width:executive?365:600,height:Math.round(chart.height*(executive?365:600)/1200)}})]}));
    if(executive){
      for(const group of groups)children.push(para(group.label+'  /  '+group.values.map(v=>v.label+' '+v.value+'/'+v.total).join('   ·   '),18));
      children.push(new Paragraph({pageBreakBefore:true,children:[new TextRun({text:'Rincian proyek',bold:true,size:28})]}));
    }
    for(let i=0;i<blocks.length;i++){
      const b=blocks[i];
      if(executive&&(overview.includes(b)||groups.some(g=>b.cells[0].startsWith(g.label+' · '))))continue;
      if(b.kind==='note'||b.kind==='title'){children.push(para(b.cells[0],b.kind==='title'?24:20,b.kind==='title'));continue;}
      const rows:InstanceType<typeof TableRow>[]=[];
      do{
        const row=blocks[i],head=row.kind==='header';
        rows.push(new TableRow({cantSplit:row.cells.every(c=>c.length<500),tableHeader:head,children:row.cells.map(v=>new TableCell({
          shading:{fill:head?'154463':rows.length%2?'EDF5F8':'FFFFFF'},
          children:[para(v,18,head,head?'FFFFFF':'153457')]
        }))}));
        if(blocks[i+1]?.kind!=='row')break;
        i++;
      }while(i<blocks.length);
      children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows}));
    }
    return downloadFile(await Packer.toBlob(new Document({sections:[{properties:{page:{size:{orientation:PageOrientation.LANDSCAPE},margin:{top:750,bottom:750,left:800,right:800}}},children}]})),name+'.docx');
  }
  const {jsPDF}=await import('jspdf');
  const pdf=new jsPDF({unit:'pt',format:'a4',orientation:'landscape'});
  const width=pdf.internal.pageSize.getWidth()-72;
  let y=0;
  function page(){
    if(y)pdf.addPage();
    pdf.setFillColor('#153457');pdf.rect(0,0,width+72,48,'F');
    pdf.setFont('helvetica','bold');pdf.setFontSize(11);pdf.setTextColor('#ffffff');
    pdf.text('SHOCKWAVE  /  PMO     '+title,36,29,{maxWidth:width-120});
    pdf.text(stamp,width+36,29,{align:'right'});y=66;
  }
  page();
  if(priorityTable){
    cards.forEach(([label,value],i)=>{
      const x=36+i*width/4;
      pdf.setFillColor(i===1?'#fce4e5':'#e6f2f5');pdf.rect(x,y,width/4-6,40,'F');
      pdf.setTextColor('#153457');pdf.setFontSize(9);pdf.text(String(label),x+9,y+14);
      pdf.setFontSize(16);pdf.text(String(value),x+9,y+32);
    });y+=47;
  }
  if(chart){const chartWidth=executive?405:510;const chartHeight=chart.height*chartWidth/1200;pdf.addImage(chart.image,'PNG',36,y,chartWidth,chartHeight);y+=chartHeight+12;}
  if(executive){
    pdf.setTextColor('#153457');pdf.setFontSize(14);pdf.text(frontTitle,36,y+10);y+=29;
    pdf.setFontSize(9);
    for(const line of overview){
      const parts=(pdf.splitTextToSize(line.cells[0],width) as string[]).slice(0,2);
      pdf.text(parts,36,y);y+=parts.length*11+6;
    }
    groups.slice(0,3).forEach((group,i)=>{
      const x=36+i*255;
      pdf.setFont('helvetica','bold');pdf.text(group.label,x,y+10);
      pdf.setFont('helvetica','normal');
      group.values.slice(0,6).forEach((v,j)=>{
        const top=y+20+j*16;
        pdf.text(v.label.slice(0,24),x,top+6);
        pdf.setFillColor('#deebef');pdf.rect(x+112,top,78,6,'F');
        pdf.setFillColor('#007e83');pdf.rect(x+112,top,v.total?78*v.value/v.total:0,6,'F');
        pdf.text(v.value+'/'+v.total,x+196,top+6);
      });
    });
    page();
  }
  let header:Block|undefined;
  function draw(block:Block){
    const head=block.kind==='header',section=block.kind==='title';
    const weights=block.cells.length===6&&priorityTable?[.145,.097,.175,.188,.21,.185]:block.cells.map(()=>1/block.cells.length);
    const font=()=>{pdf.setFont('helvetica',head||section?'bold':'normal');pdf.setFontSize(section?12:9)};
    font();
    const chunks=block.cells.map((v,i)=>pdf.splitTextToSize(v.replace(/→/g,'->'),width*weights[i]-12) as string[]);
    const total=Math.max(1,...chunks.map(c=>c.length));
    for(let offset=0;offset<total;){
      if(y+Math.min(total-offset,12)*12+12>554){page();if(block.kind==='row'&&header)draw(header);font();}
      const take=Math.max(1,Math.min(total-offset,Math.floor((554-y-12)/12))),height=take*12+10;
      pdf.setFillColor(head?'#007e83':section?'#d9eaf3':'#f5f8fa');pdf.rect(36,y,width,height,'F');
      pdf.setTextColor(head?'#ffffff':'#153457');
      chunks.forEach((lines,i)=>{if(lines.length>offset)pdf.text(lines.slice(offset,offset+take),42+width*weights.slice(0,i).reduce((a,b)=>a+b,0),y+14,{lineHeightFactor:1.15})});
      offset+=take;y+=height+2;
    }
  }
  for(const [i,b] of blocks.entries()){
    if(executive&&(overview.includes(b)||groups.some(g=>b.cells[0].startsWith(g.label+' · '))))continue;
    if((b.kind==='header'||b.kind==='title'&&blocks[i+1]?.kind==='header')&&y>344)page();
    if(b.kind==='title'&&y>474)page();
    if(b.kind!=='row')header=b.kind==='header'?b:undefined;
    draw(b);
  }
  for(let i=1;i<=pdf.getNumberOfPages();i++){pdf.setPage(i);pdf.setFontSize(9);pdf.setTextColor('#536779');pdf.text('Tanya Asisten   /   '+i+'  dari  '+pdf.getNumberOfPages(),36,575);}
  downloadFile(pdf.output('blob'),name+'.pdf');
}
