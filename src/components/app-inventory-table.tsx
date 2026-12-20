"use client";
import { useState } from "react";
import { ServiceTrend, ServiceTrendLegend } from "@/components/service-trend";
import Link from "next/link";
import {projectOf,serviceOf} from "@/lib/project-scope";
import type { Application } from "@/lib/mock-data";
import { getRiskBadgeClass } from "@/lib/mock-data";
import { appOpenTotal, appMitigated, appGate } from "@/lib/app-metrics";
import { findingsHref } from "@/lib/finding-navigation";
import { ArrowRight } from "lucide-react";

function GatePill({ app }: { app: Application }) {
  const g = appGate(app);
  if (g === "pass")
    return <span className="rounded px-2 py-0.5 text-[10px] font-bold bg-[#e3f5ee] text-[#12745a]">PASS</span>;
  if (g === "fail")
    return <span className="rounded px-2 py-0.5 text-[10px] font-bold bg-[#fce9ed] text-[#b92f43]">FAIL</span>;
  return <span className="rounded px-2 py-0.5 text-[10px] font-bold bg-[#edf0f5] text-[#65748a]">Not reviewed</span>;
}

/**
 * Application inventory table matching the v3 mockup columns:
 * Application · Type · Risk · Critical open · High open · Open · Mitigated · Gate.
 */
export function AppInventoryTable({ apps, analytics=false }: { apps: Application[]; analytics?:boolean }) {
  const [page,setPage]=useState(0);
  const pageSize=10;
  const pageCount=Math.max(1,Math.ceil(apps.length/pageSize));
  const safePage=Math.min(page,pageCount-1);
  const visible=analytics?apps.slice(safePage*pageSize,(safePage+1)*pageSize):apps;
  if (apps.length === 0) {
    return <div className="py-12 text-center text-slate-400 text-sm">No applications in scope.</div>;
  }
  return (
    <div>
    <div className="overflow-x-auto">
      <table className={`w-full text-left whitespace-nowrap ${analytics?"v32-risk-table":""}`}>
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-slate-500 bg-slate-50">
            <th className="px-4 py-2.5 font-semibold">Project / Service</th>
            {!analytics&&<th className="px-4 py-2.5 font-semibold">Type</th>}
            <th className="px-4 py-2.5 font-semibold text-center">Security risk</th>
            {analytics?<th className="px-4 py-2.5 font-semibold text-center">Security C / H</th>:<><th className="px-4 py-2.5 font-semibold text-center">Security critical</th><th className="px-4 py-2.5 font-semibold text-center">Security high</th></>}
            <th className="px-4 py-2.5 font-semibold text-center">Open (all)</th>
            <th className="px-4 py-2.5 font-semibold text-center">Mitigated (all)</th>
            <th className="px-4 py-2.5 font-semibold text-center">Quality open</th><th className="px-4 py-2.5 font-semibold text-center">Security gate</th>
            {analytics&&<th className="px-4 py-2.5 font-semibold">All finding trend · latest tag</th>}<th className="px-4 py-2.5 font-semibold"></th>
          </tr>
        </thead>
        <tbody>
          {visible.map((app) => (
            <tr key={app.id} className="border-t border-slate-100 hover:bg-slate-50/70">
              <td className="px-4 py-3">
                <Link
                  href={`/dashboard/applications/${app.id}`}
                  className="text-[13px] font-semibold text-slate-700 hover:text-blue-600 v32-service-name" title={app.name}
                >
                  {serviceOf(app.name)}
                </Link>
                <div className="text-xs text-muted-foreground">{projectOf(app.name)}</div>
              </td>
              {!analytics&&<td className="px-4 py-3 text-xs capitalize text-slate-600">{app.type}</td>}
              <td className="px-4 py-3 text-center">
                <span className={`text-xs font-bold px-2 py-0.5 rounded ${getRiskBadgeClass(app.riskScore)}`}>
                  {app.riskScore}
                </span>
              </td>
              {analytics?<td className="px-4 py-3 text-xs font-semibold tabular-nums text-center"><Link className="text-red-600 hover:underline" href={findingsHref({appId:app.id,status:"open",category:"Security scope",severity:"critical"})}>{(app.securityOpenFindings ?? app.openFindings ?? app.totalFindings).critical}</Link><span className="text-slate-300 mx-1">/</span><Link className="text-orange-600 hover:underline" href={findingsHref({appId:app.id,status:"open",category:"Security scope",severity:"high"})}>{(app.securityOpenFindings ?? app.openFindings ?? app.totalFindings).high}</Link></td>:<>
              <td className="px-4 py-3 text-xs font-semibold text-red-600 tabular-nums text-center">
                <Link className="hover:underline" href={findingsHref({appId:app.id,status:"open",category:"Security scope",severity:"critical"})}>{(app.securityOpenFindings ?? app.openFindings ?? app.totalFindings).critical}</Link>
              </td>
              <td className="px-4 py-3 text-xs font-semibold text-orange-600 tabular-nums text-center">
                <Link className="hover:underline" href={findingsHref({appId:app.id,status:"open",category:"Security scope",severity:"high"})}>{(app.securityOpenFindings ?? app.openFindings ?? app.totalFindings).high}</Link>
              </td>
              </>}
              <td className="px-4 py-3 text-xs tabular-nums text-slate-700 text-center"><Link className="hover:underline" href={findingsHref({appId:app.id,status:"open"})}>{appOpenTotal(app)}</Link></td>
              <td className="px-4 py-3 text-xs tabular-nums text-slate-500 text-center"><Link className="hover:underline" href={findingsHref({appId:app.id,status:"mitigated"})}>{appMitigated(app)}</Link></td>
              <td className="px-4 py-3 text-xs text-center"><Link className="v3-link" href={findingsHref({appId:app.id,category:"Code Quality",status:"open"})}>{Object.values(app.qualityOpenFindings||{}).reduce((a,b)=>a+b,0)}</Link></td><td className="px-4 py-3 text-center"><GatePill app={app} /></td>
              {analytics&&<td className="px-3 py-2 w-[236px] min-w-[216px]"><ServiceTrend app={app}/></td>}
              <td className="px-4 py-3">
                <Link
                  href={`/dashboard/applications/${app.id}`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                >
                  Details <ArrowRight className="h-3 w-3" />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {analytics&&<div className="px-4 py-2 border-t border-slate-100"><ServiceTrendLegend/>{pageCount>1&&<div className="flex items-center justify-end gap-3 mt-2 text-xs"><span>{safePage*pageSize+1}–{Math.min(apps.length,(safePage+1)*pageSize)} of {apps.length}</span><button className="v3-link disabled:opacity-40" disabled={safePage===0} onClick={()=>setPage(safePage-1)}>Previous</button><button className="v3-link disabled:opacity-40" disabled={safePage>=pageCount-1} onClick={()=>setPage(safePage+1)}>Next</button></div>}</div>}
    </div>
  );
}
