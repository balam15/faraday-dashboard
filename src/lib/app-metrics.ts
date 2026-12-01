import type { Application } from "./mock-data";

/** Total OPEN findings across all severities for an application. */
export function appOpenTotal(app: Application): number {
  const f = app.openFindings ?? app.totalFindings;
  return f.critical + f.high + f.medium + f.low + f.info;
}

/** Mitigated findings only, summed from each scan's resolved count. */
export function appMitigated(app: Application): number {
  return app.imageTags.reduce(
    (n, t) => n + t.scans.reduce((a, s) => a + (s.mitigated ?? 0), 0),
    0,
  );
}

export type GateState = "pass" | "fail" | null;

/**
 * Aggregate gate decision for an application across its image tags:
 * any FAIL wins, else any PASS, else not reviewed.
 */
export function appGate(app: Application): GateState {
  let pass = false;
  for (const t of app.imageTags) {
    if (t.gateStatus === "fail") return "fail";
    if (t.gateStatus === "pass") pass = true;
  }
  return pass ? "pass" : null;
}

export function appOther(app: Application): number {
  return app.imageTags.reduce((n,t)=>n+t.scans.reduce((a,s)=>a+Math.max(0,(s.resolved??0)-(s.mitigated??0)),0),0);
}
