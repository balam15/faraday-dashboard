"use client";

import { formatWib } from "@/lib/timezone";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useApplications } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Toolbar } from "@/components/ui/toolbar";

const STATUS_BADGE: Record<string, string> = {
  completed: "bg-green-100 text-green-700",
  running: "bg-blue-100 text-blue-700",
  failed: "bg-red-100 text-red-700",
};

export default function ScanHistoryPage() {
  const { applications } = useApplications();
  const [filters, setFilters] = useState<Record<string, string>>({ scanner: "all", scanType: "all", status: "all" });

  const allScans = useMemo(
    () =>
      applications
        .flatMap((app) =>
          app.imageTags.flatMap((tag) =>
            tag.scans.map((scan) => ({
              ...scan,
              appName: app.name,
              appId: app.id,
              tagId: tag.id,
              tagName: tag.tag,
            })),
          ),
        )
        .sort(
          (a, b) =>
            new Date(b.scannedAt).getTime() - new Date(a.scannedAt).getTime(),
        ),
    [applications],
  );

  const scanners = useMemo(() => Array.from(new Set(allScans.map((s) => s.scanner))), [allScans]);
  const types = useMemo(() => Array.from(new Set(allScans.map((s) => s.scanType))), [allScans]);

  const scans = allScans
    .filter((s) => filters.scanner === "all" || s.scanner === filters.scanner)
    .filter((s) => filters.scanType === "all" || s.scanType === filters.scanType)
    .filter((s) => filters.status === "all" || s.status === filters.status);

  return (
    <div>
      <Header
        title="Scan History"
        subtitle="Imported scanner results across all applications"
      />
      <div className="p-6 space-y-4">
        <Toolbar
          filters={[
            { key: "scanner", label: "scanners", options: scanners },
            { key: "scanType", label: "scan types", options: types },
            { key: "status", label: "statuses", options: ["completed", "running", "failed"] },
          ]}
          values={filters}
          onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v }))}
          onReset={() => setFilters({ scanner: "all", scanType: "all", status: "all" })}
          note={`${allScans.length} total scans`}
        />
        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              {scans.length} scan{scans.length === 1 ? "" : "s"}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {scans.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-sm">
                No scans imported yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-slate-500 bg-slate-50">
                      <th className="px-4 py-2.5 font-semibold">Application</th>
                      <th className="px-4 py-2.5 font-semibold">Tag</th>
                      <th className="px-4 py-2.5 font-semibold">Scanner</th>
                      <th className="px-4 py-2.5 font-semibold">Type</th>
                      <th className="px-4 py-2.5 font-semibold">Findings</th>
                      <th className="px-4 py-2.5 font-semibold">Scanned</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scans.map((s) => (
                      <tr key={s.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                        <td className="px-4 py-3 text-[13px] font-medium text-slate-700">{s.appName}</td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-600">{s.tagName}</td>
                        <td className="px-4 py-3 text-xs text-slate-700"><Link className="v3-link" href={`/dashboard/applications/${s.appId}/tags/${s.tagId}/scans/${s.id}`}>{s.scanner} →</Link></td>
                        <td className="px-4 py-3">
                          <Badge variant="outline" className="text-[10px] border-slate-200">
                            {s.scanType}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums text-slate-600">
                          <Link className="v3-link" href={`/dashboard/applications/${s.appId}/tags/${s.tagId}/scans/${s.id}`}>{s.total ?? "—"}</Link>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {formatWib(s.scannedAt)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                              STATUS_BADGE[s.status] ?? "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {s.status}
                          </span>
                        </td>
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
