// Typed fetch wrapper. Generated OpenAPI types live in ./generated/schema.ts
// (regenerate with `pnpm --filter @karier/api-client generate` while backend runs).

import type { Role } from '@karier/types';

const API_BASE = (import.meta.env?.VITE_API_BASE as string | undefined) ?? '/api/v1';

// Media (photos/video) are served from the backend root at /media/... — not
// under the /api/v1 prefix. Resolve a stored url against the backend origin so
// it works whether API_BASE is same-origin ('/api/v1') or absolute.
const MEDIA_ORIGIN = (() => {
  try {
    return API_BASE.startsWith('http') ? new URL(API_BASE).origin : '';
  } catch {
    return '';
  }
})();

/** Turn a backend media path ('/media/x.jpg') into a browser-loadable URL. */
export const mediaUrl = (path: string | null | undefined): string =>
  !path ? '' : /^https?:\/\//.test(path) ? path : `${MEDIA_ORIGIN}${path}`;

const TOKEN_KEY = 'kk_access_token';
const REFRESH_KEY = 'kk_refresh_token';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export function getRefreshToken(): string | null {
  try {
    return localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

export function setRefreshToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(REFRESH_KEY, token);
    else localStorage.removeItem(REFRESH_KEY);
  } catch {
    /* ignore */
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Access tokens are short-lived (15 min). When one expires, a request gets a
// 401; we transparently exchange the long-lived refresh token for a fresh pair
// and retry once, so the user is not bounced to the login screen mid-session.
// Concurrent 401s share a single in-flight refresh to avoid a stampede.
let refreshInFlight: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;
  try {
    const resp = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!resp.ok) {
      // Refresh token itself is invalid/expired — session is truly over.
      setToken(null);
      setRefreshToken(null);
      return false;
    }
    const data = (await resp.json()) as TokenResponse;
    setToken(data.access_token);
    setRefreshToken(data.refresh_token);
    return true;
  } catch {
    return false;
  }
}

