import json
import unittest
from sqlalchemy import create_engine,event
from sqlalchemy.orm import Session
from models import Base, Application, Finding
from classification import classify, QUALITY, SECURITY, REVIEW
from parsers import parse
from parsers.gitleaks import REDACTED
from ingest import persist_scan
from serializers import application_dict, applications_list

def sarif(scanner, rules):
    return json.dumps({'runs':[{'tool':{'driver':{'name':scanner}},'results':[{'ruleId':r,'level':'error','message':{'text':r},'locations':[{'physicalLocation':{'artifactLocation':{'uri':'app.py'},'region':{'startLine':i+1}}}]} for i,r in enumerate(rules)]}]}).encode()

class ClassificationTests(unittest.TestCase):
    def setUp(self):
        self.engine=create_engine('sqlite:///:memory:')
        @event.listens_for(self.engine,'connect')
        def fk(conn,_):
            conn.execute('PRAGMA foreign_keys=ON')
        Base.metadata.create_all(self.engine)
        self.db=Session(self.engine)
    def tearDown(self):
        self.db.close()
        self.engine.dispose()
    def test_classification(self):
        for scanner,rule,expected in [('Bandit','B602',SECURITY),('ruff','F401',QUALITY),('ruff','S101',SECURITY),('ruff','ZZ999',REVIEW),('shellcheck','SC2086',REVIEW),('Hadolint','DL3000',QUALITY),('Hadolint','DL3002',REVIEW),('PMD','UseUtilityClass',QUALITY)]:
            self.assertEqual(classify(scanner,'SAST',rule),expected)
        self.assertEqual(classify('ruff','SAST','F401',security_signal=True),SECURITY)
    def test_mixed_risk_and_counts(self):
        r=parse(sarif('ruff (MegaLinter PYTHON_RUFF)',['F401','S101','ZZ999']),'SARIF')
        persist_scan(self.db,r,app_name='demo/app',tag='1')
        app=self.db.query(Application).one()
        a=application_dict(app)
        self.assertEqual(a['riskScore'],10)
        self.assertEqual(a['qualityTotal'],1)
        self.assertEqual(a['reviewOpen'],1)
        self.assertEqual(a['openFindings']['high'],3)
        self.assertEqual(a['securityOpenFindings']['high'],2)
        self.assertEqual(a['imageTags'][0]['scans'][0]['coverageTypes'],['Code Quality','SAST'])
        self.assertEqual(applications_list(self.db,None),[a])
        f=self.db.query(Finding).filter_by(rule_id='F401').one()
        f.status='accepted'
        f.status_by='reviewer'
        self.db.commit()
        persist_scan(self.db,r,app_name='demo/app',tag='1')
        f=self.db.query(Finding).filter_by(rule_id='F401').one()
        self.assertEqual(f.status,'accepted')
        self.assertEqual(f.status_by,'reviewer')
    def test_quality_only_risk_zero(self):
        persist_scan(self.db,parse(sarif('ruff',['F401']),'SARIF'),app_name='demo/app',tag='1')
        self.assertEqual(applications_list(self.db,None)[0]['riskScore'],0)
    def test_gitleaks_preservation(self):
        row={'RuleID':'gitlab-pat','File':'config.py','StartLine':1,'StartColumn':5,'Secret':REDACTED,'Match':REDACTED}
        r=parse(json.dumps([row]).encode(),'Gitleaks Scan')
        persist_scan(self.db,r,app_name='demo/app',tag='1')
        self.assertEqual(self.db.query(Finding).one().category,SECURITY)
        persist_scan(self.db,parse(b'[]','Gitleaks Scan'),app_name='demo/app',tag='1')
        self.assertEqual(self.db.query(Finding).one().status,'open')
        f=self.db.query(Finding).one()
        f.status='mitigated'
        self.db.commit()
        persist_scan(self.db,r,app_name='demo/app',tag='1')
        self.assertEqual(self.db.query(Finding).one().status,'open')
        invalid_value = None
        with self.assertRaises(ValueError):
            parse(json.dumps([{**row, 'Secret': invalid_value}]).encode(),'Gitleaks Scan')
        missing = row.copy()
        del missing['Secret']
        with self.assertRaises(ValueError):
            parse(json.dumps([missing]).encode(),'Gitleaks Scan')
    def test_gate_data_independent(self):
        persist_scan(self.db,parse(sarif('ruff',['F401']),'SARIF'),app_name='demo/app',tag='1')
        a=self.db.query(Application).one()
        t=a.image_tags[0]
        t.gate_status='pass'
        t.quality_gate_status='fail'
        self.db.commit()
        result=applications_list(self.db,None)[0]['imageTags'][0]
        self.assertEqual(result['gateStatus'],'pass')
        self.assertEqual(result['qualityGateStatus'],'fail')
