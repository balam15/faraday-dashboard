"""Add conservative rule classification; preserve all historical records and triage."""
from alembic import op
import sqlalchemy as sa
from classification import classify
revision = 'b33c0de00001'
down_revision = 'a31f4c2d9e01'
branch_labels = None
depends_on = None

def upgrade():
    for name, kind in [('status',sa.String(16)),('by',sa.String(128)),('at',sa.DateTime()),('note',sa.Text())]:
        op.add_column('image_tags',sa.Column('quality_gate_'+name,kind,nullable=True))
    op.add_column('findings', sa.Column('category', sa.String(32), nullable=True))
    op.add_column('findings', sa.Column('rule_id', sa.String(512), nullable=True))
    connection = op.get_bind()
    t = sa.table('findings', *(sa.column(n) for n in ['id','scanner','scan_type','cwe','cve','reference_urls','remediation','severity_justification','category']))
    # Keyset pagination avoids loading all historical findings into memory.
    last = ''
    while True:
        rows = connection.execute(sa.select(t).where(t.c.id > last).order_by(t.c.id).limit(500)).mappings().all()
        if not rows:
            break
        for r in rows:
            cat = classify(r['scanner'], r['scan_type'], security_signal=bool(r['cwe'] or r['cve'] or (r['severity_justification'] or '').startswith('Security severity score:')), legacy_text=(r['reference_urls'] or '')+' '+(r['remediation'] or ''))
            connection.execute(t.update().where(t.c.id==r['id']).values(category=cat))
        last = rows[-1]['id']

def downgrade():
    for name in ('note','at','by','status'):
        op.drop_column('image_tags','quality_gate_'+name)
    op.drop_column('findings','rule_id')
    op.drop_column('findings','category')
