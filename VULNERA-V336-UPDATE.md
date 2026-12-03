# V3.3.6 — Boolean attribute remediation

Incremental overlay for V3.3.5; keep mutable development image tag 3.3.0.

- Rename internal SQLAlchemy attributes `User.is_active` and `ApiKey.is_active` to `active`, and `Role.is_system` to `system_role`. Explicit physical column names remain `is_active` and `is_system`. No database migration is needed for this change.
- Update application, authentication checks, API key verification and role seeding references. Preserve JSON response keys through the Pydantic validation alias and existing response dictionaries.
- Addresses the 10 reported Semgrep maintainability findings (`is-function-without-parentheses`). Actual Boolean attributes were not missing function calls. Same-rule scanner rescan remains required.
- No changes to Gitleaks ingestion, scanner settings, reports, dependencies or Dockerfile. A deleted synthetic secret is reviewed and dispositioned manually after verification.
- OS package fixes require approved package repositories and compatible base images; not included here.
- Tests: 37 total, 33 passed, 4 skipped (unavailable authentication dependencies). Independently checked actual UserOut class with existing SQLAlchemy row and Pydantic. No Jenkins build or live scanner rescan performed.
