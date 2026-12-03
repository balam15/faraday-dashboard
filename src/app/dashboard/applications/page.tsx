"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Application } from "@/lib/mock-data";
import { useApplications, useMe } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { projectOf } from "@/lib/project-scope";
import { Toolbar } from "@/components/ui/toolbar";
import { AppInventoryTable } from "@/components/app-inventory-table";
import { UploadCloud, Search } from "lucide-react";
import { ImportScanDialog } from "@/components/import-scan-dialog";

function ApplicationsContent() {
  const params = useSearchParams();
  const { applications, reload, loading, error } = useApplications();
  const { me } = useMe();
  const canImport = !!me?.permissions.includes("import_scans");
  const [importOpen, setImportOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({ project: params.get("project") || "all", team: params.get("team") || "all", type: params.get("type") || "all", app: params.get("app") || "all" });

  const teams = useMemo(
    () => Array.from(new Set(applications.map((a) => a.team).filter(Boolean))) as string[],
    [applications],
  );
  const types = useMemo(
    () => Array.from(new Set(applications.map((a) => a.type))),
    [applications],
  );

  const q = query.trim().toLowerCase();
  const shown: Application[] = applications
    .filter((a) => filters.project === "all" || projectOf(a.name) === filters.project)
    .filter((a) => filters.team === "all" || a.team === filters.team)
    .filter((a) => filters.type === "all" || a.type === filters.type)
    .filter((a) => filters.app === "all" || a.name === filters.app)
    .filter((a) => !q || a.name.toLowerCase().includes(q))
    .sort((a, b) => b.riskScore - a.riskScore);

  return (
    <div>
      <Header title="Applications" subtitle="Inventory, risk posture and application ownership" />

      <div className="p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search applications..."
              className="pl-9 w-72 h-9 text-sm bg-white border-slate-200"
            />
          </div>
          {canImport && (
            <button
              onClick={() => setImportOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              <UploadCloud className="h-4 w-4" />
              Import Scan
            </button>
          )}
        </div>

        {canImport && (
          <ImportScanDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={reload} />
        )}

        <Toolbar
          filters={[
            { key: "project", label: "projects", options: [...new Set(applications.map(a=>projectOf(a.name)))] },
            { key: "team", label: "teams", options: teams },
            { key: "type", label: "types", options: types },
            { key: "app", label: "applications", options: applications.map(a => a.name) },
          ]}
          values={filters}
          onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v, ...(k === "team" || k === "type" || k === "project" ? {app:"all"} : {}) }))}
          onReset={() => { setFilters({ project:"all", team: "all", type: "all", app:"all" }); setQuery(""); }}
          note="Current records · all image tags"
        />

        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              Application inventory
              <span className="ml-2 text-xs font-normal text-slate-400">
                {shown.length} application{shown.length === 1 ? "" : "s"}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {error ? <p className="v3-error m-4" role="alert">{error}</p> : loading ? <div className="v3-empty">Loading applications…</div> : <AppInventoryTable apps={shown} />}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function ApplicationsPage(){ return <Suspense fallback={<div className="v3-empty">Loading applications…</div>}><ApplicationsContent/></Suspense>; }
