import json
import unittest
from datetime import datetime, timezone, timedelta
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from models import Base, Application, Finding, Scan
from parsers import parse
from parsers.gitleaks import REDACTED
from ingest import persist_scan
from classification import QUALITY, SECURITY, SEMGREP_QUALITY_RULES, classify
from serializers import application_dict


class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        @event.listens_for(self.engine, 'connect')
        def fk(conn, _):
            conn.execute('PRAGMA foreign_keys=ON')
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.secret_row = dict(RuleID='gitlab-pat', File='fixture.txt', StartLine=1,
                               StartColumn=1, Secret=REDACTED, Match=REDACTED)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def payload(self, findings=None, **changes):
        findings = findings or []
        now = datetime.now(timezone.utc)
        value = dict(schema='vulnera.gitleaks.directory.v1', status='completed',
                     scope='directory', exit_code=10 if findings else 0,
                     finding_count=len(findings), app_name='demo/app', tag='1',
                     build_id='test-build', started_at=now.isoformat(),
                     finished_at=(now + timedelta(microseconds=1)).isoformat(), findings=findings)
        value.update(changes)
        return json.dumps(value).encode()

    def persist(self, report, tag='1', kind='Gitleaks Scan', build='test-build', **kw):
        return persist_scan(self.db, parse(report, kind), app_name='demo/app', tag=tag,
                            build_id=build, **kw)

    def seed(self, tag='1'):
        return self.persist(json.dumps([self.secret_row]).encode(), tag=tag,
                            scanned_at=datetime.now(timezone.utc).replace(tzinfo=None)-timedelta(minutes=1))

    def test_verified_clean_reconciles_scope_and_keeps_history(self):
        self.seed()
        self.seed('2')
        self.persist(self.payload())
        self.db.expire_all()
        rows = {f.scan.image_tag.tag: f for f in self.db.query(Finding).all()}
        self.assertEqual(rows['1'].status, 'mitigated')
        self.assertEqual(rows['1'].status_by, 'system:gitleaks-source-rescan')
        self.assertEqual(rows['2'].status, 'open')
        self.assertIsNotNone(rows['1'].status_at)
        self.assertEqual(rows['1'].title, rows['2'].title)

    def test_legacy_empty_and_failed_reports_do_not_clear(self):
        self.seed()
        self.persist(b'[]')
        before = self.db.query(Scan).one().id
        for payload in (self.payload(status='failed'), self.payload(exit_code=2),
                        self.payload(exit_code=10), self.payload(finding_count=1),
                        self.payload(scope='partial'), b'{', self.payload(findings=None, finding_count=-1)):
            with self.assertRaises(ValueError):
                self.persist(payload)
            self.db.rollback()
        self.assertEqual(self.db.query(Scan).one().id, before)
        self.assertEqual(self.db.query(Finding).one().status, 'open')

    def test_wrong_scope_and_stale_import_rejected(self):
        self.seed()
        with self.assertRaises(ValueError):
            self.persist(self.payload(tag='other'))
        self.db.rollback()
        payload = self.payload()
        self.persist(payload)
        with self.assertRaises(ValueError):
            self.persist(payload)
        self.db.rollback()
        self.assertEqual(self.db.query(Finding).one().status, 'mitigated')

    def test_reappearing_secret_reopens(self):
        self.seed()
        self.persist(self.payload())
        self.persist(self.payload([self.secret_row]))
        self.db.expire_all()
        self.assertEqual(self.db.query(Finding).one().status, 'open')
        self.assertIsNone(self.db.query(Finding).one().status_by)

    def test_accepted_preserved(self):
        self.seed()
        f = self.db.query(Finding).one()
        f.status = 'accepted'
        f.status_by = 'reviewer'
        self.db.commit()
        self.persist(self.payload())
        self.db.expire_all()
        self.assertEqual(self.db.query(Finding).one().status, 'accepted')
        self.assertEqual(self.db.query(Finding).one().status_by, 'reviewer')

    def semgrep(self, rule, **metadata):
        return dict(check_id=rule, path='src/file.tsx', start={'line': 1},
                    extra={'severity': 'INFO', 'message': 'fixture', 'metadata': metadata})

    def test_exact_quality_rules_and_security_precedence(self):
        for rule in SEMGREP_QUALITY_RULES:
            self.assertEqual(classify('Semgrep', 'SAST', rule), QUALITY)
            self.assertEqual(classify('Semgrep', 'SAST', rule, security_signal=True), SECURITY)
        self.assertEqual(classify('Semgrep', 'SAST', 'other.jsx-not-internationalized'), SECURITY)
        rules = [self.semgrep(rule) for rule in sorted(SEMGREP_QUALITY_RULES)]
        payload = dict(results=rules, errors=[], paths={'scanned': ['src/file.tsx']})
        self.persist(json.dumps(payload).encode(), kind='Semgrep JSON Report')
        app = application_dict(self.db.query(Application).one())
        self.assertEqual(app['riskScore'], 0)
        self.assertEqual(app['qualityTotal'], 4)
        self.assertEqual(app['openFindings']['low'], 4)

    def test_partial_semgrep_preserves_findings_fatal_rejected(self):
        rule = 'rules.javascript.security.example'
        self.persist(json.dumps(dict(results=[self.semgrep(rule)], errors=[], paths={'scanned':['src/file.tsx']})).encode(), kind='Semgrep JSON Report')
        for payload in (dict(results=[], errors=[{'level':'warn'}], paths={'scanned':['src/file.tsx']}), dict(results=[])):
            self.persist(json.dumps(payload).encode(), kind='Semgrep JSON Report')
            self.db.expire_all()
            self.assertEqual(self.db.query(Finding).one().status, 'open')
        with self.assertRaises(ValueError):
            self.persist(json.dumps(dict(results=[], errors=[{'level':'error'}])).encode(), kind='Semgrep JSON Report')
        self.db.rollback()
        self.persist(json.dumps(dict(results=[], errors=[], paths={'scanned':['src/file.tsx']})).encode(), kind='Semgrep JSON Report')
        self.db.expire_all()
        self.assertEqual(self.db.query(Finding).one().status, 'mitigated')
