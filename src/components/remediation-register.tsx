"use client";
import { useState } from "react";
import type { Finding } from "@/lib/mock-data";
import { FindingsRegister } from "@/components/findings-register";
import { StatCard } from "@/components/ui/stat-card";
import { projectOf } from "@/lib/project-scope";

export function RemediationRegister({ findings, initialTag, loading, error, applicationScoped=false }: { findings: Finding[]; initialTag?: string; loading?: boolean; error?: string|null; applicationScoped?: boolean }) {
  const [filters, setFilters] = useState<Record<string,string>>(initialTag ? {tag:initialTag} : {});
  const scope = findings.filter(f=> (!filters.tag || filters.tag==="all" || f.tag===filters.tag) && (!filters.project || filters.project==="all" || projectOf(f.applicationName)===filters.project) && (!filters.app || filters.app==="all" || f.applicationName===filters.app) && (!filters.team || filters.team==="all" || f.team===filters.team) && (!filters.type || filters.type==="all" || f.applicationType===filters.type));
  const open = scope.filter(f=>f.status==="open").length;
  const mitigated = scope.filter(f=>f.status==="mitigated").length;
  const accepted = scope.filter(f=>f.status==="accepted").length;
  const falsePositive = scope.filter(f=>f.status==="false_positive").length;
  const percent = scope.length ? Math.round(mitigated/scope.length*100) : 0;
  const choose = (status:string)=>setFilters(prev=>({...prev,status}));
  return <section className="space-y-4">
    <div className="rounded-xl border bg-white p-4"><h2 className="font-semibold text-slate-800">{"Remediation lifecycle"}</h2><p className="text-xs text-muted-foreground mt-1">{`Scope: ${filters.tag && filters.tag!=="all"?filters.tag:"All image tags"} · ${scope.length} historical records. Counts below follow project, application and tag filters; other filters apply to the register.`}</p><div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-4"><StatCard label="Open" value={open} accent="red" onClick={()=>choose("open")}/><StatCard label="Mitigated" value={mitigated} accent="green" onClick={()=>choose("mitigated")}/><StatCard label="Accepted" value={accepted} accent="blue" onClick={()=>choose("accepted")}/><StatCard label="False Positive" value={falsePositive} onClick={()=>choose("false_positive")}/><StatCard label="Historical total" value={scope.length} onClick={()=>choose("all")}/></div><div className="mt-4 h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-emerald-500" style={{width:`${percent}%`}}/></div><p className="mt-1 text-xs text-emerald-700">{`${percent}% mitigated (mitigated / historical total)`}</p></div>
    <FindingsRegister findings={findings} filters={filters} onFilters={setFilters} showScope={!applicationScoped} showTag={applicationScoped} loading={loading} error={error}/>
  </section>;
}
