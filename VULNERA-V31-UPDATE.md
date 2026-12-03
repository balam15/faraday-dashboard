# Vulnera V3.1 UI and reporting update

Overlay against the previously supplied V3 source archive. Apply only changed files; do not replace Dockerfile, Jenkinsfile, deployment configuration, or live data. Build a new image tag (suggested 3.1.0), and back up the database before deployment. The existing entrypoint runs `alembic upgrade head`; migration a31f4c2d9e01 adds nullable findings.status_by and findings.status_at. Deploy matching backend and frontend together.

## Changes
- Compact shared card layout, labeled filter controls, denser sidebar. Dashboard includes scoped service status and scanner coverage widgets plus a selected-tag historical import chart.
- Project/service convention follows existing Analytics: split the application name at the first `/`. Application type is the existing type field (web/api/mobile/service), not environment. No new project ownership fields are fabricated.
- Image tags are sorted by creation time descending and individually expandable, newest expanded by default. Gate state and report/delete controls remain visible when collapsed.
- Confirmation for all finding dispositions and tag pass/fail/clear; shared gate dialog supports optional review note. Existing permission checks retained.
- Risk Acceptance shows the actor and timestamp of the recorded disposition. This is not a new requester/approver workflow. Legacy values stay null/Not recorded, because prior API did not record them. Re-import preserves existing matching status provenance and original detection date; automatic mitigation is labeled system:rescan for newly changed status.
- SLA and Risk Acceptance have project/service/tag/severity filters and context columns. SLA policy remains unchanged.
- Analytics current KPI uses live finding statuses; historical imports label combined dispositions accurately, not mitigated only.
- Reports library uses compact table and per-tag Summary/Technical actions. PDF defaults to executive summary, scanner coverage, open action list, and full findings register. Technical mode additionally prints full available scanner evidence and one deduplicated reference index. The report endpoint rejects failed finding requests rather than rendering an empty report.
- Users and LDAP lists are searchable aligned tables. Actual last login displayed; access assignments are distinguished.

## Verification
- TypeScript transpilation syntax validation, not a full type check or browser run.
- Python compileall and regression tests (5 pass, 1 skipped: main API test requires python-jose, unavailable in local test environment).
- Alembic migration on fresh SQLite completed to a31f4c2d9e01.
- Production Next.js build, actual React PDF rendering, PostgreSQL migration, and full browser/LDAP tests must run on DEV. No runtime claims made.

## Smoke test
1. Dashboard project/type/service filters, KPI drilldown, analytics selected-tag trend.
2. Expand/collapse two or more tags; confirm latest badge and reports.
3. Cancel and confirm each gate/finding status action; verify no changes on cancel, authenticated actor/date on confirm.
4. Confirm acceptance and SLA columns/filters; old submissions show Not recorded.
5. Export both PDF modes and inspect pagination, references, long texts; test empty/error cases.
6. Search both user lists and verify existing user-management actions and RBAC.
