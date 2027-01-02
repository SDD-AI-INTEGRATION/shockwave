import type {BaDraft,BaKind,BaRow} from './bast-ba-templates';

const wordNS='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const xmlNS='http://www.w3.org/XML/1998/namespace';
const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const dash='—';
const sourceFiles=new Map<BaKind,Promise<ArrayBuffer>>();
const dateFormat=new Intl.DateTimeFormat('id-ID',{dateStyle:'long',timeZone:'UTC'});
const dayFormat=new Intl.DateTimeFormat('id-ID',{weekday:'long',timeZone:'UTC'});

function fetchSource(kind:BaKind){
  let file=sourceFiles.get(kind);
  if(!file){
    file=fetch(import.meta.env.BASE_URL+'ba-templates/'+kind+'.docx').then(response=>{
      if(!response.ok)throw new Error('Template BA tidak dapat dibuka.');
      return response.arrayBuffer();
    }).catch(error=>{sourceFiles.delete(kind);throw error});
    sourceFiles.set(kind,file);
  }
  return file;
}
function date(value?:string,withDay=false){
  if(!value)return '';
  const day=new Date(value+'T00:00:00Z');
  if(!Number.isFinite(day.getTime()))return '';
  return (withDay?dayFormat.format(day)+', ':'')+dateFormat.format(day);
}
function valuesFor(draft:BaDraft){
  const v=draft.values;
  const get=(field:string)=>v[field]?.trim()||'';
  const value=(field:string)=>get(field)||dash;
  const labelledDate=(field:string)=>get(field)?'Tanggal : '+date(get(field)):'';
  const docDate=date(v.DATE,true);
  const references=['SPK','PKS','ST'].flatMap(field=>get(field)?[field+' No. '+get(field)+(date(v[field+'_DATE'])?' tanggal '+date(v[field+'_DATE']):'')]:[]);
  return {
    ...Object.fromEntries(Object.entries(v).map(([key,value])=>[key,value.trim()])),
    WORK:value('WORK'),WORK_UPPER:value('WORK').toLocaleUpperCase('id-ID'),
    CUSTOMER_UPPER:value('CUSTOMER').toLocaleUpperCase('id-ID'),
    CUSTOMER_PARTY:[value('CUSTOMER'),get('DIVISION')].filter(Boolean).join(', '),
    PROVIDER:value('PROVIDER'),PROVIDER_UPPER:value('PROVIDER').toLocaleUpperCase('id-ID'),
    SYSTEM:value('SYSTEM'),SYSTEM_UPPER:value('SYSTEM').toLocaleUpperCase('id-ID'),
    SHIP_TITLE:'DAFTAR PENGIRIMAN '+value('SYSTEM').toLocaleUpperCase('id-ID'),
    DATE:date(v.DATE)||dash,ACTIVITY_DATE:date(v.ACTIVITY_DATE||v.DATE,true)||dash,
    OPENING:docDate?'Pada hari ini, '+docDate+', kami yang bertanda tangan di bawah ini:':'Kami yang bertanda tangan di bawah ini:',
    CLOSING:'Demikian Berita Acara ini dibuat dan ditandatangani'+(get('CITY')?' di '+get('CITY'):'')+
      ' pada tanggal tersebut dalam rangkap secukupnya untuk dipergunakan sebagaimana mestinya.',
    SPK_LINE:get('SPK')||get('SPK_DATE')?'SPK : '+value('SPK')+(get('SPK_DATE')?'\n'+labelledDate('SPK_DATE'):''):'',
    PKS_LINE:get('PKS')?'PKS : '+get('PKS'):'',PKS_DATE_LINE:labelledDate('PKS_DATE'),
    ST_LINE:get('ST')?'ST : '+get('ST'):'',ST_DATE_LINE:labelledDate('ST_DATE'),
    REFERENCES:references.join(' dan ')||dash,
    FSD_REVIEW:get('FSD_REVIEW')||'PIHAK PERTAMA telah menerima dan memeriksa dokumen FSD sesuai kebutuhan pekerjaan.',
    SUPPORTING_DOCS:value('SUPPORTING_DOCS'),
    COMPLETION:'PIHAK KEDUA menyatakan bahwa pekerjaan '+value('WORK')+' telah diselesaikan. '+get('COMPLETION'),
    REPORT:[value('REPORT_TITLE'),get('REPORT_NUMBER'),date(v.REPORT_DATE),get('REPORT_ISSUER')].filter(Boolean).join(', '),
    OPTIONAL_ATTACHMENTS:get('ATTACHMENTS')?'Lampiran:\n'+get('ATTACHMENTS'):'',
    SENDER:[get('SENDER')||get('PROVIDER_SIGNER'),get('SENDER_ROLE')||get('PROVIDER_ROLE')].filter(Boolean).join(' · '),
    RECEIVER:[get('RECEIVER')||get('CUSTOMER_SIGNER'),get('RECEIVER_ROLE')||get('CUSTOMER_ROLE')].filter(Boolean).join(' · '),
  };
}
function textNodes(root:Document|Element){return Array.from(root.getElementsByTagNameNS(wordNS,'t'))}
function owner(element:Element,tag:string){
  for(let parent:Element|null=element;parent;parent=parent.parentElement){
    if(parent.namespaceURI===wordNS&&parent.localName===tag)return parent;
  }
}
function findMark(root:Document,mark:string,tag:string){
  const match=textNodes(root).find(node=>node.textContent?.includes('{{'+mark+'}}'));
  return match?owner(match,tag):undefined;
}
function writeText(element:Element,text:string){
  const [first,...lines]=text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').split(/\r?\n/);
  element.textContent=first;
  element.setAttributeNS(xmlNS,'xml:space','preserve');
  let tail:Element=element;
  for(const line of lines){
    const br=element.ownerDocument.createElementNS(wordNS,'w:br');
    const part=element.cloneNode(false);
    part.textContent=line;
    tail.after(br,part);
    tail=part as Element;
  }
}
function replace(root:Document|Element,values:Record<string,string>){
  for(const node of textNodes(root)){
    const raw=node.textContent??'';
    if(!raw.includes('{{'))continue;
    const next=raw.replace(/\{\{([A-Z_]+)\}\}/g,(_,key:string)=>values[key]??'');
    writeText(node,next);
  }
}
function repeat(source:Element|undefined,rows:Record<string,string>[]){
  if(!source)return;
  for(const values of rows){
    const clone=source.cloneNode(true) as Element;
    for(const paragraph of [clone,...Array.from(clone.getElementsByTagNameNS(wordNS,'p'))]){
      for(const key of ['paraId','textId'])paragraph.removeAttributeNS('http://schemas.microsoft.com/office/word/2010/wordml',key);
    }
    replace(clone,values);
    source.before(clone);
  }
  source.remove();
}
const filled=(rows:BaRow[])=>rows.filter(({cells})=>cells.some(value=>value.trim()));
const at=(cells:string[], index:number)=>cells[index]?.trim()||dash;
/** Apply the same A4 portrait / one-inch body margins as the shared document preview.
 * Work on the generated copy; leave the source Word templates untouched. */
