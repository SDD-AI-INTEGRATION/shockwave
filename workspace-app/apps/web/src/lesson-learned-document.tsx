import type { RefObject } from 'react';
import { lessonAnswers, lessonCode, lessonDateLabel, type LessonData } from '../../../packages/shared/lesson-learned';
import { buildDocumentPdf } from './document-export';
import { downloadFile } from './download';
import type { DownloadFormat } from './download-menu';

const checklist='Project Lessons-Learned Checklist';
const description='Project Lessons-Learned Description';
const company='PT. SWADHARMA DUTA DATA';
const instruction='Place your cursor in the appropriate boxes and type an X. (Insert additional rows as needed)';
const headings=['No.','Lesson Learned','Yes','No','N/A'];
const mark=(answer:string|null,index:number)=>answer===lessonAnswers[index][0]?'X':'';
const widths=[8,68,8,8,8];
const columnLabels=(data:LessonData)=>[
  ['Project Name:',data.projectName],['Prepared by:',data.preparedByName],['Date:',lessonDateLabel(data.documentDate)],['Document No.:',data.number||(data.numberMode==='Manual'?'Nomor manual belum diisi':'Otomatis saat diterbitkan')],
];
const descriptionLabels=(data:LessonData)=>[['Project Name:',data.projectName],['Project Manager:',data.projectManagerName],['Document No.:',data.number||(data.numberMode==='Manual'?'Nomor manual belum diisi':'Otomatis saat diterbitkan')]];
const signers=(data:LessonData)=>[
  ...(data.signatureMode==='manager'?[]:[{label:'Penyusun',name:data.preparedByName,image:data.signatures?.prepared}]),
  {label:'Project Manager',name:data.projectManagerName,image:data.signatures?.manager},
];

const signatureDate=(data:LessonData)=>[data.place?.trim(),lessonDateLabel(data.documentDate)].filter(Boolean).join(', ');

export function LessonPaper({data,logo,paper}:{data:LessonData;logo:string;paper:RefObject<HTMLElement>}){
  let offset=0;
  const header=(title:string)=><header className="document-letterhead lesson-paper-header">
    {data.layout?.showLogo===true&&logo&&<img className="paper-logo" src={logo} alt="Logo SDD"/>}
    <h2>{title}</h2>
    <p className="document-number">{data.number||(data.numberMode==='Manual'?'Nomor manual belum diisi':'Otomatis saat diterbitkan')}</p>
  </header>;
  const identities=(fields:string[][])=><table className="lesson-identities"><tbody>
    {fields.map(([label,value])=><tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>)}
  </tbody></table>;
  return <article ref={paper} className="paper document-paper lesson-paper" data-page-margin={25.4}
    data-page-orientation="portrait" style={{fontFamily:data.layout?.font??'Arial',fontSize:(data.layout?.size??11)+'pt',padding:'25.4mm'}}>
    {header('PROJECT LESSONS-LEARNED CHECKLIST')}
    {identities(columnLabels(data))}
    <h3>1. {checklist}</h3>
    <table className="lesson-paper-checklist">
      <colgroup>{widths.map((width,i)=><col key={i} style={{width:width+'%'}}/>)}</colgroup>
      <thead><tr>{headings.map(title=><th key={title} scope="col">{title}</th>)}</tr>
      <tr><td colSpan={5}>{instruction}</td></tr></thead>
      <tbody>{data.categories.map(category=>{
        const start=offset;
        offset+=category.items.length;
        return <CategoryPaper key={category.id} category={category} offset={start}/>;
      })}</tbody>
    </table>
    <section data-document-page-break>
      {header('PROJECT LESSONS-LEARNED DESCRIPTION')}
      <h3>2. {description}</h3>
      {identities(descriptionLabels(data))}
      <div className="lesson-paper-description" data-document-text>
        {data.description.split('\n').map((line,i)=><p key={i}>{line||'\u00a0'}</p>)}
      </div>
      <section className={'signature-preview'+(data.signatureMode==='manager'?' lesson-manager-only':'')} aria-label="Tanda tangan">
        {signers(data).map(({label,name,image})=>data.signatureMode==='manager'?<div key={label} className="assignment-signature lesson-manager-signature">{signatureDate(data)&&<p>{signatureDate(data)}</p>}
          <div className="signature-space"><div className="paper-signature-space">{image&&<img className="signed-image" src={image} alt={'Tanda tangan '+label}/>}</div>
            <p><strong>{name||'—'}</strong></p></div><p>{label}</p>
        </div>:<div key={label}><strong>{label}</strong><div className="paper-signature-space">{image&&<img src={image} alt={'Tanda tangan '+label}/>}</div><p>{name||'—'}</p></div>)}
      </section>
    </section>
  </article>;
}

function CategoryPaper({category,offset}:{category:LessonData['categories'][number];offset:number}){
  return <><tr className="lesson-paper-category" data-keep-with-next={category.items.length>0||undefined}><th colSpan={5}>{category.name}</th></tr>
    {category.items.map((item,index)=><tr key={item.id}><td>{offset+index+1}</td><td>{item.prompt}</td>
      {lessonAnswers.map(([key],index)=><td key={key}>{mark(item.answer,index)}</td>)}</tr>)}</>;
}

