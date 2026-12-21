type PdfSnapshot={revision:string;blob:Promise<Blob>};
const snapshots=new WeakMap<HTMLElement,PdfSnapshot>();

export function buildBaPdf(source:HTMLElement,name:string):Promise<Blob>{
  const revision=source.dataset.baRevision;
  if(!revision)return Promise.reject(new Error('Dokumen sedang disiapkan.'));
  const saved=snapshots.get(source);
  if(saved?.revision===revision)return saved.blob;
  const blob=capturePages(source,name).catch(error=>{
    if(snapshots.get(source)?.blob===blob)snapshots.delete(source);
    throw error;
  });
  snapshots.set(source,{revision,blob});
  return blob;
}

async function capturePages(source:HTMLElement,name:string){
  const host=document.createElement('div');
  host.className='ba-pdf-capture';
  host.setAttribute('aria-hidden','true');
  host.append(source.cloneNode(true));
  document.body.append(host);
  try{
    const pages=Array.from(host.querySelectorAll<HTMLElement>('.ba-docx-wrapper > section.ba-docx'));
    if(!pages.length)throw new Error('Halaman dokumen belum tersedia.');
    const [{default:html2canvas},{jsPDF}]=await Promise.all([import('html2canvas'),import('jspdf')]);
    await Promise.all([document.fonts.ready,...Array.from(host.querySelectorAll('img'),image=>image.decode().catch(()=>{}))]);
    let pdf:InstanceType<typeof jsPDF>|undefined;
    for(const page of pages){
      const bounds=page.getBoundingClientRect();
      const width=Math.ceil(bounds.width);
      const length=Math.max(Math.ceil(bounds.height),page.scrollHeight);
      const nominal=Math.round(Number.parseFloat(getComputedStyle(page).minHeight))||length;
      if(!width||!length)throw new Error('Ukuran halaman dokumen tidak dapat dibaca.');
      const format:[number,number]=[width*25.4/96,nominal*25.4/96];
      const orientation=format[0]>format[1]?'landscape':'portrait';
      const possibleBreaks=Array.from(page.querySelectorAll('article > p, article tr'),node=>Math.floor(node.getBoundingClientRect().top-bounds.top));
      const options={scale:1.6,backgroundColor:'#ffffff',logging:false,windowWidth:Math.max(width,window.innerWidth)};
      for(let start=0;start<length;){
        const limit=Math.min(start+nominal,length);
        const candidates=possibleBreaks.filter(offset=>offset>start+nominal*0.65&&offset<=limit);
        const end=limit===length||!candidates.length?limit:Math.max(...candidates);
        const canvas=await html2canvas(page,{...options,y:start,width,height:end-start});
        if(!pdf){pdf=new jsPDF({format,orientation,unit:'mm',compress:true});pdf.setProperties({title:name,creator:'Shockwave PMO'})}
        else pdf.addPage(format,orientation);
        pdf.addImage(canvas.toDataURL('image/jpeg',0.94),'JPEG',0,0,format[0],(end-start)*25.4/96);
        canvas.width=0;
        start=end;
      }
    }
    if(!pdf)throw new Error('PDF belum dapat dibuat.');
    return pdf.output('blob');
  }finally{
    host.remove();
  }
}
