"""quarries.has_scale — karyerda tarozi bor-yo'qligi

Aksariyat karyerlarda tarozi yo'q: u yerda agent faqat kamera, jonli video va
onlayn/oflayn holat uchun turadi. Bu bayroq adminkada qo'lda belgilanadi va
saytlar tarozi bilan bog'liq hamma narsani (vazn, netto, hajm, tarozi holati,
tarozi sozlamalari) shunga qarab ko'rsatadi yoki yashiradi.

Mavjud karyerlar uchun qiymat dalillardan chiqariladi — hech biri yo'qolib
qolmasin: `tarozi` rolli post, tarozi sog'ligini aytgan agent yoki vazni
yozilgan hodisa bo'lsa — tarozi bor; aks holda yo'q.

Revision ID: 0021_quarry_has_scale
Revises: 0020_agent_uptime_daily
Create Date: 2026-12-19

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0021_quarry_has_scale"
down_revision: str | None = "0020_agent_uptime_daily"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "quarries",
        sa.Column("has_scale", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.execute(
        """
        UPDATE quarries q SET has_scale = (
            EXISTS (SELECT 1 FROM posts p WHERE p.quarry_id = q.id AND p.role = 'tarozi')
            OR EXISTS (SELECT 1 FROM quarry_agents a WHERE a.quarry_id = q.id AND a.scale_ok)
            OR EXISTS (SELECT 1 FROM events e WHERE e.quarry_id = q.id AND e.weight_kg > 0)
        )
        """
    )


def downgrade() -> None:
    op.drop_column("quarries", "has_scale")
