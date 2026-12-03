"use client";
import { formatWib } from "@/lib/timezone";
import { useState,useEffect } from 'react';
import Link from 'next/link';
import { useApplications,useFindings,useTagSnapshots } from '@/lib/api';
import { Header } from '@/components/layout/header';
import { Card,CardHeader,CardTitle,CardContent } from '@/components/ui/card';
import { StatCard } from '@/components/ui/stat-card';
import { Toolbar } from '@/components/ui/toolbar';
import { VelocityChart } from '@/components/velocity-chart';
import { projectOf,serviceOf } from '@/lib/project-scope';
import { ageDays } from '@/lib/finding-utils';
import { findingsHref } from '@/lib/finding-navigation';
import { LineChart,Line,ResponsiveContainer,CartesianGrid,XAxis,YAxis,Tooltip,Legend } from 'recharts';
import { ScanLine,Layers,Bug,ShieldCheck } from 'lucide-react';
const initial={project:'all',type:'all',app:'all',tag:'all'};
const buckets=[{id:'0-7',label:'0–7 days',lo:0,hi:7,c:'#38a58b'},{id:'8-14',label:'8–14 days',lo:8,hi:14,c:'#79b99c'},{id:'15-30',label:'15–30 days',lo:15,hi:30,c:'#e6b33d'},{id:'31-60',label:'31–60 days',lo:31,hi:60,c:'#ed8b40'},{id:'61+',label:'61+ days',lo:61,hi:Infinity,c:'#d83f50'}];
const types=['Code Quality','SAST','SCA','Image Scan','DAST','Secrets','IaC Security'] as const;
export default function AnalyticsPage(){
 const apps=useApplications(),records=useFindings();
 const [filter,setFilter]=useState<Record<string,string>>(initial); const [weeks,setWeeks]=useState(8);
 const [requestedApp,setRequestedApp]=useState('');
 useEffect(()=>{const q=new URLSearchParams(window.location.search);setFilter(f=>({...f,project:q.get('project')||'all',type:q.get('type')||'all',app:q.get('app')||'all',tag:q.get('tag')||'all'}));setRequestedApp(q.get('appId')||'');},[]);
 useEffect(()=>{if(requestedApp&&apps.applications.length){const a=apps.applications.find(a=>a.id===requestedApp);if(a)setFilter(f=>({...f,project:projectOf(a.name),app:a.name}));setRequestedApp('');}},[requestedApp,apps.applications]);
 const projects=[...new Set(apps.applications.map(a=>projectOf(a.name)))].sort();
 const available=apps.applications.filter(a=>(filter.project==='all'||projectOf(a.name)===filter.project)&&(filter.type==='all'||a.type===filter.type));
 const scoped=available.filter(a=>filter.app==='all'||a.name===filter.app);
 const tags=scoped.flatMap(a=>a.imageTags.filter(t=>filter.tag==='all'||t.tag===filter.tag));
 const tagIds=new Set(tags.map(t=>t.id)); const appIds=new Set(scoped.map(a=>a.id));
 const all=records.findings.filter(f=>appIds.has(f.applicationId||'')&&(filter.tag==='all'||tagIds.has(f.tagId||'')));
 const fs=all.filter(f=>f.category!=='Code Quality');
 const open=fs.filter(f=>f.status==='open');const mitigated=fs.filter(f=>f.status==='mitigated');
 const scans=tags.flatMap(t=>t.scans);
 const history=useTagSnapshots(tags.length===1?tags[0].id:undefined);
 const trend=history.snapshots.map((s,i)=>({point:s.importedAt?formatWib(s.importedAt):`Import ${i+1}`,Open:s.open,Disposed:s.mitigated}));
 const ages=buckets.map(b=>({...b,n:open.filter(f=>ageDays(f)>=b.lo&&ageDays(f)<=b.hi).length}));const max=Math.max(1,...ages.map(b=>b.n));
 const href=(extra:Record<string,string>)=>findingsHref({...filter,category:"Security scope",...extra});
 return <div><Header title="Analytics" subtitle="Remediation velocity, finding aging and scanner coverage"/><div className="v3-wrap p-5 space-y-4">
 <Toolbar filters={[{key:'project',label:'projects',options:projects},{key:'type',label:'types',options:[...new Set(apps.applications.map(a=>a.type))]},{key:'app',label:'services',options:available.map(a=>a.name)},{key:'tag',label:'image tags',options:[...new Set(scoped.flatMap(a=>a.imageTags.map(t=>t.tag)))]}]} values={filter} onChange={(k,v)=>setFilter(f=>({...f,[k]:v,...((k==='project'||k==='type')?{app:'all',tag:'all'}:k==='app'?{tag:'all'}:{})}))} onReset={()=>setFilter(initial)} note="Current records · WIB weeks"/>
 {apps.error||records.error?<div className="v3-error">{apps.error||records.error}</div>:apps.loading||records.loading?<div className="v3-empty">Loading analytics…</div>:<>
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-3"><StatCard label="Completed scans" value={scans.filter(s=>s.status==='completed').length} icon={ScanLine}/><StatCard label="Image tags" value={tags.length} icon={Layers}/><StatCard label="Open findings" value={open.length} icon={Bug} accent="red" href={href({status:'open'})}/><StatCard label="Mitigated" value={mitigated.length} icon={ShieldCheck} accent="green" href={href({status:'mitigated'})}/></div>
 <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-3"><Card><CardHeader><div className="flex justify-between gap-2 items-center"><CardTitle>Remediation velocity</CardTitle><select className="v3-filter" aria-label="Velocity period" value={weeks} onChange={e=>setWeeks(Number(e.target.value))}><option value={4}>Last 4 weeks</option><option value={8}>Last 8 weeks</option><option value={12}>Last 12 weeks</option></select></div><p className="text-xs text-muted-foreground">Newly detected vs recorded mitigations per week</p></CardHeader><CardContent><VelocityChart findings={fs} weeks={weeks}/></CardContent></Card>
 <Card><CardHeader><CardTitle>Current open finding aging</CardTitle><p className="text-xs text-muted-foreground">Selected project / service / image tag</p></CardHeader><CardContent>{ages.map(b=><Link key={b.id} href={href({status:'open',age:b.id})} className="v3-chart-row flex items-center gap-3 px-1 py-3 text-xs"><span className="w-20 shrink-0">{b.label}</span><span className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden"><span className="block h-full rounded-full" style={{width:`${b.n/max*100}%`,background:b.c}}/></span><b className="w-8 text-right">{b.n} ↗</b></Link>)}</CardContent></Card></div>
 <div className="rounded-lg border bg-white p-3 text-sm"><Link className="v3-link" href={href({category:"Code Quality"})}>Code Quality: {all.filter(f=>f.category==="Code Quality").length} total · {all.filter(f=>f.category==="Code Quality"&&f.status==="open").length} open</Link><span className="ml-4 text-muted-foreground">Velocity and aging: security + review-required findings.</span></div>
 <Card><CardHeader><div className="flex justify-between"><CardTitle>Scan coverage</CardTitle><Link className="v3-link" href="/dashboard/scans">Scan history →</Link></div><p className="text-xs text-muted-foreground">Observed scanner records in selected scope, not policy compliance. Mixed reports may appear in two columns. Completed means at least one completed scan of that type.</p></CardHeader><CardContent className="p-0"><div className="overflow-x-auto"><table className="v31-table"><thead><tr><th>Project / Service</th>{types.map(t=><th key={t}>{t==='Image Scan'?'Image':t}</th>)}</tr></thead><tbody>{scoped.map(a=>{const ss=a.imageTags.filter(t=>filter.tag==='all'||t.tag===filter.tag).flatMap(t=>t.scans);return <tr key={a.id}><td><div className="text-xs text-muted-foreground">{projectOf(a.name)}</div><Link className="v3-link" href={`/dashboard/applications/${a.id}`}>{serviceOf(a.name)}</Link></td>{types.map(t=>{const found=ss.filter(s=>(s.coverageTypes||[s.scanType]).includes(t));const completed=found.filter(s=>s.status==='completed').length;const status=completed?'Completed':found.some(s=>s.status==='running')?'Running':found.length?'Failed':'Not observed';return <td key={t}><span title={`${completed} completed / ${found.length} recorded scans`} className={`whitespace-nowrap rounded px-2 py-1 text-[11px] ${status==='Completed'?'bg-emerald-50 text-emerald-700':status==='Failed'?'bg-rose-50 text-rose-700':status==='Running'?'bg-amber-50 text-amber-800':'text-muted-foreground'}`}>{status}{completed?` (${completed})`:''}</span></td>})}</tr>})}</tbody></table></div></CardContent></Card>
 {tags.length===1&&<Card><CardHeader><CardTitle>Import snapshot history</CardTitle><p className="text-xs text-muted-foreground">{tags[0].tag} · All categories: open vs disposed (mitigated + accepted + false positive), separate from security velocity.</p></CardHeader><CardContent>{history.error?<p className="v3-error">{history.error}</p>:history.loading?<p className="text-xs text-muted-foreground">Loading history…</p>:trend.length<2?<p className="text-xs text-muted-foreground">At least two snapshots are required for a trend.</p>:<ResponsiveContainer width="100%" height={200}><LineChart data={trend}><CartesianGrid stroke="#e4e9f1" vertical={false}/><XAxis dataKey="point" tick={{fontSize:10}}/><YAxis width={32} allowDecimals={false} tick={{fontSize:10}}/><Tooltip/><Legend/><Line dataKey="Open" stroke="#d83f50" strokeWidth={2}/><Line dataKey="Disposed" stroke="#16866a" strokeWidth={2}/></LineChart></ResponsiveContainer>}</CardContent></Card>}
 </>}</div></div>;
}
