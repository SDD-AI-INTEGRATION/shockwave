import type { ReactNode } from 'react';

export function PaperFacts({rows}:{rows:readonly (readonly [string,ReactNode])[]}){
  return <table className="paper-facts"><tbody>
    {rows.map(([label,value])=><tr key={label}><th scope="row">{label}</th><td>{value||'—'}</td></tr>)}
  </tbody></table>;
}
