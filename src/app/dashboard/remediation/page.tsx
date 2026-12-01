"use client";

import { useMemo, useState } from "react";
import { useFindings } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { Toolbar } from "@/components/ui/toolbar";
import { FindingsTable } from "@/components/findings-table";
import { isActive, byPriority } from "@/lib/finding-utils";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";

export default function RemediationPage() {
  const { findings } = useFindings();
  const [filters, setFilters] = useState<Record<string, string>>({ severity: "all", scanner: "all" });

  const open = findings.filter(isActive);
  const mitigated = findings.filter((f) => f.status === "mitigated");
  const accepted = findings.filter((f) => f.status === "accepted");

  const scanners = useMemo(
    () => Array.from(new Set(open.map((f) => f.scanner))),
    [open],
  );
  const queue = [...open]
    .filter((f) => filters.severity === "all" || f.severity === filters.severity)
    .filter((f) => filters.scanner === "all" || f.scanner === filters.scanner)
    .sort(byPriority);

  return (
    <div>
      <Header
        title="Remediation"
        subtitle="Prioritize and track active vulnerabilities"
      />
      <div className="p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard label="Open" value={open.length} note="Active findings" href="/dashboard/findings?status=open" accent="red" icon={AlertTriangle} />
          <StatCard label="Mitigated" value={mitigated.length} note="Recorded mitigation" href="/dashboard/findings?status=mitigated" accent="green" icon={CheckCircle2} />
          <StatCard label="Accepted" value={accepted.length} note="Risk accepted" href="/dashboard/findings?status=accepted" accent="blue" icon={ShieldCheck} />
        </div>

        <Toolbar
          filters={[
            { key: "severity", label: "severities", options: ["critical", "high", "medium", "low", "info"] },
            { key: "scanner", label: "scanners", options: scanners },
          ]}
          values={filters}
          onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v }))}
          onReset={() => setFilters({ severity: "all", scanner: "all" })}
          note="Active findings only"
        />

        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              Remediation queue
              <span className="ml-2 text-xs font-normal text-slate-400">
                {queue.length} open · highest severity &amp; oldest first
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <FindingsTable findings={queue} emptyText="No open findings. Nothing to remediate." />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