function ensureRefresh(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = refreshTokens().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const resp = await fetch(`${API_BASE}${path}`, { ...init, headers });

  // Try a one-shot token refresh on the first 401, then replay the request.
  if (resp.status === 401 && retry && getRefreshToken()) {
    const refreshed = await ensureRefresh();
    if (refreshed) return request<T>(path, init, false);
  }

  if (!resp.ok) {
    let detail = `Request failed: ${resp.status}`;
    try {
      const j = (await resp.json()) as { detail?: string };
      if (j.detail) detail = j.detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(resp.status, detail);
  }
  if (resp.status === 204) return undefined as T;
  return (await resp.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  del: (path: string) => request<void>(path, { method: 'DELETE' }),
};

// ── domain types (mirror backend schemas) ──────────────────────────────────
export interface AuthUserDto {
  id: string;
  username: string;
  email: string | null;
  full_name: string;
  role: Role;
  quarry_id: string | null;
  region_id: string | null;
  // Departament hisobi bitta tumanga bog'langan bo'lsa — o'sha tuman; bo'sh
  // bo'lsa hisob butun viloyatni ko'radi.
  district_id: string | null;
  // Returned by /users (management endpoints); absent on /auth/me.
  is_active?: boolean;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: AuthUserDto;
}

export interface District {
  id: string;
  region_id: string;
  name_uz_latn: string;
  name_uz_cyrl: string;
  name_ru: string;
  is_capital: boolean;
}

export interface Quarry {
  id: string;
  district_id: string;
  organization_id: string | null;
  name: string;
  code: string;
  status: string;
  /** Karyerda tarozi bormi (adminkada belgilanadi). `false` bo'lsa vazn, netto,
   * hajm va tarozi holati hech qayerda ko'rsatilmaydi. */
  has_scale: boolean;
  /** Karyer joylashuvi (WGS84). Ikkalasi birga keladi yoki ikkalasi `null`. */
  latitude: number | null;
  longitude: number | null;
}

export interface Material {
  id: string;
  default_density: number;
  density_min: number;
  density_max: number;
  is_tent: boolean;
  name_uz_latn: string;
  name_uz_cyrl: string;
  name_ru: string;
}

// ── endpoints ───────────────────────────────────────────────────────────────
export async function login(username: string, password: string): Promise<TokenResponse> {
  const res = await api.post<TokenResponse>('/auth/login', { username, password });
  setToken(res.access_token);
  setRefreshToken(res.refresh_token);
  return res;
}

export function getMe(): Promise<AuthUserDto> {
  return api.get<AuthUserDto>('/auth/me');
}

export function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return api.post<void>('/auth/change-password', {
    current_password: currentPassword,
    new_password: newPassword,
  });
}

export async function getHealth(): Promise<{ status: string }> {
  // /health lives at the backend root, not under /api/v1. MEDIA_ORIGIN is ''
  // in dev (vite proxies /health) and the absolute backend origin in production
  // (VITE_API_BASE is a full URL), so this resolves correctly in both.
  const resp = await fetch(`${MEDIA_ORIGIN}/health`);
  if (!resp.ok) throw new ApiError(resp.status, 'health failed');
  return (await resp.json()) as { status: string };
}

export const getMaterials = () => api.get<Material[]>('/materials');
export interface MaterialInput {
  // omitted on create → backend slugs it from name_uz_latn
  id?: string;
  default_density: number;
  density_min: number;
  density_max: number;
  is_tent?: boolean;
  name_uz_latn: string;
  name_uz_cyrl: string;
  name_ru: string;
}
export const createMaterial = (body: MaterialInput) => api.post<Material>('/materials', body);
export const updateMaterial = (id: string, body: Partial<Omit<MaterialInput, 'id'>>) =>
  api.patch<Material>(`/materials/${id}`, body);
export const deleteMaterial = (id: string) => api.del(`/materials/${id}`);
export const getQuarryMaterials = (quarryId: string) =>
  api.get<Material[]>(`/quarries/${quarryId}/materials`);
export const setQuarryMaterials = (quarryId: string, materialIds: string[]) =>
  api.put<Material[]>(`/quarries/${quarryId}/materials`, { material_ids: materialIds });
export const getDistricts = (regionId?: string) =>
  api.get<District[]>(`/districts${regionId ? `?region_id=${regionId}` : ''}`);
export interface EventRecord {
  id: string;
  quarry_id: string;
  plate_region: string;
  plate_number: string;
  model: string;
  direction: string;
  is_main: boolean;
  // Nuqtaning zanjirdagi o'rni. `is_main` shundan kelib chiqadi va eskirgan;
  // eski qatorlarda null bo'lishi mumkin.
  post_role: PostRole | null;
  occurred_at: string;
  material_id: string | null;
  density: number;
  weight_kg: number;
  volume_camera: number | null;
  volume_scale: number;
  volume_final: number;
  diff_pct: number | null;
  volume_confidence: number;
  // no_plate = ANPR raqamni o'qiy olmagan — operator qo'lda kiritadi
  status: 'confirm' | 'flagged' | 'inspect' | 'no_plate';
  owner_name: string;
  stir: string;
  image_urls: string[];
  video_url: string | null;
}

export interface EventInput {
  plate_region: string;
  plate_number: string;
  model: string;
  direction: string;
  material_id: string;
  density: number;
  weight_kg: number;
  owner_name: string;
  stir: string;
  // Which physical post/camera captured this event (falls back to the
  // quarry's first post/camera server-side if omitted).
  post_id?: string;
  camera_id?: string;
}

export const getEvents = () => api.get<EventRecord[]>('/events');
export const createEvent = (body: EventInput) => api.post<EventRecord>('/events', body);
// Manual plate fix for a "no_plate" event — the server re-links it to its trip.
export const updateEventPlate = (
  id: string,
  body: { plate_region: string; plate_number: string },
) => api.patch<EventRecord>(`/events/${id}/plate`, body);

// ── trips (qatnovlar) — kon exit → main enter → main exit chains, produced
// server-side by the ingest linker; the UI only reads them ────────────────────
export interface TripStage {
  event_id: string;
  occurred_at: string;
  image_urls: string[];
  video_url: string | null;
}

/** Chain nodes a trip can stop at, in travel order. Which of them a quarry
 *  actually has is its own configuration — see `Post.role`. */
export const TRIP_NODES = ['kon', 'drabilka', 'tarozi'] as const;
export type TripNode = (typeof TRIP_NODES)[number];

/** One stop with its place in the chain. The trips grid builds its columns
 *  from these, so a quarry with a drabilka needs no new field. */
export interface TripStop extends TripStage {
  node: TripNode;
  direction: 'enter' | 'exit';
  seq: number;
  // Tarozili tugunda o'lchangan vazn; drabilkada doim null.
  weight_kg: number | null;
}

export interface TripRecord {
  id: string;
  quarry_id: string;
  plate_region: string;
  plate_number: string;
  kind: 'karyer' | 'tashqi';
  // no_cargo = netto below the floor (staff car); incomplete = violation
  status: 'open' | 'done' | 'incomplete' | 'no_cargo';
  // derived progress from which checkpoints have fired (status chip)
  stage: 'karyerda' | 'yolda' | 'drabilkada' | 'zavodda' | 'yakunlandi' | 'chala' | 'yuk_emas';
  // scale = tarozida o'lchandi; count = zanjirda tarozi yo'q, qatnov sanaldi
  // (netto_kg null bo'lib qoladi va nol deb o'qilmasligi kerak)
  netto_source: 'scale' | 'count' | null;
  // Butun zanjir, tartib bilan. Quyidagi kon_*/main_* maydonlari shundan
  // hisoblanadi va faqat moslik uchun qoladi.
  stages: TripStop[];
  kon_enter_event_id: string | null;
  kon_exit_event_id: string | null;
  main_enter_event_id: string | null;
  main_exit_event_id: string | null;
  enter_weight_kg: number | null;
  exit_weight_kg: number | null;
  netto_kg: number | null;
  // netto (t) / material density (t/m³) — null until weighed
  volume_m3: number | null;
  started_at: string;
  completed_at: string | null;
  kon_enter_at: string | null;
  kon_exit_at: string | null;
  main_enter_at: string | null;
  main_exit_at: string | null;
  // per-stage media (linked events' snapshots + clip) for the detail modal
  kon_enter: TripStage | null;
  kon_exit: TripStage | null;
  main_enter: TripStage | null;
  main_exit: TripStage | null;
}

export interface TripParams {
  quarry_id?: string;
  plate?: string;
  status?: string;
  kind?: string;
  // 'true' → karyer darvozasidan nariga o'tgan qatnovlar (eski nomi main_only,
  // "zavodga yetganlar" — drabilkali karyerda zavod yo'q va u hammasini yashirardi)
  past_kon?: string;
  // eskirgan alias
  main_only?: string;
  limit?: string;
  offset?: string;
}

export const getTrips = (params: TripParams = {}) => {
  const q = new URLSearchParams(
    Object.fromEntries(Object.entries(params).filter(([, v]) => !!v)) as Record<string, string>,
  ).toString();
  return api.get<TripRecord[]>(`/trips${q ? `?${q}` : ''}`);
};

// ── yuk xati (waybill) — the printable cargo document for one trip. Derived
// server-side from the trip, so there is nothing to create: the same trip
// always yields the same number. The QR on it opens the parolsiz page below.
export interface WaybillWeighing {
  at: string | null;
  weight_kg: number | null;
}

export interface WaybillDocument {
  number: string;
  verification_code: string;
  issued_at: string;
  // the parolsiz page this document's QR points at
  public_url: string;
  // inline <svg>, injected as-is (backend-generated, never user input)
  qr_svg: string;

  trip_id: string;
  organization_name: string;
  quarry_name: string;
  district_name_uz_latn: string;
  region_name_uz_latn: string;

  plate_region: string;
  plate_number: string;
  kind: TripRecord['kind'];
  status: TripRecord['status'];
  stage: TripRecord['stage'];

  enter: WaybillWeighing;
  exit: WaybillWeighing;
  netto_kg: number | null;
  // count = zanjirda tarozi yo'q (drabilka) — hujjatda vazn o'rniga
  // "o'lchanmagan" yoziladi, bo'sh 0 emas.
  netto_source?: 'scale' | 'count' | null;
  volume_m3: number | null;
}

// The two web apps live on different domains, so the one printing the waybill
// is the only one that knows where its QR should send a scanner. The backend
// only honours an origin it already trusts through CORS.
const publicBase = () => (typeof window === 'undefined' ? '' : window.location.origin);

const waybillQuery = () => `?public_base=${encodeURIComponent(publicBase())}`;

export const getTripWaybill = (tripId: string) =>
  api.get<WaybillDocument>(`/trips/${tripId}/waybill${waybillQuery()}`);

/** Parolsiz — what a scanned QR resolves to; no token required. */
export const getPublicWaybill = (tripId: string) =>
  api.get<WaybillDocument>(`/public/waybill/${tripId}${waybillQuery()}`);

// ── runtime settings (superadmin, web-main) ─────────────────────────────────
// Trip rules: netto floor (kg) below which a trip is "no_cargo", the
// open-timeout (hours) after which a stuck scale trip becomes a violation,
// and the link window (hours) within which kon exit → main enter chains
// (beyond it the factory event opens a separate "tashqi"/sotuv trip).
export interface TripRules {
  trip_min_netto_kg: number;
  trip_open_timeout_hours: number;
  trip_link_window_hours: number;
}
export const getTripRules = () => api.get<TripRules>('/settings/trip-rules');
export const updateTripRules = (body: TripRules) =>
  api.put<TripRules>('/settings/trip-rules', body);

// ── scale (tarozi) ───────────────────────────────────────────────────────────
export interface ScaleReading {
  weight_kg: number;
}
export const getScaleReading = (plateRegion: string, plateNumber: string) =>
  api.get<ScaleReading>(
    `/scale/reading?plate_region=${encodeURIComponent(plateRegion)}&plate_number=${encodeURIComponent(plateNumber)}`,
  );

// ── video / AI detection (plate + material recognition only — weight comes
// from the scale, not the camera) ───────────────────────────────────────────
export interface Detection {
  plate_region: string;
  plate_number: string;
  model: string;
  material_id: string;
  bbox: number[]; // [x, y, w, h] normalized 0..1
  plate_confidence: number;
  type_confidence: number;
}

export interface AnalyzeResponse {
  detection: Detection;
  media_id: string | null;
  media_url: string | null;
}

async function postForm<T>(
  path: string,
  file: File | null,
  fields: Record<string, string | undefined> = {},
): Promise<T> {
  const token = getToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const fd = new FormData();
  if (file) fd.append('file', file);
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) fd.append(key, value);
  }
  const resp = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: fd });
  if (!resp.ok) throw new ApiError(resp.status, `Request failed: ${resp.status}`);
  return (await resp.json()) as T;
}

