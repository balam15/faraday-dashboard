import { formatWib, formatWibDate } from "@/lib/timezone";
import { FindingTitle } from "@/components/finding-title";
import Link from "next/link";
import { findingHref } from "@/lib/finding-navigation";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { Badge } from "@/components/ui/badge";
import type { Finding } from "@/lib/mock-data";
import { projectOf,serviceOf } from "@/lib/project-scope";
import { ageDays,SLA_DAYS } from "@/lib/finding-utils";

const STATUS_BADGE: Record<Finding["status"], string> = {
  open: "bg-red-100 text-red-700",
  mitigated: "bg-green-100 text-green-700",
  false_positive: "bg-gray-100 text-gray-600",
  accepted: "bg-blue-100 text-blue-700",
};

const STATUS_LABEL: Record<Finding["status"], string> = {
  open: "Open",
  mitigated: "Mitigated",
  false_positive: "False Positive",
  accepted: "Accepted",
};

/**
 * Compact, read-only findings table shared by the Remediation, Risk Acceptance
 * and SLA pages. Use the Findings page for status changes and full detail.
 */
export function FindingsTable({
  findings,
  showAge = true,
  showActor = false,
  emptyText = "No findings.",
}: {
  findings: Finding[];
  showAge?: boolean;
  showActor?: boolean;
  emptyText?: string;
}) {
  if (findings.length === 0) {
    return (
      <div className="py-12 text-center text-slate-400 text-sm">{emptyText}</div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="v31-table">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-slate-500 bg-slate-50">
            <th className="px-4 py-2.5 font-semibold">Severity</th>
            <th>Project / Service / Tag</th><th className="px-4 py-2.5 font-semibold">Finding</th>
            <th className="px-4 py-2.5 font-semibold">Scanner</th>
            <th className="px-4 py-2.5 font-semibold">Status</th>
            {showActor&&<th>Submitted by / Date</th>}{showAge && <><th>Detected / Due date</th><th>Age</th></>}
          </tr>
        </thead>
        <tbody>
          {findings.map((f) => (
            <tr
              key={f.id}
              className="border-t border-slate-100 hover:bg-slate-50/70"
            >
              <td className="px-4 py-3">
                <SeverityBadge severity={f.severity} />
              </td>
              <td className="min-w-[145px]"><span className="text-xs text-muted-foreground">{projectOf(f.applicationName)}</span><br/>{f.applicationId?<Link className="v3-link" href={`/dashboard/applications/${f.applicationId}`}>{serviceOf(f.applicationName)}</Link>:serviceOf(f.applicationName)}<div className="text-xs font-mono text-muted-foreground">{f.tag||"—"}</div></td>
              <td className="px-4 py-3 w-[340px] max-w-[340px]">
                <FindingTitle title={f.title} href={findingHref(f.id)}/>
                <p className="text-xs text-muted-foreground">{f.cve || f.cwe || "Rule finding"}</p>
                {f.filePath && (
                  <p className="text-xs text-slate-400 font-mono truncate max-w-[320px]">
                    {f.filePath}
                    {f.lineNumber ? `:${f.lineNumber}` : ""}
                  </p>
                )}
              </td>
              <td className="px-4 py-3">
                <Badge variant="outline" className="text-xs border-slate-200 max-w-[180px] truncate" title={f.scanner}>
                  {f.scanner}
                </Badge>
              </td>
              <td className="px-4 py-3">
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${STATUS_BADGE[f.status]}`}
                >
                  {STATUS_LABEL[f.status]}
                </span>
              </td>
              {showActor&&<td className="min-w-[125px]">{f.statusBy||"Not recorded"}<div className="text-xs text-muted-foreground">{f.statusAt?formatWib(f.statusAt):"—"}</div></td>}
              {showAge && <td className="min-w-[115px]"><div>{formatWibDate(f.foundAt)}</div><div className="text-xs text-muted-foreground">{f.category==="Code Quality"?"Security SLA: N/A":`Due: ${formatWibDate(new Date(new Date(f.foundAt).getTime()+SLA_DAYS[f.severity]*86400000))}`}</div></td>}
              {showAge && (
                <td className="px-4 py-3 text-xs text-slate-500 tabular-nums">
                  {ageDays(f)}d
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
