"""SQLite-only regression tests for additive V3 response fields.
Run from the application root: PYTHONPATH=backend python -m unittest discover -s backend/tests -v
"""
import unittest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from models import Base, Application, ImageTag, Scan, Finding
from serializers import application_dict, applications_list, finding_dict, finding_context


class V3SerializerTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.app = Application(name='demo/app', team='demo', type='service')
        self.tag = ImageTag(tag='v1', application=self.app)
        self.scan = Scan(scanner='Trivy', scan_type='Image Scan', format='JSON', image_tag=self.tag)
        rows = [('critical','open'),('high','open'),('high','mitigated'),('high','accepted'),('medium','false_positive'),('info','open')]
        self.fs = [Finding(title=f'fixture {i}', scanner='Trivy', scan_type='Image Scan', severity=sev, status=status, dedup_hash=f'hash-{i}', scan=self.scan) for i,(sev,status) in enumerate(rows)]
        self.db.add(self.app)
        self.db.add(Application(name='restricted/app', team='other', type='api'))
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_total_and_open_are_separate(self):
        a=application_dict(self.app)
        self.assertEqual(sum(a['totalFindings'].values()),6)
        self.assertEqual(sum(a['openFindings'].values()),3)
        self.assertEqual(a['openFindings']['high'],1)
        self.assertEqual(a['totalFindings']['high'],3)
        s=a['imageTags'][0]['scans'][0]
        self.assertEqual(s['total'],6)
        self.assertEqual(s['mitigated'],1)
        self.assertEqual(s['resolved'],3)
        self.assertEqual(s['resolved']-s['mitigated'],2)

    def test_bulk_matches_detail_and_scope(self):
        rows=applications_list(self.db,['demo/app'])
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0], application_dict(self.app))
        self.assertEqual(applications_list(self.db,[]),[])
        self.assertEqual(len(applications_list(self.db,None)),2)

    def test_status_change_reflected_in_aggregates(self):
        self.fs[0].status='mitigated'
        self.db.commit()
        a=applications_list(self.db,['demo/app'])[0]
        self.assertEqual(a['openFindings']['critical'],0)
        self.assertEqual(a['imageTags'][0]['scans'][0]['mitigated'],2)
        self.assertEqual(sum(a['totalFindings'].values()),6)

    def test_finding_context(self):
        f=finding_dict(self.fs[0],finding_context(self.scan,self.tag,self.app))
        self.assertEqual(f['applicationId'],self.app.id)
        self.assertEqual(f['applicationName'],'demo/app')
        self.assertEqual(f['tagId'],self.tag.id)
        self.assertEqual(f['scanId'],self.scan.id)
        self.assertEqual(f['tag'],'v1')
        self.assertEqual(f['severity'],'critical')

if __name__=='__main__':
    unittest.main()