export const analyzeFrame = (file: File | null) =>
  postForm<AnalyzeResponse>('/video/analyze', file);
export const ingestFrame = (file: File | null, refs: { postId?: string; cameraId?: string } = {}) =>
  postForm<{ event: EventRecord; detection: Detection; media_url: string | null }>(
    '/video/ingest',
    file,
    { post_id: refs.postId, camera_id: refs.cameraId },
  );

// ── stats / geo (department) ────────────────────────────────────────────────
export interface Overview {
  quarries: number;
  districts: number;
  cameras: number;
  cameras_active: number;
  cameras_inactive: number;
  organizations: number;
  events: number;
  total_volume: number;
  avg_confidence: number;
  // Yakunlangan qatnovlar: tarozida o'lchangan va faqat sanalgan
  // (drabilkali karyerda tarozi yo'q). Sanalganlarning hajmi yo'q —
  // `total_volume`ga qo'shilmaydi, shuning uchun alohida ko'rsatiladi.
  trips_weighed: number;
  trips_counted: number;
}

export interface QuarryStats {
  events: number;
  trucks: number;
  volume: number;
  unidentified: number;
  trips_weighed: number;
  trips_counted: number;
  cameras: number;
  cameras_active: number;
  cameras_inactive: number;
  last_event_at: string | null;
}

