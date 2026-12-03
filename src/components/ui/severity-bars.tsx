import Link from 'next/link';
import type { SeverityCount } from '@/lib/mock-data';
const SEV: {key:keyof SeverityCount;label:string;color:string}[]=[{key:'critical',label:'Critical',color:'#d83f50'},{key:'high',label:'High',color:'#ed8b40'},{key:'medium',label:'Medium',color:'#e6b33d'},{key:'low',label:'Low',color:'#4b78dc'},{key:'info',label:'Info',color:'#94a3b8'}];
export function SeverityBars({counts,href,onSelect}:{counts:SeverityCount;href?:(severity:keyof SeverityCount)=>string;onSelect?:(severity:keyof SeverityCount)=>void}) {
 const max=Math.max(1,...SEV.map(s=>counts[s.key]));
 return <div className="v32-severity space-y-1">{SEV.map(s=>{const content=<><span className="w-16 text-slate-600">{s.label}</span><div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{width:`${counts[s.key]/max*100}%`,background:s.color}}/></div><span className="w-10 text-right font-semibold tabular-nums">{counts[s.key]}{href||onSelect?' ↗':''}</span></>;const cls='flex w-full items-center gap-3 p-2 text-xs text-left';return href?<Link key={s.key} className={cls+' v3-chart-row'} href={href(s.key)}>{content}</Link>:onSelect?<button type="button" key={s.key} className={cls+' v3-chart-row'} onClick={()=>onSelect(s.key)}>{content}</button>:<div key={s.key} className={cls}>{content}</div>;})}</div>;
}
