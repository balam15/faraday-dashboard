"use client";

import { useMemo, useState } from "react";
import { useApplications, useMe, setTagGate, clearTagGate } from "@/lib/api";
import type { Application, ImageTag } from "@/lib/mock-data";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { ShieldCheck, ShieldX, ShieldQuestion } from "lucide-react";

interface Row {
  app: Application;
  tag: ImageTag;
}

function GateBadge({ status }: { status?: string | null }) {
  if (status === "pass")
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-green-100 text-green-700">
        <ShieldCheck className="h-3.5 w-3.5" /> PASS
      </span>
    );
  if (status === "fail")
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-red-100 text-red-700">
        <ShieldX className="h-3.5 w-3.5" /> FAIL
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-500">
      <ShieldQuestion className="h-3.5 w-3.5" /> Not reviewed
    </span>
  );
}

function GateControl({
  tag,
  onChanged,
}: {
  tag: ImageTag;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function mark(status: "pass" | "fail") {
    let note: string | undefined;
    if (status === "fail") {
      note = window.prompt("Reason for failing this image tag (optional):") || undefined;
    }
    setBusy(true);
    try {
      await setTagGate(tag.id, status, note);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setBusy(true);
    try {
      await clearTagGate(tag.id);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => mark("pass")}
        disabled={busy}
        className="px-2 py-1 rounded-md text-[11px] font-medium bg-green-50 text-green-700 hover:bg-green-100 disabled:opacity-50"
      >
        Pass
      </button>
      <button
        onClick={() => mark("fail")}
        disabled={busy}
        className="px-2 py-1 rounded-md text-[11px] font-medium bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
      >
        Fail
      </button>
      {tag.gateStatus && (
        <button
          onClick={clear}
          disabled={busy}
          className="px-2 py-1 rounded-md text-[11px] font-medium bg-slate-50 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
        >
          Clear
        </button>
      )}
    </div>
  );
}

export default function GatesPage() {
  const { applications, reload } = useApplications();
  const { me } = useMe();
  const canGate = !!me?.permissions.includes("manage_findings");

  const rows = useMemo<Row[]>(
    () =>
      applications.flatMap((app) =>
        app.imageTags.map((tag) => ({ app, tag })),
      ),
    [applications],
  );

  const passed = rows.filter((r) => r.tag.gateStatus === "pass").length;
  const failed = rows.filter((r) => r.tag.gateStatus === "fail").length;
  const pending = rows.length - passed - failed;

  return (
    <div>
      <Header
        title="Security Gates"
        subtitle="Pass/fail decision per image tag — set by Security & Admin, checked by CI"
      />
      <div className="p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard label="Passed" value={passed} note="Cleared to deploy" accent="green" icon={ShieldCheck} />
          <StatCard label="Failed" value={failed} note="Blocked" accent="red" icon={ShieldX} />
          <StatCard label="Not reviewed" value={pending} note="Awaiting decision" accent="slate" icon={ShieldQuestion} />
        </div>

        {!canGate && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            You can view gate decisions. Only Security Engineers and Admins can set them.
          </div>
        )}

        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              Gate decisions
              <span className="ml-2 text-xs font-normal text-slate-400">
                {rows.length} image tag{rows.length === 1 ? "" : "s"}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {rows.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-sm">
                No image tags yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide text-slate-500 bg-slate-50">
                      <th className="px-4 py-2.5 font-semibold">Application</th>
                      <th className="px-4 py-2.5 font-semibold">Tag</th>
                      <th className="px-4 py-2.5 font-semibold">Risk</th>
                      <th className="px-4 py-2.5 font-semibold">Open Critical / High</th>
                      <th className="px-4 py-2.5 font-semibold">Gate</th>
                      <th className="px-4 py-2.5 font-semibold">Reviewer</th>
                      {canGate && <th className="px-4 py-2.5 font-semibold">Set</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ app, tag }) => (
                      <tr key={tag.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                        <td className="px-4 py-3 text-[13px] font-medium text-slate-700">{app.name}</td>
                        <td className="px-4 py-3 text-xs font-mono text-slate-600">{tag.tag}</td>
                        <td className="px-4 py-3 text-xs font-semibold tabular-nums text-slate-700">{tag.riskScore}</td>
                        <td className="px-4 py-3 text-xs tabular-nums">
                          <span className="text-red-600 font-semibold">{(tag.openFindings ?? tag.totalFindings).critical}</span>
                          <span className="text-slate-300"> / </span>
                          <span className="text-orange-600 font-semibold">{(tag.openFindings ?? tag.totalFindings).high}</span>
                        </td>
                        <td className="px-4 py-3"><GateBadge status={tag.gateStatus} /></td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {tag.gateBy ? (
                            <span title={tag.gateNote || ""}>
                              {tag.gateBy}
                              {tag.gateAt && (
                                <span className="text-slate-400">
                                  {" · "}
                                  {new Date(tag.gateAt).toLocaleDateString()}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        {canGate && (
                          <td className="px-4 py-3">
                            <GateControl tag={tag} onChanged={reload} />
                          </td>
                        )}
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
