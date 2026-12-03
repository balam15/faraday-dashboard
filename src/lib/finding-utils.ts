import type { Finding, Severity } from "./mock-data";

export const SEVERITY_ORDER: Severity[] = [
  "critical",
  "high",
  "medium",
  "low",
  "info",
];

export function isSecurityScope(f: Finding): boolean { return f.category !== "Code Quality"; }

/** Open findings are the "active" ones still needing work. */
export function isActive(f: Finding): boolean {
  return f.status === "open";
}

/** Age of a finding in whole days since it was found. */
export function ageDays(f: Finding): number {
  const t = new Date(f.foundAt).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((Date.now() - t) / 86_400_000));
}

/** Remediation SLA window per severity, in days. */
export const SLA_DAYS: Record<Severity, number> = {
  critical: 7,
  high: 14,
  medium: 30,
  low: 60,
  info: 90,
};

export type SlaStatus = "Within SLA" | "Due soon" | "Overdue";

/** SLA status for an open finding based on its age vs. the severity window. */
export function slaStatus(f: Finding): SlaStatus {
  const limit = SLA_DAYS[f.severity];
  const age = ageDays(f);
  if (age > limit) return "Overdue";
  if (age >= limit - 3) return "Due soon";
  return "Within SLA";
}

/** Sort by severity (critical first) then by age (oldest first). */
export function byPriority(a: Finding, b: Finding): number {
  const s = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
  return s !== 0 ? s : ageDays(b) - ageDays(a);
}
