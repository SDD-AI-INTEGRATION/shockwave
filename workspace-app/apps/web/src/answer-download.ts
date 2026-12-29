import { downloadFile, excel, word } from './download';

export type AnswerFormat = 'PDF'|'Excel'|'Word'|'CSV';

export async function downloadAnswer(text:string, references:string[], format:AnswerFormat) {
  const name='Shockwave-Jawaban';
  if(!text.trim())throw new Error('Jawaban kosong tidak dapat diekspor.');
  const lines=[...text.replace(/\\([*|\-])/g,'$1').replace(/\*\*/g,'').split(/\r?\n/), ...(references.length?['Sumber',...references]:[])].filter(line=>!/^\s*\|[\s:|-]+\|\s*$/.test(line));
  if(format==='Word')return word(name,'Jawaban Tanya Asisten',lines);
  const cells=lines.map(line=>line.includes(' | ')?line.replace(/^\| | \|$/g,'').split(' | '):[line]);
  if(format==='Excel')return excel(name,'Jawaban',cells);
  if(format==='CSV'){
    const data=cells.map(row=>row.map(line=>{
      const safe=/^[\s]*[=+@-]/.test(line)?"'"+line:line;
      return '"'+safe.replace(/"/g,'""')+'"';
    }).join(',')).join('\r\n');
    return downloadFile(new Blob(['\uFEFF',data],{type:'text/csv;charset=utf-8'}),name+'.csv');
  }
  const {jsPDF}=await import('jspdf');
  const pdf=new jsPDF({unit:'pt',format:'a4'});
  pdf.setFontSize(11);
  let y=48;
  for(const line of lines){
    for(const part of pdf.splitTextToSize(line||' ',495) as string[]){
      if(y>792){pdf.addPage();y=48;}
      pdf.text(part,48,y);
      y+=16;
    }
  }
  downloadFile(pdf.output('blob'),name+'.pdf');
}
