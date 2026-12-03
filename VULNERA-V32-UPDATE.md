# Vulnera V3.2 — incremental overlay

Baseline: V3.1 with restored source files (user commit 6fcd52e). This archive contains only added and modified files, not a complete source tree. Extract to a temporary directory and merge with rsync **without --delete**. Do not replace the existing application directory. Dockerfile, Jenkinsfile, package dependencies, backend, LDAP, RBAC and DB migrations are unchanged.

- Dashboard: compact KPI cards and three small widgets; remove duplicate Findings by service and full-width import trend. Per-service risk table uses a Freshping-style open-finding sparkline and an import change strip (not a distribution bar). Latest created image tag only; counts and gate still cover all tags. Uses existing authorized /api/tags/{id}/snapshots endpoint; excludes synthetic fallback (id equals tag id), limits to 24 actual imports, one point has no trend. Spacing is per import, not elapsed time. Green=fewer open, red=more open, gray=unchanged, light gray=first observation; not proof of mitigation or gate status. Link opens Analytics scoped to project, service and tag. Pagination limits history requests to 10 services at a time.
- Findings: 96-character maximum visible title plus CSS ellipsis and native tooltip. Full titles remain in detail, search and export.
- Analytics: date-based weekly velocity (4/8/12 weeks), aging drill-down, scanner coverage status matrix, optional import history for single tag. Velocity counts current records by foundAt and currently mitigated records by recorded statusAt. It is NOT a full historical transition ledger. Legacy missing dates are explicitly counted and not fabricated.
- PDF: remove inherited Page lineHeight; separate summary and technical pages; no empty register/evidence pages for zero findings; bounded summary actions and register rows; wrapping and null-safe references; structured render-error response. Summary no longer prints the complete register (technical does). Reports UI handles failures without navigating away.
- No new database migration.

Validation performed locally: parse diagnostics on 68 TS/TSX files, velocity fixture and mock PDF component tree (zero findings and 72 findings including null/long content), script syntax. Not a production build or a real PDF render: npm registry DNS unavailable. Run the real renderer fixture below and review PDFs before deploying.

From application root with npm dependencies installed:

    node scripts/test-v32-report.mjs /tmp/vulnera-v32-report-test
    npm run build

Fixtures: empty-technical.pdf, summary-72.pdf, technical-72.pdf. These contain synthetic test records only. Inspect actual generated PDFs and test real report for opsflow/charlie/test-2 before rollout. If rendering fails, capture server [Vulnera PDF] log and request ID from UI. Exact original HTTP 500 cause requires server stack trace.

Revised per-service trend validation: `node scripts/test-v32-service-trend.mjs` (requires existing TypeScript dev dependency). Tested sorting, latest tag, delta colors, missing/invalid snapshots, one observation, 24-point cap and coordinates. Full build and live API integration still require Jenkins validation.
