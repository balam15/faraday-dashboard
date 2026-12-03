"""Semgrep native JSON parser (`semgrep scan --json`).

This is the format DefectDojo calls "Semgrep JSON Report" — distinct from
SARIF. Findings live under `results[]`.
"""
from __future__ import annotations

import json
from typing import List, Optional

from .base import ParsedFinding, ParseResult, normalize_cwe
from classification import classify

SCANNER = "Semgrep"
DEFAULT_SCAN_TYPE = "SAST"
FORMAT = "JSON"

# Semgrep severities → canonical (matches the company pipeline's mapping).
_SEV = {
    "critical": "critical",
    "error": "high",
    "high": "high",
    "warning": "medium",
    "medium": "medium",
    "info": "low",
    "low": "low",
}


def _severity(raw: Optional[str]) -> str:
    return _SEV.get(str(raw or "").strip().lower(), "low")


def _cwe(meta: dict) -> Optional[str]:
    cwe = meta.get("cwe")
    if isinstance(cwe, list) and cwe:
        cwe = cwe[0]
    return normalize_cwe(cwe) if cwe else None


def parse(content: bytes) -> ParseResult:
    data = json.loads(content.decode("utf-8", "replace"))
    if not isinstance(data, dict) or not isinstance(data.get("results"), list):
        raise ValueError("Invalid Semgrep results array")
    errors = data.get("errors", [])
    if not isinstance(errors, list) or any(not isinstance(e, dict) for e in errors):
        raise ValueError("Invalid Semgrep errors array")
    if any(str(e.get("level", "")).lower() in ("error", "fatal") for e in errors):
        raise ValueError("Semgrep fatal scanning error")
    paths = data.get("paths") or {}
    if not isinstance(paths, dict):
        raise ValueError("Invalid Semgrep paths")
    scanned = paths.get("scanned", [])
    if not isinstance(scanned, list):
        raise ValueError("Invalid Semgrep scanned paths")
    # Legacy / partial reports can add positives but cannot clear absent records.
    complete = bool(scanned) and not errors
    findings: List[ParsedFinding] = []

    for r in data["results"]:
        check_id = r.get("check_id", "")
        extra = r.get("extra") or {}
        meta = extra.get("metadata") or {}
        path = r.get("path")
        line = (r.get("start") or {}).get("line")

        message = extra.get("message") or check_id or "Semgrep finding"
        title = (str(check_id).split(".")[-1] or message).strip()

        refs = meta.get("references") or []
        cve = None
        # Some rules carry a CVE in metadata.
        raw_cve = meta.get("cve")
        if isinstance(raw_cve, list) and raw_cve:
            cve = raw_cve[0]
        elif isinstance(raw_cve, str):
            cve = raw_cve

        # Prefer an autofix; else point at the rule's references/source (Semgrep
        # security rules rarely carry a fix, but almost always have a link).
        fix = extra.get("fix") or meta.get("remediation")
        if not fix:
            src = meta.get("source")
            if refs:
                fix = f"See: {refs[0]}"
            elif src:
                fix = f"See rule: {src}"

        # Semgrep security rules often carry impact / likelihood / confidence.
        impact = meta.get("impact")
        impact = str(impact).strip() if impact else None
        justification_bits = []
        for key in ("confidence", "likelihood"):
            val = meta.get(key)
            if val:
                justification_bits.append(f"{key.capitalize()}: {str(val).strip()}")
        severity_justification = " · ".join(justification_bits) or None

        findings.append(ParsedFinding(
            title=title or "Semgrep finding",
            category=classify(SCANNER, DEFAULT_SCAN_TYPE, check_id,
                              security_signal=bool(_cwe(meta) or cve or meta.get("security-severity")
                                                   or meta.get("owasp")
                                                   or str(meta.get("category", "")).lower() == "security")),
            rule_id=str(check_id)[:512] if check_id else None,
            severity=_severity(extra.get("severity")),
            file_path=path,
            line_number=line if isinstance(line, int) else None,
            cwe=_cwe(meta),
            cve=cve,
            description=str(message),
            remediation=(fix or None),
            impact=impact,
            severity_justification=severity_justification,
            unique_id=f"semgrep:{check_id}:{path}:{line}" if check_id else None,
            references=refs if isinstance(refs, list) else [],
        ).normalized())

    return ParseResult(
        findings=findings,
        scanner=SCANNER,
        scan_type=DEFAULT_SCAN_TYPE,
        format=FORMAT,
        reconcile_missing=complete,
    )
