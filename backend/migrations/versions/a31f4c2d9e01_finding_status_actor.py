"""Record the actor and timestamp of a finding disposition."""
from alembic import op
import sqlalchemy as sa
revision = "a31f4c2d9e01"
down_revision = "f1a2b3c4d5e6"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("findings", sa.Column("status_by", sa.String(128), nullable=True))
    op.add_column("findings", sa.Column("status_at", sa.DateTime(), nullable=True))

def downgrade():
    op.drop_column("findings", "status_at")
    op.drop_column("findings", "status_by")
