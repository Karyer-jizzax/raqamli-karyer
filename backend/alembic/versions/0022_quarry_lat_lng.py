"""quarries.latitude / longitude — karyer joylashuvi

`quarries.location` (PostGIS POINT) boshidan bor edi, lekin hech qayerda
to'ldirilmagan va o'qilmagan: geometriyani API'da qaytarish shapely/WKB
talab qilardi. Sayt oddiy ikki son bilan ishlaydi; `location` endi ular
bilan birga yoziladi (masofa/hudud so'rovlari uchun).

Avval qo'lda yozilgan nuqta bo'lsa, undan ko'chiriladi.

Revision ID: 0022_quarry_lat_lng
Revises: 0021_quarry_has_scale
Create Date: 2026-12-19

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0022_quarry_lat_lng"
down_revision: str | None = "0021_quarry_has_scale"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("quarries", sa.Column("latitude", sa.Float(), nullable=True))
    op.add_column("quarries", sa.Column("longitude", sa.Float(), nullable=True))
    op.execute(
        """
        UPDATE quarries
        SET latitude = ST_Y(location), longitude = ST_X(location)
        WHERE location IS NOT NULL
        """
    )


def downgrade() -> None:
    op.drop_column("quarries", "longitude")
    op.drop_column("quarries", "latitude")
