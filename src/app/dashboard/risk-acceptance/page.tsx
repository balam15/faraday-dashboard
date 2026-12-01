"use client";

import { useFindings } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { FindingsTable } from "@/components/findings-table";
import { FileWarning, ShieldOff } from "lucide-react";

export default function RiskAcceptancePage() {
  const { findings } = useFindings();

  const accepted = findings.filter((f) => f.status === "accepted");
  const falsePositive = findings.filter((f) => f.status === "false_positive");

  return (
    <div>
      <Header
        title="Risk Acceptance"
        subtitle="Review accepted risks and false positives"
      />
      <div className="p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <StatCard label="Accepted risks" value={accepted.length} note="Recorded acceptance" href="/dashboard/findings?status=accepted" accent="blue" icon={FileWarning} />
          <StatCard label="False positives" value={falsePositive.length} note="Recorded false positive" href="/dashboard/findings?status=false_positive" accent="slate" icon={ShieldOff} />
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          To accept a risk, open a finding on the Findings page and set its status to
          <span className="font-semibold"> Accepted</span>. Only Security Engineers and
          Admins can change finding status.
        </div>

        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              Accepted risks
              <span className="ml-2 text-xs font-normal text-slate-400">
                {accepted.length} finding{accepted.length === 1 ? "" : "s"}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <FindingsTable
              findings={accepted}
              showAge={false}
              emptyText="No risks have been accepted yet."
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
