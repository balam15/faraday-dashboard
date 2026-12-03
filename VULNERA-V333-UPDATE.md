# Vulnera V3.3.3
Incremental overlay on V3.3.2; build mutable development tag 3.3.0 only.

Image Tags and Scan Results use open counts and R=mitigated only, with other reviewed dispositions separate. Completed remains execution state in Scan History. Reappearing mitigated findings reopen. Trivy non-CVE advisories preserve rule ID and package/fix metadata. JWT implementation migrates from python-jose to PyJWT with HS256 and exp required; existing signing key must be preserved.

No migration, database edits, scanner exclusions or changes to actual Nexus Dockerfile/package lock are included. Apply npm lock regeneration and runtime Docker hardening separately per installation instructions. Source assembled from uploaded archives; review diff against current GitLab HEAD. Remaining UI internationalization and React props-spreading need actual refactoring and full UI regression. Unfixed Debian findings need vendor fixes or a tested alternate runtime base.

Tests: 21 backend passed, 2 skipped (passlib not present); UI metric assertions and TS/TSX syntax passed; full Next build, scanners, PyJWT pinned version and deployment not verified.
