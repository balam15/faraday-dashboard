// Shared types and presentation helpers for scan data.
// (Data now comes from the backend via src/lib/api.ts; this file keeps the
// type contract the UI is built around, plus pure color/label helpers.)

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export interface SeverityCount {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
}

export interface Finding {
  id: string;
  applicationId?: string;
  applicationName?: string;
  applicationType?: string;
  team?: string;
  tagId?: string;
  tag?: string;
  digest?: string | null;
  scanId?: string;
  scannedAt?: string | null;
  title: string;
  severity: Severity;
  scanner: string;
  scanType: string;
  category?: "Security" | "Code Quality" | "Review required";
  ruleId?: string | null;
  filePath?: string;
  lineNumber?: number;
  cwe?: string;
  cve?: string;
  description: string;
  remediation?: string;
  references?: string[];
  impact?: string | null;
  stepsToReproduce?: string | null;
  severityJustification?: string | null;
  status: "open" | "mitigated" | "false_positive" | "accepted";
  statusBy?: string | null;
  statusAt?: string | null;
  foundAt: string;
}

export interface ScanResult {
  id: string;
  scanner: string;
  scanType: "SAST" | "DAST" | "Image Scan" | "SCA" | "Secrets" | "Code Quality" | "IaC Security";
  coverageTypes?: string[];
  format: string;
  scannedAt: string;
  findings: SeverityCount;
  status: "completed" | "running" | "failed";
  openFindings?: SeverityCount;
  securityOpenFindings?: SeverityCount;
  qualityOpenFindings?: SeverityCount;
  qualityTotal?: number;
  reviewOpen?: number;
  mitigated?: number;
  total?: number;
  resolved?: number;
  resolvedPct?: number;
}

export interface ImageTag {
  id: string;
  tag: string;
  digest?: string;
  createdAt: string;
  scans: ScanResult[];
  totalFindings: SeverityCount;
  openFindings?: SeverityCount;
  securityOpenFindings?: SeverityCount;
  qualityOpenFindings?: SeverityCount;
  qualityTotal?: number;
  reviewOpen?: number;
  riskScore: number;
  gateStatus?: "pass" | "fail" | null;
  gateBy?: string | null;
  gateAt?: string | null;
  gateNote?: string | null;
  qualityGateStatus?: "pass" | "fail" | null;
  qualityGateBy?: string | null;
  qualityGateAt?: string | null;
  qualityGateNote?: string | null;
}

export interface Application {
  id: string;
  name: string;
  description: string;
  team: string;
  type: "web" | "api" | "mobile" | "service";
  imageTags: ImageTag[];
  lastScanned: string;
  riskScore: number;
  totalFindings: SeverityCount;
  openFindings?: SeverityCount;
  securityOpenFindings?: SeverityCount;
  qualityOpenFindings?: SeverityCount;
  qualityTotal?: number;
  reviewOpen?: number;
}

export function emptySeverityCount(): SeverityCount {
  return { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
}

export function getTotalFindings(apps: Application[]): SeverityCount {
  return apps.reduce(
    (acc, app) => ({
      critical: acc.critical + app.totalFindings.critical,
      high: acc.high + app.totalFindings.high,
      medium: acc.medium + app.totalFindings.medium,
      low: acc.low + app.totalFindings.low,
      info: acc.info + app.totalFindings.info,
    }),
    emptySeverityCount(),
  );
}

export function getSeverityColor(severity: Severity): string {
  switch (severity) {
    case "critical": return "bg-[#d83f50]";
    case "high": return "bg-[#ed8b40]";
    case "medium": return "bg-[#e6b33d]";
    case "low": return "bg-[#4b78dc]";
    case "info": return "bg-[#94a3b8]";
  }
}

export function getSeverityBadgeClass(severity: Severity): string {
  switch (severity) {
    case "critical": return "bg-[#fce9ed] text-[#b92f43] border-[#f6d4dc]";
    case "high": return "bg-[#fff0e3] text-[#ba5b16] border-[#f8ddc4]";
    case "medium": return "bg-[#fff6db] text-[#99700d] border-[#f3e4ad]";
    case "low": return "bg-[#e9efff] text-[#3559bf] border-[#cfdcfb]";
    case "info": return "bg-[#edf0f5] text-[#65748a] border-[#dde3ec]";
  }
}

export function getRiskBadgeClass(score: number): string {
  if (score >= 75) return "bg-red-100 text-red-700";
  if (score >= 50) return "bg-orange-100 text-orange-700";
  if (score >= 25) return "bg-yellow-100 text-yellow-700";
  return "bg-green-100 text-green-700";
}