export interface CargoPost {
  id: string;
  code: string;
  name: string;
  events: number;
  trucks: number;
  cameras: number;
  cameras_active: number;
  quarry_id: string;
  quarry_name: string;
  org_id: string | null;
  org_name: string | null;
}

export interface CargoQuarryRow {
  id: string;
  name: string;
  count: number;
  volume: number;
}

export interface DistrictCargo {
  trucks_total: number;
  unidentified: number;
  posts: CargoPost[];
  quarries: CargoQuarryRow[];
  last_event_at: string | null;
}

export interface DateRangeParams {
  date_from?: string; // YYYY-MM-DD
  date_to?: string;
}

export interface DistrictGeo {
  id: string;
  name_uz_latn: string;
  name_uz_cyrl: string;
  name_ru: string;
  is_capital: boolean;
  svg_path: string | null;
  center_x: number | null;
  center_y: number | null;
  quarry_count: number;
  event_count: number;
}

export interface RegionGeo {
  region_id: string;
  view_height: number;
  districts: DistrictGeo[];
}

export interface M1Row {
  id: string;
  quarry_id: string;
  post_code: string | null;
  camera_label: string | null;
  plate_region: string;
  plate_number: string;
  model: string;
  vtype: string;
  direction: string;
  is_main: boolean;
  post_role: PostRole | null;
  occurred_at: string;
  material_id: string | null;
  weight_kg: number;
  density: number;
  volume_final: number;
  volume_confidence: number;
  material_confidence: number;
  stir: string;
  owner_name: string;
  status: 'confirm' | 'flagged' | 'inspect' | 'no_plate';
  // Hodisa manbasi: local (ANPR server) | agent (tarozi punkti) | manual
  source?: string;
  image_urls: string[];
  video_url: string | null;
  // Agent hodisasining klipi hali yuklanmoqda (doc.txt §3.1a)
  video_pending?: boolean;
}