async function logoBytes(logo:string){
  const response=await fetch(logo);
  if(!response.ok)throw new Error('Logo dokumen gagal dimuat.');
  const blob=await response.blob();
  if(blob.type==='image/png')return new Uint8Array(await blob.arrayBuffer());
  const url=URL.createObjectURL(blob);
  try{
    const image=new Image();
    image.src=url;
    await image.decode();
    const scale=Math.min(1,480/image.naturalWidth,240/image.naturalHeight);
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
    const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Logo gagal dikonversi.')),'image/png'));
    return new Uint8Array(await png.arrayBuffer());
  }finally{URL.revokeObjectURL(url)}
}

async function signaturePng(source?:string){
  if(!source)return undefined;
  const image=new Image();
  image.src=source;
  await image.decode();
  const scale=Math.min(1,150/image.naturalWidth,54/image.naturalHeight);
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
  return {base64:canvas.toDataURL('image/png'),width:canvas.width,height:canvas.height};
}

export async function lessonWord(data:LessonData,logo:string){
  const [{AlignmentType,Document,ImageRun,Packer,Paragraph,Table,TableCell,TableRow,TextRun,WidthType},logoData,signatures]=await Promise.all([
    import('docx'),data.layout?.showLogo===true?logoBytes(logo):undefined,Promise.all(signers(data).map(async signer=>({...signer,png:await signaturePng(signer.image)}))),
  ]);
  const para=(value:string,{bold=false,center=false,breakBefore=false,keepNext=false}={})=>new Paragraph({
    alignment:center?AlignmentType.CENTER:undefined,pageBreakBefore:breakBefore,keepNext,
    spacing:{line:240,after:30},
    children:value.split('\n').map((text,index)=>new TextRun({text,break:index?1:undefined,bold,font:'Arial',size:20})),
  });
  const table=(rows:InstanceType<typeof TableRow>[],columnWidths?:number[])=>new Table({
    width:{size:100,type:WidthType.PERCENTAGE},columnWidths,
    margins:{top:45,bottom:45,left:75,right:75},rows,
  });
  const row=(values:string[],options:{header?:boolean;group?:boolean;note?:boolean}={})=>new TableRow({
    tableHeader:options.header||options.note,cantSplit:options.header||options.group||options.note,
    children:values.map((value,index)=>new TableCell({
      columnSpan:options.group||options.note?5:undefined,
      shading:options.header||options.group?{fill:options.header?'D7D7D7':'EEEEEE'}:undefined,
      children:[para(value,{bold:options.header||options.group,center:values.length===5&&index!==1,keepNext:options.group})],
    })),
  });
  const docHeader=(title:string)=>new Table({
    width:{size:100,type:WidthType.PERCENTAGE},columnWidths:[5400,5400],
    borders:{top:{style:'none'},bottom:{style:'none'},left:{style:'none'},right:{style:'none'},insideHorizontal:{style:'none'},insideVertical:{style:'none'}},
    rows:[new TableRow({cantSplit:true,children:[
      new TableCell({children:[...(logoData?[new Paragraph({keepNext:true,children:[new ImageRun({
        type:'png',data:logoData,transformation:{width:109,height:48},
      })]})]:[]),para(company,{bold:true,keepNext:true})]}),
      new TableCell({verticalAlign:'center',children:[new Paragraph({alignment:AlignmentType.RIGHT,children:[
        new TextRun({text:title,bold:true,font:'Arial',size:20}),
        new TextRun({text:lessonCode,break:1,bold:true,font:'Arial',size:20}),
      ]})]}),
    ]})],
  });
  let number=0;
  const rows=[row(headings,{header:true}),row([instruction],{note:true})];
  for(const category of data.categories){
    rows.push(row([category.name],{group:true}));
    for(const item of category.items)rows.push(row([String(++number),item.prompt,...lessonAnswers.map((_,index)=>mark(item.answer,index))]));
  }
  return Packer.toBlob(new Document({
    title:'Lesson Learned',styles:{default:{document:{run:{font:'Arial',size:20}}}},
    sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1440,bottom:1440,left:1440,right:1440}}},children:[
      docHeader(checklist),para('PROJECT LESSONS-LEARNED CHECKLIST',{bold:true,center:true,keepNext:true}),
      table(columnLabels(data).map(value=>row(value)),[2700,8000]),
      para('1. '+checklist,{bold:true,keepNext:true}),table(rows,[645,7540,860,860,860]),
      new Paragraph({pageBreakBefore:true,keepNext:true,spacing:{after:0, line:1,lineRule:'exact'}}),docHeader(description),para('2. '+description,{bold:true,keepNext:true}),table(descriptionLabels(data).map(value=>row(value)),[2700,8000]),
      new Paragraph({spacing:{before:120}}),
      table([new TableRow({children:[new TableCell({children:data.description.split('\n').map(line=>para(line))})]})]),
      table([new TableRow({cantSplit:true,children:signatures.map(({label,name,png})=>new TableCell({children:[
        ...(data.signatureMode==='manager'&&signatureDate(data)?[para(signatureDate(data),{keepNext:true})]:[]),
        para(label,{bold:true,keepNext:true}),
        ...(png?[new Paragraph({keepNext:true,children:[new ImageRun({type:'png',data:png.base64,transformation:{width:png.width,height:png.height}})]})]:[]),
        para(name||'—'),
      ]}))})]),
    ]}],
  }));
}

