import type {ReactNode} from 'react';

/** Restrictive Markdown subset: no raw HTML, URL schemes, embedded media or script content. */
function inline(text:string):ReactNode[] {
  const parts=text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part,i)=>part.startsWith('**')&&part.endsWith('**')
    ? <strong key={i}>{part.slice(2,-2)}</strong>
    : part.startsWith('`')&&part.endsWith('`')
      ? <code key={i}>{part.slice(1,-1)}</code>
      : <span key={i}>{part}</span>);
}
export function AssistantSafeMarkdown({text}:{text:string}){
  const lines=text.replace(/\\\*/g,'*').replace(/\\-/g,'-').split(/\r?\n/);
  return <div className="assistant-markdown">{lines.map((line,i)=>{
    const bullet=/^\s*[-*] (.+)$/.exec(line);
    const numbered=/^\s*\d+\. (.+)$/.exec(line);
    if(bullet||numbered)return <div className="assistant-markdown-list" key={i}><span aria-hidden="true">{bullet?'•':'–'} </span>{inline((bullet||numbered)![1])}</div>;
    if(!line.trim())return <div key={i} className="assistant-markdown-break"/>;
    return <p key={i} className="pre-wrap">{inline(line)}</p>;
  })}</div>;
}