export interface M1Response {
  rows: M1Row[];
  total_count: number;
  total_volume: number;
}

export interface DynamicsBucket {
  month: number;
  total: number;
  confirmed: number;
  detection_pct: number;
}

export interface DynamicsResponse {
  year: number;
  buckets: DynamicsBucket[];
  total_events: number;
  avg_detection: number;
}

export interface Region {
  id: string;
  name_uz_latn: string;
  name_uz_cyrl: string;
  name_ru: string;
}

export interface ProtocolDocument {
  protocol: {
    id: string;
    event_id: string;
    number: string;
    verification_code: string;
    qr_payload: string;
    inspector_name: string;
    operator_name: string;
    driver_name: string;
    normative_basis: string;
    issued_at: string;
  };
  event: EventRecord & {
    length_m: number;
    width_m: number;
    height_m: number;
  };
  qr_svg: string;
  quarry_name: string;
  district_name_uz_latn: string;
  region_name_uz_latn: string;
  material_name_uz_latn: string | null;
  organization: string;
}

export interface ReportRow {
  key: string;
  count: number;
  volume: number;
}
export interface ReportResponse {
  report: string;
  dimension: string;
  rows: ReportRow[];
}

export const createProtocol = (
  eventId: string,
  signatures: { inspector_name?: string; operator_name?: string; driver_name?: string } = {},
) => api.post<ProtocolDocument>(`/events/${eventId}/protocol`, signatures);
export const getEventProtocol = (eventId: string) =>
  api.get<ProtocolDocument>(`/events/${eventId}/protocol`);
export interface ReportParams extends DateRangeParams {
  district_id?: string;
}
export const getReport = (n: number, params: ReportParams = {}) =>
  api.get<ReportResponse>(`/stats/reports/${n}${dateRangeQuery(params)}`);

export const getRegions = () => api.get<Region[]>('/regions');
export const getRegionGeo = (regionId: string) => api.get<RegionGeo>(`/regions/${regionId}/geo`);

// ── region / district CRUD (superadmin) ──────────────────────────────────────
export interface RegionInput {
  name_uz_latn: string;
  name_uz_cyrl: string;
  name_ru: string;
}
export const createRegion = (body: RegionInput) => api.post<Region>('/regions', body);
export const updateRegion = (id: string, body: Partial<RegionInput>) =>
  api.patch<Region>(`/regions/${id}`, body);
export const deleteRegion = (id: string) => api.del(`/regions/${id}`);

export interface DistrictInput {
  region_id: string;
  name_uz_latn: string;
  name_uz_cyrl: string;
  name_ru: string;
  is_capital?: boolean;
}
export const createDistrict = (body: DistrictInput) => api.post<District>('/districts', body);
export const updateDistrict = (id: string, body: Partial<DistrictInput>) =>
  api.patch<District>(`/districts/${id}`, body);
export const deleteDistrict = (id: string) => api.del(`/districts/${id}`);
export const getOverview = (
  params: { region_id?: string; district_id?: string; year?: string; month?: string } = {},
) => {
  const q = new URLSearchParams(params as Record<string, string>).toString();
  return api.get<Overview>(`/stats/overview${q ? `?${q}` : ''}`);
};
export const getDynamics = (params: { year?: number; district_id?: string } = {}) => {
  const q = new URLSearchParams(
    Object.fromEntries(
      Object.entries(params)
        .filter(([, v]) => v != null)
        .map(([k, v]) => [k, String(v)]),
    ),
  ).toString();
  return api.get<DynamicsResponse>(`/stats/dynamics${q ? `?${q}` : ''}`);
};
export const getM1 = (params: Record<string, string> = {}) => {
  const q = new URLSearchParams(params).toString();
  return api.get<M1Response>(`/stats/m1${q ? `?${q}` : ''}`);
};

const dateRangeQuery = (params: DateRangeParams): string => {
  const q = new URLSearchParams(
    Object.fromEntries(Object.entries(params).filter(([, v]) => !!v)) as Record<string, string>,
  ).toString();
  return q ? `?${q}` : '';
};

export const getQuarryStats = (quarryId: string, params: DateRangeParams = {}) =>
  api.get<QuarryStats>(`/stats/quarries/${quarryId}${dateRangeQuery(params)}`);
export const getDistrictCargo = (districtId: string, params: DateRangeParams = {}) =>
  api.get<DistrictCargo>(`/stats/districts/${districtId}/cargo${dateRangeQuery(params)}`);

