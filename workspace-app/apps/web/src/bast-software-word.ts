// Native, editable Word output for the approved Software BA layout.
export async function buildReviewedSoftwareWord(root:HTMLElement,name:string):Promise<Blob>{
 const source=root.querySelector('.ba-reviewed');
 if(!source)throw new Error('Dokumen BA Software belum tersedia.');
 const {Document,Packer,Paragraph,TextRun,Table,TableCell,TableRow,AlignmentType,WidthType,BorderStyle,ImageRun,VerticalAlign}=await import('docx');
 const managed=source.classList.contains('ba-managed-reviewed');
 const compliance=source.classList.contains('ba-compliance-reviewed');
 const black='171717',line='666666',bodyWidth=9026,left=managed?4513:compliance?5416:5330,right=bodyWidth-left;
 const none={style:BorderStyle.NONE,size:0,color:'FFFFFF'};
 const border={style:BorderStyle.SINGLE,size:4,color:line};
 const edges={top:border,bottom:border,left:border,right:border,insideHorizontal:border,insideVertical:border};
 const noEdges={top:none,bottom:none,left:none,right:none,insideHorizontal:none,insideVertical:none};
 const runs=(node:Node,size=22,bold=false):InstanceType<typeof TextRun>[]=>{
  if(node.nodeType===Node.TEXT_NODE)return node.textContent?[new TextRun({text:node.textContent,font:'Arial',size,bold,color:black})]:[];
  if(!(node instanceof HTMLElement))return [];
  if(node.tagName==='BR')return [new TextRun({break:1,font:'Arial',size,bold,color:black})];
  return Array.from(node.childNodes).flatMap(child=>runs(child,size,bold||node.tagName==='STRONG'||node.tagName==='B'));
 };
 const makeP=(el:HTMLElement,size=22,bold=false,after=160,before=0,center=false,lineHeight=290,keepNext=false)=>new Paragraph({
  alignment:center?AlignmentType.CENTER:el.classList.contains('ba-managed-narrative')?AlignmentType.JUSTIFIED:AlignmentType.LEFT,
  spacing:{before,after,line:lineHeight,lineRule:'atLeast' as const},keepNext,
  children:runs(el,size,bold),
 });
 const children:(InstanceType<typeof Paragraph>|InstanceType<typeof Table>)[]=[];
 const header=source.querySelector<HTMLTableElement>('table.ba-reviewed-header');
 if(!header)throw new Error('Header BA Software tidak tersedia.');
 const title=header.querySelector<HTMLElement>('h2')!;
 const project=header.querySelector<HTMLElement>('.ba-reviewed-project')!;
 const refs=Array.from(header.querySelectorAll<HTMLElement>('.ba-reviewed-refs p'));
 const logo=source.querySelector<HTMLImageElement>('img.paper-logo');
 if(logo?.complete&&logo.naturalWidth&&logo.naturalHeight){
   const canvas=document.createElement('canvas');const scale=Math.min(1,92/logo.naturalWidth,43/logo.naturalHeight);
   canvas.width=Math.max(1,Math.round(logo.naturalWidth*scale));canvas.height=Math.max(1,Math.round(logo.naturalHeight*scale));
   canvas.getContext('2d')?.drawImage(logo,0,0,canvas.width,canvas.height);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
   if(blob)children.push(new Paragraph({spacing:{after:100},children:[new ImageRun({type:'png',data:new Uint8Array(await blob.arrayBuffer()),transformation:{width:canvas.width,height:canvas.height}})]}));
 }
 const margins={top:100,bottom:100,left:120,right:120};
 const cell=(width:number,p:InstanceType<typeof Paragraph>[],rowSpan=1)=>new TableCell({width:{size:width,type:WidthType.DXA},margins,verticalAlign:VerticalAlign.TOP,rowSpan,children:p});
 children.push(new Table({width:{size:bodyWidth,type:WidthType.DXA},columnWidths:[left,right],borders:edges,rows:[
    new TableRow({cantSplit:true,children:[cell(left,[makeP(title,24,true,0,0,true,275)]),cell(right,refs.map(p=>makeP(p,18,false,30,0,false,230)),2)]}),
    new TableRow({cantSplit:true,children:[cell(left,compliance?Array.from(project.querySelectorAll<HTMLElement>('p')).map(p=>makeP(p,p.classList.contains('ba-compliance-project-label')?18:20,p.classList.contains('ba-compliance-project-label')||p.classList.contains('ba-compliance-project-name'),20,p.classList.contains('ba-compliance-location-label')?100:0,false,240)):[makeP(project,20,true,0,0,false,240)])]}),
 ]}));
 const visit=(parent:Element)=>{
  for(const el of Array.from(parent.children) as HTMLElement[]){
   if(el.matches('img.paper-logo,table.ba-reviewed-header,table.ba-reviewed-signatures'))continue;
   if(el.matches('p')){
    const t=el.textContent?.trim()??'';
    const opening=el.classList.contains('ba-reviewed-opening'),closing=el.classList.contains('ba-reviewed-close');
    const isParty=el.parentElement?.classList.contains('ba-reviewed-party');
    const isComplianceIdentity=el.parentElement?.classList.contains('ba-compliance-identity');
    const isName=/^Nama\s*:|^Jabatan\s*:/.test(t);
    const before=opening?280:closing?100:isName&&/^Nama/.test(t)?80:0;
    const after=opening?200:closing?200:isParty?(isName?60:180):160;
    if(isComplianceIdentity){
      const label=el.querySelector('span');const rest=Array.from(el.childNodes).filter(n=>n!==label);
      children.push(new Paragraph({tabStops:[{type:'left',position:1640}],spacing:{before:0,after:30,line:290,lineRule:'atLeast'},children:[new TextRun({text:label?.textContent??'',font:'Arial',size:22}),new TextRun({text:'\t',font:'Arial',size:22}),...rest.flatMap(n=>runs(n,22,false))]}));
    }else if(el.classList.contains('ba-compliance-numbered'))children.push(new Paragraph({alignment:AlignmentType.JUSTIFIED,indent:{left:400,hanging:280},spacing:{after:100,line:290,lineRule:'atLeast'},children:runs(el,22,false)}));
    else children.push(makeP(el,22,false,after,before,false,290));
   }else if(el.matches('table.ba-managed-detail')){
    const table=el as HTMLTableElement;
    const cols=Array.from(table.querySelectorAll<HTMLTableColElement>('colgroup col'));
    const widths=cols.map(col=>Math.round(bodyWidth*parseFloat(col.style.width)/100));
    if(widths.length)widths[widths.length-1]+=bodyWidth-widths.reduce((a,b)=>a+b,0);
    children.push(new Table({width:{size:bodyWidth,type:WidthType.DXA},columnWidths:widths,borders:edges,rows:Array.from(table.rows).map((row,i)=>new TableRow({tableHeader:i===0,cantSplit:row.textContent!.length<1500,children:Array.from(row.cells).map((td,j)=>new TableCell({width:{size:widths[j],type:WidthType.DXA},margins,verticalAlign:VerticalAlign.CENTER,children:[new Paragraph({alignment:i===0||td.classList.contains('ba-managed-center')?AlignmentType.CENTER:td.classList.contains('ba-managed-right')?AlignmentType.RIGHT:AlignmentType.LEFT,spacing:{after:0,line:260,lineRule:'atLeast'},children:runs(td,22,i===0)})]}))}))}));
   }else if(el.matches('ul,ol')){
    Array.from(el.children).forEach(item=>children.push(new Paragraph({spacing:{after:100,line:290,lineRule:'atLeast'},indent:{left:240,hanging:180},children:[new TextRun({text:'• ',font:'Arial',size:22}),...runs(item)]})));
   }else visit(el);
  }
 };
 visit(source);
 const signerCells=Array.from(source.querySelectorAll<HTMLElement>('.ba-reviewed-signatures td')).map(td=>{
   const heading=td.querySelector<HTMLElement>('.ba-reviewed-signer-heading')!;
   const signer=td.querySelector<HTMLElement>('.ba-reviewed-signer-name')!;
   return new TableCell({width:{size:4513,type:WidthType.DXA},margins:{top:0,bottom:0,left:80,right:80},children:[
    makeP(heading,20,!compliance,40,0,!compliance,240,true),
    new Paragraph({spacing:{after:managed?1160:compliance?1000:880},keepNext:true,children:[new TextRun({text:' ',font:'Arial',size:20})]}),
    makeP(signer,20,true,0,0,!compliance,240)
   ]});
 });
 if(compliance)signerCells.push(new TableCell({width:{size:4513,type:WidthType.DXA},children:[new Paragraph('')]}));
 children.push(new Table({width:{size:bodyWidth,type:WidthType.DXA},columnWidths:[4513,4513],borders:noEdges,rows:[new TableRow({cantSplit:true,children:signerCells})]}));
 const file=new Document({title:name,creator:'Shockwave PMO',styles:{default:{document:{run:{font:'Arial',size:22,color:black},paragraph:{spacing:{line:290,lineRule:'atLeast'}}}}},sections:[{properties:{page:{size:{width:11906,height:16838,orientation:'portrait'},margin:{top:1440,right:1440,bottom:1440,left:1440}}},children}]});
 return Packer.toBlob(file);
}
