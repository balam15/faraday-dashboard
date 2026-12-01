import Link from "next/link";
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
export function AppInventoryTable({ apps }: { apps: Application[] }) {
  if (apps.length === 0) {
    return <div className="py-12 text-center text-slate-400 text-sm">No applications in scope.</div>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left whitespace-nowrap">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-slate-500 bg-slate-50">
            <th className="px-4 py-2.5 font-semibold">Application</th>
            <th className="px-4 py-2.5 font-semibold">Type</th>
            <th className="px-4 py-2.5 font-semibold">Risk score</th>
            <th className="px-4 py-2.5 font-semibold">Critical open</th>
            <th className="px-4 py-2.5 font-semibold">High open</th>
            <th className="px-4 py-2.5 font-semibold">Open</th>
            <th className="px-4 py-2.5 font-semibold">Mitigated</th>
            <th className="px-4 py-2.5 font-semibold">Gate</th>
            <th className="px-4 py-2.5 font-semibold"></th>
          </tr>
        </thead>
        <tbody>
          {apps.map((app) => (
            <tr key={app.id} className="border-t border-slate-100 hover:bg-slate-50/70">
              <td className="px-4 py-3">
                <Link
                  href={`/dashboard/applications/${app.id}`}
                  className="text-[13px] font-semibold text-slate-700 hover:text-blue-600"
                >
                  {app.name}
                </Link>
                {app.team && <div className="text-xs text-slate-400">{app.team}</div>}
              </td>
              <td className="px-4 py-3 text-xs capitalize text-slate-600">{app.type}</td>
              <td className="px-4 py-3">
                <span className={`text-xs font-bold px-2 py-0.5 rounded ${getRiskBadgeClass(app.riskScore)}`}>
                  {app.riskScore}
                </span>
              </td>
              <td className="px-4 py-3 text-xs font-semibold text-red-600 tabular-nums">
                <Link className="hover:underline" href={findingsHref({appId:app.id,status:"open",severity:"critical"})}>{(app.openFindings ?? app.totalFindings).critical}</Link>
              </td>
              <td className="px-4 py-3 text-xs font-semibold text-orange-600 tabular-nums">
                <Link className="hover:underline" href={findingsHref({appId:app.id,status:"open",severity:"high"})}>{(app.openFindings ?? app.totalFindings).high}</Link>
              </td>
              <td className="px-4 py-3 text-xs tabular-nums text-slate-700"><Link className="hover:underline" href={findingsHref({appId:app.id,status:"open"})}>{appOpenTotal(app)}</Link></td>
              <td className="px-4 py-3 text-xs tabular-nums text-slate-500"><Link className="hover:underline" href={findingsHref({appId:app.id,status:"mitigated"})}>{appMitigated(app)}</Link></td>
              <td className="px-4 py-3"><GatePill app={app} /></td>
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
  );
}
