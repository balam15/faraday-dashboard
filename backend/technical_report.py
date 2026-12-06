"""Linear, paginated technical PDF rendering with literal scanner evidence."""
from collections import Counter
from datetime import datetime, timezone
from io import BytesIO
from display_time import format_wib
import json
from functools import lru_cache
from reportlab.pdfbase.pdfmetrics import stringWidth

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

SEVERITIES = ('critical', 'high', 'medium', 'low', 'info')
STATUSES = ('open', 'mitigated', 'accepted', 'false_positive')
INK = colors.HexColor('#18263b')
MUTED = colors.HexColor('#52647a')
ACCENT = colors.HexColor('#e2b42e')


def literal(value):
    """Do not interpret scanner data as markup, expressions, or URLs.

    Helvetica supports WinAnsi; escape unsupported characters and controls
    explicitly rather than losing them or attempting to load external fonts.
    """
    if value is None:
        return ''
    if not isinstance(value, str):
        value = json.dumps(value, ensure_ascii=False)
    value = value.replace('\r\n', '\n').replace('\r', '\n')
    return ''.join(
        c if c in '\n\t' or (ord(c) >= 32 and c.isprintable()) else ascii(c)[1:-1]
        for c in value
    ).encode('cp1252', 'backslashreplace').decode('cp1252').expandtabs(4)


@lru_cache(maxsize=4096)
def glyph_width(char, font, size):
    return stringWidth(char, font, size)


def wrap_line(raw, font, size, width):
    if not raw:
        yield ''
        return
    start = 0
    while start < len(raw):
        end, last_break, used = start, start, 0.0
        while end < len(raw):
            char = raw[end]
            used += glyph_width(char, font, size)
            if used > width and end > start:
                break
            end += 1
            if char.isspace():
                last_break = end
        if end < len(raw) and last_break > start:
            end = last_break
        yield raw[start:end]
        start = end


