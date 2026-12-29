import type {ReactNode} from 'react';

/** Small, safe Markdown subset. React escapes all interpolated text and no raw HTML is parsed. */
function inline(text:string):ReactNode[] {
  const parts=text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part,i)=>part.startsWith('**')&&part.endsWith('**')
    ? <strong key={i}>{part.slice(2,-2)}</strong>
    : part.startsWith('`')&&part.endsWith('`')
      ? <code key={i}>{part.slice(1,-1)}</code>
      : <span key={i}>{part}</span>);
}
export function normalizeAssistantMarkdown(value:string):string {
  // Only decode the whitespace entities observed in legacy backend output.
  // Do not generically decode HTML; React must always own escaping.
  return value.replace(/\\\|/g,'|').replace(/&#x20;|&#32;|&nbsp;|&#160;/gi,' ')
    .replace(/\\\*/g,'*').replace(/\\-/g,'-')
    .replace(/\r\n?/g,'\n');
}
export function AssistantSafeMarkdown({text}:{text:string}){
  const lines=normalizeAssistantMarkdown(text).split('\n');
  let skip=-1;
  const cells=(line:string)=>line.trim().replace(/^\||\|$/g,'').split('|').map(v=>v.trim());
  return <div className="assistant-markdown">{lines.map((line,i)=>{
    if(i<=skip)return null;
    if(line.includes('|') && lines[i+1]?.includes('|') && cells(lines[i+1]).every(v=>/^:?-{3,}:?$/.test(v))){
      const headings=cells(line), rows:string[][]=[];
      skip=i+1;
      while(lines[skip+1]?.includes('|'))rows.push(cells(lines[++skip]));
      return <div key={i} style={{overflowX:'auto'}}><table>
        <thead><tr>{headings.map((v,j)=><th key={j} scope="col">{inline(v)}</th>)}</tr></thead>
        <tbody>{rows.map((row,k)=><tr key={k}>{row.map((v,j)=><td key={j}>{inline(v)}</td>)}</tr>)}</tbody>
      </table></div>;
    }
    const bullet=/^\s*(?:[-*]|•)\s+(.+)$/.exec(line);
    const numbered=/^\s*\d+\.\s+(.+)$/.exec(line);
    if(bullet||numbered)return <div className="assistant-markdown-list" key={i}><span aria-hidden="true">{bullet?'•':'–'} </span>{inline((bullet||numbered)![1])}</div>;
    if(!line.trim())return <div key={i} className="assistant-markdown-break"/>;
    return <p key={i} className="pre-wrap">{inline(line)}</p>;
  })}</div>;
}
