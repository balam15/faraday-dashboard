"""Parse sanitized Gitleaks JSON reports; never persist secret values."""
import hashlib
import json
import re
from pathlib import PurePosixPath
from datetime import datetime, timezone, timedelta
from .base import ParsedFinding, ParseResult

REDACTED = "[REDACTED]"


def parse(content: bytes) -> ParseResult:
    try:
        records = json.loads(content)
    except (ValueError, UnicodeError):
        raise ValueError('Invalid Gitleaks JSON report') from None
    verification = None
    if isinstance(records, dict):
        envelope = records
        if (envelope.get('schema') != 'vulnera.gitleaks.directory.v1'
                or envelope.get('status') != 'completed'
                or envelope.get('scope') != 'directory'
                or type(envelope.get('exit_code')) is not int
                or envelope['exit_code'] not in (0, 10)):
            raise ValueError('Unsuccessful or unsupported Gitleaks scan')
        records = envelope.get('findings')
        if (not isinstance(records, list)
                or type(envelope.get('finding_count')) is not int
                or envelope['finding_count'] != len(records)
                or (envelope['exit_code'] == 0) != (len(records) == 0)):
            raise ValueError('Gitleaks scan count or exit code mismatch')
        for key in ('app_name', 'tag', 'build_id'):
            value = envelope.get(key)
            if not isinstance(value, str) or not value.strip() or len(value) > 512:
                raise ValueError('Missing Gitleaks scan scope')
        try:
            started = datetime.fromisoformat(envelope['started_at'].replace('Z', '+00:00'))
            finished = datetime.fromisoformat(envelope['finished_at'].replace('Z', '+00:00'))
            if started.tzinfo is None or finished.tzinfo is None:
                raise ValueError('Missing timezone')
            started = started.astimezone(timezone.utc).replace(tzinfo=None)
            finished = finished.astimezone(timezone.utc).replace(tzinfo=None)
        except (KeyError, TypeError, ValueError, AttributeError):
            raise ValueError('Invalid Gitleaks scan timestamps') from None
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        if not now - timedelta(days=1) <= started <= finished <= now + timedelta(minutes=2):
            raise ValueError('Stale or inconsistent Gitleaks scan timestamps')
        verification = {key: envelope[key] for key in ('app_name','tag','build_id')}
        verification.update(started_at=started, finished_at=finished)
    if not isinstance(records, list):
        raise ValueError('Expected a Gitleaks JSON array')
    findings = []
    for record in records:
        if not isinstance(record, dict):
            raise ValueError('Invalid Gitleaks finding')
        if any(record.get(k) != REDACTED for k in ('Secret','Match')):
            raise ValueError('Gitleaks report must be sanitized before import')
        rule, path, line, column = record.get('RuleID'), record.get('File'), record.get('StartLine'), record.get('StartColumn',0)
        if not isinstance(rule,str) or not re.fullmatch(r'[A-Za-z0-9_.-]{1,128}',rule):
            raise ValueError('Invalid Gitleaks rule ID')
        if not isinstance(path,str) or not path or len(path)>1024 or PurePosixPath(path).is_absolute() or '..' in PurePosixPath(path).parts or any(ord(c)<32 for c in path):
            raise ValueError('Invalid Gitleaks file path')
        if any(type(v) is not int or not 0<=v<=2147483647 for v in (line,column)):
            raise ValueError('Invalid Gitleaks location')
        identity = hashlib.sha256(json.dumps([rule,path,line,column],ensure_ascii=False).encode()).hexdigest()
        findings.append(ParsedFinding(title=f'Potential hardcoded secret: {rule}',severity='high',file_path=path,line_number=line,cwe='CWE-798',description='Potential hardcoded secret detected by Gitleaks. Credential value is redacted. Credential validity has not been verified.',remediation='Revoke or rotate the exposed credential, remove it from source code, use an approved secret management platform, and verify remediation before closing the finding.',severity_justification='Default high severity for potential credential exposure; requires security review.',unique_id=identity,category='Security',rule_id=rule).normalized())
    return ParseResult(findings, 'Gitleaks', 'Secrets', 'JSON',
                       reconcile_missing=verification is not None and not findings,
                       verified_source_scan=verification)
