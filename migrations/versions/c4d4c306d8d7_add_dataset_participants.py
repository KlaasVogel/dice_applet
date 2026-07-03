"""add_dataset_participants

Revision ID: c4d4c306d8d7
Revises: b0ab4e9460bd
Create Date: 2026-07-03 10:33:18.711579

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c4d4c306d8d7'
down_revision: Union[str, Sequence[str], None] = 'b0ab4e9460bd'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add dataset_participants table; backfill one row per existing student_datasets row."""
    op.create_table(
        "dataset_participants",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("dataset_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("joined_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.ForeignKeyConstraint(["dataset_id"], ["student_datasets.id"]),
        sa.ForeignKeyConstraint(["student_id"], ["students.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("dataset_id", "student_id", name="uq_dataset_participant"),
    )
    op.execute(
        "INSERT INTO dataset_participants (dataset_id, student_id) "
        "SELECT id, student_id FROM student_datasets"
    )


def downgrade() -> None:
    """Remove dataset_participants."""
    op.drop_table("dataset_participants")
