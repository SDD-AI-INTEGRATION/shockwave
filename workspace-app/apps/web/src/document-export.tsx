import {awaitDocumentLogos} from './safe-document-logo';
import { DownloadMenu, type DownloadFormat } from './download-menu';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { downloadFile } from './download';
import { NavIcon } from './nav-icon';
import { PendingButton } from './ui';

function documentSettings(paper:HTMLElement){
  const landscape=paper.dataset.pageOrientation==='landscape';
  const styled=paper.dataset.pageMargin!==undefined;
  const margin=styled?Number(paper.dataset.pageMargin):10;
  return {width:landscape?297:210,height:landscape?210:297,margin,landscape,styled,modernMom:!!paper.querySelector('.mom-modern-signing'),weekly:paper.classList.contains('weekly-standard-paper'),whiteTables:paper.classList.contains('bast-paper'),
    font:paper.style.fontFamily||'Figtree',size:parseFloat(paper.style.fontSize)||10};
}


type Format = DownloadFormat;
type Cell = { text:string; tone?:string; columnSpan?:number; rowSpan?:number; alignment?:string; headingCell?:boolean };
type Block =
  | { kind:'text'; text:string; heading?:number; tone?:string }
  | { kind:'table'; rows:Cell[][]; header:boolean; headerRows?:number; rowHeights?:number[]; colWidths?:number[] }
  | { kind:'pagebreak' }
  | { kind:'mom-signatures'; signers:{role:string;name:string;title:string;image?:HTMLImageElement}[] }
  | { kind:'image'; element:HTMLImageElement|SVGSVGElement };

const palette:Record<string,{fill:string;ink:string}> = {
  green:{fill:'DCF1E8',ink:'146045'}, amber:{fill:'FFF0CF',ink:'75500B'},
  red:{fill:'FBE2E4',ink:'902F40'}, violet:{fill:'EEE8FC',ink:'51339B'},
  neutral:{fill:'EEF1F6',ink:'44516A'},
};

function tone(element:Element) {
  for(const name of Object.keys(palette)){
    if(element.matches('.pill-'+name)||element.querySelector('.pill-'+name))return name;
  }
}

function documentText(element:Element):string {
  return Array.from(element.childNodes).map(node=>{
    if(node.nodeType===Node.TEXT_NODE)return node.textContent??'';
    if(!(node instanceof Element)||node.matches('[data-no-export], img, svg'))return '';
    if(node.matches('br'))return '\n';
    const value=documentText(node);
    return node.matches('p, div, li')?'\n'+value+'\n':node.matches('.pill')?value+' · ':value;
  }).join('').replace(/ ·\s*\n/g,'\n').replace(/ ·\s*$/,'').replace(/\n\n+/g,'\n').trim();
}

