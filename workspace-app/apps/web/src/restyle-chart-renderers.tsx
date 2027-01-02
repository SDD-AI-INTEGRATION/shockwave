import {ResponsiveContainer,PieChart,Pie,Cell,Tooltip,BarChart,Bar,XAxis,YAxis} from 'recharts';

// Only plot geometry uses Number. Exact Rupiah and labels remain caller-owned.
export type ChartSlice={name:string;value:number;color:string;display?:string;onSelect?:()=>void};
function ChartTooltip({active,payload}:{active?:boolean;payload?:ReadonlyArray<{payload?:ChartSlice}>}){
 const item=payload?.[0]?.payload;
 return active&&item?.display?<div className="restyle-chart-tooltip"><strong>{item.name}</strong><span>{item.display}</span></div>:null;
}
export function Donut({slices,inner='76%',outer='98%',interactive=false}:{slices:ChartSlice[];inner?:string|number;outer?:string|number;interactive?:boolean}){
 const positive=slices.filter(item=>Number.isFinite(item.value)&&item.value>0);
 const data=positive.length?positive:[{name:'Kosong',value:1,color:'var(--line)'}];
 return <div data-chart-engine="recharts" className={'restyle-donut'+(interactive?' interactive':'')} aria-hidden="true"><ResponsiveContainer width="100%" height="100%"><PieChart accessibilityLayer={false}><Pie data={data} dataKey="value" nameKey="name" innerRadius={inner} outerRadius={outer} startAngle={90} endAngle={-270} isAnimationActive={false} stroke="none" onClick={interactive?(_entry,index)=>positive[index]?.onSelect?.():undefined}>{data.map(item=><Cell key={item.name} fill={item.color} stroke={item.color==='#ffffff'||item.color==='#fff'?'color-mix(in srgb,var(--muted) 45%,var(--line))':'none'} strokeWidth={1}/>)}</Pie>{interactive&&<Tooltip content={<ChartTooltip/>} cursor={false} isAnimationActive={false}/>}</PieChart></ResponsiveContainer></div>;
}
export function PlotBar({value,min=0,max=100,color,horizontal=false}:{value:number;min?:number;max?:number;color:string;horizontal?:boolean}){
 return <span data-chart-engine="recharts" className="restyle-plot-bar" aria-hidden="true"><ResponsiveContainer width="100%" height="100%"><BarChart accessibilityLayer={false} data={[{name:'value',value}]} layout={horizontal?'vertical':'horizontal'} margin={{top:0,right:0,bottom:0,left:0}} barCategoryGap={horizontal?0:'25%'}><XAxis hide type={horizontal?'number':'category'} dataKey={horizontal?undefined:'name'} domain={horizontal?[min,max]:undefined} allowDataOverflow={horizontal}/><YAxis hide type={horizontal?'category':'number'} dataKey={horizontal?'name':undefined} domain={horizontal?undefined:[min,max]} allowDataOverflow={!horizontal}/><Bar dataKey="value" fill={color} isAnimationActive={false} radius={horizontal?3:value<0?[0,0,3,3]:[3,3,0,0]}/></BarChart></ResponsiveContainer></span>;
}
export function StackBar({segments}:{segments:ChartSlice[]}){
 const data=Object.fromEntries(segments.map((item,index)=>['v'+index,item.value]));
 const total=segments.reduce((sum,item)=>sum+item.value,0);
 return <span data-chart-engine="recharts" className="restyle-stack-bar" aria-hidden="true"><ResponsiveContainer width="100%" height="100%"><BarChart accessibilityLayer={false} data={[{name:'total',...data}]} layout="vertical" margin={{top:0,right:0,bottom:0,left:0}} barCategoryGap={0}><XAxis hide type="number" domain={[0,Math.max(1,total)]} allowDataOverflow/><YAxis hide type="category" dataKey="name"/>{segments.map((item,index)=><Bar key={item.name} stackId="total" dataKey={'v'+index} fill={item.color} isAnimationActive={false}/>)}</BarChart></ResponsiveContainer></span>;
}
