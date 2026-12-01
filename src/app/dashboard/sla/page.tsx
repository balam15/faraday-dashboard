"use client";

import { findingsHref } from "@/lib/finding-navigation";
import { useState } from "react";
import { useFindings } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { Toolbar } from "@/components/ui/toolbar";
import { FindingsTable } from "@/components/findings-table";
import { isActive, slaStatus, ageDays, byPriority, SLA_DAYS } from "@/lib/finding-utils";
import { CheckCircle2, Clock, AlertTriangle } from "lucide-react";

const AGE_BUCKETS: [number, number, string][] = [
  [0, 7, "0–7 days"],
  [8, 14, "8–14 days"],
  [15, 30, "15–30 days"],
  [31, 60, "31–60 days"],
  [61, Infinity, "> 60 days"],
];

export default function SlaPage() {
  const { findings } = useFindings();
  const [filters, setFilters] = useState<Record<string, string>>({ severity: "all" });
  const open = findings
    .filter(isActive)
    .filter((f) => filters.severity === "all" || f.severity === filters.severity);

  const within = open.filter((f) => slaStatus(f) === "Within SLA").length;
  const dueSoon = open.filter((f) => slaStatus(f) === "Due soon").length;
  const overdue = open.filter((f) => slaStatus(f) === "Overdue");

  const buckets = AGE_BUCKETS.map(([lo, hi, label]) => ({
    label,
    count: open.filter((f) => {
      const a = ageDays(f);
      return a >= lo && a <= hi;
    }).length,
  }));
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

  return (
    <div>
      <Header
        title="SLA Compliance"
        subtitle="Monitor due and overdue vulnerabilities"
      />
      <div className="p-6 space-y-6">
        <Toolbar
          filters={[
            { key: "severity", label: "severities", options: ["critical", "high", "medium", "low", "info"] },
          ]}
          values={filters}
          onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v }))}
          onReset={() => setFilters({ severity: "all" })}
          note="Open findings only"
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard label="Within SLA" value={within} note="On track" href={findingsHref({status:"open",severity:filters.severity,sla:"Within SLA"})} accent="green" icon={CheckCircle2} />
          <StatCard label="Due soon" value={dueSoon} note="Within 3 days of deadline" href={findingsHref({status:"open",severity:filters.severity,sla:"Due soon"})} accent="orange" icon={Clock} />
          <StatCard label="Overdue" value={overdue.length} note="Past remediation window" href={findingsHref({status:"open",severity:filters.severity,sla:"Overdue"})} accent="red" icon={AlertTriangle} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="border-0 shadow-sm">
            <CardHeader className="px-5 pt-5 pb-2">
              <CardTitle className="text-sm font-semibold text-slate-700">
                Aging distribution
              </CardTitle>
              <p className="text-xs text-slate-400">Open findings by age</p>
            </CardHeader>
            <CardContent className="px-5 pb-5 space-y-3">
              {buckets.map((b) => (
                <div key={b.label} className="flex items-center gap-3 text-xs">
                  <span className="w-24 text-slate-500">{b.label}</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-500"
                      style={{ width: `${(b.count / maxBucket) * 100}%` }}
                    />
                  </div>
                  <span className="w-6 text-right font-semibold text-slate-700 tabular-nums">
                    {b.count}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-0 shadow-sm">
            <CardHeader className="px-5 pt-5 pb-2">
              <CardTitle className="text-sm font-semibold text-slate-700">
                SLA windows
              </CardTitle>
              <p className="text-xs text-slate-400">Remediation deadline per severity</p>
            </CardHeader>
            <CardContent className="px-5 pb-5 space-y-2.5">
              {(["critical", "high", "medium", "low"] as const).map((sev) => (
                <div key={sev} className="flex items-center justify-between text-xs">
                  <span className="capitalize text-slate-600">{sev}</span>
                  <span className="font-semibold text-slate-700">{SLA_DAYS[sev]} days</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              Overdue findings
              <span className="ml-2 text-xs font-normal text-slate-400">
                {overdue.length} past deadline
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <FindingsTable
              findings={[...overdue].sort(byPriority)}
              emptyText="Nothing is overdue. All open findings are within SLA."
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