class Writer:
    def __init__(self, output, app_name, tag):
        self.pdf = canvas.Canvas(output, pagesize=A4, pageCompression=1)
        self.pdf.setTitle('Vulnera Technical Report')
        self.pdf.setAuthor('Digital Infrastructure')
        self.width, self.height = A4
        self.left = 42
        self.right = self.width - 42
        self.page_number = 0
        self.section = 'Security assessment'
        self.context = literal(f'{app_name} / {tag}').replace('\n', ' ')[:75]
        self.new_page()

    def new_page(self):
        if self.page_number:
            self.pdf.showPage()
        self.page_number += 1
        p = self.pdf
        p.setFillColor(INK)
        p.setFont('Helvetica-Bold', 9)
        p.drawString(self.left, self.height - 30, 'VULNERA | APPLICATION SECURITY')
        p.setStrokeColor(ACCENT)
        p.setLineWidth(2)
        p.line(self.left, self.height - 38, self.right, self.height - 38)
        p.setFillColor(MUTED)
        p.setFont('Helvetica', 8)
        context = self.context
        available = self.right - self.left - p.stringWidth(self.section, 'Helvetica', 8) - 15
        while context and p.stringWidth(context, 'Helvetica', 8) > available:
            context = context[:-1]
        p.drawString(self.left, self.height - 51, context)
        p.drawRightString(self.right, self.height - 51, self.section)
        p.setStrokeColor(colors.HexColor('#d6dce4'))
        p.setLineWidth(.5)
        p.line(self.left, 37, self.right, 37)
        p.drawString(self.left, 25, 'CONFIDENTIAL - INTERNAL USE ONLY')
        p.drawRightString(self.right, 25, f'Page {self.page_number}')
        self.y = self.height - 72

    def ensure(self, amount):
        if self.y - amount < 50:
            self.new_page()

    def lines(self, value, bold=False, size=9, color=INK, destination=None):
        font = 'Helvetica-Bold' if bold else 'Helvetica'
        for raw in literal(value).split('\n'):
            for line in wrap_line(raw, font, size, self.right - self.left):
                self.ensure(size + 4)
                self.pdf.setFont(font, size)
                self.pdf.setFillColor(color)
                self.pdf.drawString(self.left, self.y, line)
                if destination and line:
                    end = min(self.right, self.left + stringWidth(line, font, size))
                    self.pdf.linkRect("", destination, (self.left, self.y - 3, end, self.y + size), relative=0, thickness=0)
                self.y -= size + 4

    def heading(self, value):
        self.ensure(42)
        self.y -= 9
        self.lines(value, bold=True, size=14)
        self.y -= 3

    def field(self, label, value):
        if value is None or value == '' or value == []:
            return
        text = literal(value)
        label_width = stringWidth(label + ': ', 'Helvetica-Bold', 9)
        if '\n' not in text and label_width + stringWidth(text, 'Helvetica', 9) <= self.right - self.left:
            self.ensure(14)
            self.pdf.setFont('Helvetica-Bold', 9)
            self.pdf.setFillColor(MUTED)
            self.pdf.drawString(self.left, self.y, label + ': ')
            self.pdf.setFont('Helvetica', 9)
            self.pdf.setFillColor(INK)
            self.pdf.drawString(self.left + label_width, self.y, text)
            self.y -= 13
        else:
            self.ensure(28)
            self.lines(label, bold=True, color=MUTED)
            self.lines(text)
            self.y -= 4

    def register_header(self):
        self.pdf.setFillColor(INK)
        self.pdf.rect(self.left, self.y - 18, self.right - self.left, 18, stroke=0, fill=1)
        self.pdf.setFillColor(colors.white)
        self.pdf.setFont('Helvetica-Bold', 8)
        x = self.left
        for title, width in self.register_columns():
            self.pdf.drawString(x + 4, self.y - 12, title)
            x += width
        self.y -= 18

    def register_columns(self):
        return [('No.', 27), ('Finding', self.right - self.left - 288),
                ('Severity', 49), ('Category', 70), ('Status', 56), ('CVE / CWE', 86)]

    def register_row(self, index, finding):
        columns = self.register_columns()
        values = [str(index), finding.get('title') or 'Untitled finding',
                  _label(finding.get('severity')).upper(),
                  _label(finding.get('category')),
                  _label(finding.get('status')).replace('_', ' ').title(),
                  '\n'.join(str(finding[k]) for k in ('cve', 'cwe') if finding.get(k)) or '-']
        size = 8
        leading = 10
        cells = []
        for i, ((_, width), value) in enumerate(zip(columns, values)):
            font = 'Helvetica-Bold' if i in (0, 1) else 'Helvetica'
            lines = [line for raw in literal(value).split('\n')
                     for line in wrap_line(raw, font, size, width - 8)]
            # The register is an index; full unabridged content is in evidence.
            if len(lines) > 8:
                lines = lines[:7] + ['[see detail]']
            cells.append((font, lines))
        height = max(len(lines) for _, lines in cells) * leading + 8
        if self.y - height < 50:
            self.new_page()
            self.register_header()
        self.pdf.bookmarkPage(f'register-{index}', fit='FitH', top=self.y + 2)
        if index % 2 == 0:
            self.pdf.setFillColor(colors.HexColor('#f4f7fa'))
            self.pdf.rect(self.left, self.y - height, self.right - self.left, height, stroke=0, fill=1)
        x = self.left
        severity_colors = {'critical': '#b92f43', 'high': '#ba5b16', 'medium': '#99700d', 'low': '#3559bf', 'info': '#65748a'}
        for i, ((_, width), (font, lines)) in enumerate(zip(columns, cells)):
            color = INK
            if i in (0, 1):
                color = colors.HexColor('#2456a6')
            elif i == 2:
                color = colors.HexColor(severity_colors.get(finding.get('severity'), '#52647a'))
            elif i == 4 and finding.get('status') == 'mitigated':
                color = colors.HexColor('#16866a')
            self.pdf.setFillColor(color)
            self.pdf.setFont(font, size)
            for n, line in enumerate(lines):
                self.pdf.drawString(x + 4, self.y - 11 - n * leading, line)
            x += width
        self.pdf.linkRect('', f'finding-{index}',
                          (self.left, self.y - height, self.left + columns[0][1] + columns[1][1], self.y),
                          relative=0, thickness=0)
        self.pdf.setStrokeColor(colors.HexColor('#dce3ed'))
        self.pdf.setLineWidth(.4)
        self.pdf.line(self.left, self.y - height, self.right, self.y - height)
        self.y -= height

    def finish(self):
        self.pdf.save()


