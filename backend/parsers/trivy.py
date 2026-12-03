"""Trivy JSON parser — covers vulnerabilities (OS + language packages),
secrets, and misconfigurations emitted by `trivy ... -f json`.
"""
from __future__ import annotations

import json
from typing import List

from .base import (
    ParsedFinding, ParseResult, normalize_cwe, normalize_severity,
    severity_from_cvss,
)

SCANNER = "Trivy"
DEFAULT_SCAN_TYPE = "Image Scan"
FORMAT = "JSON"

# Trivy reports what it scanned in the top-level "ArtifactType". Map it to a
# scan type so a filesystem/SCA scan and an image scan of the same app+tag
# don't collapse into one entry (they'd otherwise share scanner+scan_type).
_ARTIFACT_SCAN_TYPE = {
    "container_image": "Image Scan",
    "rootfs": "Image Scan",
    "vm": "Image Scan",
    "filesystem": "SCA",
    "repository": "SCA",
}


def _cvss_score(vuln: dict):
    cvss = vuln.get("CVSS") or {}
    # Prefer NVD, then RedHat, then any vendor present.
    for vendor in ("nvd", "redhat"):
        node = cvss.get(vendor) or {}
        score = node.get("V3Score") or node.get("V2Score")
        if score is not None:
            return score
    for node in cvss.values():
        if isinstance(node, dict):
            score = node.get("V3Score") or node.get("V2Score")
            if score is not None:
                return score
    return None


def _cvss_justification(vuln: dict):
    """A human-readable CVSS line (score + vector + vendor) to justify severity."""
    cvss = vuln.get("CVSS") or {}
    for vendor in ("nvd", "redhat"):
        node = cvss.get(vendor)
        if isinstance(node, dict):
            score = node.get("V3Score") or node.get("V2Score")
            vector = node.get("V3Vector") or node.get("V2Vector")
            if score is not None:
                line = f"CVSS {score} ({vendor.upper()})"
                return f"{line} — {vector}" if vector else line
    for name, node in cvss.items():
        if isinstance(node, dict):
            score = node.get("V3Score") or node.get("V2Score")
            vector = node.get("V3Vector") or node.get("V2Vector")
            if score is not None:
                line = f"CVSS {score} ({name})"
                return f"{line} — {vector}" if vector else line
    return None


def _parse_vulnerability(vuln: dict, target: str) -> ParsedFinding:
    vuln_id = vuln.get("VulnerabilityID", "")
    pkg = vuln.get("PkgName", "")
    installed = vuln.get("InstalledVersion", "")
    fixed = vuln.get("FixedVersion")

    raw_sev = vuln.get("Severity")
    severity = normalize_severity(raw_sev)
    if severity == "info":
        severity = severity_from_cvss(_cvss_score(vuln))

    title = vuln.get("Title") or f"{vuln_id} in {pkg} {installed}".strip()
    cwe = None
    cwe_ids = vuln.get("CweIDs") or []
    if cwe_ids:
        cwe = normalize_cwe(cwe_ids[0])

    remediation = None
    if fixed:
        remediation = f"Upgrade {pkg} to {fixed}."
    else:
        url = vuln.get("PrimaryURL")
        if url:
            remediation = f"No fixed version available yet. Details: {url}"

    desc_parts = []
    if pkg:
        desc_parts.append(f"Package: {pkg} {installed}")
    if target:
        desc_parts.append(f"Target: {target}")
    if vuln.get("Description"):
        desc_parts.append(vuln["Description"])

    return ParsedFinding(
        title=title,
        severity=severity,
        file_path=target or pkg or None,
        cwe=cwe,
        cve=vuln_id if str(vuln_id).startswith("CVE-") else None,
        rule_id=str(vuln_id)[:512] if vuln_id else None,
        description="\n\n".join(desc_parts),
        remediation=remediation,
        severity_justification=_cvss_justification(vuln),
        unique_id=f"{vuln_id}:{pkg}:{installed}:{target}",
        references=vuln.get("References", []) or [],
    )


def _parse_secret(secret: dict, target: str) -> ParsedFinding:
    rule_id = secret.get("RuleID", "")
    title = "Potential hardcoded secret detected by Trivy"
    return ParsedFinding(
        title=title,
        severity=normalize_severity(secret.get("Severity")),
        file_path=target or None,
        line_number=secret.get("StartLine"),
        description="Potential hardcoded secret detected. Credential value is redacted; validity has not been verified.",
        category="Security",
        rule_id=str(rule_id)[:512] if rule_id else None,
        remediation="Remove the secret from source control and rotate the credential.",
        unique_id=f"secret:{rule_id}:{target}:{secret.get('StartLine')}",
    )


def _parse_misconfig(mc: dict, target: str) -> ParsedFinding:
    mc_id = mc.get("ID", "")
    cause = (mc.get("CauseMetadata") or {})
    return ParsedFinding(
        title=mc.get("Title") or f"Misconfiguration: {mc_id}",
        rule_id=str(mc_id)[:512] if mc_id else None,
        severity=normalize_severity(mc.get("Severity")),
        file_path=target or None,
        line_number=cause.get("StartLine"),
        description=mc.get("Description") or "",
        remediation=mc.get("Resolution"),
        unique_id=f"misconfig:{mc_id}:{target}",
        references=mc.get("References", []) or [],
    )


def parse(content: bytes) -> ParseResult:
    data = json.loads(content.decode("utf-8", "replace"))
    # Trivy schema v2 nests under "Results"; older output is a bare list.
    if isinstance(data, dict):
        if "Results" not in data and not data.get("ArtifactType"):
            raise ValueError("Invalid Trivy report")
        results = data.get("Results") or []
        if not isinstance(results, list):
            raise ValueError("Invalid Trivy results array")
        scan_type = _ARTIFACT_SCAN_TYPE.get(data.get("ArtifactType"), DEFAULT_SCAN_TYPE)
    elif isinstance(data, list):
        results = data
        scan_type = DEFAULT_SCAN_TYPE
    else:
        raise ValueError("Invalid Trivy report")

    findings: List[ParsedFinding] = []
    for res in results:
        target = res.get("Target", "") if isinstance(res, dict) else ""
        for vuln in (res.get("Vulnerabilities") or []):
            findings.append(_parse_vulnerability(vuln, target))
        for secret in (res.get("Secrets") or []):
            findings.append(_parse_secret(secret, target))
        for mc in (res.get("Misconfigurations") or []):
            findings.append(_parse_misconfig(mc, target))

    return ParseResult(
        findings=[f.normalized() for f in findings],
        scanner=SCANNER,
        scan_type=scan_type,
        format=FORMAT,
    )
