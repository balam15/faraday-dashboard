"""Tests for the technical renderer and scanner metadata/redaction."""
import json
import unittest
from technical_report import render_technical, literal
from parsers import parse


class TechnicalReportTests(unittest.TestCase):
    def test_empty_and_large_reports(self):
        tag = {'tag': '3.3.0', 'riskScore': 100, 'scans': []}
        self.assertTrue(render_technical('demo/app', tag, []).startswith(b'%PDF-'))
        findings = [dict(id=f'finding-{i}', title=f'Example {i}',
                         severity='high', category='Security', status='open',
                         scanner='Trivy', scanType='Image Scan',
                         description='Long evidence ' * 70 + f' EVIDENCE-{i}',
                         references=['https://example.invalid/' + 'x' * 400])
                    for i in range(519)]
        self.assertTrue(render_technical('demo/app', tag, findings).startswith(b'%PDF-'))

    def test_internal_finding_navigation(self):
        tag = {'tag': '3.3.0', 'riskScore': 10, 'scans': []}
        records = [dict(id=f'finding-{i}', title=f'Example {i}', severity='high', category='Security', status='open', description='Evidence') for i in range(3)]
        pdf = render_technical('demo/app', tag, records)
        self.assertEqual(pdf.count(b'/Subtype /Link'), 6)
        self.assertIn(b'/Outlines', pdf)

    def test_literal_controls_and_unicode(self):
        self.assertIn(r'\x00', literal('x\x00'))
        self.assertIn(r'\u6f22', literal('漢'))
        self.assertEqual(literal('<b>literal</b>'), '<b>literal</b>')

    def test_trivy_redaction(self):
        payload = {'ArtifactType': 'filesystem', 'Results': [
            {'Target': 'demo.txt', 'Secrets': [{'RuleID': 'example-rule',
             'Title': 'DEMO_SENSITIVE_SENTINEL', 'Match': 'DEMO_SENSITIVE_SENTINEL',
             'Severity': 'HIGH', 'StartLine': 1}]}]}
        result = parse(json.dumps(payload).encode(), 'Trivy Scan')
        self.assertEqual(len(result.findings), 1)
        finding = result.findings[0]
        self.assertNotIn('DEMO_SENSITIVE_SENTINEL', repr(finding))
        self.assertEqual(finding.rule_id, 'example-rule')

    def test_semgrep_rule_id(self):
        payload = {'results': [{'check_id': 'python.example.rule', 'path': 'a.py',
                                'start': {'line': 1}, 'extra': {'severity': 'ERROR'}}]}
        result = parse(json.dumps(payload).encode(), 'Semgrep JSON Report')
        self.assertEqual(result.findings[0].rule_id, 'python.example.rule')