function normalizeBaPageLayout(doc:Document){
  const pageWidth=11906,pageHeight=16838,margin=1440,contentWidth=pageWidth-2*margin;
  const all=(root:Document|Element,tag:string)=>Array.from(root.getElementsByTagNameNS(wordNS,tag));
  const child=(root:Element,tag:string)=>Array.from(root.children).find(node=>node.namespaceURI===wordNS&&node.localName===tag);
  const set=(node:Element,key:string,value:string|number)=>node.setAttributeNS(wordNS,'w:'+key,String(value));
  const number=(node:Element|undefined,key:string)=>Number(node?.getAttributeNS(wordNS,key)||0);
  for(const section of all(doc,'sectPr')){
    const size=child(section,'pgSz'),margins=child(section,'pgMar');
    if(size){set(size,'w',pageWidth);set(size,'h',pageHeight);set(size,'orient','portrait');set(size,'code',9)}
    if(margins){for(const side of ['top','right','bottom','left'])set(margins,side,margin);set(margins,'gutter',0)}
  }
  // Several fixed templates have grids wider than the new body. Keep column proportions
  // and align floating tables inside the margin rather than letting them cross it.
  for(const table of all(doc,'tbl')){
    const grid=child(table,'tblGrid'),columns=grid?all(grid,'gridCol'):[];
    const properties=child(table,'tblPr');
    const width=properties?child(properties,'tblW'):undefined;
    const indent=properties?child(properties,'tblInd'):undefined;
    const position=properties?child(properties,'tblpPr'):undefined;
    const indentWidth=Math.max(0,number(indent,'w'));
    if(indent&&number(indent,'w')<0)set(indent,'w',0);
    if(position){
      set(position,'horzAnchor','margin');set(position,'tblpXSpec','center');
      position.removeAttributeNS(wordNS,'tblpX');
      if(position.getAttributeNS(wordNS,'vertAnchor')==='page'&&number(position,'tblpY')<margin)
        set(position,'tblpY',margin);
    }
    const gridWidth=columns.reduce((sum,column)=>sum+number(column,'w'),0);
    const declared=width?.getAttributeNS(wordNS,'type')==='dxa'?number(width,'w'):0;
    const available=contentWidth-indentWidth;
    const scale=Math.min(1,available/Math.max(gridWidth,declared,1));
    if(scale>=1)continue;
    for(const column of columns)set(column,'w',Math.floor(number(column,'w')*scale));
    if(width&&declared)set(width,'w',Math.floor(declared*scale));
    for(const cellWidth of all(table,'tcW')){
      if(owner(cellWidth,'tbl')===table&&cellWidth.getAttributeNS(wordNS,'type')==='dxa')
        set(cellWidth,'w',Math.floor(number(cellWidth,'w')*scale));
    }
  }
}
export async function buildBaWord(kind:BaKind,draft:BaDraft){
  const [{default:JSZip},file]=await Promise.all([import('jszip'),fetchSource(kind)]);
  const zip=await JSZip.loadAsync(file);
  const source=await zip.file('word/document.xml')?.async('string');
  if(!source)throw new Error('Isi template BA tidak tersedia.');
  const doc=new DOMParser().parseFromString(source,'application/xml');
  if(doc.querySelector('parsererror'))throw new Error('Format template BA tidak dapat dibaca.');
  if(kind==='serah-terima-perangkat'){
    repeat(findMark(doc,'ROW_NO','tr'),filled(draft.rows.devices).map(({cells},index)=>({
      ROW_NO:String(index+1),ROW_ITEM:at(cells,0),ROW_MODEL:at(cells,1),ROW_QTY:at(cells,2),
    })));
  }
  if(kind==='sit'){
    repeat(findMark(doc,'SIT_ROW','p'),filled(draft.rows.activities).map(({cells})=>({SIT_ROW:at(cells,0)})));
  }
  if(kind==='unit-test-checklist'){
    const grouped=new Map<string,string[]>();
    for(const {cells} of filled(draft.rows.checks)){
      const group=cells[0].trim()||'Pengujian';
      const items=grouped.get(group)??[];
      items.push(at(cells,1)+' — '+at(cells,2)+(cells[3]?.trim()?' · '+cells[3].trim():''));
      grouped.set(group,items);
    }
    const groupMark=findMark(doc,'CHECK_GROUP','p');
    const itemMark=findMark(doc,'CHECK_ITEM','p');
    if(groupMark&&itemMark){
      for(const [category,items] of grouped){
        const heading=groupMark.cloneNode(true) as Element;
        replace(heading,{CHECK_GROUP:category.toLocaleUpperCase('id-ID')+' :'});
        groupMark.before(heading);
        for(const value of items){
          const item=itemMark.cloneNode(true) as Element;
          replace(item,{CHECK_ITEM:value});
          groupMark.before(item);
        }
      }
      groupMark.remove();itemMark.remove();
    }
    const shipments=filled(draft.rows.shipments);
    const row=findMark(doc,'SHIP_NO','tr');
    const table=row?owner(row,'tbl'):undefined;
    const heading=findMark(doc,'SHIP_TITLE','p');
    if(shipments.length){
      repeat(row,shipments.map(({cells},index)=>({
        SHIP_NO:String(index+1),SHIP_DATE:date(cells[0],true)||dash,SHIP_PLACE:at(cells,1),SHIP_RECEIVER:at(cells,2),
      })));
    }else{
      heading?.remove();table?.remove();
    }
  }
  const values=valuesFor(draft);
  if(!values.OPTIONAL_ATTACHMENTS)findMark(doc,'OPTIONAL_ATTACHMENTS','p')?.remove();
  replace(doc,values);
  normalizeBaPageLayout(doc);
  zip.file('word/document.xml',new XMLSerializer().serializeToString(doc));
  return zip.generateAsync({type:'blob',mimeType:mime,compression:'DEFLATE'});
}
