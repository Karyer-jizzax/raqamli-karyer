"""Adminka tomoni: agent tokeni, sozlamasi, holati va jonli kadr (doc.txt §2.2, §3.5).

Agentning o'zi `app.api.agent` bilan gaplashadi; bu yerda sayt foydalanuvchisi
uchun bo'lgan qism: token berish/bekor qilish, sozlama formasi, "online/offline"
kartasi va snapshot rejimidagi jonli kadr.
"""

from datetime import date, timedelta
from typing import Annotated, TypeVar
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import CurrentUser, ensure_quarry_scope, require_role
from app.db.session import get_db
from app.models.agent import QuarryAgent
from app.models.quarry import Camera, Post, Quarry
from app.models.region import District
from app.models.user import User
from app.schemas.agent import (
    AgentConfigOut,
    AgentConfigUpdate,
    AgentLastOutage,
    AgentStatusOut,
    AgentUptimeDayBrief,
    AgentUptimeDayOut,
    AgentUptimeOut,
    AgentUptimeTotals,
    LiveStreamOut,
    QuarryLiveStatusOut,
    QuarryUptimeSummaryOut,
)
from app.services import uptime as uptime_svc
from app.services.agents import get_agent, issue_token, revoke_token
from app.services.live import get_snapshot, hls_url, webrtc_url

router = APIRouter(tags=["agents"])

DbDep = Annotated[AsyncSession, Depends(get_db)]
_Day = TypeVar("_Day", AgentUptimeDayOut, AgentUptimeDayBrief)
AdminDep = Annotated[object, Depends(require_role("superadmin"))]


async def _quarry_in_scope(db: AsyncSession, user: User, quarry_id: UUID) -> Quarry:
    """Karyerni ko'rish huquqi — ro'yxatlardagi bilan bir xil qoida: operator
    faqat o'z karyerini, departament o'z viloyatini (tumanga bog'langan bo'lsa
    — o'z tumanini) ko'radi."""
    quarry = await db.get(Quarry, quarry_id)
    if quarry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Karyer topilmadi")
    await ensure_quarry_scope(db, user, quarry)
    return quarry


def _live_mode(agent: QuarryAgent | None) -> str:
    """Sayt qaysi ko'rinishni chizishi kerak (doc §3.5).

    Agent offline bo'lsa yoki jonli ko'rinish o'chirilgan bo'lsa — "off":
    "yuklanmoqda" spinner bilan abadiy kutishdan ko'ra, holatni aytgan
    yaxshi."""
    if agent is None or not agent.is_active or not agent.is_online:
        return "off"
    if not agent.live_stream_enabled:
        return "off"
    if agent.current_quality == "snapshot":
        return "snapshot"
    return "hls" if agent.live_streaming else "off"


def _reported_cameras(agent: QuarryAgent | None) -> list[tuple[str, bool]]:
    """Heartbeat aytgan kameralar: `(identifikator, ishlayaptimi)`.

    Agent JSON yuboradi va u yerdan har xil axlat kelishi mumkin, shuning
    uchun shakl bir joyda tekshiriladi: `_cameras` ham, jonli holat ro'yxati
    ham shu funksiyadan o'qiydi. Aks holda ikkalasi ikki xil sanab, sahifada
    "0/0 kamera" yozuvi tagida beshta karta turgan holat chiqadi.
    """
    if agent is None:
        return []
    return [
        (str(c["id"]), bool(c.get("ok", True)))
        for c in (agent.cameras or [])
        if isinstance(c, dict) and c.get("id")
    ]


