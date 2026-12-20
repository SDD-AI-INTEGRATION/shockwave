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
  return value.replace(/&#x20;|&#32;|&nbsp;|&#160;/gi,' ')
    .replace(/\\\*/g,'*').replace(/\\-/g,'-')
    .replace(/\r\n?/g,'\n');
}
export function AssistantSafeMarkdown({text}:{text:string}){
  const lines=normalizeAssistantMarkdown(text).split('\n');
  return <div className="assistant-markdown">{lines.map((line,i)=>{
    const bullet=/^\s*(?:[-*]|•)\s+(.+)$/.exec(line);
    const numbered=/^\s*\d+\.\s+(.+)$/.exec(line);
    if(bullet||numbered)return <div className="assistant-markdown-list" key={i}><span aria-hidden="true">{bullet?'•':'–'} </span>{inline((bullet||numbered)![1])}</div>;
    if(!line.trim())return <div key={i} className="assistant-markdown-break"/>;
    return <p key={i} className="pre-wrap">{inline(line)}</p>;
  })}</div>;
}
