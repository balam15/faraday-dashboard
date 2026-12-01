"use client";

import { useMemo, useState } from "react";
import { useApplications, useFindings } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { Toolbar } from "@/components/ui/toolbar";
import { AppInventoryTable } from "@/components/app-inventory-table";
import { appOpenTotal, appMitigated } from "@/lib/app-metrics";
import { isActive, slaStatus } from "@/lib/finding-utils";
import { emptySeverityCount, type Severity } from "@/lib/mock-data";
import { AppWindow, ScanLine, AlertTriangle, ShieldCheck, Clock, TrendingUp } from "lucide-react";

const SEV_COLOR: Record<Exclude<Severity, "info">, string> = {
  critical: "#d83f50",
  high: "#ed8b40",
  medium: "#e6b33d",
  low: "#4b78dc",
};
const SEV_LABEL: Record<string, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

function pct(n: number, d: number) {
  return d ? Math.round((n / d) * 1000) / 10 : 0;
}

export default function DashboardPage() {
  const { applications } = useApplications();
  const { findings } = useFindings();
  const [filters, setFilters] = useState<Record<string, string>>({ team: "all", type: "all" });

  const teams = useMemo(
    () => Array.from(new Set(applications.map((a) => a.team).filter(Boolean))) as string[],
    [applications],
  );
  const types = useMemo(() => Array.from(new Set(applications.map((a) => a.type))), [applications]);

  const scoped = applications
    .filter((a) => filters.team === "all" || a.team === filters.team)
    .filter((a) => filters.type === "all" || a.type === filters.type)
    .sort((a, b) => b.riskScore - a.riskScore);

  // Metrics derived from the scoped applications' open-severity aggregates.
  const openBySev = scoped.reduce((acc, a) => {
    acc.critical += a.totalFindings.critical;
    acc.high += a.totalFindings.high;
    acc.medium += a.totalFindings.medium;
    acc.low += a.totalFindings.low;
    acc.info += a.totalFindings.info;
    return acc;
  }, emptySeverityCount());
  const openTotal = scoped.reduce((n, a) => n + appOpenTotal(a), 0);
  const mitigated = scoped.reduce((n, a) => n + appMitigated(a), 0);
  const totalFindings = openTotal + mitigated;
  const highestRisk = Math.max(0, ...scoped.map((a) => a.riskScore));
  const overdueSla = findings.filter((f) => isActive(f) && slaStatus(f) === "Overdue").length;

  // Donut segments (open / mitigated / other).
  const other = Math.max(0, totalFindings - openTotal - mitigated);
  const oPct = pct(openTotal, totalFindings);
  const mPct = pct(openTotal + mitigated, totalFindings);
  const donutBg = `conic-gradient(#d83f50 0 ${oPct}%, #20a184 ${oPct}% ${mPct}%, #aab5c6 ${mPct}% 100%)`;

  const sevMax = Math.max(1, openBySev.critical, openBySev.high, openBySev.medium, openBySev.low);

  return (
    <div>
      <Header title="Dashboard" subtitle="Application security posture and remediation performance" />

      <div className="p-6 space-y-5">
        <Toolbar
          filters={[
            { key: "team", label: "teams", options: teams },
            { key: "type", label: "types", options: types },
          ]}
          values={filters}
          onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v }))}
          onReset={() => setFilters({ team: "all", type: "all" })}
          note="Snapshot · illustrative"
        />

        {/* 6 KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          <StatCard label="Applications" value={scoped.length} note="In selected scope" icon={AppWindow} />
          <StatCard label="Total findings" value={totalFindings} note="All statuses" icon={ScanLine} />
          <StatCard label="Open findings" value={openTotal} note={`${openBySev.critical} critical active`} accent="red" icon={AlertTriangle} />
          <StatCard label="Mitigated" value={mitigated} note={`${pct(mitigated, totalFindings)}% resolved`} accent="green" icon={ShieldCheck} />
          <StatCard label="Overdue SLA" value={overdueSla} note="Requires attention" accent="orange" icon={Clock} />
          <StatCard label="Highest risk" value={highestRisk} note="Snapshot score" accent="blue" icon={TrendingUp} />
        </div>

        {/* Donut + severity distribution */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="border-0 shadow-sm">
            <CardHeader className="px-5 pt-5 pb-2">
              <CardTitle className="text-sm font-semibold text-slate-700">Findings status</CardTitle>
              <p className="text-xs text-slate-400">All detected findings</p>
            </CardHeader>
            <CardContent className="px-5 pb-5">
              <div className="flex items-center justify-around gap-4 flex-wrap min-h-[170px]">
                <div
                  className="h-[150px] w-[150px] rounded-full grid place-items-center flex-none"
                  style={{ background: donutBg }}
                >
                  <div className="h-[112px] w-[112px] rounded-full bg-white grid place-content-center text-center">
                    <b className="text-3xl leading-none text-slate-800">{totalFindings}</b>
                    <span className="text-[11px] text-slate-400 mt-1">Total findings</span>
                  </div>
                </div>
                <div className="grid gap-2.5 text-xs min-w-[120px]">
                  <LegendRow color="#d83f50" label="Open" value={openTotal} />
                  <LegendRow color="#20a184" label="Mitigated" value={mitigated} />
                  <LegendRow color="#aab5c6" label="Other" value={other} />
                  <span className="text-[11px] text-slate-400">{pct(mitigated, totalFindings)}% resolved</span>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-0 shadow-sm">
            <CardHeader className="px-5 pt-5 pb-2">
              <CardTitle className="text-sm font-semibold text-slate-700">Active severity distribution</CardTitle>
              <p className="text-xs text-slate-400">Excludes resolved and accepted findings</p>
            </CardHeader>
            <CardContent className="px-5 pb-5 space-y-3 pt-2">
              {(["critical", "high", "medium", "low"] as const).map((sev) => (
                <div key={sev} className="flex items-center gap-3 text-xs">
                  <span className="w-16 text-slate-600">{SEV_LABEL[sev]}</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${(openBySev[sev] / sevMax) * 100}%`, background: SEV_COLOR[sev] }}
                    />
                  </div>
                  <span className="w-6 text-right font-semibold text-slate-700 tabular-nums">{openBySev[sev]}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Application risk overview */}
        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              Application risk overview
              <span className="ml-2 text-xs font-normal text-slate-400">
                Risk scores and gate status from latest snapshot
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <AppInventoryTable apps={scoped} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function LegendRow({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <i className="h-2 w-2 rounded-full inline-block flex-none" style={{ background: color }} />
      <span className="text-slate-600">{label}</span>
      <b className="ml-auto text-slate-800 tabular-nums">{value}</b>
    </div>
  );
}