async def _cameras(
    db: AsyncSession, agent: QuarryAgent | None, quarry_id: UUID
) -> list[tuple[str, str, str]]:
    """`(identifikator, ko'rinadigan nom, post nomi)` uchliklari.

    Identifikator — avval agent heartbeat'da aytganlari (jonli haqiqat),
    bo'lmasa bazadagi kamera kodlari. U MediaMTX yo'li va snapshot kaliti,
    shuning uchun agent yuborgani bilan aynan bir xil qolishi shart.

    Nom esa adminkada berilgani: sahifada "DAHUASBJN" emas, "Kirish kamerasi"
    turishi kerak. Agent kamerani nomi yoki kodi bilan atashi mumkin
    (`services.ingest.resolve_camera` bilan bir xil qoida), shuning uchun
    ikkalasi ham kalit sifatida qidiriladi. Topilmasa — identifikatorning
    o'zi: ro'yxatdan tushib qolgan kamera nomsiz emas, hech bo'lmasa
    kodi bilan ko'rinsin (posti esa noma'lum, ya'ni bo'sh).

    Post nomi — kameralar devorini guruhlash va filtrlash uchun: karyerda
    nechta post bo'lsa, jonli ko'rinish ham shuncha bo'limga bo'linadi.
    Shu sababli tartib ham postdan boshlanadi.
    """
    rows = (
        await db.execute(
            select(Camera.code, Camera.name, Camera.is_active, Post.name)
            .join(Post, Post.id == Camera.post_id)
            .where(Post.quarry_id == quarry_id)
            .order_by(Post.code, Camera.created_at)
        )
    ).all()
    known: dict[str, tuple[str, str]] = {}
    order: dict[str, int] = {}
    for i, (code, name, _active, post) in enumerate(rows):
        known[code] = known[name] = (name, post)
        order[code] = order[name] = i

    reported = [cam for cam, _ok in _reported_cameras(agent)]
    if reported:
        # Agent aytgan tartib emas, bazadagi post tartibi: heartbeat ro'yxati
        # ixtiyoriy kelishi mumkin va ekrandagi kartalar joyini almashtirib
        # tursa, operator ko'zi bilan topgan kamerasini qaytadan qidiradi.
        # Bazada yo'q kamera oxirida, o'zaro nomi bo'yicha.
        reported.sort(key=lambda cam: (order.get(cam, len(rows)), cam))
        return [(cam, *known.get(cam, (cam, ""))) for cam in reported]
    return [(code, name, post) for code, name, active, post in rows if active]


async def _status_out(
    db: AsyncSession, quarry: Quarry, agent: QuarryAgent | None, *, with_token: bool
) -> AgentStatusOut:
    mode = _live_mode(agent)
    cameras = await _cameras(db, agent, quarry.id)
    streams = [
        LiveStreamOut(
            camera_id=cam,
            camera_name=name,
            post_name=post,
            hls_url=hls_url(quarry.code, cam) if mode == "hls" else None,
            webrtc_url=webrtc_url(quarry.code, cam) if mode == "hls" else None,
            snapshot_url=f"/api/v1/live-snapshot/{quarry.id}/{cam}",
        )
        for cam, name, post in cameras
    ]
    if agent is None:
        return AgentStatusOut(
            quarry_id=str(quarry.id), has_scale=quarry.has_scale, live_mode="off", streams=streams
        )
    return AgentStatusOut(
        quarry_id=str(quarry.id),
        has_scale=quarry.has_scale,
        token=agent.token if with_token else None,
        token_issued_at=agent.token_issued_at,
        revoked_at=agent.revoked_at,
        is_active=agent.is_active,
        online=agent.is_online,
        last_seen_at=agent.last_seen_at,
        agent_version=agent.agent_version,
        scale_ok=agent.scale_ok,
        cameras=agent.cameras or [],
        queue_size=agent.queue_size,
        upload_kbps_avg=agent.upload_kbps_avg,
        live_streaming=agent.live_streaming,
        current_quality=agent.current_quality,
        route=agent.route or "",
        config=AgentConfigOut(**agent.config_payload()),
        live_mode=mode,
        streams=streams,
    )


@router.get("/live-status", response_model=list[QuarryLiveStatusOut])
async def live_status(user: CurrentUser, db: DbDep) -> list[QuarryLiveStatusOut]:
    """Ko'rish huquqi bor har bir karyerning jonli holati — bitta ro'yxatda.

    Nega kerak: inspektor sahifasi bitta karyerni ochadi va agar aynan o'sha
    karyerda oqim bo'lmasa, ekranda "jonli ko'rinish yo'q" turadi — qo'shni
    karyerda kamera bemalol ishlayotgan bo'lsa ham. Bitta so'rovda hammasining
    holati kelsa, sahifa ishlaydiganini o'zi tanlaydi va tanlagichda qaysi
    biri tirikligi ko'rinib turadi.

    Yo'l `/quarries/live-status` emas: `quarries` router `agents`dan oldin
    ulanadi (router.py) va `GET /quarries/{quarry_id}` bu satrni o'ziga olib,
    UUID o'rniga "live-status" ko'rgani uchun 422 qaytarardi.
    """
    rows = (await db.execute(_scoped_quarries_with_agent(user))).all()
    if not rows:
        return []
    return await _live_rows(db, rows)


