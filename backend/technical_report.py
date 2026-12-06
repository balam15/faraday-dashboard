"""Linear, paginated technical PDF rendering with literal scanner evidence.

Styled as a professional security assessment report: branded cover page,
an executive summary with severity distribution and KPI tiles, colour-coded
severity pills, and per-finding cards — while keeping every persisted field
verbatim and preserving the register<->evidence cross-links and bookmarks.
"""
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
NAVY = colors.HexColor('#111c2e')
HAIR = colors.HexColor('#e2e8f0')

# Solid bars (distribution) vs. pill fills (white text sits legibly on these).
SEV_BAR = {'critical': '#d83f50', 'high': '#ed8b40', 'medium': '#e6b33d', 'low': '#4b78dc', 'info': '#94a3b8'}
SEV_PILL = {'critical': '#c0394b', 'high': '#c2691f', 'medium': '#8a6d10', 'low': '#3559bf', 'info': '#5f6f86'}
SEV_TEXT = {'critical': '#b92f43', 'high': '#ba5b16', 'medium': '#99700d', 'low': '#3559bf', 'info': '#65748a'}
STATUS_PILL = {'open': '#334155', 'mitigated': '#16866a', 'accepted': '#2456a6', 'false_positive': '#64748b'}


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


def _label(value):
    return str(value or 'Not recorded')


def risk_band(score):
    try:
        score = float(score)
    except (TypeError, ValueError):
        score = 0
    if score >= 75:
        return 'CRITICAL', '#c0394b'
    if score >= 50:
        return 'HIGH', '#c2691f'
    if score >= 25:
        return 'MEDIUM', '#8a6d10'
    if score > 0:
        return 'LOW', '#2f8f6a'
    return 'MINIMAL', '#5f6f86'


