"""Security remediation regression tests, independent of external scanners."""
import io
import json
import unittest
import zipfile

from defusedxml.common import DefusedXmlException

from models import Finding
from parsers import parse
from serializers import remediation_export_dict


class SecurityRemediationTests(unittest.TestCase):
    def test_xml_rejects_dtd(self):
        for kind, root in (("ZAP Scan", "OWASPZAPReport"), ("Fortify Scan", "FVDL")):
            data = f'<!DOCTYPE {root} [<!ENTITY example "test">]><{root}>&example;</{root}>'.encode()
            with self.subTest(kind=kind), self.assertRaises(DefusedXmlException):
                parse(data, kind)

    def test_valid_xml(self):
        for data, kind in ((b"<OWASPZAPReport/>", "ZAP Scan"), (b"<FVDL/>", "Fortify Scan")):
            self.assertEqual(parse(data, kind).findings, [])

    def test_valid_fpr(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, "w") as archive:
            archive.writestr("audit.fvdl", b"<FVDL/>")
        self.assertEqual(parse(data.getvalue(), "Fortify Scan").findings, [])

    def test_malformed_reports_are_not_clean_scans(self):
        for kind in ("Semgrep JSON Report", "SARIF", "Trivy Scan"):
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                parse(b"{}", kind)
        self.assertEqual(parse(b'{"results": []}', "Semgrep JSON Report").findings, [])
        self.assertEqual(parse(b'{"ArtifactType": "filesystem", "Results": []}', "Trivy Scan").findings, [])

    def test_metadata_export_excludes_free_text(self):
        finding = Finding(scanner="Trivy", scan_type="Image Scan", cve="CVE-2024-12345",
                          description="Package: sample 1.0\n\nUnexported evidence",
                          remediation="Upgrade sample to 1.1.",
                          title="Unexported title", severity="high", status="open",
                          steps_to_reproduce="Unexported steps")
        result = remediation_export_dict(finding)
        self.assertEqual(result["packageInfo"], "sample 1.0")
        self.assertEqual(result["fixedVersionGuidance"], "Upgrade sample to 1.1.")
        self.assertNotIn("Unexported", json.dumps(result))

    def test_non_cve_trivy_export(self):
        finding = Finding(scanner="Trivy", scan_type="SCA", rule_id="GHSA-example",
                          description="Package: sample 1.0\n\nUnexported evidence",
                          remediation="Upgrade sample to 1.1.",
                          title="Unexported title", severity="critical", status="open")
        result = remediation_export_dict(finding)
        self.assertEqual(result["ruleId"], "GHSA-example")
        self.assertEqual(result["packageInfo"], "sample 1.0")
        self.assertEqual(result["fixedVersionGuidance"], "Upgrade sample to 1.1.")
        self.assertNotIn("Unexported", json.dumps(result))