def _scoped_quarries_with_agent(user: User):
    """`(Quarry, QuarryAgent | None)` qatorlari — foydalanuvchi ko'ra oladigan
    karyerlar, nomi bo'yicha.

    Qamrov qoidasi `quarries.list_quarries` bilan bir xil bo'lishi shart:
    bu ro'yxat ham butun mamlakatni bitta tumanning ekraniga chiqarib
    yuborishi mumkin. Qator-ma-qator `ensure_quarry_scope` emas — u har
    chaqiruvda tuman so'rovini qiladi (karyer soniga teng so'rov) va begona
    karyerni filtrlash o'rniga 403 otadi; bu yerda begona karyer xato emas,
    shunchaki bo'lmasligi kerak."""
    stmt = (
        select(Quarry, QuarryAgent)
        .outerjoin(QuarryAgent, QuarryAgent.quarry_id == Quarry.id)
        .order_by(Quarry.name)
    )
    if user.role == "operator":
        stmt = stmt.where(Quarry.id == user.quarry_id)
    elif user.role == "department":
        if user.district_id is not None:
            stmt = stmt.where(Quarry.district_id == user.district_id)
        else:
            # `list_quarries`dagi kabi join emas, ichki so'rov: `Quarry`
            # allaqachon `QuarryAgent`ga ulangan va ikkinchi join qatorlarni
            # ko'paytirib yuborardi. `District.id` — PK, natija bir xil.
            stmt = stmt.where(
                Quarry.district_id.in_(
                    select(District.id).where(District.region_id == user.region_id)
                )
            )
    return stmt


async def _live_rows(db: AsyncSession, rows) -> list[QuarryLiveStatusOut]:
    """`_scoped_quarries_with_agent` qatorlaridan jonli holat ro'yxati."""
    # Agent kamera aytmagan karyerlar uchun zaxira son — `_cameras`ning
    # zaxira yo'li bilan bir xil filtr (faqat faol kameralar). Bitta guruhli
    # so'rov: karyer soniga qarab so'rov ko'paymasin.
    counts = dict(
        (
            await db.execute(
                select(Post.quarry_id, func.count(Camera.id))
                .join(Camera, Camera.post_id == Post.id)
                .where(
                    Post.quarry_id.in_([q.id for q, _ in rows]),
                    Camera.is_active.is_(True),
                )
                .group_by(Post.quarry_id)
            )
        ).all()
    )

    out: list[QuarryLiveStatusOut] = []
    for quarry, agent in rows:
        reported = _reported_cameras(agent)
        out.append(
            QuarryLiveStatusOut(
                quarry_id=str(quarry.id),
                name=quarry.name,
                live_mode=_live_mode(agent),
                online=bool(agent is not None and agent.is_active and agent.is_online),
                cameras_total=len(reported) or counts.get(quarry.id, 0),
                cameras_ok=sum(1 for _, ok in reported if ok) if reported else None,
            )
        )
    return out


@router.get("/quarries/{quarry_id}/agent", response_model=AgentStatusOut)
async def get_quarry_agent(quarry_id: UUID, user: CurrentUser, db: DbDep) -> AgentStatusOut:
    """Karyer sahifasidagi agent kartasi. Token faqat superadminga ko'rinadi."""
    quarry = await _quarry_in_scope(db, user, quarry_id)
    agent = await get_agent(db, quarry_id)
    return await _status_out(db, quarry, agent, with_token=user.role == "superadmin")