// ── posts / cameras (superadmin — physical camera topology per quarry) ──────
// A post is one checkpoint; `role` says where it sits in the trip chain. Each
// post's pole carries cameras: `plate` (ANPR) and `record` (evidentiary video
// — does not measure volume).
//
// Typical quarry: a `kon` gate + a `tarozi` (factory weighbridge). A quarry
// whose control point stands at the crusher has `drabilka` instead — no scale
// there, so those passes are counted, not weighed.
export const POST_ROLES = ['kon', 'kon_kirish', 'kon_chiqish', 'tarozi', 'drabilka'] as const;
export type PostRole = (typeof POST_ROLES)[number];
export type PostDirection = 'enter' | 'exit';
export interface Post {
  id: string;
  quarry_id: string;
  code: string;
  name: string;
  // null = rol belgilanmagan: hodisa turi eskicha, local server yuborgan
  // `is_main` bo'yicha aniqlanadi.
  role: PostRole | null;
  // Kamera yo'nalishni o'lchay olmaganda majburlanadigan yo'nalish.
  default_direction: PostDirection | null;
  // Navbatdagi takror kadr shu oyna ichida yangi hodisa yaratmaydi (0 = o'chiq).
  debounce_seconds: number;
}
export interface PostInput {
  code: string;
  name: string;
  role?: PostRole | null;
  default_direction?: PostDirection | null;
  debounce_seconds?: number;
}
export type CameraKind = 'plate' | 'record';
export type CameraBrand = 'dahua' | 'hikvision';
export interface Camera {
  id: string;
  post_id: string;
  code: string;
  name: string;
  kind: CameraKind;
  stream_url: string | null;
  is_active: boolean;
  brand: CameraBrand;
  ip: string | null;
  login: string | null;
  password: string | null;
}
export interface CameraInput {
  code: string;
  name: string;
  kind?: CameraKind;
  stream_url?: string | null;
  brand?: CameraBrand;
  ip?: string | null;
  login?: string | null;
  password?: string | null;
}
export const getQuarryPosts = (quarryId: string) => api.get<Post[]>(`/quarries/${quarryId}/posts`);
export const createPost = (quarryId: string, body: PostInput) =>
  api.post<Post>(`/quarries/${quarryId}/posts`, body);
export const updatePost = (id: string, body: Partial<PostInput>) =>
  api.patch<Post>(`/posts/${id}`, body);
export const deletePost = (id: string) => api.del(`/posts/${id}`);

export const getPostCameras = (postId: string) => api.get<Camera[]>(`/posts/${postId}/cameras`);
export const createCamera = (postId: string, body: CameraInput) =>
  api.post<Camera>(`/posts/${postId}/cameras`, body);
export const updateCamera = (
  id: string,
  body: Partial<
    Pick<Camera, 'name' | 'stream_url' | 'is_active' | 'brand' | 'ip' | 'login' | 'password'>
  >,
) => api.patch<Camera>(`/cameras/${id}`, body);
export const deleteCamera = (id: string) => api.del(`/cameras/${id}`);

// ── local-server provisioning (superadmin) ──────────────────────────────────
// One paste-able token the quarry local server exchanges at
// GET /api/local/config for its full configuration (quarry code, ingest
// api_key, expected camera names) — no manual copying.
export interface ProvisionToken {
  token: string;
  expires_hours: number;
  quarry_code: string;
}
export const createProvisionToken = (quarryId: string) =>
  api.post<ProvisionToken>(`/quarries/${quarryId}/provision-token`, {
    // The public backend origin the local server should call. MEDIA_ORIGIN is
    // '' when API_BASE is same-origin — fall back to the page origin.
    server_url: MEDIA_ORIGIN || window.location.origin,
  });

// ── tarozi punkti agenti (doc.txt) ──────────────────────────────────────────
// Karyerdagi local dastur: tarozi + kamera. Token bilan ulanadi, sozlamasini
// serverdan o'qiydi va har 60s holat yuboradi — shu holat karyer sahifasida
// ko'rinadi. Token faqat superadminga qaytariladi (boshqa rollarda null).
export type AgentVideoQuality = 'auto' | 'snapshot' | 'low' | 'medium' | 'high';

export interface AgentConfig {
  video_quality: AgentVideoQuality;
  quality_profiles_override: Record<string, unknown> | null;
  live_stream_enabled: boolean;
  event_pre_seconds: number;
  event_post_seconds: number;
  min_event_weight_kg: number;
  stable_seconds: number;
  heartbeat_interval_sec: number;
}

