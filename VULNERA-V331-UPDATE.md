# V3.3.1 incremental hotfix (partial remediation)

Based on V3.3 overlay + previous source. Review against actual Git HEAD before applying.
- Technical PDF: same browser URL, authenticated FastAPI renderer; app/tag binding checked; no new infrastructure or DB migration. PDF retains full stored evidence; unsupported characters escaped, no external resource fetching. Summary uses existing React PDF path. One technical render per API worker. Logs timings and request ID only.
- Adds pinned ReportLab 5.1.2 (Nexus availability and dependency scanning required). Local tests used preinstalled ReportLab 4.4.9; final pinned dependency and live FastAPI/Next integration have not been exercised.
- Removes hardcoded JWT fallback. Existing entrypoint supplies SECRET_KEY (persistent or explicit). Verify existing signing key is at least 32 characters; rotate any known/default key and invalidate sessions deliberately. No change to existing keys or sessions by the overlay itself.
- Redacts new Trivy secret findings instead of saving scanner Match. Existing imported evidence is unchanged; review any legacy secret records before distributing PDF.
- Records Semgrep full rule ID on future imports. Removes default PostgreSQL password from optional standalone start.sh; explicitly set POSTGRES_PASSWORD when using it. Does not change deployment configuration or database credentials.
- Preserves scan status/risk logic and baseline tags. Remove only your synthetic demo fixture on the new build if desired. Do not reimport new-source results into an old tag or mark findings mitigated without evidence.

Local tests: 14 passed, 1 skipped (python-jose unavailable). Synthetic 519-finding technical PDF: 280 pages, 415043 bytes, ~0.81 seconds renderer only; all 519 evidence markers extracted. Two representative pages visually checked. Live deployment and full build not tested. This is not a complete remediation of actual scanner findings: raw per-finding details/CVE package versions and scanner reports are needed.