def _label(value):
    return str(value or 'Not recorded')


def render_technical(app_name, tag, findings):
    """Return one PDF containing the complete persisted finding register."""
    output = BytesIO()
    writer = Writer(output, app_name, tag['tag'])
    ordered = sorted(findings, key=lambda f: (
        f.get('status') != 'open',
        SEVERITIES.index(f['severity']) if f.get('severity') in SEVERITIES else 5,
        str(f.get('id', '')),
    ))
    security = [f for f in ordered if f.get('category') != 'Code Quality']
    quality = [f for f in ordered if f.get('category') == 'Code Quality']
    writer.heading('Security assessment | Technical report')
    writer.field('Application / image tag', f"{app_name} / {tag['tag']}")
    writer.field('Image digest', tag.get('digest'))
    writer.field('Generated (WIB)', format_wib(datetime.now(timezone.utc)))
    writer.field('Security risk score', f"{tag['riskScore']} / 100")
    for prefix, label in (('', 'Security'), ('quality', 'Quality')):
        key = 'gate' if not prefix else 'qualityGate'
        writer.field(f'{label} gate', ' | '.join(_label(format_wib(tag.get(key + suffix)) if suffix == 'At' else tag.get(key + suffix))
                     for suffix in ('Status', 'By', 'At')))
        writer.field(f'{label} gate note', tag.get(key + 'Note'))
    writer.field('Total findings', len(ordered))
    open_security = [f for f in security if f.get('status') == 'open']
    priority = Counter(f.get('severity') for f in open_security)
    writer.field('Priority (open security)', ' | '.join(
        f'{priority[s]} {s}' for s in SEVERITIES))
    for label, records in (('Security + Review required', security), ('Code Quality', quality)):
        writer.heading(label)
        statuses = Counter(f.get('status') for f in records)
        severity = Counter(f.get('severity') for f in records)
        writer.lines('Detected: ' + str(len(records)))
        writer.lines(' | '.join(f'{s}: {statuses[s]}' for s in STATUSES))
        writer.lines(' | '.join(f'{s}: {severity[s]}' for s in SEVERITIES))
    writer.lines('Recorded dispositions are not independent remediation evidence.', color=MUTED)
    writer.heading('Scanner coverage')
    for scan in tag.get('scans', []):
        writer.field(scan['scanner'], ' | '.join((
            ' + '.join(scan.get('coverageTypes') or [scan['scanType']]),
            _label(format_wib(scan.get('scannedAt'))), _label(scan.get('status')),
            ' / '.join(f'{s[0].upper()}: {scan.get("findings", {}).get(s, 0)}' for s in SEVERITIES),
        )))
    writer.lines('Evidence is literal text. Unsupported glyphs are represented as Unicode escapes.', color=MUTED)
    recurring = [(cve, n) for cve, n in Counter(
        f.get('cve') for f in security if f.get('cve')).most_common(12) if n > 1]
    if recurring:
        writer.heading('Most frequent CVEs')
        writer.lines('Same CVE recorded against multiple packages or locations; patch once, clear many.', color=MUTED)
        for cve, count in recurring:
            writer.field(cve, f'{count} findings')
    if ordered:
        writer.section = 'Findings register'
        writer.new_page()
        writer.pdf.bookmarkPage('finding-register', fit='FitH', top=writer.y + 10)
        writer.pdf.addOutlineEntry('Findings register', 'finding-register', level=0)
        writer.heading(f'Findings register | {len(ordered)} records')
        writer.lines('Select a number or title to jump to evidence. Long index text may be abbreviated; evidence is complete.', color=MUTED)
        writer.ensure(50)
        writer.register_header()
        for index, finding in enumerate(ordered, 1):
            writer.register_row(index, finding)
        writer.section = 'Technical evidence'
        writer.new_page()
        writer.pdf.bookmarkPage('technical-evidence', fit='FitH', top=writer.y + 10)
        writer.pdf.addOutlineEntry('Technical evidence', 'technical-evidence', level=0)
        writer.heading('Technical evidence | Complete stored findings')
        severity_colors = {'critical': '#b92f43', 'high': '#ba5b16', 'medium': '#99700d',
                           'low': '#3559bf', 'info': '#65748a'}
        for index, finding in enumerate(ordered, 1):
            writer.ensure(85)
            destination = f'finding-{index}'
            writer.pdf.bookmarkPage(destination, fit='FitH', top=writer.y + 12)
            writer.pdf.addOutlineEntry(literal(f"{index}. {finding.get('title') or 'Untitled finding'}").replace('\n', ' ')[:160], destination, level=1)
            writer.lines('Back to findings register', size=8, color=colors.HexColor('#2456a6'), destination=f'register-{index}')
            writer.heading(f"{index}. {finding.get('title') or 'Untitled finding'}")
            sev = finding.get('severity')
            # Colour-coded identity strip: severity, disposition, source, category.
            writer.lines(
                '  |  '.join(p for p in (
                    _label(sev).upper(),
                    _label(finding.get('status')).replace('_', ' ').title(),
                    ' / '.join(p for p in (finding.get('scanner'), finding.get('scanType')) if p),
                    _label(finding.get('category')),
                ) if p),
                bold=True, size=9, color=colors.HexColor(severity_colors.get(sev, '#52647a')),
            )
            # Compact identifier line (dim); only the parts that exist.
            idents = '      '.join(p for p in (
                finding.get('cve'), finding.get('cwe'),
                f"Rule {finding['ruleId']}" if finding.get('ruleId') else None,
                f"ID {finding['id']}" if finding.get('id') else None,
            ) if p)
            if idents:
                writer.lines(idents, size=8, color=MUTED)
            # Location folded onto one line; line number appended when present.
            if finding.get('filePath'):
                location = str(finding['filePath'])
                if finding.get('lineNumber'):
                    location += f":{finding['lineNumber']}"
                writer.field('Location', location)
            # Provenance only when actually recorded (skip noisy "Not recorded").
            if finding.get('foundAt'):
                writer.field('Found (WIB)', format_wib(finding.get('foundAt')))
            if finding.get('statusBy') or finding.get('statusAt'):
                writer.field('Disposition', ' | '.join(p for p in (
                    finding.get('statusBy'),
                    format_wib(finding['statusAt']) if finding.get('statusAt') else None,
                ) if p))
            writer.y -= 2
            # The substance: full, unabridged scanner content, kept verbatim.
            for field, label in (
                ('description', 'Description'), ('remediation', 'Remediation'),
                ('impact', 'Impact'), ('stepsToReproduce', 'Steps to reproduce'),
                ('severityJustification', 'Severity justification'),
            ):
                writer.field(label, finding.get(field))
            references = finding.get('references') or []
            if isinstance(references, list) and references:
                writer.field('References', '\n'.join(str(ref) for ref in references))
    else:
        writer.lines('No findings recorded. This does not establish policy compliance.')
    writer.finish()
    return output.getvalue()
