"""Persist a parsed scan into the database.

Handles: get-or-create Application + ImageTag, replace any prior run of the
same scanner on that tag, deduplicate findings within the scan, and carry
triage status (mitigated / false_positive / accepted) over from the previous
run of the same scanner so re-scans don't reset a human decision.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta
from typing import Dict, Optional

from sqlalchemy.orm import Session

from models import Application, ImageTag, Scan, Finding, ScanSnapshot
from parsers.base import ParseResult
from classification import classify

# Statuses set by a human that must survive a re-scan.
_TRIAGED = {"mitigated", "false_positive", "accepted"}

# How many import snapshots to keep per image tag (for the Analytics trend).
_SNAPSHOT_KEEP = 20

# Imports without a build id that land within this window join the previous
# snapshot instead of adding a new point (best-effort grouping of one build's
# scanners when the CI doesn't pass a build id).
_SNAPSHOT_COALESCE_MINUTES = 20


def _record_snapshot(
    db: Session, app: Application, image_tag: ImageTag, build_id: Optional[str] = None,
) -> None:
    """Record the tag's finding posture as one Analytics trend point.

    A CI build imports several scanner reports, each as its own scan. To show
    one point per build (not per report), all imports sharing a ``build_id``
    update the same snapshot. Without a build id, imports within a short window
    are coalesced by time. Pruned to the most recent ``_SNAPSHOT_KEEP`` rows."""
    findings = [f for s in image_tag.scans for f in s.findings]
    sev = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
    for f in findings:
        if f.severity in sev:
            sev[f.severity] += 1
    counts = dict(
        total=len(findings),
        open=sum(1 for f in findings if f.status == "open"),
        mitigated=sum(1 for f in findings if f.status in _TRIAGED),
        critical=sev["critical"], high=sev["high"], medium=sev["medium"],
        low=sev["low"], info=sev["info"],
    )

    # Find the snapshot this import belongs to (same build, or a recent one).
    target = None
    if build_id:
        target = (
            db.query(ScanSnapshot)
            .filter(
                ScanSnapshot.image_tag_id == image_tag.id,
                ScanSnapshot.build_id == build_id,
            )
            .first()
        )
    else:
        cutoff = datetime.utcnow() - timedelta(minutes=_SNAPSHOT_COALESCE_MINUTES)
        target = (
            db.query(ScanSnapshot)
            .filter(
                ScanSnapshot.image_tag_id == image_tag.id,
                ScanSnapshot.build_id.is_(None),
                ScanSnapshot.imported_at >= cutoff,
            )
            .order_by(ScanSnapshot.imported_at.desc())
            .first()
        )

    if target is not None:
        for key, value in counts.items():
            setattr(target, key, value)
        target.imported_at = datetime.utcnow()
        target.tag = image_tag.tag
    else:
        db.add(ScanSnapshot(
            application_id=app.id,
            image_tag_id=image_tag.id,
            tag=image_tag.tag,
            build_id=build_id,
            imported_at=datetime.utcnow(),
            **counts,
        ))
    db.flush()
    stale = (
        db.query(ScanSnapshot.id)
        .filter(ScanSnapshot.image_tag_id == image_tag.id)
        .order_by(ScanSnapshot.imported_at.desc(), ScanSnapshot.id.desc())
        .offset(_SNAPSHOT_KEEP)
        .all()
    )
    if stale:
        (
            db.query(ScanSnapshot)
            .filter(ScanSnapshot.id.in_([s[0] for s in stale]))
            .delete(synchronize_session=False)
        )


def get_or_create_application(
    db: Session, name: str, *, description: str = "", team: str = "",
    app_type: str = "service",
) -> Application:
    app = db.query(Application).filter(Application.name == name).first()
    if app:
        return app
    app = Application(
        name=name, description=description or "", team=team or "",
        type=app_type or "service",
    )
    db.add(app)
    db.flush()
    return app


def get_or_create_tag(
    db: Session, app: Application, tag: str, digest: Optional[str] = None,
) -> ImageTag:
    row = (
        db.query(ImageTag)
        .filter(ImageTag.application_id == app.id, ImageTag.tag == tag)
        .first()
    )
    if row:
        if digest and not row.digest:
            row.digest = digest
        return row
    row = ImageTag(application_id=app.id, tag=tag, digest=digest)
    db.add(row)
    db.flush()
    return row


def persist_scan(
    db: Session,
    result: ParseResult,
    *,
    app_name: str,
    tag: str,
    digest: Optional[str] = None,
    scanned_at: Optional[datetime] = None,
    scanner_override: Optional[str] = None,
    scan_type_override: Optional[str] = None,
    app_type: str = "service",
    team: str = "",
    build_id: Optional[str] = None,
) -> Scan:
    scanner = scanner_override or result.scanner
    scan_type = scan_type_override or result.scan_type
    is_gitleaks = result.scanner == "Gitleaks" and result.scan_type == "Secrets"

    proof = result.verified_source_scan
    if proof and (not is_gitleaks or scanner != 'Gitleaks' or scan_type != 'Secrets'
                  or (proof['app_name'], proof['tag'], proof['build_id']) != (app_name, tag, build_id)):
        raise ValueError('Verified scan scope does not match import')
    app = get_or_create_application(db, app_name, team=team, app_type=app_type)
    image_tag = get_or_create_tag(db, app, tag, digest)

    if proof:
        # Serialize verified imports on an existing tag in PostgreSQL.
        db.query(ImageTag).filter(ImageTag.id == image_tag.id).with_for_update().one()
        previous = (db.query(Scan).filter(Scan.image_tag_id == image_tag.id,
                    Scan.scanner == scanner, Scan.scan_type == scan_type)
                    .order_by(Scan.scanned_at.desc()).first())
        if previous and previous.scanned_at and proof['started_at'] <= previous.scanned_at:
            raise ValueError('Out-of-order or replayed Gitleaks report')
        scanned_at = proof['finished_at']

    # Snapshot the previous run of this scanner on this tag BEFORE deleting it,
    # so we can (a) carry over human triage and (b) auto-remediate findings that
    # are no longer reported.
    prior: Dict[str, dict] = {}
    prior_findings = (
        db.query(Finding)
        .join(Scan, Finding.scan_id == Scan.id)
        .filter(
            Scan.image_tag_id == image_tag.id,
            Scan.scanner == scanner,
            Scan.scan_type == scan_type,
        )
        .all()
    )
    for f in prior_findings:
        prior[f.dedup_hash] = {
            "title": f.title, "severity": f.severity, "file_path": f.file_path,
            "line_number": f.line_number, "cwe": f.cwe, "cve": f.cve,
            "description": f.description, "remediation": f.remediation,
            "references": f.references,
            "impact": f.impact, "steps_to_reproduce": f.steps_to_reproduce,
            "severity_justification": f.severity_justification,
            "status": f.status, "found_at": f.found_at,
            "category": f.category, "rule_id": f.rule_id,
            "status_by": f.status_by, "status_at": f.status_at,
        }
    is_reimport = len(prior_findings) > 0

    # Replace any previous run of the same scanner on this tag (one row per
    # scanner+type per tag, matching how the UI lists scans).
    (
        db.query(Scan)
        .filter(
            Scan.image_tag_id == image_tag.id,
            Scan.scanner == scanner,
            Scan.scan_type == scan_type,
        )
        .delete(synchronize_session=False)
    )

    now = scanned_at or datetime.utcnow()
    scan = Scan(
        image_tag_id=image_tag.id,
        scanner=scanner,
        scan_type=scan_type,
        format=result.format,
        scanned_at=now,
        imported_at=datetime.utcnow(),
        status="completed",
    )
    db.add(scan)
    db.flush()

    seen: set = set()
    for pf in result.findings:
        h = pf.dedup_hash(scanner)
        if h in seen:
            continue  # collapse duplicates within the same scan
        seen.add(h)
        # Carry a human triage decision (mitigated/accepted/false_positive) over.
        prev = prior.get(h)
        status = prev["status"] if prev and prev["status"] in _TRIAGED else "open"
        if status == "mitigated":
            status = "open"
        db.add(Finding(
            scan_id=scan.id,
            category=pf.category or classify(scanner, scan_type, pf.rule_id, security_signal=bool(pf.cwe or pf.cve)),
            rule_id=pf.rule_id[:512] if pf.rule_id else None,
            title=pf.title,
            severity=pf.severity,
            scanner=scanner,
            scan_type=scan_type,
            file_path=pf.file_path,
            line_number=pf.line_number,
            cwe=pf.cwe,
            cve=pf.cve,
            description=pf.description or "",
            remediation=pf.remediation,
            references=json.dumps(pf.references) if pf.references else None,
            impact=pf.impact,
            steps_to_reproduce=pf.steps_to_reproduce,
            severity_justification=pf.severity_justification,
            status=status,
            status_by=prev["status_by"] if prev and prev["status"] == status else None,
            status_at=prev["status_at"] if prev and prev["status"] == status else None,
            found_at=(prev["found_at"] or now) if prev else now,
            dedup_hash=h,
        ))

    # Auto-remediate: findings present before but no longer reported are kept
    # and marked "mitigated" (unless a human already accepted / flagged them).
    if is_reimport:
        for h, prev in prior.items():
            if h in seen:
                continue
            preserve = (not result.reconcile_missing or (is_gitleaks and not proof)
                        or prev["status"] in ("false_positive", "accepted"))
            status = prev["status"] if preserve else "mitigated"
            actor = "system:gitleaks-source-rescan" if is_gitleaks else "system:rescan"
            db.add(Finding(
                scan_id=scan.id,
                category=prev["category"], rule_id=prev["rule_id"],
                title=prev["title"],
                severity=prev["severity"],
                scanner=scanner,
                scan_type=scan_type,
                file_path=prev["file_path"],
                line_number=prev["line_number"],
                cwe=prev["cwe"],
                cve=prev["cve"],
                description=prev["description"] or "",
                remediation=prev["remediation"],
                references=prev["references"],
                impact=prev["impact"],
                steps_to_reproduce=prev["steps_to_reproduce"],
                severity_justification=prev["severity_justification"],
                status=status,
                status_by=prev["status_by"] if prev["status"] == status else actor,
                status_at=prev["status_at"] if prev["status"] == status else datetime.utcnow(),
                found_at=prev["found_at"] or now,
                dedup_hash=h,
            ))

    db.commit()
    db.refresh(scan)

    # Preserve a history point for the Analytics trend, then persist.
    _record_snapshot(db, app, image_tag, build_id=build_id)
    db.commit()
    return scan