export interface AgentStream {
  // Texnik identifikator (MediaMTX yo'li / snapshot kaliti) — ekranda emas,
  // faqat ichkarida ishlatiladi. Ko'rsatish uchun `camera_name`.
  camera_id: string;
  // Adminkada (web-main) berilgan nom; kamera bazadan topilmasa — `camera_id`.
  camera_name: string;
  // Kamera qaysi postda; sahifa kameralarni shu bo'yicha guruhlaydi.
  post_name: string;
  hls_url: string | null;
  webrtc_url: string | null;
  // Snapshot rejimida sahifa shu manzilni har 2-3 soniyada yangilaydi.
  snapshot_url: string;
}

export interface AgentStatus {
  quarry_id: string;
  /** Karyerda tarozi bormi — `false` bo'lsa `scale_ok` ma'nosiz. */
  has_scale: boolean;
  token: string | null;
  token_issued_at: string | null;
  revoked_at: string | null;
  is_active: boolean;
  online: boolean;
  last_seen_at: string | null;
  agent_version: string;
  scale_ok: boolean;
  cameras: { id: string; ok: boolean }[];
  queue_size: number;
  upload_kbps_avg: number;
  live_streaming: boolean;
  current_quality: string;
  /** "fallback" — asosiy yo'l (ingest) yopiq, agent Cloudflare orqali ishlayapti:
   * ma'lumot keladi, lekin jonli video ishlamaydi. */
  route: 'primary' | 'fallback' | '';
  config: AgentConfig | null;
  live_mode: 'hls' | 'snapshot' | 'off';
  streams: AgentStream[];
}

/** Karyer tanlagichidagi bitta qator — havolalarsiz, faqat "tirikmi va nechta".
 *
 * `cameras_ok` `null` bo'lishi mumkin: agent kameralar haqida hech nima
 * aytmagan. Bu "nolta ishlayapti" emas, **noma'lum** — ikkalasini bir xil
 * ko'rsatish ishlayotgan karyerni buzuqdek chizib qo'yardi. */
export interface QuarryLiveStatus {
  quarry_id: string;
  name: string;
  live_mode: 'hls' | 'snapshot' | 'off';
  online: boolean;
  cameras_total: number;
  cameras_ok: number | null;
}

/** Ko'rish huquqi bor hamma karyerning jonli holati — bitta so'rovda.
 *
 * Yo'l `/quarries/...` ostida emas: serverda u `GET /quarries/{id}` shabloniga
 * tushib ketardi. */
export const getQuarriesLiveStatus = () => api.get<QuarryLiveStatus[]>('/live-status');

export const getQuarryAgent = (quarryId: string) =>
  api.get<AgentStatus>(`/quarries/${quarryId}/agent`);
export const createAgentToken = (quarryId: string) =>
  api.post<AgentStatus>(`/quarries/${quarryId}/agent/token`);
export const revokeAgentToken = (quarryId: string) => api.del(`/quarries/${quarryId}/agent/token`);
export const updateAgentConfig = (quarryId: string, body: Partial<AgentConfig>) =>
  api.put<AgentStatus>(`/quarries/${quarryId}/agent/config`, body);

/** Uzilish sababi: internet yo'q, server javob bermadi yoki kompyuter o'chiq. */
export type UptimeReason = 'internet' | 'server' | 'off';

export interface UptimeOutage {
  from: string; // HH:MM, UTC+5
  to: string;
  min: number;
  reason: UptimeReason;
}

/** Bir kunlik onlayn/oflayn statistikasi — agent heartbeat'da yuboradi
 * (karyer-local API.md §9). `online + net_down + server_down + agent_off =
 * covered`; bugungi kun uchun `covered` hozirgacha o'tgan daqiqalar. */
export interface UptimeDay {
  date: string; // YYYY-MM-DD
  covered_min: number;
  online_min: number;
  net_down_min: number;
  server_down_min: number;
  agent_off_min: number;
  /** Agent hozir oflayn: oxirgi aloqadan beri, sababi hali noma'lum (server qo'shadi). */
  pending_min?: number;
  outages: UptimeOutage[];
}

export interface AgentUptime {
  days: UptimeDay[]; // yangidan eskiga
  totals: Omit<UptimeDay, 'date' | 'outages'> & { outages: number };
}

export const getQuarryUptime = (quarryId: string, params: DateRangeParams = {}) =>
  api.get<AgentUptime>(`/quarries/${quarryId}/agent/uptime${dateRangeQuery(params)}`);