function blocks(root:Element):Block[] {
  return Array.from(root.children).flatMap((el):Block[]=>{
    if(el.matches('[data-no-export]'))return [];
    if(el.hasAttribute('data-document-page-break'))return [{kind:'pagebreak'},...blocks(el)];
    if(el.matches('.mom-modern-signatures'))return [{kind:'mom-signatures',signers:Array.from(el.children,signer=>({
      role:signer.querySelector('p')?.textContent?.trim()??'',
      name:signer.querySelector('.mom-signature-name')?.textContent?.trim()??'',
      title:signer.querySelector('.mom-signature-name + p')?.textContent?.trim()??'',
      image:signer.querySelector<HTMLImageElement>('.paper-signature-space img')??undefined,
    }))}];
    if(el instanceof HTMLImageElement||el instanceof SVGSVGElement)return [{kind:'image',element:el}];
    if(el instanceof HTMLTableElement){
      const rows=Array.from(el.rows);
      return [{
        kind:'table',header:!!el.tHead,headerRows:el.tHead?.rows.length??0,
        rows:rows.map(row=>Array.from(row.cells,cell=>({text:documentText(cell),tone:tone(cell),
          columnSpan:cell.colSpan>1?cell.colSpan:undefined,rowSpan:cell.rowSpan>1?cell.rowSpan:undefined,alignment:getComputedStyle(cell).textAlign,headingCell:cell.tagName==='TH'}))),
        rowHeights:rows.map(row=>Number(row.dataset.exportRowHeight)||0),
        colWidths:Array.from(el.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col'),col=>Number.parseFloat(col.style.width)),
      }];
    }
    if(el.matches('dl'))return [{kind:'table',header:false,rows:Array.from(el.querySelectorAll('dt')).map(label=>[{text:documentText(label)},{text:documentText(label.nextElementSibling??label)}])}];
    if(el.matches('ol,ul'))return Array.from(el.children).map((li,i)=>({kind:'text',text:(el.matches('ol')?(i+1)+'. ':'• ')+documentText(li)}));
    const text=documentText(el);
    if(el.matches('.preview-status-badges'))return [{kind:'text',text,tone:tone(el)}];
    if(el.matches('h1,h2,h3,h4,h5,h6,p,footer,figcaption,.watermark')){
      return text?[{kind:'text',text,heading:/^H\d$/.test(el.tagName)?Number(el.tagName[1]):undefined,tone:tone(el)}]:[];
    }
    return blocks(el);
  });
}

async function picture(element:HTMLImageElement|SVGSVGElement) {
  const isPhoto=element instanceof HTMLImageElement;
  const img=new Image();
  let source:string;
  if(isPhoto)source=element.src;
  else {
    const svg=element.cloneNode(true) as SVGSVGElement;
    svg.setAttribute('width',String(element.viewBox.baseVal.width));
    svg.setAttribute('height',String(element.viewBox.baseVal.height));
    source=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
  }
  try{
    img.src=source;
    await img.decode();
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1200/img.naturalWidth,640/img.naturalHeight);
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height);
    const fit=Math.min(element.matches('.paper-logo')?104/canvas.width:560/canvas.width,element.matches('.paper-logo')?42/canvas.height:155/canvas.height);
    return {image:canvas.toDataURL('image/png'),width:Math.max(1,Math.round(canvas.width*fit)),height:Math.max(1,Math.round(canvas.height*fit))};
  }finally{if(!isPhoto)URL.revokeObjectURL(source)}
}

