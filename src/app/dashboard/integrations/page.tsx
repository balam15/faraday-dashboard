"use client";

import Link from "next/link";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { KeyRound, ChevronRight, ScanLine } from "lucide-react";

// Scanner formats the import pipeline understands (backend parsers registry).
const SCANNERS: { name: string; type: string; formats: string }[] = [
  { name: "Trivy", type: "Image / SCA", formats: "Trivy JSON" },
  { name: "Semgrep", type: "SAST", formats: "Semgrep JSON" },
  { name: "SARIF", type: "SAST / generic", formats: "SARIF 2.1.0" },
  { name: "Fortify", type: "SAST", formats: "FVDL / FPR" },
  { name: "OWASP ZAP", type: "DAST", formats: "ZAP JSON" },
  { name: "Cortex / Prisma Cloud", type: "Image / SCA", formats: "Cortex / Twistlock JSON" },
];

export default function IntegrationsPage() {
  return (
    <div>
      <Header
        title="Integrations"
        subtitle="Scanners and CI/CD import pipeline"
      />
      <div className="p-6 space-y-6">
        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
              <ScanLine className="h-4 w-4 text-slate-400" />
              Supported scanners
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {SCANNERS.map((s) => (
                <div
                  key={s.name}
                  className="rounded-lg border border-slate-200 p-3.5"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-slate-700">{s.name}</p>
                    <Badge variant="outline" className="text-[10px] border-green-200 bg-green-50 text-green-700">
                      Active
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">{s.type}</p>
                  <p className="text-[11px] text-slate-400 mt-1 font-mono">{s.formats}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-400" />
              CI/CD import
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-5 space-y-3">
            <p className="text-sm text-slate-600 leading-relaxed">
              Pipelines push scanner results to{" "}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">POST /api/import</code>{" "}
              using an API key (header{" "}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">X-API-Key</code>).
              The same key authorizes the gate check at{" "}
              <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">GET /api/gate-status</code>.
            </p>
            <Link
              href="/dashboard/settings?tab=api"
              className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline"
            >
              Manage API keys in Settings
              <ChevronRight className="h-4 w-4" />
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
