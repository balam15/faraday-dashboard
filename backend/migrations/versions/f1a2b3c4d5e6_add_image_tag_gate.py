"""add vulnerability gate (pass/fail) to image tags

Lets a security engineer or admin mark an image tag as having passed or
failed the vulnerability review, and exposes that state to CI via API.

Revision ID: f1a2b3c4d5e6
Revises: e7f2a3c9b8d1
Create Date: 2026-11-27
"""
from typing import Union

from alembic import op
import sqlalchemy as sa

revision: str = "f1a2b3c4d5e6"
down_revision: Union[str, None] = "e7f2a3c9b8d1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("image_tags", sa.Column("gate_status", sa.String(length=16), nullable=True))
    op.add_column("image_tags", sa.Column("gate_by", sa.String(length=128), nullable=True))
    op.add_column("image_tags", sa.Column("gate_at", sa.DateTime(), nullable=True))
    op.add_column("image_tags", sa.Column("gate_note", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("image_tags", "gate_note")
    op.drop_column("image_tags", "gate_at")
    op.drop_column("image_tags", "gate_by")
    op.drop_column("image_tags", "gate_status")
