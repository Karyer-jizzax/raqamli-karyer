"""Tarozi punkti agenti DTO'lari — doc.txt §3 sxemalari."""

from datetime import date as Day
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

VideoQuality = Literal["auto", "snapshot", "low", "medium", "high"]


class AgentEventIn(BaseModel):
    """`POST /api/agent/events` dagi `event` JSON qismi (doc §3.1)."""

    event_id: str
    occurred_at: datetime
    weight_kg: float
    weight_stable: bool = True
    scale: str = ""
    camera_id: str | None = None
    # ANPR yo'q — operator saytda videoni ko'rib qo'lda kiritadi (doc §3.1).
    vehicle_number: str | None = None
    agent_version: str = ""
    # Ixtiyoriy: karyerda bir nechta mahsulot bo'lsa agent qaysi biri ekanini
    # bilsa yuboradi; bilmasa backend karyer ro'yxatidan hal qiladi.
    material_id: str | None = None


class AgentCameraState(BaseModel):
    id: str
    ok: bool = True


class AgentHeartbeatIn(BaseModel):
    """`POST /api/agent/heartbeat` (doc §3.3)."""

    agent_version: str = ""
    scale_ok: bool = False
    cameras: list[AgentCameraState] = []
    queue_size: int = 0
    upload_kbps_avg: int = 0
    live_streaming: bool = False
    current_quality: str = ""
    # "primary" | "fallback" — agent qaysi yo'ldan kelyapti (karyer-local endpoints.py)
    route: str = ""
    # Kunlik onlayn/oflayn statistikasi (karyer-local API.md §9). Xom holda
    # qabul qilinadi va har bir kun alohida tekshiriladi: bitta buzuq kun
    # butun heartbeat'ni 422 qilib, agentni "oflayn" ko'rsatib qo'ymasin.
    uptime: list[Any] = []


UptimeReason = Literal["internet", "server", "off"]


class AgentOutage(BaseModel):
    """Bitta uzilish oralig'i: `from`/`to` — HH:MM (UTC+5)."""

    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from", max_length=5)
    to: str = Field(max_length=5)
    min: int = Field(ge=0, le=1440)
    reason: UptimeReason


class AgentUptimeDayIn(BaseModel):
    """Heartbeat'dagi `uptime[]` elementi."""

    date: Day
    covered_min: int = Field(ge=0, le=1440)
    online_min: int = Field(ge=0, le=1440)
    net_down_min: int = Field(ge=0, le=1440)
    server_down_min: int = Field(ge=0, le=1440)
    agent_off_min: int = Field(ge=0, le=1440)
    outages: list[AgentOutage] = []


class AgentUptimeDayOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    date: Day
    covered_min: int
    online_min: int
    net_down_min: int
    server_down_min: int
    agent_off_min: int
    # Agent hozir oflayn: oxirgi heartbeat'dan beri, sababi hali noma'lum.
    pending_min: int = 0
    outages: list[dict] = []

    @field_validator("outages", mode="before")
    @classmethod
    def _none_is_empty(cls, value: object) -> object:
        return [] if value is None else value


class AgentUptimeTotals(BaseModel):
    covered_min: int = 0
    online_min: int = 0
    net_down_min: int = 0
    server_down_min: int = 0
    agent_off_min: int = 0
    pending_min: int = 0
    outages: int = 0


class AgentUptimeOut(BaseModel):
    """Karyer sahifasidagi "Onlayn/oflayn" jadvali — kunlar yangidan eskiga."""

    days: list[AgentUptimeDayOut] = []
    totals: AgentUptimeTotals = AgentUptimeTotals()


class AgentUptimeDayBrief(BaseModel):
    """Kunlik yig'indi, uzilish oraliqlarisiz — umumiy sahifadagi kun
    kataklari uchun (oraliqlar karyer ochilganda alohida so'raladi)."""

    date: Day
    covered_min: int
    online_min: int
    net_down_min: int
    server_down_min: int
    agent_off_min: int
    pending_min: int = 0
    outages: int = 0


class AgentLastOutage(BaseModel):
    """Davrdagi eng so'nggi uzilish — "qachondan beri onlayn" savoliga javob."""

    date: Day
    from_: str = Field(serialization_alias="from")
    to: str
    min: int
    reason: str


class QuarryUptimeSummaryOut(BaseModel):
    """"Aloqa holati" sahifasidagi bitta karyer qatori.

    Ikki manba birlashadi: hozirgi holat (`online`, `last_seen_at`) — server
    o'zi ko'rgan heartbeat'dan; davrdagi daqiqalar va sabablar — agent
    yuborgan `uptime`dan (karyer-local API.md §9). Agent oflayn paytda
    `uptime` kelmaydi, shuning uchun "hozir qancha vaqtdan beri oflayn"
    faqat `last_seen_at` dan hisoblanadi."""

    quarry_id: str
    name: str
    district_id: str
    has_agent: bool
    is_active: bool = False
    online: bool = False
    last_seen_at: datetime | None = None
    agent_version: str = ""
    route: str = ""
    totals: AgentUptimeTotals = AgentUptimeTotals()
    last_outage: AgentLastOutage | None = None
    days: list[AgentUptimeDayBrief] = []


