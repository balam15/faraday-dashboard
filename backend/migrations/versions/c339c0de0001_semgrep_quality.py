"""Reclassify reviewed low-severity Semgrep maintenance rules; keep dispositions."""
from alembic import op
import sqlalchemy as sa

revision = 'c339c0de0001'
down_revision = 'b33c0de00001'
branch_labels = None
depends_on = None

# Frozen list for reproducible historical migration.
RULES = (
    'rules.typescript.react.portability.i18next.jsx-not-internationalized',
    'rules.typescript.react.best-practice.react-props-spreading',
    'rules.dockerfile.best-practice.avoid-apk-upgrade',
    'rules.javascript.lang.correctness.missing-template-string-indicator',
)


def upgrade():
    table = sa.table('findings', *(sa.column(name) for name in (
        'scanner', 'scan_type', 'severity', 'category', 'rule_id',
        'cwe', 'cve', 'severity_justification',
    )))
    op.execute(table.update().where(
        table.c.scanner == 'Semgrep', table.c.scan_type == 'SAST',
        table.c.severity == 'low', table.c.category == 'Security',
        table.c.rule_id.in_(RULES),
        sa.func.coalesce(table.c.cwe, '') == '',
        sa.func.coalesce(table.c.cve, '') == '',
        ~sa.func.coalesce(table.c.severity_justification, '').like('Security severity score:%'),
    ).values(category='Code Quality'))


def downgrade():
    """Preserve reviewed classifications; no schema reversal is required."""
    return None