/** "Aloqa holati" sahifasidagi bitta karyer: hozirgi holat (server ko'rgan
 * heartbeat) + davrdagi kunlik yig'indi (agent yuborgan `uptime`). */
export interface QuarryUptimeSummary {
  quarry_id: string;
  name: string;
  district_id: string;
  has_agent: boolean;
  is_active: boolean;
  online: boolean;
  last_seen_at: string | null;
  agent_version: string;
  route: string;
  totals: AgentUptime['totals'];
  /** Davrdagi eng so'nggi uzilish — "qachondan beri onlayn". */
  last_outage: (UptimeOutage & { date: string }) | null;
  days: (Omit<UptimeDay, 'outages'> & { outages: number })[]; // yangidan eskiga
}

/** Ko'rish huquqi bor hamma karyerning onlayn/oflayn statistikasi. */
export const getUptimeSummary = (params: DateRangeParams = {}) =>
  api.get<QuarryUptimeSummary[]>(`/agents/uptime${dateRangeQuery(params)}`);

export interface LiveSnapshot {
  blob: Blob;
  /** Kadr necha soniyalik — server `X-Snapshot-Age`da aytadi. */
  ageSeconds: number;
  /** Server hisobicha kadr hali yangimi (`X-Snapshot-Fresh`). */
  fresh: boolean;
}

/** Jonli kadrni olish (snapshot rejimi).
 *
 * `<img src>` sarlavha yubora olmaydi, kadr esa autentifikatsiya talab qiladi —
 * shuning uchun blob sifatida olib, `URL.createObjectURL` bilan ko'rsatiladi.
 *
 * Yoshi ham qaytariladi: agent uzilib qolsa server oxirgi kadrni qaytaraverdi
 * va ekranda muzlagan rasm turardi — hech kim uni eskirganini bilmasdi. */
export async function fetchLiveSnapshot(path: string): Promise<LiveSnapshot> {
  const token = getToken();
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const resp = await fetch(`${MEDIA_ORIGIN}${path}`, { headers, cache: 'no-store' });
  if (!resp.ok) throw new ApiError(resp.status, `Kadr yo'q: ${resp.status}`);
  // Sarlavha yo'q bo'lsa "yangi" deb hisoblaymiz: eski serverga qarshi
  // ishlaganda har kadrni eskirgan deb belgilash aniqlikdan ko'ra shovqin.
  return {
    blob: await resp.blob(),
    ageSeconds: Number(resp.headers.get('X-Snapshot-Age') ?? 0) || 0,
    fresh: resp.headers.get('X-Snapshot-Fresh') !== '0',
  };
}

export const getQuarries = () => api.get<Quarry[]>('/quarries');
export interface QuarryCreateInput {
  district_id: string;
  name: string;
  code: string;
  has_scale?: boolean;
  latitude?: number | null;
  longitude?: number | null;
}

/** `latitude`/`longitude` birga yuboriladi; ikkalasi `null` — joylashuvni o'chirish. */
export interface QuarryUpdateInput {
  name?: string;
  status?: 'active' | 'suspended';
  has_scale?: boolean;
  latitude?: number | null;
  longitude?: number | null;
}

export const createQuarry = (body: QuarryCreateInput) => api.post<Quarry>('/quarries', body);
export const updateQuarry = (id: string, body: QuarryUpdateInput) =>
  api.patch<Quarry>(`/quarries/${id}`, body);
export const deleteQuarry = (id: string) => api.del(`/quarries/${id}`);

// ── users (superadmin) ───────────────────────────────────────────────────────
export interface UserCreateInput {
  username: string;
  password: string;
  full_name?: string;
  email?: string | null;
  role?: Role;
  quarry_id?: string | null;
  region_id?: string | null;
  district_id?: string | null;
}
export const createUser = (body: UserCreateInput) => api.post<AuthUserDto>('/users', body);
export const getUsers = (params: { quarry_id?: string } = {}) => {
  const q = new URLSearchParams(params as Record<string, string>).toString();
  return api.get<AuthUserDto[]>(`/users${q ? `?${q}` : ''}`);
};
export interface UserUpdateInput {
  username?: string;
  full_name?: string;
  email?: string | null;
  password?: string;
  is_active?: boolean;
  region_id?: string | null;
  quarry_id?: string | null;
  district_id?: string | null;
}
export const updateUser = (id: string, body: UserUpdateInput) =>
  api.patch<AuthUserDto>(`/users/${id}`, body);
export const deleteUser = (id: string) => api.del(`/users/${id}`);
