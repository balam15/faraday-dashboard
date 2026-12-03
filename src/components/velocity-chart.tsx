"use client";
import type { Finding } from '@/lib/mock-data';
import { findingVelocity } from '@/lib/velocity';
import { BarChart,Bar,CartesianGrid,XAxis,YAxis,Tooltip,Legend,ResponsiveContainer } from 'recharts';
export function VelocityChart({findings,weeks=8,compact=false}:{findings:Finding[];weeks?:number;compact?:boolean}){
 const v=findingVelocity(findings,weeks);
 return <div className="min-w-0"><div className="flex gap-4 text-xs mb-2"><span>New <b className="text-rose-700 ml-1">{v.newCount}</b></span><span>Mitigated <b className="text-emerald-700 ml-1">{v.mitigatedCount}</b></span></div>
 {v.newCount+v.mitigatedCount===0?<div className="text-xs text-muted-foreground py-8 text-center">No dated activity in this period.</div>:<ResponsiveContainer width="100%" height={compact?132:230}><BarChart data={v.data} margin={{top:4,right:4,left:0,bottom:0}}><CartesianGrid stroke="#e4e9f1" vertical={false}/><XAxis dataKey="week" tickFormatter={v=>String(v).slice(5)} tick={{fontSize:10}} tickLine={false}/><YAxis width={28} allowDecimals={false} tick={{fontSize:10}} axisLine={false}/><Tooltip labelFormatter={v=>`Week of ${v} (WIB)`}/><Legend iconType="circle" iconSize={7} wrapperStyle={{fontSize:10}}/><Bar dataKey="New" fill="#d83f50" radius={[3,3,0,0]} maxBarSize={28}/><Bar dataKey="Mitigated" fill="#16866a" radius={[3,3,0,0]} maxBarSize={28}/></BarChart></ResponsiveContainer>}
 <p className="text-[11px] text-muted-foreground leading-snug mt-2">Recorded dates only · {v.unknownMitigated} mitigated without date{v.unknownDetected?` · ${v.unknownDetected} without detection date`:''}. {compact?'':'Current records, not a complete event history. Accepted and false positive excluded from mitigated.'}</p></div>;
}
