"use client";

import { formatWib, formatWibDate, wibDateKey } from "@/lib/timezone";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import {
  getRiskBadgeClass,
  type ScanResult,
} from "@/lib/mock-data";
import { useApplication, useFindings, useMe, deleteApp, deleteTag } from "@/lib/api";
import { GateActions } from "@/components/gate-actions";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SeverityCounts } from "@/components/ui/severity-badge";
import { StatCard } from "@/components/ui/stat-card";
import { FindingsDonut } from "@/components/ui/donut";
import { SeverityBars } from "@/components/ui/severity-bars";
import { appOpenTotal, appMitigated, appOther, appGate } from "@/lib/app-metrics";
import {
  ChevronRight,
  Tag,
  Clock,
  Hash,
  ScanLine,
  Loader2,
  FileDown,
  Trash2,
  ArrowLeft,
  ShieldCheck,
  ShieldX,
  ShieldQuestion,
  AlertTriangle,
  Layers,
  Boxes,
} from "lucide-react";
import { findingsHref } from "@/lib/finding-navigation";
import { RemediationRegister } from "@/components/remediation-register";
import { FindingsRegister } from "@/components/findings-register";
import type { ImageTag } from "@/lib/mock-data";
import { scanRemediation, remediationLabel, severityTotal } from "@/lib/remediation-metrics";

function formatDate(dateString: string) {
  return formatWib(dateString);
}

const scanTypeColor: Record<string, string> = {
  SAST: "bg-purple-100 text-purple-700 border-purple-200",
  DAST: "bg-blue-100 text-blue-700 border-blue-200",
  "Image Scan": "bg-cyan-100 text-cyan-700 border-cyan-200",
  SCA: "bg-green-100 text-green-700 border-green-200",
  Secrets: "bg-red-100 text-red-700 border-red-200",
};

const scannerIcons: Record<string, string> = {
  Trivy: "🔍",
  Fortify: "🛡️",
  "OWASP ZAP": "⚡",
  MegaLinter: "🔬",
  "Cortex Cloud": "🔶",
};

function ScanRemediationStatus({ scan }: { scan: ScanResult }) {
  const { label, tone } = remediationLabel(scan);
  return <span title={`Scan execution: ${scan.status}`} className={`text-xs font-medium ${tone}`}>{label}</span>;
}

function ActiveScanCounts({ scan }: { scan: ScanResult }) {
  const metrics = scanRemediation(scan);
  if (!scan.openFindings || !metrics) return <span className="text-xs text-slate-500">Counts unavailable</span>;
  return <div className="flex flex-wrap items-center gap-2" title="C/H/M/L/I: open findings; R: mitigated only">
    <SeverityCounts critical={scan.openFindings.critical} high={scan.openFindings.high} medium={scan.openFindings.medium} low={scan.openFindings.low} info={scan.openFindings.info} mitigated={metrics.mitigated} />
    {metrics.other > 0 && <span className="text-xs text-slate-500" title="Accepted or false positive, not mitigated">{metrics.other} reviewed</span>}
  </div>;
}