def _with_pending_offline(
    days: list[_Day],
    agent: QuarryAgent | None,
    date_from: date | None,
    date_to: date | None,
    model: type[_Day],
) -> list[_Day]:
    """Hozir oflayn agentning hali yuborilmagan uzilishini kunlarga qo'shish.

    Agent oflayn paytda statistika kelmaydi, shuning uchun oxirgi
    heartbeat'dan hozirgacha bo'lgan vaqt oflayn deb hisoblanadi. Sababi
    hali noma'lum, shuning uchun alohida `pending_min`ga yoziladi.
    Agent qayta ulanib haqiqiy raqamlarni yuborgach, karyer onlayn bo'ladi
    va bu qo'shimcha tushib qoladi. Ro'yxat yangidan eskiga qaytadi."""
    if agent is None or not agent.is_active or agent.is_online or agent.last_seen_at is None:
        return days
    extra = uptime_svc.pending_offline_minutes(agent.last_seen_at, date_from, date_to)
    if not extra:
        return days
    by_date = {d.date: d for d in days}
    for day, minutes in extra.items():
        d = by_date.get(day)
        if d is None:
            d = by_date[day] = model(
                date=day,
                covered_min=0,
                online_min=0,
                net_down_min=0,
                server_down_min=0,
                agent_off_min=0,
            )
        # Agent yozgan vaqt bilan ustma-ust tushmasin: kunda o'tgan vaqtdan oshmaydi.
        add = min(minutes, max(0, uptime_svc.day_elapsed_min(day) - d.covered_min))
        d.covered_min += add
        d.pending_min += add
    return sorted(by_date.values(), key=lambda d: d.date, reverse=True)


@router.get("/quarries/{quarry_id}/agent/uptime", response_model=AgentUptimeOut)
async def get_quarry_uptime(
    quarry_id: UUID,
    user: CurrentUser,
    db: DbDep,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
) -> AgentUptimeOut:
    """Kunlik onlayn/oflayn statistikasi (karyer-local API.md §9) — karyer
    sahifasidagi jadval. Ko'rish huquqi karyer kartasi bilan bir xil."""
    await _quarry_in_scope(db, user, quarry_id)
    rows = await uptime_svc.list_days(db, quarry_id, date_from, date_to)
    days = [AgentUptimeDayOut.model_validate(r) for r in rows]
    agent = await get_agent(db, quarry_id)
    days = _with_pending_offline(days, agent, date_from, date_to, AgentUptimeDayOut)
    totals = AgentUptimeTotals(
        covered_min=sum(d.covered_min for d in days),
        online_min=sum(d.online_min for d in days),
        net_down_min=sum(d.net_down_min for d in days),
        server_down_min=sum(d.server_down_min for d in days),
        agent_off_min=sum(d.agent_off_min for d in days),
        pending_min=sum(d.pending_min for d in days),
        outages=sum(len(d.outages) for d in days),
    )
    return AgentUptimeOut(days=days, totals=totals)


# Umumiy sahifa uchun davr chegarasi: 90 kundan ortig'ini agent ham saqlamaydi.
_SUMMARY_MAX_DAYS = 92
_SUMMARY_DEFAULT_DAYS = 7


def _offline_outages(raw: list | None) -> list[dict]:
    """Karyer tomonidagi uzilishlar. "server" sababli oraliqlar chiqariladi:
    o'sha paytda karyerda internet bor edi, sayt ularni onlayn deb ko'rsatadi
    va "qachondan beri onlayn" ham ular bilan uzilmasligi kerak."""
    return [o for o in (raw or []) if isinstance(o, dict) and o.get("reason") != "server"]


