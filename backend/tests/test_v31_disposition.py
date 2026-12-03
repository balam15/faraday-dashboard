"""Regression checks for status provenance and re-import preservation."""
import unittest
from datetime import datetime
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from fastapi import HTTPException
from models import Base, Finding, User
from serializers import finding_dict
from ingest import persist_scan
from parsers.base import ParseResult, ParsedFinding

class DispositionTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        @event.listens_for(self.engine, 'connect')
        def fk(conn, _):
            conn.execute('PRAGMA foreign_keys=ON')
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.user=User(username='reviewer', role='admin')
        self.viewer=User(username='viewer', role='viewer')
        self.db.add_all([self.user,self.viewer])
        self.db.commit()
        self.result=ParseResult([ParsedFinding(title='fixture', severity='high', unique_id='rule1')], 'Trivy','Image Scan','JSON')
        self.scan=persist_scan(self.db,self.result,app_name='project/service',tag='v1',scanned_at=datetime(2026,1,1))
        self.f=self.db.query(Finding).one()
    def tearDown(self):
        self.db.close()
        self.engine.dispose()
    def test_actor_from_authenticated_user(self):
        try:
            from main import update_finding_status
        except ModuleNotFoundError as e:
            self.skipTest(f"API dependency unavailable: {e}")
        self.assertIsNone(finding_dict(self.f)['statusBy'])
        update_finding_status(self.f.id,'accepted',self.db,self.user)
        v=finding_dict(self.f)
        self.assertEqual(v['statusBy'],'reviewer')
        self.assertIsNotNone(v['statusAt'])
        self.assertEqual(v['status'],'accepted')
        with self.assertRaises(HTTPException) as e:
            update_finding_status(self.f.id,'open',self.db,self.viewer)
        self.assertEqual(e.exception.status_code,403)
    def test_reimport_preserves_actor_and_age(self):
        self.f.status='accepted'
        self.f.status_by='reviewer'
        self.f.status_at=datetime(2026,1,5)
        self.db.commit()
        prior=self.f.status_at
        persist_scan(self.db,self.result,app_name='project/service',tag='v1',scanned_at=datetime(2026,2,1))
        f=self.db.query(Finding).one()
        self.assertEqual(f.status,'accepted')
        self.assertEqual(f.status_by,'reviewer')
        self.assertEqual(f.status_at,prior)
        self.assertEqual(f.found_at,datetime(2026,1,1))

    def test_reappearing_finding_reopens(self):
        empty = ParseResult([], 'Trivy', 'Image Scan', 'JSON')
        persist_scan(self.db, empty, app_name='project/service', tag='v1')
        self.db.expire_all()
        self.assertEqual(self.db.query(Finding).one().status, 'mitigated')
        persist_scan(self.db, self.result, app_name='project/service', tag='v1')
        self.db.expire_all()
        finding = self.db.query(Finding).one()
        self.assertEqual(finding.status, 'open')
        self.assertIsNone(finding.status_by)
        self.assertIsNone(finding.status_at)
