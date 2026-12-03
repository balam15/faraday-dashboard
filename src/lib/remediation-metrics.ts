import type { ScanResult, SeverityCount } from "./mock-data";

export function severityTotal(counts: SeverityCount): number {
  return counts.critical + counts.high + counts.medium + counts.low + counts.info;
}

export function scanRemediation(scan: ScanResult) {
  if (!scan.openFindings || scan.mitigated === undefined || scan.resolved === undefined) return null;
  const total = scan.total ?? severityTotal(scan.findings);
  const open = severityTotal(scan.openFindings);
  const mitigated = scan.mitigated;
  const other = scan.resolved - mitigated;
  if ([total, open, mitigated, other].some(n => !Number.isSafeInteger(n) || n < 0) || open + mitigated + other !== total) return null;
  return { total, open, mitigated, other, pct: total ? Math.round(100 * mitigated / total) : 0 };
}

export function remediationLabel(scan: ScanResult): { label: string; tone: string } {
  if (scan.status !== "completed") return scan.status === "failed"
    ? { label: "Failed", tone: "text-red-600" }
    : { label: "Running", tone: "text-blue-600" };
  const m = scanRemediation(scan);
  if (!m) return { label: "Remediation unknown", tone: "text-slate-500" };
  if (!m.total) return { label: "No findings", tone: "text-emerald-700" };
  if (m.mitigated === m.total) return { label: "Mitigated", tone: "text-emerald-700" };
  if (!m.open) return { label: "No open findings · reviewed", tone: "text-slate-600" };
  if (m.mitigated) return { label: "Partially mitigated", tone: "text-amber-700" };
  return { label: "Open findings", tone: "text-red-600" };
}