class Writer:
    def __init__(self, output, app_name, tag):
        self.pdf = canvas.Canvas(output, pagesize=A4, pageCompression=1)
        self.pdf.setTitle('Vulnera Technical Report')
        self.pdf.setAuthor('Digital Infrastructure')
        self.width, self.height = A4
        self.left = 42
        self.right = self.width - 42
        self.page_number = 0
        self.section = 'Executive summary'
        self.context = literal(f'{app_name} / {tag}').replace('\n', ' ')[:75]

    # ── Page chrome ──────────────────────────────────────────────────
    def new_page(self):
        if self.page_number:
            self.pdf.showPage()
        self.page_number += 1
        p = self.pdf
        p.setFillColor(INK)
        p.setFont('Helvetica-Bold', 9)
        p.drawString(self.left, self.height - 30, 'VULNERA')
        p.setFillColor(MUTED)
        p.setFont('Helvetica', 9)
        p.drawString(self.left + p.stringWidth('VULNERA ', 'Helvetica-Bold', 9), self.height - 30, '| APPLICATION SECURITY')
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
        p.setStrokeColor(HAIR)
        p.setLineWidth(.5)
        p.line(self.left, 37, self.right, 37)
        p.drawString(self.left, 25, 'CONFIDENTIAL - INTERNAL USE ONLY')
        p.drawRightString(self.right, 25, f'Page {self.page_number}')
        self.y = self.height - 72

    def ensure(self, amount):
        if self.y - amount < 50:
            self.new_page()

    # ── Text primitives ──────────────────────────────────────────────
    def lines(self, value, bold=False, size=9, color=INK, destination=None, indent=0):
        font = 'Helvetica-Bold' if bold else 'Helvetica'
        x = self.left + indent
        for raw in literal(value).split('\n'):
            for line in wrap_line(raw, font, size, self.right - x):
                self.ensure(size + 4)
                self.pdf.setFont(font, size)
                self.pdf.setFillColor(color)
                self.pdf.drawString(x, self.y, line)
                if destination and line:
                    end = min(self.right, x + stringWidth(line, font, size))
                    self.pdf.linkRect("", destination, (x, self.y - 3, end, self.y + size), relative=0, thickness=0)
                self.y -= size + 4

    def heading(self, value, kicker=None):
        """Top-level section heading: accent tick + title + hairline rule."""
        self.ensure(46)
        self.y -= 12
        if kicker:
            self.pdf.setFillColor(MUTED)
            self.pdf.setFont('Helvetica-Bold', 7.5)
            self.pdf.drawString(self.left + 10, self.y + 15, kicker.upper())
        self.pdf.setFillColor(ACCENT)
        self.pdf.rect(self.left, self.y - 1, 3.2, 14, stroke=0, fill=1)
        self.pdf.setFillColor(INK)
        self.pdf.setFont('Helvetica-Bold', 13)
        self.pdf.drawString(self.left + 10, self.y, literal(value).replace('\n', ' '))
        self.y -= 8
        self.pdf.setStrokeColor(HAIR)
        self.pdf.setLineWidth(.6)
        self.pdf.line(self.left, self.y, self.right, self.y)
        self.y -= 12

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

    # ── Visual primitives ────────────────────────────────────────────
    def pill(self, x, y, text, fill, text_color=colors.white, size=7.5):
        pad, h = 5, 12
        w = stringWidth(text, 'Helvetica-Bold', size) + pad * 2
        self.pdf.setFillColor(colors.HexColor(fill) if isinstance(fill, str) else fill)
        self.pdf.roundRect(x, y - 3, w, h, 2.5, stroke=0, fill=1)
        self.pdf.setFillColor(text_color)
        self.pdf.setFont('Helvetica-Bold', size)
        self.pdf.drawString(x + pad, y, text)
        return w

    def kpi_tiles(self, items):
        """items: list of (label, value, colour_hex). One bordered tile each."""
        self.ensure(62)
        gap, box_h = 8, 48
        n = len(items)
        w = (self.right - self.left - gap * (n - 1)) / n
        top = self.y
        x = self.left
        for label, value, chex in items:
            self.pdf.setFillColor(colors.HexColor('#f7f9fc'))
            self.pdf.setStrokeColor(HAIR)
            self.pdf.setLineWidth(.7)
            self.pdf.roundRect(x, top - box_h, w, box_h, 4, stroke=1, fill=1)
            self.pdf.setFillColor(colors.HexColor(chex))
            self.pdf.rect(x + 1, top - 4.5, w - 2, 3, stroke=0, fill=1)
            self.pdf.setFont('Helvetica-Bold', 19)
            self.pdf.drawString(x + 10, top - 29, str(value))
            self.pdf.setFillColor(MUTED)
            self.pdf.setFont('Helvetica-Bold', 7)
            self.pdf.drawString(x + 10, top - box_h + 10, literal(label).upper())
            x += w + gap
        self.y = top - box_h - 12

    def dist_bars(self, rows):
        """rows: list of (label, count, colour_hex) — horizontal severity bars."""
        maxc = max((c for _, c, _ in rows), default=0) or 1
        bar_x = self.left + 66
        bar_w = self.right - bar_x - 34
        for label, count, chex in rows:
            self.ensure(17)
            self.pdf.setFillColor(INK)
            self.pdf.setFont('Helvetica-Bold', 8)
            self.pdf.drawString(self.left, self.y, literal(label).upper())
            self.pdf.setFillColor(colors.HexColor('#eef1f5'))
            self.pdf.roundRect(bar_x, self.y - 2.5, bar_w, 9, 1.5, stroke=0, fill=1)
            fill_w = max(2.0, bar_w * (count / maxc)) if count else 0
            if fill_w:
                self.pdf.setFillColor(colors.HexColor(chex))
                self.pdf.roundRect(bar_x, self.y - 2.5, fill_w, 9, 1.5, stroke=0, fill=1)
            self.pdf.setFillColor(INK)
            self.pdf.setFont('Helvetica-Bold', 8)
            self.pdf.drawRightString(self.right, self.y, str(count))
            self.y -= 16

    def gate_row(self, label, status, by, at, note):
        self.ensure(16)
        status_l = (status or 'not reviewed').lower()
        fill = {'pass': '#16866a', 'fail': '#c0394b'}.get(status_l, '#64748b')
        self.pdf.setFillColor(INK)
        self.pdf.setFont('Helvetica-Bold', 9)
        self.pdf.drawString(self.left, self.y, label)
        x = self.left + 110
        x += self.pill(x, self.y, (status or 'NOT REVIEWED').upper(), fill) + 8
        self.pdf.setFillColor(MUTED)
        self.pdf.setFont('Helvetica', 8.5)
        meta = ' | '.join(p for p in (by, format_wib(at) if at else None) if p)
        if meta:
            self.pdf.drawString(x, self.y, literal(meta))
        self.y -= 15
        if note:
            self.lines('Note: ' + literal(note), size=8.5, color=MUTED, indent=0)
            self.y -= 2

    # ── Cover page (no running header/footer) ────────────────────────
    def cover_page(self, app_name, tag, severity_rows, generated, total,
                   gate_status, quality_status):
        self.page_number = 1
        p, w, h = self.pdf, self.width, self.height
        # Top brand band
        p.setFillColor(NAVY)
        p.rect(0, h - 150, w, 150, stroke=0, fill=1)
        p.setFillColor(ACCENT)
        p.rect(0, h - 150, w, 5, stroke=0, fill=1)
        # Wordmark chip
        p.setFillColor(ACCENT)
        p.roundRect(self.left, h - 86, 30, 30, 6, stroke=0, fill=1)
        p.setFillColor(NAVY)
        p.setFont('Helvetica-Bold', 20)
        p.drawCentredString(self.left + 15, h - 78, 'V')
        p.setFillColor(colors.white)
        p.setFont('Helvetica-Bold', 17)
        p.drawString(self.left + 42, h - 70, 'VULNERA')
        p.setFillColor(colors.HexColor('#9fb0c7'))
        p.setFont('Helvetica', 8.5)
        p.drawString(self.left + 42, h - 82, 'APPLICATION SECURITY')
        p.setFillColor(colors.HexColor('#cdd7e5'))
        p.setFont('Helvetica', 9)
        p.drawRightString(self.right, h - 70, 'CONFIDENTIAL')
        p.drawRightString(self.right, h - 82, 'INTERNAL USE ONLY')

        # Title block
        p.setFillColor(INK)
        p.setFont('Helvetica-Bold', 30)
        p.drawString(self.left, h - 210, 'Security Assessment')
        p.setFillColor(MUTED)
        p.setFont('Helvetica', 13)
        p.drawString(self.left, h - 232, 'Technical Vulnerability Report')
        p.setStrokeColor(ACCENT)
        p.setLineWidth(2.5)
        p.line(self.left, h - 244, self.left + 90, h - 244)

        # Subject
        y = h - 286
        p.setFillColor(MUTED)
        p.setFont('Helvetica-Bold', 8)
        p.drawString(self.left, y, 'APPLICATION')
        p.setFillColor(INK)
        p.setFont('Helvetica-Bold', 15)
        p.drawString(self.left, y - 18, literal(app_name).replace('\n', ' ')[:70])
        p.setFillColor(MUTED)
        p.setFont('Helvetica', 10)
        p.drawString(self.left, y - 34, 'Image tag: ' + literal(tag).replace('\n', ' ')[:70])

        # Severity distribution bars (left column); risk panel drawn by caller.
        self.y = h - 360
        p.setFillColor(INK)
        p.setFont('Helvetica-Bold', 11)
        p.drawString(self.left, self.y, 'Severity distribution')
        p.setFillColor(MUTED)
        p.setFont('Helvetica', 8.5)
        p.drawString(self.left, self.y - 13, 'Open security findings by severity')
        self.y -= 32
        saved_right = self.right
        self.right = self.left + 300
        self.dist_bars(severity_rows)
        self.right = saved_right

        # Footer meta strip
        p.setStrokeColor(HAIR)
        p.setLineWidth(.6)
        p.line(self.left, 96, self.right, 96)
        p.setFillColor(MUTED)
        p.setFont('Helvetica-Bold', 7.5)
        labels = ['GENERATED (WIB)', 'TOTAL FINDINGS', 'SECURITY GATE', 'QUALITY GATE']
        values = [generated, str(total),
                  (gate_status or 'Not reviewed').upper(),
                  (quality_status or 'Not reviewed').upper()]
        colw = (self.right - self.left) / len(labels)
        for i, (lab, val) in enumerate(zip(labels, values)):
            cx = self.left + i * colw
            p.setFillColor(MUTED)
            p.setFont('Helvetica-Bold', 7.5)
            p.drawString(cx, 80, lab)
            p.setFillColor(INK)
            p.setFont('Helvetica-Bold', 10)
            p.drawString(cx, 66, literal(val)[:22])

    def draw_risk_panel(self, score):
        """Risk score card on the cover's right side."""
        p, h = self.pdf, self.height
        band_label, band_hex = risk_band(score)
        px, pw = self.left + 318, self.right - (self.left + 318)
        py, ph = h - 478, 118
        p.setFillColor(colors.HexColor('#f7f9fc'))
        p.setStrokeColor(HAIR)
        p.setLineWidth(.8)
        p.roundRect(px, py, pw, ph, 6, stroke=1, fill=1)
        p.setFillColor(colors.HexColor(band_hex))
        p.roundRect(px, py + ph - 5, pw, 5, 2, stroke=0, fill=1)
        p.setFillColor(MUTED)
        p.setFont('Helvetica-Bold', 7.5)
        p.drawString(px + 14, py + ph - 22, 'SECURITY RISK SCORE')
        p.setFillColor(colors.HexColor(band_hex))
        p.setFont('Helvetica-Bold', 40)
        p.drawString(px + 12, py + 44, str(score))
        p.setFillColor(MUTED)
        p.setFont('Helvetica', 13)
        sw = p.stringWidth(str(score), 'Helvetica-Bold', 40)
        p.drawString(px + 16 + sw, py + 52, '/ 100')
        # band chip
        self.pill(px + 14, py + 26, band_label + ' RISK', band_hex, size=8)

    # ── Register ─────────────────────────────────────────────────────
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
        # Severity accent on the far left of each row.
        self.pdf.setFillColor(colors.HexColor(SEV_BAR.get(finding.get('severity'), '#94a3b8')))
        self.pdf.rect(self.left, self.y - height, 2.5, height, stroke=0, fill=1)
        x = self.left
        for i, ((_, width), (font, lines)) in enumerate(zip(columns, cells)):
            color = INK
            if i in (0, 1):
                color = colors.HexColor('#2456a6')
            elif i == 2:
                color = colors.HexColor(SEV_TEXT.get(finding.get('severity'), '#52647a'))
            elif i == 4 and finding.get('status') == 'mitigated':
                color = colors.HexColor('#16866a')
            self.pdf.setFillColor(color)
            self.pdf.setFont(font, size)
            for n, line in enumerate(lines):
                self.pdf.drawString(x + 6, self.y - 11 - n * leading, line)
            x += width
        self.pdf.linkRect('', f'finding-{index}',
                          (self.left, self.y - height, self.left + columns[0][1] + columns[1][1], self.y),
                          relative=0, thickness=0)
        self.pdf.setStrokeColor(HAIR)
        self.pdf.setLineWidth(.4)
        self.pdf.line(self.left, self.y - height, self.right, self.y - height)
        self.y -= height

    # ── Evidence card header ─────────────────────────────────────────
    def finding_header(self, index, finding):
        sev = finding.get('severity') or 'info'
        self.ensure(74)
        y_top = self.y + 6
        indent = 12
        title = f"{index}. {finding.get('title') or 'Untitled finding'}"
        saved_left = self.left
        self.left = saved_left + indent
        self.lines(title, bold=True, size=11.5)
        # Pills row: severity, disposition, category.
        self.ensure(18)
        self.y -= 2
        x = self.left
        x += self.pill(x, self.y, _label(sev).upper(), SEV_PILL.get(sev, '#5f6f86')) + 6
        status = finding.get('status')
        x += self.pill(x, self.y, _label(status).replace('_', ' ').title(),
                       STATUS_PILL.get(status, '#64748b')) + 6
        category = finding.get('category')
        if category:
            x += self.pill(x, self.y, literal(category), '#5f6f86') + 6
        self.y -= 17
        self.left = saved_left
        # Severity band down the left edge of the header block.
        band_bottom = self.y + 8
        self.pdf.setFillColor(colors.HexColor(SEV_BAR.get(sev, '#94a3b8')))
        self.pdf.rect(saved_left, band_bottom, 3, y_top - band_bottom, stroke=0, fill=1)

    def finish(self):
        self.pdf.save()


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
    open_security = [f for f in security if f.get('status') == 'open']
    priority = Counter(f.get('severity') for f in open_security)
    generated = format_wib(datetime.now(timezone.utc))

    # ── Cover ────────────────────────────────────────────────────────
    sev_rows = [(s, priority.get(s, 0), SEV_BAR[s]) for s in SEVERITIES]
    writer.cover_page(app_name, tag['tag'], sev_rows, generated, len(ordered),
                      tag.get('gateStatus'), tag.get('qualityGateStatus'))
    writer.draw_risk_panel(tag.get('riskScore'))

    # ── Executive summary ────────────────────────────────────────────
    writer.section = 'Executive summary'
    writer.new_page()
    writer.pdf.bookmarkPage('exec-summary', fit='FitH', top=writer.y + 10)
    writer.pdf.addOutlineEntry('Executive summary', 'exec-summary', level=0)
    writer.heading('Executive Summary', kicker='Security assessment')
    writer.field('Application / image tag', f"{app_name} / {tag['tag']}")
    writer.field('Image digest', tag.get('digest'))
    writer.field('Generated (WIB)', generated)
    writer.y -= 4

    status_count = Counter(f.get('status') for f in ordered)
    writer.kpi_tiles([
        ('Detected', len(ordered), '#18263b'),
        ('Open', status_count.get('open', 0), '#c0394b'),
        ('Mitigated', status_count.get('mitigated', 0), '#16866a'),
        ('Accepted', status_count.get('accepted', 0), '#2456a6'),
        ('False positive', status_count.get('false_positive', 0), '#64748b'),
    ])

    writer.lines('Open security findings by severity', bold=True, size=9.5)
    writer.y -= 4
    writer.dist_bars([(s, priority.get(s, 0), SEV_BAR[s]) for s in SEVERITIES])
    writer.lines('Priority order for remediation. Code Quality is excluded from the security risk score.',
                 size=8, color=MUTED)

    # Gate posture
    writer.heading('Governance gates')
    writer.gate_row('Security gate', tag.get('gateStatus'), tag.get('gateBy'),
                    tag.get('gateAt'), tag.get('gateNote'))
    writer.gate_row('Quality gate', tag.get('qualityGateStatus'), tag.get('qualityGateBy'),
                    tag.get('qualityGateAt'), tag.get('qualityGateNote'))

    # Category breakdown
    writer.heading('Findings by category')
    for label, records in (('Security + Review required', security), ('Code Quality', quality)):
        statuses = Counter(f.get('status') for f in records)
        severity = Counter(f.get('severity') for f in records)
        writer.lines(f'{label}  -  {len(records)} detected', bold=True, size=9.5)
        writer.lines('By status:  ' + ' | '.join(f'{s.replace("_", " ")}: {statuses[s]}' for s in STATUSES),
                     size=8.5, color=MUTED)
        writer.lines('By severity:  ' + ' | '.join(f'{s}: {severity[s]}' for s in SEVERITIES),
                     size=8.5, color=MUTED)
        writer.y -= 4
    writer.lines('Recorded dispositions are not independent remediation evidence.', size=8, color=MUTED)

    # Scanner coverage
    writer.heading('Scanner coverage')
    for scan in tag.get('scans', []):
        writer.field(scan['scanner'], ' | '.join((
            ' + '.join(scan.get('coverageTypes') or [scan['scanType']]),
            _label(format_wib(scan.get('scannedAt'))), _label(scan.get('status')),
            ' / '.join(f'{s[0].upper()}: {scan.get("findings", {}).get(s, 0)}' for s in SEVERITIES),
        )))
    if not tag.get('scans'):
        writer.lines('No scanner records available.', size=8.5, color=MUTED)
    writer.lines('Evidence is literal text. Unsupported glyphs are represented as Unicode escapes.',
                 size=8, color=MUTED)

    # Most frequent CVEs
    recurring = [(cve, n) for cve, n in Counter(
        f.get('cve') for f in security if f.get('cve')).most_common(12) if n > 1]
    if recurring:
        writer.heading('Most frequent CVEs')
        writer.lines('Same CVE recorded against multiple packages or locations; patch once, clear many.',
                     size=8.5, color=MUTED)
        writer.y -= 2
        for cve, count in recurring:
            writer.field(cve, f'{count} findings')

    # ── Findings register ────────────────────────────────────────────
    if ordered:
        writer.section = 'Findings register'
        writer.new_page()
        writer.pdf.bookmarkPage('finding-register', fit='FitH', top=writer.y + 10)
        writer.pdf.addOutlineEntry('Findings register', 'finding-register', level=0)
        writer.heading(f'Findings register', kicker=f'{len(ordered)} records | {len(open_security)} open security')
        writer.lines('Select a number or title to jump to its evidence. Long index text may be abbreviated; evidence is complete.',
                     size=8.5, color=MUTED)
        writer.y -= 4
        writer.ensure(50)
        writer.register_header()
        for index, finding in enumerate(ordered, 1):
            writer.register_row(index, finding)

        # ── Technical evidence ──────────────────────────────────────
        writer.section = 'Technical evidence'
        writer.new_page()
        writer.pdf.bookmarkPage('technical-evidence', fit='FitH', top=writer.y + 10)
        writer.pdf.addOutlineEntry('Technical evidence', 'technical-evidence', level=0)
        writer.heading('Technical Evidence', kicker='Complete stored findings')
        for index, finding in enumerate(ordered, 1):
            writer.ensure(88)
            destination = f'finding-{index}'
            writer.pdf.bookmarkPage(destination, fit='FitH', top=writer.y + 12)
            writer.pdf.addOutlineEntry(
                literal(f"{index}. {finding.get('title') or 'Untitled finding'}").replace('\n', ' ')[:160],
                destination, level=1)
            writer.lines('Back to findings register', size=7.5,
                         color=colors.HexColor('#2456a6'), destination=f'register-{index}')
            writer.finding_header(index, finding)
            # Compact identifier line (dim); only the parts that exist.
            idents = '      '.join(p for p in (
                finding.get('cve'), finding.get('cwe'),
                f"Rule {finding['ruleId']}" if finding.get('ruleId') else None,
                f"ID {finding['id']}" if finding.get('id') else None,
            ) if p)
            if idents:
                writer.lines(idents, size=8, color=MUTED)
            if finding.get('filePath'):
                location = str(finding['filePath'])
                if finding.get('lineNumber'):
                    location += f":{finding['lineNumber']}"
                writer.field('Location', location)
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
            writer.y -= 6
    else:
        writer.heading('Findings')
        writer.lines('No findings recorded. This does not establish policy compliance.')
    writer.finish()
    return output.getvalue()