class AgentConfigUpdate(BaseModel):
    """Adminkadagi sozlash formasi (doc §3.2 maydonlari, hammasi ixtiyoriy)."""

    video_quality: VideoQuality | None = None
    quality_profiles_override: dict | None = None
    live_stream_enabled: bool | None = None
    event_pre_seconds: int | None = Field(default=None, ge=0, le=60)
    event_post_seconds: int | None = Field(default=None, ge=0, le=60)
    min_event_weight_kg: int | None = Field(default=None, ge=0, le=100_000)
    stable_seconds: int | None = Field(default=None, ge=1, le=60)
    heartbeat_interval_sec: int | None = Field(default=None, ge=10, le=3600)


class AgentConfigOut(BaseModel):
    video_quality: str
    quality_profiles_override: dict | None
    live_stream_enabled: bool
    event_pre_seconds: int
    event_post_seconds: int
    min_event_weight_kg: int
    stable_seconds: int
    heartbeat_interval_sec: int


class LiveStreamOut(BaseModel):
    """Bitta kamera uchun jonli ko'rish havolalari."""

    # Texnik identifikator: MediaMTX yo'li va snapshot kaliti shundan yasaladi.
    camera_id: str
    # Adminkada berilgan nom — sahifada ko'rinadigani. Kamera bazadan
    # topilmasa `camera_id` bilan bir xil bo'ladi.
    camera_name: str = ""
    # Kamera qaysi postda — sahifa kameralarni shu bo'yicha guruhlaydi va
    # filtrlaydi. Bazada topilmagan kameraga bo'sh.
    post_name: str = ""
    hls_url: str | None = None
    webrtc_url: str | None = None
    # Snapshot rejimida sayt shu manzilni har 2-3 soniyada yangilaydi.
    snapshot_url: str


class AgentStatusOut(BaseModel):
    """Karyer sahifasidagi agent kartasi (doc §2.2, §3.3, §3.5)."""

    model_config = ConfigDict(from_attributes=True)

    quarry_id: str
    # Karyerda tarozi bormi (adminkada belgilanadi). False bo'lsa `scale_ok`
    # ma'nosiz — sahifalar tarozi holatini umuman ko'rsatmaydi.
    has_scale: bool = True
    # Token faqat superadminga ko'rinadi — boshqa rollarda None.
    token: str | None = None
    token_issued_at: datetime | None = None
    revoked_at: datetime | None = None
    is_active: bool = False
    online: bool = False
    last_seen_at: datetime | None = None
    agent_version: str = ""
    scale_ok: bool = False
    cameras: list[AgentCameraState] = []
    queue_size: int = 0
    upload_kbps_avg: int = 0
    live_streaming: bool = False
    current_quality: str = ""
    # "fallback" — asosiy yo'l (ingest) yopiq, agent zaxira orqali ishlayapti
    route: str = ""
    config: AgentConfigOut | None = None
    # "hls" — MediaMTX oqimi bor; "snapshot" — JPEG kadr; "off" — jonli
    # ko'rinish yo'q (agent offline, o'chirilgan yoki kanal juda sekin).
    live_mode: Literal["hls", "snapshot", "off"] = "off"
    streams: list[LiveStreamOut] = []


class QuarryLiveStatusOut(BaseModel):
    """Bitta qatorli jonli holat — karyer tanlagichi uchun (havolalarsiz).

    Nega alohida sxema: inspektor o'nlab karyerli viloyatni ko'radi va sahifa
    ochilishida "qaysi birida kamera ishlayapti" degan savolga javob kerak.
    Har bir karyer uchun to'liq `AgentStatusOut` so'rash — o'nlab so'rov va
    kerak bo'lmagan token/config/streams. Bu yerda faqat nuqta rangi va son.

    `district_id` ataylab yo'q: sahifa karyerlar ro'yxatini baribir
    `/quarries` dan oladi (viloyat → tuman kaskadi shusiz ishlamaydi), ikkinchi
    nusxa faqat eskirardi. Qo'shilish `quarry_id` bo'yicha.
    """

    quarry_id: str
    name: str
    live_mode: Literal["hls", "snapshot", "off"] = "off"
    online: bool = False
    # Devorda nechta karta chiziladi — `AgentStatusOut.streams` bilan bir xil
    # qoidada sanaladi, aks holda tanlagichdagi son ekrandagidan farq qiladi.
    cameras_total: int = 0
    # None — agent kameralar haqida hech nima aytmagan: bu "noldasi ishlayapti"
    # emas, **noma'lum**. Ikkalasini bir xil ko'rsatish ishlaydigan karyerni
    # buzuqdek ko'rsatib qo'yardi.
    cameras_ok: int | None = None
