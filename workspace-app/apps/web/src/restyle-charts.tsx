import {lazy,Suspense,type ComponentProps} from 'react';
export type {ChartSlice} from './restyle-chart-renderers';
const DonutPlot=lazy(()=>import('./restyle-chart-renderers').then(module=>({default:module.Donut})));
const BarPlot=lazy(()=>import('./restyle-chart-renderers').then(module=>({default:module.PlotBar})));
const StackPlot=lazy(()=>import('./restyle-chart-renderers').then(module=>({default:module.StackBar})));
export function Donut(props:ComponentProps<typeof DonutPlot>){return <Suspense fallback={null}><DonutPlot {...props}/></Suspense>;}
export function PlotBar(props:ComponentProps<typeof BarPlot>){return <Suspense fallback={null}><BarPlot {...props}/></Suspense>;}
export function StackBar(props:ComponentProps<typeof StackPlot>){return <Suspense fallback={null}><StackPlot {...props}/></Suspense>;}
