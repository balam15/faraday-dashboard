import { wibDateKey } from "@/lib/timezone";
import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { generateReportPDF } from "@/lib/pdf-report";
import type { Application, Finding } from "@/lib/mock-data";

// Backend base URL (server-to-server; not exposed to the browser).
const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:8000";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ appId: string; tagId: string }> }
) {
  const { appId, tagId } = await params;

  // Forward the caller's session cookie so the backend enforces access.
  const cookie = req.headers.get("cookie") ?? "";
  const authHeaders = { cookie };

  // Technical exports use the backend's linear PDF writer. Preserve the
  // caller session, verify tag ownership there, and relay only safe headers.
  if (req.nextUrl.searchParams.get("mode") === "technical") {
    const endpoint = `${BACKEND_URL}/api/tags/${encodeURIComponent(tagId)}/technical-report?app_id=${encodeURIComponent(appId)}`;
    try {
      const response = await fetch(endpoint, { headers: authHeaders, cache: "no-store", signal: AbortSignal.timeout(120_000) });
      const requestId = response.headers.get("x-request-id");
      if (!response.ok || !response.headers.get("content-type")?.includes("application/pdf")) {
        return NextResponse.json({ error: "Unable to generate technical report", requestId }, {
          status: response.ok ? 502 : response.status, headers: { "Cache-Control": "no-store" },
        });
      }
      const headers = new Headers({ "Content-Type": "application/pdf", "Cache-Control": "private, no-store" });
      for (const name of ["content-disposition", "content-length", "x-request-id"]) {
        const value = response.headers.get(name);
        if (value) headers.set(name, value);
      }
      return new NextResponse(response.body, { status: 200, headers });
    } catch {
      return NextResponse.json({ error: "Technical report backend unavailable or timed out" }, { status: 504 });
    }
  }

  const appRes = await fetch(`${BACKEND_URL}/api/apps/${appId}`, { headers: authHeaders });
  if (appRes.status === 401) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (!appRes.ok) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }
  const app: Application = await appRes.json();

  const imageTag = app.imageTags.find((t) => t.id === tagId);
  if (!imageTag) {
    return NextResponse.json({ error: "Image tag not found" }, { status: 404 });
  }

  const findingsRes = await fetch(`${BACKEND_URL}/api/tags/${tagId}/findings`, { headers: authHeaders });
  if (!findingsRes.ok) return NextResponse.json({error:"Unable to retrieve report findings"},{status:findingsRes.status});
  const mockFindings: Finding[] = await findingsRes.json();

  const reportData = {
    appName: app.name,
    appDescription: app.description,
    imageTag: imageTag.tag,
    imageDigest: imageTag.digest,
    scanDate: imageTag.scans.map(s=>s.scannedAt).sort().at(-1) || imageTag.createdAt,
    gateStatus: imageTag.gateStatus, gateBy: imageTag.gateBy, gateAt: imageTag.gateAt, gateNote:imageTag.gateNote,
    qualityGateStatus:imageTag.qualityGateStatus, qualityGateBy:imageTag.qualityGateBy, qualityGateAt:imageTag.qualityGateAt, qualityGateNote:imageTag.qualityGateNote,
    mode: req.nextUrl.searchParams.get("mode") === "technical" ? "technical" as const : "summary" as const,
    reportGeneratedAt: new Date().toISOString(),
    riskScore: imageTag.riskScore,
    scans: imageTag.scans.map((s) => ({
      scanner: s.scanner,
      scanType: (s.coverageTypes||[s.scanType]).join(" + "),
      scannedAt: s.scannedAt,
      findings: s.findings,
    })),
    findings: mockFindings.map((f) => ({
      id: f.id,
      title: f.title,
      severity: f.severity,
      scanner: f.scanner,
      scanType: f.scanType,
      category:f.category, ruleId:f.ruleId,
      filePath: f.filePath,
      lineNumber: f.lineNumber,
      cwe: f.cwe,
      cve: f.cve,
      description: f.description,
      remediation: f.remediation,
      impact: f.impact,
      stepsToReproduce: f.stepsToReproduce,
      severityJustification: f.severityJustification,
      references: f.references,
      status: f.status,
      statusBy:f.statusBy, statusAt:f.statusAt,
      foundAt: f.foundAt,
    })),
  };

  let buffer: Awaited<ReturnType<typeof renderToBuffer>>;
  try {
    buffer = await renderToBuffer(generateReportPDF(reportData));
  } catch (error) {
    // Do not expose scanner evidence, tokens or server stack traces to clients.
    const requestId = crypto.randomUUID();
    console.error("[Vulnera PDF] generation failed", { requestId, mode: reportData.mode, count: reportData.findings.length, errorType: error instanceof Error ? error.name : "Unknown error" });
    return NextResponse.json({error:'Unable to generate PDF report',requestId}, {status:500,headers:{'Cache-Control':'no-store'}});
  }
  const uint8 = new Uint8Array(buffer);

  const safe = (s:string)=>s.replace(/[^a-zA-Z0-9._-]/g,"_");
  const filename = `vulnera-${reportData.mode}-${safe(app.name)}-${safe(imageTag.tag)}-${wibDateKey(new Date())}.pdf`;

  return new NextResponse(uint8, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(uint8.byteLength),
      "Cache-Control":"private, no-store",
    },
  });
}