export async function lessonExcel(data:LessonData,logo:string){
  const [{default:ExcelJS},logoData,signatures]=await Promise.all([
    import('exceljs'),data.layout?.showLogo===true?logoBytes(logo):undefined,
    Promise.all(signers(data).map(async signer=>({...signer,png:await signaturePng(signer.image)}))),
  ]);
  const book=new ExcelJS.Workbook();
  const image=logoData?book.addImage({buffer:logoData.buffer as ArrayBuffer,extension:'png'}):undefined;
  const options={pageSetup:{paperSize:9,orientation:'portrait' as const,fitToPage:true,fitToWidth:1,fitToHeight:0,
    margins:{top:1,bottom:1,left:1,right:1,header:0,footer:0}}};
  const sheet=book.addWorksheet('Checklist',options);
  sheet.columns=[{width:7},{width:74},{width:8},{width:8},{width:8}];
  const notes=book.addWorksheet('Description',options);
  notes.columns=[{width:28},{width:78}];
  function brand(target:typeof sheet,title:string){
    target.getRow(1).height=40;
    if(image!==undefined)target.addImage(image,{tl:{col:0,row:0},ext:{width:109,height:48}});
    target.getCell('B1').value=title+' · '+lessonCode;
    target.getCell('B1').alignment={horizontal:'right',vertical:'middle',wrapText:true};
    target.addRow([company]);
  }
  function section(target:typeof sheet,title:string,last:number){
    const row=target.addRow([title]);
    target.mergeCells(row.number,1,row.number,last);
    row.getCell(1).font={bold:true};
    row.getCell(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE5E5E5'}};
  }
  brand(sheet,checklist);
  for(const [label,value] of columnLabels(data)){
    const date=label==='Date:'&&data.documentDate;
    const row=sheet.addRow([label,date?new Date(data.documentDate+'T00:00:00.000Z'):value]);
    sheet.mergeCells(row.number,2,row.number,5);
    if(date)row.getCell(2).numFmt='dd/mm/yyyy';
  }
  section(sheet,'1. '+checklist,5);
  const headingRow=sheet.addRow(headings);headingRow.font={bold:true};
  sheet.pageSetup.printTitlesRow=headingRow.number+':'+headingRow.number;
  const help=sheet.addRow([instruction]);
  sheet.mergeCells(help.number,1,help.number,5);
  let number=0;
  for(const category of data.categories){
    section(sheet,category.name,5);
    for(const item of category.items){
      const row=sheet.addRow([++number,item.prompt,...lessonAnswers.map((_,index)=>mark(item.answer,index)||null)]);
      row.height=Math.max(17,item.prompt.split('\n').reduce((total,line)=>total+Math.max(1,Math.ceil(line.length/65)),0)*15);
      row.getCell(2).alignment={wrapText:true,vertical:'top'};
      for(let col=3;col<=5;col++)row.getCell(col).alignment={horizontal:'center',vertical:'middle'};
    }
  }
  brand(notes,description);
  section(notes,'2. '+description,2);
  for(const values of descriptionLabels(data))notes.addRow(values);
  // Keep long descriptions editable and visible within Excel's maximum row height.
  for(const line of data.description.split('\n')){
    const segments=line.match(/[\s\S]{1,1200}/gu)??[''];
    for(const value of segments){
      const row=notes.addRow([value]);
      notes.mergeCells(row.number,1,row.number,2);
      row.height=Math.max(17,Math.ceil(value.length/85)*16);
      row.getCell(1).alignment={wrapText:true,vertical:'top'};
    }
  }
  if(data.signatureMode==='manager'&&signatureDate(data))notes.addRow([signatureDate(data)]);
  notes.addRow(signatures.map(({label})=>label)).font={bold:true};
  const images=notes.addRow([]);
  if(signatures.some(({png})=>png))images.height=43;
  signatures.forEach(({png},col)=>{
    if(png)notes.addImage(book.addImage({base64:png.base64,extension:'png'}),{tl:{col,row:images.number-1},ext:{width:png.width,height:png.height}});
  });
  notes.addRow(signatures.map(({name})=>name||'—'));
  return new Blob([new Uint8Array(await book.xlsx.writeBuffer())],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

export async function downloadLesson(format:DownloadFormat,data:LessonData,logo:string,paper:HTMLElement,name:string){
  if(format==='Word')downloadFile(await lessonWord(data,logo),name+'.docx');
  if(format==='Excel')downloadFile(await lessonExcel(data,logo),name+'.xlsx');
  if(format==='PDF')downloadFile(await buildDocumentPdf(paper,name),name+'.pdf');
}