function DownloadReportButton({
  appId,
  tagId,
  tagName,
}: {
  appId: string;
  tagId: string;
  tagName: string;
}) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");

  async function handleDownload() {
    setDownloading(true);
    setDownloadError("");
    try {
      const res = await fetch(`/api/report/${appId}/${tagId}?mode=technical`);
      if (!res.ok) throw new Error(`Technical report failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vulnera-technical-${tagName}-${wibDateKey(new Date())}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Technical report failed");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
    <button
      onClick={handleDownload}
      disabled={downloading}
      className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-medium rounded-lg transition-colors"
    >
      {downloading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <FileDown className="h-3.5 w-3.5" />
      )}
      {downloading ? "Generating..." : "Technical PDF"}
    </button>
    {downloadError && <span role="alert" className="text-xs text-rose-700">{downloadError}</span>}
    </div>
  );
}

function GateBadge({ status }: { status?: string | null }) {
  if (status === "pass") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700">
        <ShieldCheck className="h-3.5 w-3.5" />
        PASS
      </span>
    );
  }
  if (status === "fail") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
        <ShieldX className="h-3.5 w-3.5" />
        FAIL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
      <ShieldQuestion className="h-3.5 w-3.5" />
      Not reviewed
    </span>
  );
}

function ImageTagCard({
  app,
  imageTag,
  idx,
  canManageApps,
  canGate,
  onChanged,
  onDeleteTag,
}: {
  app: NonNullable<ReturnType<typeof useApplication>["application"]>;
  imageTag: ImageTag;
  idx: number;
  canManageApps: boolean;
  canGate: boolean;
  onChanged: () => void;
  onDeleteTag: (id: string, name: string) => void;
}) {
  const [expanded,setExpanded]=useState(idx===0);
  const scanMetrics = imageTag.scans.map(scanRemediation);
  const completeCounts = !!imageTag.openFindings && scanMetrics.every(m => m !== null);
  const mitigatedCount = scanMetrics.reduce((sum, m) => sum + (m?.mitigated ?? 0), 0);
  const reviewedCount = scanMetrics.reduce((sum, m) => sum + (m?.other ?? 0), 0);
  return (
    <div className="v3-section">
      <div className="flex flex-wrap gap-3 items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded} className="flex items-center gap-1.5 cursor-pointer"><ChevronRight className={`h-4 w-4 transition-transform ${expanded?"rotate-90":""}`} />
              <Tag className="h-4 w-4 text-blue-500" />
              <span className="font-mono font-semibold text-slate-800">{imageTag.tag}</span>
            </button>
            {idx === 0 && (
              <Badge className="text-[10px] px-1.5 py-0 bg-blue-600 text-white border-0">latest</Badge>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1.5">
            {imageTag.digest && (
              <span className="flex items-center gap-1 text-xs text-slate-400 font-mono">
                <Hash className="h-3 w-3" />
                {imageTag.digest.slice(0, 20)}...
              </span>
            )}
            <span className="flex items-center gap-1 text-xs text-slate-400">
              <Clock className="h-3 w-3" />
              {formatDate(imageTag.createdAt)}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3"><GateBadge status={imageTag.gateStatus}/><span className="text-xs text-muted-foreground">{imageTag.scans.length} scans · {severityTotal(imageTag.totalFindings)} total detected</span>
          {completeCounts && imageTag.openFindings ? <>
            <SeverityCounts critical={imageTag.openFindings.critical} high={imageTag.openFindings.high} medium={imageTag.openFindings.medium} low={imageTag.openFindings.low} info={imageTag.openFindings.info} mitigated={mitigatedCount} />
            {reviewedCount > 0 && <span className="text-xs text-slate-500">{reviewedCount} reviewed</span>}
          </> : <span className="text-xs text-slate-500">Active counts unavailable</span>}
          <span className={`text-sm font-bold px-2 py-0.5 rounded-lg ${getRiskBadgeClass(imageTag.riskScore)}`}>
            {imageTag.riskScore}
          </span>
          <DownloadReportButton appId={app.id} tagId={imageTag.id} tagName={imageTag.tag} />
          {canManageApps && (
            <button
              onClick={() => onDeleteTag(imageTag.id, imageTag.tag)}
              className="flex items-center justify-center h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
              title="Delete this image tag"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {expanded&&<div className="mt-4 space-y-3"><div className="flex flex-wrap justify-between items-center gap-2 border-y py-3"><span className="text-xs text-muted-foreground">Gate reviewer: {imageTag.gateBy||"Not reviewed"} {imageTag.gateAt?formatDate(imageTag.gateAt):""}</span>{canGate&&<GateActions tag={imageTag} appName={app.name} onChanged={onChanged}/>}</div>{imageTag.gateNote&&<p className="text-xs text-muted-foreground">Review note: {imageTag.gateNote}</p>}
      <div className="space-y-2">
        <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5 mb-2">
          <ScanLine className="h-3.5 w-3.5" />
          Scan Results
        </p>
        {imageTag.scans.map((scan) => (
          <Link
            key={scan.id}
            href={`/dashboard/applications/${app.id}/tags/${imageTag.id}/scans/${scan.id}`}
            className="flex items-center gap-3 bg-white rounded-lg px-4 py-3 border border-slate-100 hover:border-blue-200 hover:shadow-sm transition-all group"
          >
            <span className="text-lg">{scannerIcons[scan.scanner] || "🔧"}</span>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-slate-700 group-hover:text-blue-600 transition-colors">
                  {scan.scanner}
                </span>
                <Badge
                  variant="outline"
                  className={`text-[10px] px-1.5 py-0 border ${scanTypeColor[scan.scanType] || "bg-gray-100 text-gray-600"}`}
                >
                  {(scan.coverageTypes||[scan.scanType]).join(" + ")}
                </Badge>
                <span className="text-[10px] text-slate-400">{scan.format}</span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="text-xs text-slate-400">Scanned {formatDate(scan.scannedAt)}</p>
                {(scanRemediation(scan)?.total ?? 0) > 0 && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700">
                    <span className="h-1.5 w-8 rounded-full bg-slate-100 overflow-hidden">
                      <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${scanRemediation(scan)?.pct ?? 0}%` }} />
                    </span>
                    {scanRemediation(scan)?.pct ?? 0}% resolved
                  </span>
                )}
              </div>
            </div>
            <ActiveScanCounts scan={scan} />
            <ScanRemediationStatus scan={scan} />
            <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-slate-500 ml-1 transition-colors" />
          </Link>
        ))}
      </div></div>}
    </div>
  );
}

