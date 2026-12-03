"use client";
import { formatWib } from "@/lib/timezone";
import Link from 'next/link';
import type { Application, ImageTag } from '@/lib/mock-data';
import { useTagSnapshots } from '@/lib/api';
import { projectOf } from '@/lib/project-scope';
import { latestImageTag, serviceTrend, trendCoordinates, TREND_COLORS, SNAPSHOT_LIMIT } from '@/lib/service-trend';
import { ArrowUpRight } from 'lucide-react';

const W=208, H=34;
const signed=(n:number)=>n>0?`+${n}`:n<0?`−${Math.abs(n)}`:'0';
const when=(s:string)=>formatWib(s);
function TagTrend({app,tag}:{app:Application;tag:ImageTag}){
  const history=useTagSnapshots(tag.id);
  const points=serviceTrend(history.snapshots,tag.id);
  const xy=trendCoordinates(points,W,H);
  const last=points.at(-1);
  const current=tag.openFindings?Object.values(tag.openFindings).reduce((a,b)=>a+b,0):undefined;
  const href=`/dashboard/analytics?${new URLSearchParams({project:projectOf(app.name),app:app.name,appId:app.id,tag:tag.tag})}`;
  const path=xy.map((p,i)=>`${i?'L':'M'} ${p.x} ${p.y}`).join(' ');
  const area=xy.length>1?`${path} L ${xy.at(-1)!.x} ${H-4} L ${xy[0].x} ${H-4} Z`:'';
  const hint=history.loading?'Loading import history…':history.error?'History unavailable':!last?'No recorded import history':points.length===1?'1 import · no trend yet':`${points.length} imports · ${last.open} open at last import`;
  const changeHint=last?.delta==null?'':`, last change ${signed(last.delta)}`;
  return <Link href={href} className="v32-service-trend group" aria-label={`Analytics for ${app.name}, latest tag ${tag.tag}. ${hint}${changeHint}.`}>
    <div className="v32-trend-meta"><span className="truncate" title={`Latest created tag: ${tag.tag}`}>{tag.tag}</span><span className="shrink-0" title="Current open findings on this tag, not a historical snapshot">{current===undefined?'Current —':`${current} open now`}</span><ArrowUpRight className="w-3 h-3 shrink-0 text-slate-400 group-hover:text-blue-600"/></div>
    {history.loading||history.error||!last?<div className="v32-trend-empty" title={history.error||undefined}>{hint}</div>:<>
      <svg viewBox={`0 0 ${W} ${H+11}`} className="v32-trend-svg" role="img" aria-label={`${points.length} recorded import observations, open findings ${points.map(p=>p.open).join(', ')}`}>
        <line x1="5" x2={W-5} y1={H-5} y2={H-5} stroke="#e3eaf3" strokeWidth="1"/>
        {area&&<path d={area} fill="#e7f1fc"/>}
        {xy.length>1&&<path d={path} fill="none" stroke="#6b9ed6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>}
        {xy.map(p=><g key={p.id}><title>{when(p.at)} · {p.open} open · {p.delta===null?'First observation':`${signed(p.delta)} vs previous import`}</title><circle cx={p.x} cy={p.y} r={xy.length===1?3:1.7} fill="#6b9ed6"/><rect x={p.x-4} y={H+3} width="8" height="7" rx=".8" fill={TREND_COLORS[p.change]}/><rect x={Math.max(0,p.x-4)} y="0" width="8" height={H+11} fill="transparent"/></g>)}
      </svg>
      <div className="v32-trend-meta"><span title={when(last.at)}>{points.length===1?'1 import · no trend':`${points.length} imports · ${last.open} last`}</span>{last.delta!==null&&<span className={`font-semibold ${last.delta<0?'text-emerald-700':last.delta>0?'text-rose-700':'text-slate-500'}`} title="Change in open findings vs previous import, not necessarily remediation">{signed(last.delta)} open</span>}</div>
    </>}
  </Link>;
}
export function ServiceTrend({app}:{app:Application}){
  const tag=latestImageTag(app.imageTags);
  return tag?<TagTrend key={tag.id} app={app} tag={tag}/>:<span className="text-xs text-muted-foreground">No image tags</span>;
}
export function ServiceTrendLegend(){return <div className="v32-trend-legend"><span>Latest tag · up to {SNAPSHOT_LIMIT} imports</span>{([{key:'down',text:'Fewer open'},{key:'up',text:'More open'},{key:'same',text:'Unchanged'},{key:'baseline',text:'First observation'}] as const).map(c=><span key={c.key}><i style={{background:TREND_COLORS[c.key]}}/>{c.text}</span>)}</div>}