@router.get("/agents/uptime", response_model=list[QuarryUptimeSummaryOut])
async def uptime_summary(
    user: CurrentUser,
    db: DbDep,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
) -> list[QuarryUptimeSummaryOut]:
    """"Aloqa holati" sahifasi: ko'rish huquqi bor hamma karyerning hozirgi
    onlayn/oflayn holati va davrdagi kunlik statistikasi — bitta so'rovda.

    Qamrov `live-status` bilan bir xil. Yo'l `/quarries/...` ostida emas —
    sababi `live_status` docstring'ida."""
    to = date_to or uptime_svc.today_uz()
    frm = date_from or to - timedelta(days=_SUMMARY_DEFAULT_DAYS - 1)
    if frm > to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "date_from > date_to")
    frm = max(frm, to - timedelta(days=_SUMMARY_MAX_DAYS - 1))

    rows = (await db.execute(_scoped_quarries_with_agent(user))).all()
    by_quarry = await uptime_svc.list_days_many(db, [q.id for q, _ in rows], frm, to)

    out: list[QuarryUptimeSummaryOut] = []
    for quarry, agent in rows:
        days = by_quarry.get(quarry.id, [])
        last_outage = None
        for day in days:  # yangidan eskiga
            outages = _offline_outages(day.outages)
            if outages:
                o = outages[-1]
                last_outage = AgentLastOutage(
                    date=day.date,
                    from_=str(o.get("from", "")),
                    to=str(o.get("to", "")),
                    min=int(o.get("min", 0) or 0),
                    reason=str(o.get("reason", "")),
                )
                break
        brief = [
            AgentUptimeDayBrief(
                date=d.date,
                covered_min=d.covered_min,
                online_min=d.online_min,
                net_down_min=d.net_down_min,
                server_down_min=d.server_down_min,
                agent_off_min=d.agent_off_min,
                outages=len(_offline_outages(d.outages)),
            )
            for d in days
        ]
        brief = _with_pending_offline(brief, agent, frm, to, AgentUptimeDayBrief)
        item = QuarryUptimeSummaryOut(
            quarry_id=str(quarry.id),
            name=quarry.name,
            district_id=str(quarry.district_id),
            has_agent=bool(agent is not None and agent.token_issued_at is not None),
            totals=AgentUptimeTotals(
                covered_min=sum(d.covered_min for d in brief),
                online_min=sum(d.online_min for d in brief),
                net_down_min=sum(d.net_down_min for d in brief),
                server_down_min=sum(d.server_down_min for d in brief),
                agent_off_min=sum(d.agent_off_min for d in brief),
                pending_min=sum(d.pending_min for d in brief),
                outages=sum(d.outages for d in brief),
            ),
            last_outage=last_outage,
            days=brief,
        )
        if agent is not None:
            item.is_active = agent.is_active
            item.online = bool(agent.is_active and agent.is_online)
            item.last_seen_at = agent.last_seen_at
            item.agent_version = agent.agent_version or ""
            item.route = agent.route or ""
        out.append(item)
    return out


@router.post("/quarries/{quarry_id}/agent/token", response_model=AgentStatusOut)
async def create_agent_token(quarry_id: UUID, user: CurrentUser, db: DbDep, _a: AdminDep):
    """Token berish yoki qayta generatsiya qilish — eski token darhol o'ladi."""
    quarry = await _quarry_in_scope(db, user, quarry_id)
    agent = await issue_token(db, quarry_id)
    return await _status_out(db, quarry, agent, with_token=True)


@router.delete("/quarries/{quarry_id}/agent/token", response_model=AgentStatusOut)
async def delete_agent_token(quarry_id: UUID, user: CurrentUser, db: DbDep, _a: AdminDep):
    """Tokenni bekor qilish (§2.2) — agent so'rovlari 401 ola boshlaydi."""
    quarry = await _quarry_in_scope(db, user, quarry_id)
    agent = await get_agent(db, quarry_id)
    if agent is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Bu karyerda agent yo'q")
    await revoke_token(db, agent)
    return await _status_out(db, quarry, agent, with_token=True)


@router.put("/quarries/{quarry_id}/agent/config", response_model=AgentStatusOut)
async def update_agent_config(
    quarry_id: UUID, body: AgentConfigUpdate, user: CurrentUser, db: DbDep, _a: AdminDep
):
    """Masofadan sozlash — agent keyingi config so'rovida (≤60s) qabul qiladi."""
    quarry = await _quarry_in_scope(db, user, quarry_id)
    agent = await get_agent(db, quarry_id)
    if agent is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "Avval agent tokenini bering"
        )
    for field, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(agent, field, value)
    await db.commit()
    await db.refresh(agent)
    return await _status_out(db, quarry, agent, with_token=True)


@router.get("/live-snapshot/{quarry_id}/{camera_id}", response_class=Response)
async def live_snapshot(
    quarry_id: UUID, camera_id: str, user: CurrentUser, db: DbDep
) -> Response:
    """Snapshot rejimidagi oxirgi kadr (doc §3.4). Sayt har 2-3 soniyada
    so'raydi, shuning uchun keshlanmaydi."""
    await _quarry_in_scope(db, user, quarry_id)
    snap = get_snapshot(str(quarry_id), camera_id)
    if snap is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Kadr yo'q")
    return Response(
        content=snap.data,
        media_type=snap.content_type,
        headers={
            "Cache-Control": "no-store",
            # Sayt kadr necha soniyalik ekanini ko'rsatishi uchun.
            "X-Snapshot-Age": str(int(snap.age_seconds)),
            "X-Snapshot-Fresh": "1" if snap.is_fresh else "0",
        },
    )