async function wordDocument(source:Block[], pageSettings:ReturnType<typeof documentSettings>){
  const { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, ImageRun, HeadingLevel, HeightRule, WidthType, BorderStyle, AlignmentType, TableLayoutType, convertMillimetersToTwip }=await import('docx');
  const para=(text:string, options:{heading?:number;tone?:string;header?:boolean;table?:boolean;alignment?:string}={})=>{
    const {heading,tone,header}=options;
    const color=tone?palette[tone].ink:pageSettings.weekly?'222222':'14224B';
    return new Paragraph({
      heading:heading===2?HeadingLevel.TITLE:heading===3?HeadingLevel.HEADING_1:heading===4?HeadingLevel.HEADING_2:heading?HeadingLevel.HEADING_3:undefined,
      spacing:pageSettings.weekly?{after:heading?70:options.table?15:50,line:options.table?240:260}:{after:heading?100:options.table?40:75,line:heading||options.table?280:360}, keepNext:!!heading,
      alignment:pageSettings.weekly?(heading===2||options.alignment==='center'?AlignmentType.CENTER:options.alignment==='right'?AlignmentType.RIGHT:AlignmentType.LEFT):undefined,
      shading:pageSettings.weekly&&heading===3?{fill:'D7D7D7'}:undefined,
      children:text.split('\n').map((line,index)=>new TextRun({text:line,break:index?1:undefined,bold:!!heading||header||!!tone,color,font:pageSettings.modernMom?(pageSettings.styled?pageSettings.font:'Arial'):pageSettings.styled?pageSettings.font:heading?'Bricolage Grotesque':'Figtree',size:pageSettings.modernMom?(heading===2?28:heading?24:pageSettings.styled?pageSettings.size*2:22):pageSettings.weekly?(heading===2?28:heading?24:pageSettings.size*2):heading===2?pageSettings.size*2+14:heading?pageSettings.size*2+3:pageSettings.size*2})),
    });
  };
  const children:Array<InstanceType<typeof Paragraph>|InstanceType<typeof Table>>=[];
  const weeklyBorder={style:BorderStyle.SINGLE,size:4,color:'666666'};
  for(const block of source){
    if(block.kind==='text')children.push(para(block.text,block));
    if(block.kind==='pagebreak')children.push(new Paragraph({pageBreakBefore:true,children:[new TextRun({text:''})]}));
    if(block.kind==='table'&&block.rows.length)children.push(new Table({
      width:{size:100,type:WidthType.PERCENTAGE},
      margins:pageSettings.weekly?{top:35,bottom:35,left:65,right:65}:{top:65,bottom:35,left:90,right:90},
      layout:pageSettings.weekly?TableLayoutType.FIXED:undefined,
      columnWidths:pageSettings.weekly&&block.colWidths?.length&&block.colWidths.every(width=>Number.isFinite(width)&&width>0)?block.colWidths.map(width=>Math.round(convertMillimetersToTwip(pageSettings.width-pageSettings.margin*2)*width/100)):undefined,
      borders:pageSettings.weekly?{top:weeklyBorder,bottom:weeklyBorder,left:weeklyBorder,right:weeklyBorder,insideHorizontal:weeklyBorder,insideVertical:weeklyBorder}:undefined,
      rows:block.rows.map((row,i)=>new TableRow({
        tableHeader:block.header&&i<(block.headerRows??1),
        cantSplit:block.header&&i<(block.headerRows??1),
        height:block.rowHeights?.[i]?{value:block.rowHeights[i]*15,rule:HeightRule.ATLEAST}:undefined,
        children:row.map(cell=>new TableCell({
          shading:pageSettings.whiteTables?{fill:'FFFFFF'}:pageSettings.weekly?(cell.headingCell?{fill:'EEEEEE'}:cell.tone?{fill:palette[cell.tone].fill}:undefined):block.header&&i<(block.headerRows??1)?{fill:'EAF0FC'}:cell.tone?{fill:palette[cell.tone].fill}:i%2?{fill:'F5F7FB'}:undefined,
          columnSpan:cell.columnSpan,rowSpan:cell.rowSpan,
          children:[para(cell.text,{tone:cell.tone,header:pageSettings.weekly?cell.headingCell:block.header&&i<(block.headerRows??1),table:true,alignment:cell.alignment})],
        })),
      })),
    }));
    if(block.kind==='mom-signatures'){
      // One borderless, non-splitting row keeps each approval's paired signatures
      // together. The reserved signing area is 24 mm, matching the preview.
      const none={style:BorderStyle.NONE,size:0,color:'FFFFFF'};
      const font=pageSettings.styled?pageSettings.font:'Arial',size=pageSettings.styled?pageSettings.size*2:22;
      const paragraph=(text:string,bold=false,name=false)=>new Paragraph({
        alignment:AlignmentType.CENTER,spacing:{after:20},keepNext:!name,
        border:name?{top:{style:BorderStyle.SINGLE,size:4,color:'B4BDCC',space:5}}:undefined,
        children:[new TextRun({text,font,size,bold,color:'14224B'})],
      });
      const signerCells=await Promise.all(block.signers.map(async signer=>{
        const drawing=signer.image?await picture(signer.image):undefined;
        const scale=drawing?Math.min(1,76/drawing.height,196/drawing.width):1;
        return new TableCell({margins:{left:140,right:140,top:0,bottom:80},children:[
          paragraph(signer.role,true),
          new Paragraph({alignment:AlignmentType.CENTER,keepNext:true,
            spacing:{line:convertMillimetersToTwip(24),lineRule:'atLeast' as const,after:20},
            children:drawing?[new ImageRun({type:'png',data:drawing.image,transformation:{width:Math.round(drawing.width*scale),height:Math.round(drawing.height*scale)}})]:[new TextRun({text:' ',font,size})]}),
          paragraph(signer.name,true,true),
          ...(signer.title?[paragraph(signer.title,false,true)]:[]),
        ]});
      }));
      children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},borders:{top:none,bottom:none,left:none,right:none,insideHorizontal:none,insideVertical:none},
        rows:[new TableRow({cantSplit:true,children:signerCells})]}));
    }
    if(block.kind==='image'){
      const {image,width,height}=await picture(block.element);
      children.push(new Paragraph({children:[new ImageRun({type:'png',data:image,transformation:{width,height}})]}));
    }
  }
  const margin=convertMillimetersToTwip(pageSettings.margin);
  const page={
    size:{width:convertMillimetersToTwip(pageSettings.landscape?pageSettings.height:pageSettings.width),height:convertMillimetersToTwip(pageSettings.landscape?pageSettings.width:pageSettings.height),orientation:pageSettings.landscape?'landscape' as const:'portrait' as const},
    margin:{top:margin,bottom:margin,left:margin,right:margin},
  };
  const doc=new Document({styles:{default:{document:{run:{font:pageSettings.weekly?'Arial':'Figtree',size:pageSettings.weekly?pageSettings.size*2:20}}}},sections:[{properties:{page},children}]});
  return Packer.toBlob(doc);
}

