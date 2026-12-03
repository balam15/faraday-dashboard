"use client";

import { formatWibDate } from "@/lib/timezone";
import { useMemo, useState } from "react";
import { useApplications, useMe } from "@/lib/api";
import type { Application, ImageTag } from "@/lib/mock-data";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Toolbar } from "@/components/ui/toolbar";
import { projectOf,serviceOf } from "@/lib/project-scope";
import Link from "next/link";
import { GateActions } from "@/components/gate-actions";
import { StatCard } from "@/components/ui/stat-card";
import { ShieldCheck, ShieldX, ShieldQuestion } from "lucide-react";

interface Row {
  app: Application;
  tag: ImageTag;
}

function GateBadge({ status }: { status?: string | null }) {
  if (status === "pass")
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-green-100 text-green-700">
        <ShieldCheck className="h-3.5 w-3.5" /> PASS
      </span>
    );
  if (status === "fail")
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-red-100 text-red-700">
        <ShieldX className="h-3.5 w-3.5" /> FAIL
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-500">
      <ShieldQuestion className="h-3.5 w-3.5" /> Not reviewed
    </span>
  );
}

export default function GatesPage() {
  const { applications, reload, loading, error } = useApplications();
  const [filters,setFilters]=useState<Record<string,string>>({});
  const { me } = useMe();
  const canGate = !!me?.permissions.includes("manage_findings");

  const allRows = useMemo<Row[]>(
    () =>
      applications.flatMap((app) =>
        app.imageTags.map((tag) => ({ app, tag })),
      ),
    [applications],
  );

  const scope=allRows.filter(r=>(!filters.project||filters.project==="all"||projectOf(r.app.name)===filters.project)&&(!filters.app||filters.app==="all"||r.app.name===filters.app));
  const rows=scope.filter(r=>!filters.gate||filters.gate==="all"||(r.tag.gateStatus||"not reviewed")===filters.gate);
  const passed = scope.filter((r) => r.tag.gateStatus === "pass").length;
  const failed = scope.filter((r) => r.tag.gateStatus === "fail").length;
  const pending = scope.length - passed - failed;

  return (
    <div>
      <Header
        title="Security Gates"
        subtitle="Pass/fail decision per image tag — set by Security & Admin, checked by CI"
      />
      <div className="v3-wrap p-6 space-y-4"><Toolbar filters={[{key:"project",label:"projects",options:[...new Set(applications.map(a=>projectOf(a.name)))]},{key:"app",label:"services",options:applications.filter(a=>!filters.project||filters.project==="all"||projectOf(a.name)===filters.project).map(a=>a.name)},{key:"gate",label:"gate",options:["pass","fail","not reviewed"]}]} values={filters} onChange={(k,v)=>setFilters({...filters,[k]:v,...(k==="project"?{app:"all"}:{})})} onReset={()=>setFilters({})}/>{error&&<p className="v3-error">{error}</p>}{loading&&<p className="text-sm">Loading gates…</p>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard label="Passed" value={passed} note="Cleared to deploy" accent="green" icon={ShieldCheck} onClick={()=>setFilters({...filters,gate:"pass"})} />
          <StatCard label="Failed" value={failed} note="Blocked" accent="red" icon={ShieldX} onClick={()=>setFilters({...filters,gate:"fail"})} />
          <StatCard label="Not reviewed" value={pending} note="Awaiting decision" accent="slate" icon={ShieldQuestion} onClick={()=>setFilters({...filters,gate:"not reviewed"})} />
        </div>

        {!canGate && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            You can view gate decisions. Only Security Engineers and Admins can set them.
          </div>
        )}

        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              Gate decisions
              <span className="ml-2 text-xs font-normal text-slate-400">
                {rows.length} image tag{rows.length === 1 ? "" : "s"}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {rows.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-sm">
                No image tags yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-slate-500 bg-slate-50">
                      <th className="px-4 py-2.5 font-semibold">Project / Service</th>
                      <th className="px-4 py-2.5 font-semibold">Tag</th>
                      <th className="px-4 py-2.5 font-semibold">Risk</th>
                      <th className="px-4 py-2.5 font-semibold">Open Critical / High</th>
                      <th className="px-4 py-2.5 font-semibold">Security gate</th><th className="px-4 py-2.5 font-semibold">Quality gate</th>
                      <th className="px-4 py-2.5 font-semibold">Reviewer</th>
                      {canGate && <th className="px-4 py-2.5 font-semibold">Set</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ app, tag }) => (
                      <tr key={tag.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                        <td className="px-4 py-3 text-[13px] font-medium text-slate-700"><div className="text-xs text-muted-foreground">{projectOf(app.name)}</div><Link className="v3-link" href={`/dashboard/applications/${app.id}`}>{serviceOf(app.name)}</Link></td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-600">{tag.tag}</td>
                        <td className="px-4 py-3 text-xs font-semibold tabular-nums text-slate-700">{tag.riskScore}</td>
                        <td className="px-4 py-3 text-xs tabular-nums">
                          <span className="text-red-600 font-semibold">{(tag.securityOpenFindings ?? tag.openFindings ?? tag.totalFindings).critical}</span>
                          <span className="text-slate-300"> / </span>
                          <span className="text-orange-600 font-semibold">{(tag.securityOpenFindings ?? tag.openFindings ?? tag.totalFindings).high}</span>
                        </td>
                        <td className="px-4 py-3"><GateBadge status={tag.gateStatus} /></td><td className="px-4 py-3"><GateBadge status={tag.qualityGateStatus}/><div className="text-xs text-muted-foreground">{tag.qualityGateBy||"Not reviewed"} · {Object.values(tag.qualityOpenFindings||{}).reduce((a,b)=>a+b,0)} open</div>{canGate&&<div className="mt-1"><GateActions tag={tag} appName={app.name} onChanged={reload} quality/></div>}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {tag.gateBy ? (
                            <span title={tag.gateNote || ""}>
                              {tag.gateBy}
                              {tag.gateAt && (
                                <span className="text-slate-400">
                                  {" · "}
                                  {formatWibDate(tag.gateAt)}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        {canGate && (
                          <td className="px-4 py-3">
                            <GateActions tag={tag} appName={app.name} onChanged={reload} />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
