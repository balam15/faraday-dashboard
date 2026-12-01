# Vulnera V3 — source update

Based on the supplied `base-vulnera.tar.gz` and `vulnera-v3(1).html`.
This is the real Next.js + FastAPI application, not the offline demo. Existing
14 sidebar destinations, authentication, permissions, import, tag reviews,
PDF reports, Dockerfile, migrations and CI scripts are retained. The frontend
and backend in this update must be deployed together.

## Changes

- Shared palette, product mark, cards, responsive sidebar and active links;
  original Maybank logo retained. Header search submits to Findings.
- Security Overview: scoped application/team/type filters, clickable KPI,
  donut arcs and legend, all severity bars (including Info), aging and SLA.
  Dashboard CSV exports the same selected records.
- Findings: URL filters, search, status tabs, category hint, pagination and
  dedicated detail route. Links from Applications, scan reports, remediation,
  risk acceptance and SLA lead to finding details.
- CVE-style detail uses only the imported report and real application, tag,
  digest and scanner context. Original description, remediation, impact,
  severity justification, reproduction text and safe HTTP(S) references are
  retained. Existing four statuses remain writable only with permission.
- Applications: open metrics and true mitigated counts; other dispositions
  separately accounted for. Findings and Remediation tabs added. Existing
  Image Tags, scan navigation, gate reviews, delete and reports remain.
- Scan History links to scan detail, which offers search, status, severity
  and category filtering, and finding links.
- Additive API fields: `openFindings` at app/tag/scan levels and `mitigated`
  on scans; existing `totalFindings` and `resolved` semantics unchanged.
  Finding response adds app/tag/scan context; new authenticated
  `GET /api/findings/{id}` uses existing application visibility checks.

## Data and workflow limitations

Current imported findings across all accessible tags/scanners are counted as
records, not deduplicated CVEs across builds. The dashboard uses `/api/findings`
and `/api/apps`; a concurrent import between requests can temporarily change
counts. Category is a display-only heuristic, not verified security/quality
classification, and it does not change risk or gate policy. Environment, owner,
remediation ticket, approval expiry, structured CVSS/EPSS/KEV and fixed version
are not available as fields in the supplied schema, so they are not fabricated.
The existing four status values and existing hard-coded SLA windows remain;
existing historical snapshots still count all dispositioned findings as
`mitigated` (legacy field). No new database migration, scoring or gate changes.
No external NVD fetch is performed; identifiers link out for reference.

## Deploy / validate in DEV

Overlay archive paths are relative to the application root; no .git metadata.
Back up or commit current source before overlaying. From the existing source
root, install dependencies via the approved registry and run:

```sh
npm ci
npx tsc --noEmit
npm run build
PYTHONPATH=backend python -m unittest discover -s backend/tests -v
```

Alternatively build the existing Dockerfile with a new non-production tag using
the normal CI process. No live database migration is required for this patch;
follow the existing application deployment/backup procedures. Do not deploy to
production until full build and DEV smoke tests pass.

DEV checks: sign in as admin and restricted viewer; verify app scope and that
unauthorized finding IDs return 404, click each dashboard KPI and donut segment,
compare filtered row totals, open Application > Scan Results > finding detail,
confirm viewer cannot change status, confirm authorized status update persists
and counts recalculate, check CSV, import, gate review, PDF report, navigation
and mobile layout. Test missing/error states and large finding lists.

## Verification completed in the provided environment

- Four SQLite serializer regression tests passed (aggregation parity, scope,
  status mutation counts, finding context).
- Python backend syntax compilation passed.
- TypeScript transpile-only syntax check of all 61 TS/TSX source files passed.
- Full dependency install, Next.js build/typecheck, browser rendering, live API,
  authentication, PostgreSQL and end-to-end regression could not be run here:
  npm cache incomplete and registry DNS unavailable; backend auth dependencies
  not installed. The supplied lockfile is unchanged.
