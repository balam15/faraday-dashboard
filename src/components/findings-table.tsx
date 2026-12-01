import Link from "next/link";
import { findingHref } from "@/lib/finding-navigation";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { Badge } from "@/components/ui/badge";
import type { Finding } from "@/lib/mock-data";
import { ageDays } from "@/lib/finding-utils";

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
  emptyText = "No findings.",
}: {
  findings: Finding[];
  showAge?: boolean;
  emptyText?: string;
}) {
  if (findings.length === 0) {
    return (
      <div className="py-12 text-center text-slate-400 text-sm">{emptyText}</div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-slate-500 bg-slate-50">
            <th className="px-4 py-2.5 font-semibold">Severity</th>
            <th className="px-4 py-2.5 font-semibold">Finding</th>
            <th className="px-4 py-2.5 font-semibold">Scanner</th>
            <th className="px-4 py-2.5 font-semibold">Status</th>
            {showAge && <th className="px-4 py-2.5 font-semibold">Age</th>}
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
              <td className="px-4 py-3">
                <Link className="text-[13px] font-medium text-slate-700 hover:text-primary break-words" href={findingHref(f.id)}>{f.title}</Link>
                <p className="text-xs text-muted-foreground">{f.applicationName} · {f.tag} · {f.cve || f.cwe || f.id}</p>
                {f.filePath && (
                  <p className="text-xs text-slate-400 font-mono truncate max-w-xl">
                    {f.filePath}
                    {f.lineNumber ? `:${f.lineNumber}` : ""}
                  </p>
                )}
              </td>
              <td className="px-4 py-3">
                <Badge variant="outline" className="text-xs border-slate-200">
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