const TABS = ["Overview", "Findings", "Image Tags", "Scan Results", "Remediation"] as const;
type TabName = (typeof TABS)[number];

export default function ApplicationDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { application: app, loading, reload } = useApplication(params.id as string);
  const { me } = useMe();
  const canManageApps = !!me?.permissions.includes("manage_applications");
  const canGate = !!me?.permissions.includes("manage_findings");
  const { confirm: askConfirmation, ConfirmModal } = useConfirm();
  const [tab, setTab] = useState<TabName>("Overview");
  const findingData = useFindings();
  const [findingFilters, setFindingFilters] = useState<Record<string,string>>({});

  async function handleDeleteApp() {
    if (!app) return;
    const ok = await askConfirmation({
      title: "Delete application?",
      message: `"${app.name}" and all its image tags, scans, and findings will be permanently deleted.`,
      confirmLabel: "Delete application",
    });
    if (!ok) return;
    try {
      await deleteApp(app.id);
      router.push("/dashboard/applications");
    } catch (e) {
      await askConfirmation({ title: "Operation failed", message: e instanceof Error ? e.message : "Failed to delete application", confirmLabel: "OK", destructive: false });
    }
  }

  async function handleDeleteTag(tagId: string, tagName: string) {
    const ok = await askConfirmation({
      title: "Delete image tag?",
      message: `"${tagName}" and all its scans will be permanently deleted.`,
      confirmLabel: "Delete tag",
    });
    if (!ok) return;
    try {
      await deleteTag(tagId);
      reload();
    } catch (e) {
      await askConfirmation({ title: "Operation failed", message: e instanceof Error ? e.message : "Failed to delete tag", confirmLabel: "OK", destructive: false });
    }
  }

  if (loading) return <div className="p-6" />;
  if (!app) {
    return (
      <div className="p-6">
        <p className="text-slate-500">Application not found.</p>
      </div>
    );
  }

  const open = appOpenTotal(app);
  const mitigated = appMitigated(app);
  const openCounts = app.securityOpenFindings ?? app.openFindings ?? app.totalFindings;
  const criticalHigh = openCounts.critical + openCounts.high;
  const href = (extra:Record<string,string> = {}) => findingsHref({appId:app.id,...extra});
  const appFindings = findingData.findings.filter(f=>f.applicationId===app.id);
  const gate = appGate(app);
  const allScans = app.imageTags.flatMap((t) => t.scans.map((s) => ({ ...s, tagName: t.tag, tagId: t.id })));

  return (
    <div>
      <Header title={app.name} subtitle={`${app.description || app.type} · Team: ${app.team || "—"}`} />

      <div className="p-6 space-y-5">
        <div className="flex items-center justify-between">
          <Link
            href="/dashboard/applications"
            className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-600 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Applications
          </Link>
          {canManageApps && (
            <button
              onClick={handleDeleteApp}
              className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-red-600 border border-red-200 hover:bg-red-50 rounded-lg transition-colors"
            >
              <Trash2 className="h-4 w-4" />
              Delete Application
            </button>
          )}
        </div>

        {/* 6 KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          <StatCard label="Security risk" value={app.riskScore} note="Maximum tag risk" accent="blue" onClick={()=>setTab("Image Tags")} />
          <StatCard label="Open (all categories)" value={open} note="Active" accent="red" icon={AlertTriangle} href={href({status:"open"})} />
          <StatCard label="Mitigated" value={mitigated} note="Mitigated only" accent="green" icon={ShieldCheck} href={href({status:"mitigated"})} />
          <StatCard label="Security C + H" value={criticalHigh} note="Active only" accent="orange" href={href({status:"open",severity:"critical-high",category:"Security scope"})} />
          <StatCard label="Image tags" value={app.imageTags.length} note="Scanned" icon={Layers} onClick={()=>setTab("Image Tags")} />
          <StatCard
            label="Security gate"
            value={<span className="text-base">{gate === "pass" ? "PASS" : gate === "fail" ? "FAIL" : "—"}</span>}
            note="Aggregate"
            onClick={()=>setTab("Image Tags")}
            accent={gate === "pass" ? "green" : gate === "fail" ? "red" : "slate"}
          />
        </div>

        <div className="text-sm flex gap-4"><Link className="v3-link" href={href({category:"Code Quality",status:"open"})}>Code Quality open: {Object.values(app.qualityOpenFindings||{}).reduce((a,b)=>a+b,0)}</Link><Link className="v3-link" href={href({category:"Review required",status:"open"})}>Review required: {app.reviewOpen??0}</Link></div>
        {/* Tabs */}
        <div className="flex gap-6 border-b border-slate-200 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => {setTab(t);setFindingFilters({});}}
              className={`py-3 text-[13px] font-semibold whitespace-nowrap border-b-2 -mb-px transition-colors ${
                tab === t
                  ? "text-blue-600 border-blue-600"
                  : "text-slate-500 border-transparent hover:text-slate-700"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === "Overview" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card className="border-0 shadow-sm">
                <CardHeader className="px-5 pt-5 pb-2">
                  <CardTitle className="text-sm font-semibold text-slate-700">Remediation progress</CardTitle>
                  <p className="text-xs text-slate-400">Finding status</p>
                </CardHeader>
                <CardContent className="px-5 pb-5">
                  <FindingsDonut open={open} mitigated={mitigated} other={appOther(app)} links={{all:href(),open:href({status:"open"}),mitigated:href({status:"mitigated"}),other:href({status:"other"})}} />
                </CardContent>
              </Card>
              <Card className="border-0 shadow-sm">
                <CardHeader className="px-5 pt-5 pb-2">
                  <CardTitle className="text-sm font-semibold text-slate-700">Active severity</CardTitle>
                  <p className="text-xs text-slate-400">Open findings</p>
                </CardHeader>
                <CardContent className="px-5 pb-5">
                  <SeverityBars counts={openCounts} href={severity=>href({status:"open",severity})} />
                </CardContent>
              </Card>
            </div>

            <Card className="border-0 shadow-sm">
              <CardHeader className="px-5 pt-5 pb-2">
                <CardTitle className="text-sm font-semibold text-slate-700">Application metadata</CardTitle>
              </CardHeader>
              <CardContent className="px-5 pb-5">
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
                  {[
                    ["Team", app.team || "—"],
                    ["Type", app.type],
                    ["Image tags", String(app.imageTags.length)],
                    ["Latest tag", [...app.imageTags].sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime())[0]?.tag || "—"],
                    ["Gate", gate === "pass" ? "PASS" : gate === "fail" ? "FAIL" : "Not reviewed"],
                    ["Last scanned", formatWibDate(app.lastScanned)],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between border-b border-slate-50 pb-2">
                      <dt className="text-slate-500">{k}</dt>
                      <dd className="font-medium text-slate-700 capitalize">{v}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          </div>
        )}

        {tab === "Findings" && <FindingsRegister key={tab} findings={appFindings} filters={findingFilters} onFilters={setFindingFilters} showScope={false} showTag loading={findingData.loading} error={findingData.error} />}
        {tab === "Remediation" && <RemediationRegister key={app.id} findings={appFindings} initialTag={[...app.imageTags].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0]?.tag} loading={findingData.loading} error={findingData.error} applicationScoped />}

        {tab === "Image Tags" && (
          <div className="space-y-4">
            {[...app.imageTags].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map((imageTag, idx) => (
              <ImageTagCard
                key={imageTag.id}
                app={app}
                imageTag={imageTag}
                idx={idx}
                canManageApps={canManageApps}
                canGate={canGate}
                onChanged={reload}
                onDeleteTag={handleDeleteTag}
              />
            ))}
          </div>
        )}

        {tab === "Scan Results" && (
          <Card className="border-0 shadow-sm">
            <CardHeader className="px-5 pt-5 pb-3">
              <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                <Boxes className="h-4 w-4 text-slate-400" />
                All scans
                <span className="text-xs font-normal text-slate-400">{allScans.length}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {allScans.length === 0 ? (
                <div className="py-10 text-center text-slate-400 text-sm">No scans yet.</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {allScans.map((scan) => (
                    <Link
                      key={scan.id}
                      href={`/dashboard/applications/${app.id}/tags/${scan.tagId}/scans/${scan.id}`}
                      className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50/70 group"
                    >
                      <span className="text-lg">{scannerIcons[scan.scanner] || "🔧"}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-700 group-hover:text-blue-600">{scan.scanner}</span>
                          <Badge variant="outline" className={`text-[10px] px-1.5 py-0 border ${scanTypeColor[scan.scanType] || "bg-gray-100 text-gray-600"}`}>
                            {(scan.coverageTypes||[scan.scanType]).join(" + ")}
                          </Badge>
                          <span className="text-[10px] font-mono text-slate-400">{scan.tagName}</span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">Scanned {formatDate(scan.scannedAt)}</p>
                      </div>
                      <ActiveScanCounts scan={scan} />
                      <ScanRemediationStatus scan={scan} />
                      <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-slate-500" />
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
      {ConfirmModal}
    </div>
  );
}
