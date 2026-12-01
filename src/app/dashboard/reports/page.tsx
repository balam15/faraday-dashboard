"use client";

import { useApplications } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FileText, Download } from "lucide-react";

export default function ReportsPage() {
  const { applications } = useApplications();

  return (
    <div>
      <Header
        title="Reports"
        subtitle="Download PDF vulnerability reports per image tag"
      />
      <div className="p-6 space-y-4">
        {applications.length === 0 && (
          <div className="py-12 text-center text-slate-400 text-sm">
            No applications yet.
          </div>
        )}

        {applications.map((app) => (
          <Card key={app.id} className="border-0 shadow-sm">
            <CardHeader className="px-5 pt-5 pb-3 flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                <FileText className="h-4 w-4 text-slate-400" />
                {app.name}
              </CardTitle>
              <span className="text-xs text-slate-400">
                {app.imageTags.length} tag{app.imageTags.length === 1 ? "" : "s"}
              </span>
            </CardHeader>
            <CardContent className="px-5 pb-5">
              {app.imageTags.length === 0 ? (
                <p className="text-xs text-slate-400">No image tags scanned yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {app.imageTags.map((tag) => (
                    <div key={tag.id} className="flex items-center justify-between py-2.5">
                      <div className="min-w-0">
                        <p className="text-[13px] font-mono text-slate-700">{tag.tag}</p>
                        <p className="text-xs text-slate-400">
                          Risk {tag.riskScore} ·{" "}
                          {tag.totalFindings.critical + tag.totalFindings.high} critical/high
                        </p>
                      </div>
                      <a
                        href={`/api/report/${app.id}/${tag.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" />
                        PDF
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
