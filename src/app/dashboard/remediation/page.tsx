"use client";

import { useFindings } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { FindingsTable } from "@/components/findings-table";
import { isActive, byPriority } from "@/lib/finding-utils";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";

export default function RemediationPage() {
  const { findings } = useFindings();

  const open = findings.filter(isActive);
  const mitigated = findings.filter((f) => f.status === "mitigated");
  const accepted = findings.filter((f) => f.status === "accepted");
  const queue = [...open].sort(byPriority);

  return (
    <div>
      <Header
        title="Remediation"
        subtitle="Prioritize and track active vulnerabilities"
      />
      <div className="p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard label="Open" value={open.length} note="Active findings" accent="red" icon={AlertTriangle} />
          <StatCard label="Mitigated" value={mitigated.length} note="Remediated" accent="green" icon={CheckCircle2} />
          <StatCard label="Accepted" value={accepted.length} note="Risk accepted" accent="blue" icon={ShieldCheck} />
        </div>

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