export function buildDocumentWord(element:HTMLElement){return wordDocument(blocks(element),documentSettings(element));}

async function excelDocument(source:Block[], name:string, pageSettings:ReturnType<typeof documentSettings>){
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();
  const sheet=book.addWorksheet('Dokumen',{pageSetup:{paperSize:9,orientation:pageSettings.landscape?'landscape':'portrait',fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:pageSettings.margin/25.4,right:pageSettings.margin/25.4,top:pageSettings.margin/25.4,bottom:pageSettings.margin/25.4,header:0,footer:0}}});
  const columns=Math.max(3,...source.map(block=>block.kind==='table'?block.rows[0]?.length??0:0));
  sheet.columns=Array.from({length:columns},()=>({width:columns>4?21:27}));
  for(const block of source){
    if(block.kind==='text'){
      const row=sheet.addRow([block.text]);
      sheet.mergeCells(row.number,1,row.number,columns);
      const cell=row.getCell(1);
      cell.alignment={wrapText:true,vertical:'middle',indent:1};
      cell.font={bold:!!block.heading||!!block.tone,name:pageSettings.font,size:block.heading===2?pageSettings.size+7:block.heading?pageSettings.size+2:pageSettings.size,color:{argb:'FF'+(block.tone?palette[block.tone].ink:'14224B')}};
      if(block.heading||block.tone)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+(block.tone?palette[block.tone].fill:'EAF0FC')}};
      row.height=Math.min(405,Math.max(block.heading===2?32:19,block.text.split('\n').reduce((count,line)=>count+Math.max(1,Math.ceil(line.length/(columns*20))),0)*15+5));
    }
    if(block.kind==='table'){
      block.rows.forEach((cells,index)=>{
        const row=sheet.addRow(cells.map(cell=>cell.text));
        row.height=Math.min(405,Math.max(20,block.rowHeights?.[index]?block.rowHeights[index]*.75:0,...cells.map(cell=>cell.text.split('\n').reduce((count,line)=>count+Math.max(1,Math.ceil(line.length/(columns>4?20:26))),0)*14+6)));
        row.eachCell({includeEmpty:true},(cell,i)=>{
          const header=block.header&&index===0;
          const tone=cells[i-1]?.tone;
          cell.font={name:pageSettings.font,size:pageSettings.size,bold:header||!!tone,color:{argb:'FF'+(header?'FFFFFF':tone?palette[tone].ink:'14224B')}};
          cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+(header?'213969':tone?palette[tone].fill:index%2?'F5F7FB':'FFFFFF')}};
          cell.alignment={wrapText:true,vertical:'top',indent:1};
          cell.border={bottom:{style:'thin',color:{argb:'FFDCE0EA'}}};
        });
      });
      sheet.addRow([]);
    }
    if(block.kind==='image'){
      const {image,width,height}=await picture(block.element);
      const row=sheet.addRow([]);
      row.height=height*.75+9;
      sheet.addImage(book.addImage({base64:image,extension:'png'}),{tl:{col:0.08,row:row.number-0.94},ext:{width,height}});
    }
  }
  const buffer=await book.xlsx.writeBuffer();
  downloadFile(new Blob([new Uint8Array(buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name+'.xlsx');
}

function captureStyles(){
  const nodes=new Set<Node>();
  const styles:{media:string;css:string}[]=[];
  for(const sheet of document.styleSheets){
    if(!sheet.ownerNode)continue;
    if(sheet.disabled){
      nodes.add(sheet.ownerNode);
      continue;
    }
    // Reuse the loaded CSS. html2canvas otherwise reloads linked styles in its
    // iframe and can render an unstyled page when that request fails.
    const css=Array.from(sheet.cssRules,rule=>rule.cssText).join('\n');
    nodes.add(sheet.ownerNode);
    styles.push({media:sheet.media.mediaText,css});
  }
  return {nodes,styles};
}

export async function buildDocumentPdf(element:HTMLElement,name:string,previewClass?:string){
  await awaitDocumentLogos(element);
  const [{default:html2canvas},{jsPDF}]=await Promise.all([import('html2canvas'),import('jspdf')]);
  const documentPage=documentSettings(element);
  const contentWidth=documentPage.width-2*documentPage.margin;
  const contentHeight=documentPage.height-2*documentPage.margin;
  const orientation=documentPage.landscape?'landscape':'portrait';
  const host=document.createElement('div');
  host.className='document-export-surface';
  host.style.width=contentWidth+'mm';
  host.setAttribute('aria-hidden','true');
  const copy=element.cloneNode(true) as HTMLElement;
  if(previewClass)copy.classList.add(previewClass);
  copy.style.removeProperty('zoom');
  copy.style.removeProperty('padding');
  copy.querySelectorAll('[data-no-export]').forEach(node=>node.remove());
  host.append(copy);
  document.body.append(host);
  try{
    await Promise.all([document.fonts.ready,...Array.from(copy.querySelectorAll('img'),image=>image.decode().catch(()=>{}))]);
    const bounds=copy.getBoundingClientRect();
    const {nodes:stylesheetNodes,styles}=captureStyles();
    const windowWidth=window.innerWidth;
    const windowHeight=window.innerHeight;
    const font=getComputedStyle(copy).fontFamily;
    const width=Math.ceil(bounds.width);
    const height=Math.ceil(bounds.height);
    const pdf=new jsPDF({unit:'mm',format:'a4',orientation,compress:true});
    pdf.setProperties({title:copy.querySelector('h2')?.textContent??name,creator:'Shockwave PMO'});
    const {margin}=documentPage;
    const pageWidth=contentWidth;
    const pageHeight=contentHeight;
    const nominalLimit=Math.floor(pageHeight*width/pageWidth);
    const compact=copy.classList.contains('risk-paper')&&height<=nominalLimit*1.09;
    const limit=compact?Math.max(height,nominalLimit):nominalLimit;
    const offset=(node:Element)=>Math.floor(node.getBoundingClientRect().top-bounds.top);
    const keepTogether=Array.from(copy.querySelectorAll('.assignment-signature,.signature-preview,.paper-photos'),block=>({
      start:offset(block),end:offset(block)+block.getBoundingClientRect().height,
    }));
    const breaks=[...new Set(Array.from(copy.querySelectorAll('h3,h4,p,tbody tr,figure,figure svg,dl,li,.paper-photos,.signature-preview,.assignment-signature,footer'),offset))]
      .filter(position=>!keepTogether.some(block=>position>block.start&&position<block.end)).sort((a,b)=>b-a);
    const forcedBreaks=Array.from(copy.querySelectorAll('[data-document-page-break]'),offset).sort((a,b)=>a-b);
    const fitPages=Array.from(copy.querySelectorAll('[data-document-fit-page]'),node=>({
      start:offset(node),end:node.nextElementSibling?offset(node.nextElementSibling):height,
    }));
    const withheld=new Set(Array.from(copy.querySelectorAll('[data-keep-with-next]'),row=>row.nextElementSibling?offset(row.nextElementSibling):-1));
    const textBreaks=Array.from(copy.querySelectorAll('[data-document-text] p')).flatMap(paragraph=>{
      const box=paragraph.getBoundingClientRect();
      const line=Number.parseFloat(getComputedStyle(paragraph).lineHeight);
      if(!Number.isFinite(line)||line<=0)return [];
      return Array.from({length:Math.max(0,Math.round(box.height/line)-1)},(_,index)=>
        Math.round(box.top-bounds.top+(index+1)*line));
    });
    const safeBreaks=[...new Set([...breaks,...textBreaks])].filter(position=>!withheld.has(position)).sort((a,b)=>b-a);
    const tableHeaders=Array.from(copy.querySelectorAll('table')).flatMap(table=>{
      if(!table.tHead||!table.tBodies[0]?.rows.length)return [];
      return [{
        headTop:offset(table.tHead),headHeight:Math.ceil(table.tHead.getBoundingClientRect().height),
        firstRow:offset(table.tBodies[0].rows[0]),bottom:offset(table)+table.getBoundingClientRect().height,
      }];
    });
    const renderWidth=compact?Math.min(pageWidth,pageHeight*width/height):pageWidth;
    const mmPerPixel=renderWidth/width;
    const rasterScale=1.75;
    const batchHeight=Math.floor(12_000_000/(Math.ceil(width*rasterScale)*rasterScale));
    let batch:{canvas:HTMLCanvasElement;start:number;end:number}|undefined;
    const headers=new Map<number,HTMLCanvasElement>();
    const capture=(start:number,length:number)=>html2canvas(copy,{
      backgroundColor:'#ffffff',scale:rasterScale,y:start,width,height:length,logging:false,
      windowWidth,windowHeight,
      ignoreElements:node=>stylesheetNodes.has(node)||(node.parentElement===document.body&&node!==host),
      async onclone(clone,clonedPaper){
        try{
          for(const {css,media} of styles){
            const style=clone.createElement('style');
            style.media=media;
            style.textContent=css;
            clone.head.append(style);
          }
          const measured=clonedPaper.getBoundingClientRect();
          const frame=clone.defaultView;
          await clone.fonts.ready;
          const loaded=clonedPaper.getBoundingClientRect();
          if(!frame||Math.abs(measured.width-bounds.width)>2||Math.abs(loaded.height-bounds.height)>3||
            frame.getComputedStyle(clonedPaper).fontFamily!==font){
            throw new Error('Tata letak dokumen tidak siap dirender.');
          }
        }catch(error){
          clone.defaultView?.frameElement?.remove();
          throw error;
        }
      },
    });
    async function renderSlice(start:number,length:number,y:number,isHeader=false,fit=1){
      let canvas=isHeader?headers.get(start):undefined;
      if(!canvas){
        if(!batch||start<batch.start||start+length>batch.end){
          if(isHeader)canvas=await capture(start,length);
          else {
            if(batch)batch.canvas.width=0;
            const size=Math.min(height-start,Math.max(length,batchHeight));
            batch={canvas:await capture(start,size),start,end:start+size};
          }
        }
        if(!canvas&&batch){
          const offset=Math.floor((start-batch.start)*rasterScale);
          canvas=document.createElement('canvas');
          canvas.width=batch.canvas.width;
          canvas.height=Math.floor(length*rasterScale);
          const context=canvas.getContext('2d');
          if(!context)throw new Error('Kanvas dokumen tidak tersedia.');
          context.drawImage(batch.canvas,0,offset,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
        }
        if(isHeader&&canvas)headers.set(start,canvas);
      }
      if(!canvas)throw new Error('Bagian dokumen tidak dapat dirender.');
      pdf.addImage(canvas.toDataURL('image/png'),'PNG',margin+(pageWidth-renderWidth*fit)/2,y,renderWidth*fit,length*mmPerPixel*fit,undefined,'FAST');
    }
    for(let top=0;top<height;){
      const fitPage=fitPages.find(page=>page.start===top);
      if(fitPage){
        if(top)pdf.addPage('a4',orientation);
        const length=fitPage.end-top;
        await renderSlice(top,length,margin,false,Math.min(1,nominalLimit/length));
        top=fitPage.end;
        continue;
      }
      const header=tableHeaders.find(table=>top>=table.firstRow&&top<table.bottom);
      const capacity=Math.max(1,limit-(header?.headHeight??0));
      const max=Math.min(height,top+capacity);
      const forced=forcedBreaks.find(position=>position>top&&position<=max);
      const end=forced??(max===height?height:safeBreaks.find(position=>position<=max&&position>top+24)??max);
      if(top)pdf.addPage('a4',orientation);
      if(header)await renderSlice(header.headTop,header.headHeight,margin,true);
      await renderSlice(top,end-top,margin+(header?.headHeight??0)*mmPerPixel);
      top=end;
    }
    const pages=pdf.getNumberOfPages();
    if(pages>1){
      pdf.setFontSize(8);
      pdf.setTextColor('#596987');
      for(let page=1;page<=pages;page++){
        pdf.setPage(page);
        pdf.text('Halaman '+page+' / '+pages,documentPage.width-documentPage.margin,documentPage.height-5,{align:'right'});
      }
    }
    return pdf.output('blob');
  }finally{host.remove()}
}

export async function printDocument(paper:HTMLElement,name:string,pdfBuilder=buildDocumentPdf){
  const documentPage=documentSettings(paper);
  const tab=window.open('about:blank','_blank');
  if(!tab)throw new Error('Izinkan jendela baru untuk mencetak dokumen.');
  tab.opener=null;
  const target=tab.document;
  target.title=name;
  target.body.textContent='Menyiapkan dokumen untuk dicetak…';
  let pdf:import('pdfjs-dist').PDFDocumentProxy|undefined;
  try{
    const [blob,pdfjs,worker]=await Promise.all([
      pdfBuilder(paper,name),import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    if(tab.closed)return;
    pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
    pdf=await pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false}).promise;
    const css=target.createElement('style');
    css.textContent=`
      body{margin:0;background:#edf0f5;color:#222;font:14px Arial,sans-serif}
      .print-toolbar{display:flex;align-items:center;gap:12px;padding:12px;flex-wrap:wrap}
      button{padding:8px 16px}
      canvas{display:block;width:${documentPage.width}mm;height:${documentPage.height}mm;margin:0 auto 8px;background:white}
      @page{size:A4 ${documentPage.landscape?'landscape':'portrait'};margin:0}
      @media print{body{background:white}.print-toolbar{display:none}canvas{margin:0;break-after:page}canvas:last-child{break-after:auto}}
    `;
    target.head.append(css);
    const pages=target.createDocumentFragment();
    for(let i=1;i<=pdf.numPages;i++){
      if(tab.closed)return;
      const page=await pdf.getPage(i);
      const viewport=page.getViewport({scale:2});
      const canvas=target.createElement('canvas');
      canvas.width=Math.ceil(viewport.width);
      canvas.height=Math.ceil(viewport.height);
      const context=canvas.getContext('2d');
      if(!context)throw new Error('Kanvas untuk mencetak dokumen tidak tersedia.');
      await page.render({canvasContext:context,viewport}).promise;
      pages.append(canvas);
    }
    if(tab.closed)return;
    const toolbar=target.createElement('div');
    toolbar.className='print-toolbar';
    const button=target.createElement('button');
    button.type='button';
    button.textContent='Cetak';
    button.addEventListener('click',()=>tab.print());
    const help=target.createElement('span');
    help.textContent='Klik Cetak untuk membuka dialog pencetakan browser.';
    toolbar.append(button,help);
    target.body.replaceChildren(toolbar,pages);
    // Never automatically open a native modal print dialog from the opener.
    // The explicit print action is available in this separate preview tab;
    // the main app can immediately clear its preparing state and remain usable.
  }catch(error){
    tab.close();throw error;
  }finally{await pdf?.destroy()}
}

export function DocumentPrint({paper,name,onError,disabled,pdfBuilder}:{paper:RefObject<HTMLElement>;name:string;onError:(message:string)=>void;disabled?:boolean;pdfBuilder?:(source:HTMLElement,name:string)=>Promise<Blob>}){
  const [printing,setPrinting]=useState(false);
  const working=useRef(false);
  async function print(){
    if(!paper.current||working.current||disabled)return;
    working.current=true;setPrinting(true);onError('');
    try{await printDocument(paper.current,name,pdfBuilder)}
    catch(error){onError('Cetak gagal. '+(error as Error).message)}
    finally{working.current=false;setPrinting(false)}
  }
  return <PendingButton className="button" type="button" disabled={disabled} pending={printing?'Menyiapkan cetak…':undefined} onClick={()=>void print()}>
    <NavIcon name="print"/> Cetak
  </PendingButton>;
}

export function DocumentExport({paper,name,autoFormat,formats=['Word','Excel','PDF'],onError,label,disabled,describedBy}:{
  autoFormat?:Format;paper:RefObject<HTMLElement>;name:string;label?:string;disabled?:boolean;describedBy?:string;formats?:readonly Format[];onError:(message:string)=>void;
}){
  const [busy,setBusy]=useState(false);
  const working=useRef(false);
  async function download(format:Format){
    const document=paper.current;
    if(disabled||!document||working.current)return;
    working.current=true;setBusy(true);onError('');
    try{
      await awaitDocumentLogos(document);
      if(format==='PDF')downloadFile(await buildDocumentPdf(document,name),name+'.pdf');
      else if(format==='Word'&&document.querySelector('.ba-reviewed')){const {buildReviewedSoftwareWord}=await import('./bast-software-word');downloadFile(await buildReviewedSoftwareWord(document,name),name+'.docx');}
      else if(format==='Word')downloadFile(await buildDocumentWord(document),name+'.docx');
      else await excelDocument(blocks(document),name,documentSettings(document));
    }catch(error){onError('Unduhan gagal. '+(error as Error).message)}finally{working.current=false;setBusy(false)}
  }
  const started=useRef(false);
  useEffect(()=>{
    if(autoFormat && !started.current && !disabled && paper.current){
      started.current=true;
      void download(autoFormat);
    }
  });
  return <DownloadMenu label={label} available={formats} busy={busy} disabled={disabled} describedBy={describedBy} download={format=>void download(format)}/>;
}
