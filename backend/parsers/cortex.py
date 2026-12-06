"""Palo Alto Cortex Cloud parser (a.k.a. Prisma Cloud Compute / Twistlock).

Handles the JSON that ``twistcli images scan --output-file`` and the Cortex
Cloud / Prisma Cloud Compute Jenkins plugin emit — the classic ``twist-scan``
shape::

    {
      "results": [
        {
          "id": "sha256:...",            # image id
          "name": "registry/app:tag",    # image name
          "distro": "Debian ...",
          "vulnerabilities": [
            {
              "id": "CVE-2023-1234",      # the CVE / advisory id
              "packageName": "openssl",
              "packageVersion": "1.1.1n",
              "severity": "high",
              "cvss": 7.5,
              "vector": "CVSS:3.1/AV:N/...",
              "status": "fixed in 1.1.1t",
              "riskFactors": {"Attack complexity: low": {}, ...},
              "description": "...",
              "link": "https://...",
              "packagePath": "/usr/lib/...",
              "discoveredDate": "2023-01-02T00:00:00Z"
            }
          ],
          "compliances": [ ... ]          # optional config/compliance issues
        }
      ]
    }

Field names mirror the Twistlock format DefectDojo parses, so a pipeline that
already produces Prisma/Cortex scan JSON can post it here unchanged.
"""
from __future__ import annotations

import json
from typing import List

from .base import (
    ParsedFinding, ParseResult, normalize_severity, severity_from_cvss,
)

SCANNER = "Cortex Cloud"
DEFAULT_SCAN_TYPE = "Image Scan"
FORMAT = "JSON"


def _risk_factors_text(rf) -> str:
    """Prisma emits riskFactors as a dict (factor → details) or a list."""
    if not rf:
        return ""
    if isinstance(rf, dict):
        return ", ".join(str(k) for k in rf.keys())
    if isinstance(rf, list):
        return ", ".join(str(x) for x in rf)
    return str(rf)


def _justification(cvss, vector, risk_factors) -> str | None:
    parts: List[str] = []
    if cvss not in (None, "", 0, 0.0):
        parts.append(f"CVSS {cvss}")
    if vector:
        parts.append(str(vector))
    rf = _risk_factors_text(risk_factors)
    if rf:
        parts.append(f"Risk factors: {rf}")
    return " — ".join(parts) if parts else None


def _parse_vulnerability(v: dict, image: str) -> ParsedFinding:
    vid = v.get("id") or v.get("cve") or "Unknown"
    pkg = v.get("packageName") or "unknown-package"
    ver = v.get("packageVersion") or ""
    cvss = v.get("cvss")

    # Prefer the reported label; fall back to the CVSS score when absent.
    label = v.get("severity")
    severity = normalize_severity(label) if label else severity_from_cvss(cvss)

    cve = vid if str(vid).upper().startswith("CVE-") else (v.get("cve") or None)

    desc_lines = []
    if v.get("description"):
        desc_lines.append(str(v["description"]))
    desc_lines.append(f"Vulnerable package: {pkg} {ver}".strip())
    if image:
        desc_lines.append(f"Image: {image}")

    status = v.get("status")
    remediation = f"Fix status: {status}" if status else None

    links = [str(v["link"])] if v.get("link") else []

    title = f"{vid}: {pkg} {ver}".strip()
    return ParsedFinding(
        title=title,
        severity=severity,
        cve=cve,
        description="\n".join(desc_lines),
        remediation=remediation,
        severity_justification=_justification(cvss, v.get("vector"), v.get("riskFactors")),
        file_path=(v.get("packagePath") or None),
        references=links,
        # Matches DefectDojo's Twistlock dedup basis (id + package + version).
        unique_id=f"{vid}|{pkg}|{ver}",
    ).normalized()


def _parse_compliance(c: dict, image: str) -> ParsedFinding:
    cid = c.get("id")
    title = c.get("title") or (f"Compliance {cid}" if cid else "Compliance issue")
    desc = str(c.get("description") or "")
    category = c.get("category")
    if category:
        desc = f"[{category}] {desc}".strip()
    if image:
        desc = f"{desc}\nImage: {image}".strip()
    return ParsedFinding(
        title=str(title),
        severity=normalize_severity(c.get("severity")),
        description=desc,
        unique_id=(f"cortex-compliance|{cid}" if cid else None),
    ).normalized()


def parse(content: bytes) -> ParseResult:
    data = json.loads(content.decode("utf-8", "replace"))

    results = data.get("results")
    if results is None and (
        data.get("vulnerabilities") is not None or data.get("compliances") is not None
    ):
        # Some twistcli outputs are a single result object, not wrapped in a list.
        results = [data]
    results = results or []

    findings: List[ParsedFinding] = []
    for res in results:
        if not isinstance(res, dict):
            continue
        image = res.get("name") or res.get("id") or ""
        for v in (res.get("vulnerabilities") or []):
            if isinstance(v, dict):
                findings.append(_parse_vulnerability(v, image))
        for c in (res.get("compliances") or []):
            if isinstance(c, dict):
                findings.append(_parse_compliance(c, image))

    return ParseResult(
        findings=findings,
        scanner=SCANNER,
        scan_type=DEFAULT_SCAN_TYPE,
        format=FORMAT,
    )
