import {
  ApiError,
  type District,
  type Quarry,
  useCreateQuarry,
  useCreateUser,
  useDeleteQuarry,
  useDistricts,
  useMaterials,
  useQuarries,
  useProvisionToken,
  useQuarryMaterials,
  useSetQuarryMaterials,
  useUpdateQuarry,
  useUpdateUser,
  useUsers,
} from '@karier/api-client';
import { useTranslation } from '@karier/i18n';
import {
  cn,
  getPaginationRange,
  Input,
  Label,
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  type LatLng,
  latLngOf,
  LocationField,
  LocationDialog,
  PasswordInput,
  ScaleBadge,
  ScaleChoice,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  UiButton as Button,
} from '@karier/ui';
import {
  CameraIcon,
  KeyRoundIcon,
  MapPinIcon,
  PackageIcon,
  PencilIcon,
  PlusIcon,
  RadioIcon,
  SearchIcon,
  Trash2Icon,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';

import {
  CountPill,
  districtName,
  Eyebrow,
  Field,
  ModalForm,
  ROW_ACTION,
  ROW_ACTION_DANGER,
  slugCode,
  StatusDot,
  TH,
} from '../shared';
import { QuarryAgentModal } from './QuarryAgent';
import { QuarryPostsModal } from './QuarryPosts';

function NewQuarryModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { data: districts } = useDistricts();
  const create = useCreateQuarry();
  const createUser = useCreateUser();
  const [name, setName] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [districtId, setDistrictId] = useState('');
  // Aksariyat karyerlarda tarozi yo'q — standart shu, kerak bo'lsa bir bosishda.
  const [hasScale, setHasScale] = useState(false);
  const [location, setLocation] = useState<LatLng | null | 'invalid'>(null);
  const [err, setErr] = useState('');

  const pending = create.isPending || createUser.isPending;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    const district = districts?.find((d) => d.id === districtId) ?? districts?.[0];
    if (!district) {
      setErr('Tuman tanlang');
      return;
    }
    if (location === 'invalid') {
      setErr(t('loc_invalid'));
      return;
    }
    try {
      const code = `${slugCode(name)}-Q${Date.now().toString().slice(-5)}`;
      const quarry = await create.mutateAsync({
        name,
        code,
        district_id: district.id,
        has_scale: hasScale,
        latitude: location?.lat ?? null,
        longitude: location?.lng ?? null,
      });
      await createUser.mutateAsync({
        username: login,
        password,
        full_name: name,
        role: 'operator',
        quarry_id: quarry.id,
      });
      onClose();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Error');
    }
  }

  return (
    <ModalForm
      title={t('q_add')}
      onClose={onClose}
      onSubmit={onSubmit}
      err={err}
      pending={pending}
      submitLabel={t('q_create')}
    >
      <Field label={t('q_name')} value={name} onChange={setName} />
      <Field label={t('q_login')} value={login} onChange={setLogin} autoComplete="off" />
      <Field
        label={t('q_password')}
        value={password}
        onChange={setPassword}
        type="password"
        autoComplete="new-password"
      />
      <div className="grid gap-1.5">
        <Label>{t('q_district')}</Label>
        <Select value={districtId} onValueChange={setDistrictId}>
          <SelectTrigger>
            <SelectValue placeholder={t('q_district')} />
          </SelectTrigger>
          <SelectContent>
            {districts?.map((d) => (
              <SelectItem key={d.id} value={d.id}>
                {districtName(d)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <ScaleChoice value={hasScale} onChange={setHasScale} disabled={pending} />
      <LocationField initial={null} onChange={setLocation} disabled={pending} />
    </ModalForm>
  );
}

function EditQuarryModal({ quarry, onClose }: { quarry: Quarry; onClose: () => void }) {
  const { t } = useTranslation();
  const update = useUpdateQuarry();
  const updateUser = useUpdateUser();
  const { data: users } = useUsers({ quarry_id: quarry.id });
  const operator = users?.find((u) => u.role === 'operator') ?? users?.[0];
  const [name, setName] = useState(quarry.name);
  const [status, setStatus] = useState<'active' | 'suspended'>(
    quarry.status === 'suspended' ? 'suspended' : 'active',
  );
  const [hasScale, setHasScale] = useState(quarry.has_scale);
  const [location, setLocation] = useState<LatLng | null | 'invalid'>(latLngOf(quarry));
  // null = untouched (operator loads async, so seed lazily from the fetch)
  const [login, setLogin] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');

  const pending = update.isPending || updateUser.isPending;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    if (location === 'invalid') {
      setErr(t('loc_invalid'));
      return;
    }
    try {
      await update.mutateAsync({
        id: quarry.id,
        body: {
          name,
          status,
          has_scale: hasScale,
          latitude: location?.lat ?? null,
          longitude: location?.lng ?? null,
        },
      });
      if (operator) {
        const newLogin = login?.trim();
        const body = {
          ...(newLogin && newLogin !== operator.username ? { username: newLogin } : {}),
          ...(password.trim() ? { password: password.trim() } : {}),
        };
        if (Object.keys(body).length) {
          await updateUser.mutateAsync({ id: operator.id, body });
        }
      }
      onClose();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Error');
    }
  }

  return (
    <ModalForm
      title={t('q_edit_title')}
      onClose={onClose}
      onSubmit={onSubmit}
      err={err}
      pending={pending}
      submitLabel={t('q_save')}
    >
      <Field label={t('q_name')} value={name} onChange={setName} />
      <div className="grid gap-1.5">
        <Label>{t('q_status')}</Label>
        <Select value={status} onValueChange={(v) => setStatus(v as 'active' | 'suspended')}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">{t('q_st_active')}</SelectItem>
            <SelectItem value="suspended">{t('q_st_suspended')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <ScaleChoice value={hasScale} onChange={setHasScale} disabled={pending} />
      {/* Ma'lumot o'chmaydi — faqat ko'rinmay qoladi; adminni xotirjam qilish uchun. */}
      {quarry.has_scale && !hasScale && (
        <p className="m-0 rounded-lg border border-warning/30 bg-warning-tint px-3 py-2 text-xs text-warning">
          {t('scale_off_note')}
        </p>
      )}

      <LocationField initial={latLngOf(quarry)} onChange={setLocation} disabled={pending} />

      <div className="mt-1 border-t pt-3">
        <div className="text-muted-foreground mb-2 text-xs font-semibold">{t('q_operator')}</div>
        {operator ? (
          <div className="grid gap-2.5">
            <Field
              label={t('q_login')}
              value={login ?? operator.username}
              onChange={setLogin}
              autoComplete="off"
            />
            <div className="grid gap-1.5">
              <Label htmlFor="op-pw">{t('q_pw_new_optional')}</Label>
              <PasswordInput
                id="op-pw"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="••••••"
              />
            </div>
          </div>
        ) : (
          <div className="text-muted-foreground text-sm">{t('q_no_operator')}</div>
        )}
      </div>
    </ModalForm>
  );
}

function ConfirmDeleteModal({ quarry, onClose }: { quarry: Quarry; onClose: () => void }) {
  const { t } = useTranslation();
  const del = useDeleteQuarry();
  const [err, setErr] = useState('');

  async function onConfirm(e: FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await del.mutateAsync(quarry.id);
      onClose();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Error');
    }
  }

  return (
    <ModalForm
      title={t('q_delete_title')}
      onClose={onClose}
      onSubmit={onConfirm}
      err={err}
      pending={del.isPending}
      submitLabel={t('q_yes')}
      cancelLabel={t('q_no')}
    >
      <p className="text-sm">{t('q_delete_confirm', { name: quarry.name })}</p>
    </ModalForm>
  );
}

function QuarryMaterialsModal({ quarry, onClose }: { quarry: Quarry; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: allMaterials } = useMaterials();
  const { data: assigned, isLoading } = useQuarryMaterials(quarry.id);
  const setMaterials = useSetQuarryMaterials();
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (assigned && selected === null) setSelected(new Set(assigned.map((m) => m.id)));
  }, [assigned, selected]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      await setMaterials.mutateAsync({
        quarryId: quarry.id,
        materialIds: Array.from(selected ?? []),
      });
      onClose();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Error');
    }
  }

  return (
    <ModalForm
      title={t('mat_link_title', { name: quarry.name })}
      onClose={onClose}
      onSubmit={onSubmit}
      err={err}
      pending={setMaterials.isPending}
      submitLabel={t('q_save')}
    >
      {isLoading || selected === null ? (
        <p className="text-muted-foreground text-sm">{t('loading')}</p>
      ) : !allMaterials?.length ? (
        <p className="text-muted-foreground text-sm">{t('mat_empty')}</p>
      ) : (
        <div className="grid gap-2">
          {allMaterials.map((m) => (
            <label key={m.id} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={selected.has(m.id)}
                onChange={() => toggle(m.id)}
                className="size-4 accent-primary"
              />
              {districtName(m)}
              <span className="text-[11px] text-slate-400 tabular-nums">{m.id}</span>
            </label>
          ))}
        </div>
      )}
    </ModalForm>
  );
}

// The local server on the quarry PC exchanges this token for its full config
// (quarry ID, server URL, api key) — the technician only pastes one string.
function ProvisionTokenModal({ quarry, onClose }: { quarry: Quarry; onClose: () => void }) {
  const { t } = useTranslation();
  const issue = useProvisionToken();
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    issue.mutate(quarry.id, {
      onError: (e2) => setErr(e2 instanceof ApiError ? e2.message : 'Error'),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quarry.id]);

  async function onCopy(e: FormEvent) {
    e.preventDefault();
    if (!issue.data) return;
    try {
      await navigator.clipboard.writeText(issue.data.token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — user can select the text manually */
    }
  }

  return (
    <ModalForm
      title={t('q_token_title', { name: quarry.name })}
      onClose={onClose}
      onSubmit={onCopy}
      err={err}
      pending={issue.isPending}
      submitLabel={copied ? t('q_token_copied') : t('q_token_copy')}
    >
      <p className="text-muted-foreground text-sm">{t('q_token_hint')}</p>
      {issue.isPending ? (
        <p className="text-muted-foreground text-sm">{t('loading')}</p>
      ) : issue.data ? (
        <>
          <textarea
            readOnly
            value={issue.data.token}
            onFocus={(e) => e.target.select()}
            rows={5}
            className="w-full rounded-[10px] border bg-[#f8fafc] px-3 py-2 font-mono text-[12px] break-all"
          />
          <p className="text-muted-foreground text-xs">
            {issue.data.quarry_code} · {t('q_token_expires', { hours: issue.data.expires_hours })}
          </p>
        </>
      ) : null}
    </ModalForm>
  );
}

// ── stat cards ───────────────────────────────────────────────────────────────
// Four white cards: small colored square dot + uppercase label, big tabular figure.
function StatCard({
  label,
  value,
  dotClass,
}: {
  label: string;
  value: number;
  dotClass: string;
}) {
  return (
    <div className="rounded-[14px] border bg-card px-[18px] py-4">
      <div className="mb-3 flex items-center gap-[7px] text-muted-foreground">
        <span className={cn('size-[7px] rounded-[2px]', dotClass)} aria-hidden />
        <span className="text-[11px] font-semibold tracking-[0.06em] uppercase">{label}</span>
      </div>
      <div className="text-[30px] font-bold tracking-[-0.02em] tabular-nums">{value}</div>
    </div>
  );
}

function Stats({ quarries, districtCount }: { quarries: Quarry[]; districtCount: number }) {
  const { t } = useTranslation();
  const active = quarries.filter((q) => q.status === 'active').length;
  const suspended = quarries.length - active;
  const withScale = quarries.filter((q) => q.has_scale).length;
  return (
    <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
      <StatCard label={t('m_stat_total')} value={quarries.length} dotClass="bg-primary" />
      <StatCard label={t('m_stat_active')} value={active} dotClass="bg-[#10b981]" />
      <StatCard label={t('m_stat_suspended')} value={suspended} dotClass="bg-[#f59e0b]" />
      <StatCard label={t('stat_with_scale')} value={withScale} dotClass="bg-info" />
      <StatCard label={t('m_stat_districts')} value={districtCount} dotClass="bg-primary" />
    </div>
  );
}

const PG_BTN =
  'size-[34px] min-w-[34px] rounded-[9px] border border-[#e2e8f0] bg-white px-0 text-slate-400 hover:bg-[#f8fafc] sm:pl-0 sm:pr-0';

const PAGE_SIZE = 10;

type ScaleFilter = 'all' | 'yes' | 'no';

function QuarryTable({
  search,
  districtFilter,
  scaleFilter,
  districtMap,
}: {
  search: string;
  districtFilter: string;
  scaleFilter: ScaleFilter;
  districtMap: Map<string, District>;
}) {
  const { t } = useTranslation();
  const { data: quarries, isLoading } = useQuarries();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Quarry | null>(null);
  const [deleting, setDeleting] = useState<Quarry | null>(null);
  const [linking, setLinking] = useState<Quarry | null>(null);
  const [managingPosts, setManagingPosts] = useState<Quarry | null>(null);
  const [provisioning, setProvisioning] = useState<Quarry | null>(null);
  const [agentFor, setAgentFor] = useState<Quarry | null>(null);
  const [mapFor, setMapFor] = useState<Quarry | null>(null);
  const mapPoint = latLngOf(mapFor ?? undefined);

  if (isLoading)
    return <p className="px-[18px] py-4 text-sm text-muted-foreground">{t('loading')}</p>;
  if (!quarries?.length)
    return <p className="px-[18px] py-4 text-sm text-muted-foreground">{t('q_empty')}</p>;

  const q = search.trim().toLowerCase();
  const filtered = quarries.filter((it) => {
    if (districtFilter && it.district_id !== districtFilter) return false;
    if (scaleFilter !== 'all' && it.has_scale !== (scaleFilter === 'yes')) return false;
    if (!q) return true;
    return it.name.toLowerCase().includes(q) || it.code.toLowerCase().includes(q);
  });

  if (!filtered.length)
    return <p className="px-[18px] py-4 text-sm text-muted-foreground">{t('q_no_match')}</p>;

  const pageCount = Math.ceil(filtered.length / PAGE_SIZE);
  const current = Math.min(page, pageCount);
  const start = (current - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  return (
    <div>
      <Table>
        <TableHeader className="bg-[#fbfcfe] [&_tr]:border-0">
          <TableRow className="hover:bg-transparent">
            <TableHead className={TH}>{t('q_name')}</TableHead>
            <TableHead className={TH}>{t('q_district')}</TableHead>
            <TableHead className={TH}>{t('scale_field')}</TableHead>
            <TableHead className={TH}>{t('q_status')}</TableHead>
            <TableHead className={cn(TH, 'text-right')}>{t('q_actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {slice.map((it) => {
            const d = districtMap.get(it.district_id);
            const point = latLngOf(it);
            return (
              <TableRow
                key={it.id}
                className="border-t border-b-0 border-[#f1f5f9] hover:bg-[#f8fafc]"
              >
                <TableCell className="px-[18px] py-[13px] text-sm font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    {it.name}
                    {/* Joylashuvi kiritilgan karyer — bir bosishda xarita oynasi. */}
                    {point && (
                      <button
                        type="button"
                        onClick={() => setMapFor(it)}
                        title={t('loc_open')}
                        aria-label={t('loc_open')}
                        className="grid size-6 cursor-pointer place-items-center rounded-md text-primary hover:bg-primary/10"
                      >
                        <MapPinIcon className="size-3.5" strokeWidth={2} />
                      </button>
                    )}
                  </span>
                </TableCell>
                <TableCell className="px-[18px] py-[13px] text-sm text-[#475569]">
                  {d ? districtName(d) : '—'}
                </TableCell>
                <TableCell className="px-[18px] py-[13px]">
                  <ScaleBadge hasScale={it.has_scale} />
                </TableCell>
                <TableCell className="px-[18px] py-[13px]">
                  <StatusDot active={it.status === 'active'} />
                </TableCell>
                <TableCell className="px-3.5 py-2 text-right">
                  <div className="flex justify-end gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ROW_ACTION}
                      aria-label={t('mat_link_title', { name: it.name })}
                      onClick={() => setLinking(it)}
                    >
                      <PackageIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ROW_ACTION}
                      aria-label={t('q_posts_manage', { name: it.name })}
                      onClick={() => setManagingPosts(it)}
                    >
                      <CameraIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ROW_ACTION}
                      aria-label={t('q_token_action', { name: it.name })}
                      onClick={() => setProvisioning(it)}
                    >
                      <KeyRoundIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ROW_ACTION}
                      aria-label={t('agent_action', { name: it.name })}
                      onClick={() => setAgentFor(it)}
                    >
                      <RadioIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ROW_ACTION}
                      onClick={() => setEditing(it)}
                    >
                      <PencilIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ROW_ACTION_DANGER}
                      onClick={() => setDeleting(it)}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {pageCount > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#f1f5f9] px-[18px] py-[13px]">
          <span className="text-[12.5px] text-slate-400 tabular-nums">
            {t('pg_info', { from: start + 1, to: start + slice.length, total: filtered.length })}
          </span>
          <Pagination className="mx-0 w-auto justify-end">
            <PaginationContent className="gap-[5px]">
              <PaginationItem>
                <PaginationPrevious
                  aria-label={t('pg_prev')}
                  disabled={current <= 1}
                  onClick={() => setPage(current - 1)}
                  className={PG_BTN}
                />
              </PaginationItem>
              {getPaginationRange(current, pageCount).map((p, i) =>
                p === 'ellipsis' ? (
                  <PaginationItem key={`e${i}`}>
                    <PaginationEllipsis className="size-[34px] text-slate-400" />
                  </PaginationItem>
                ) : (
                  <PaginationItem key={p}>
                    <PaginationLink
                      isActive={p === current}
                      onClick={() => setPage(p)}
                      className={cn(
                        'size-[34px] min-w-[34px] rounded-[9px] text-[13px] tabular-nums',
                        p === current
                          ? 'border-0 bg-primary font-semibold text-white hover:bg-primary/90 hover:text-white'
                          : 'border border-[#e2e8f0] bg-white text-slate-700 hover:bg-[#f8fafc]',
                      )}
                    >
                      {p}
                    </PaginationLink>
                  </PaginationItem>
                ),
              )}
              <PaginationItem>
                <PaginationNext
                  aria-label={t('pg_next')}
                  disabled={current >= pageCount}
                  onClick={() => setPage(current + 1)}
                  className={PG_BTN}
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </div>
      )}

      {editing && <EditQuarryModal quarry={editing} onClose={() => setEditing(null)} />}
      {deleting && <ConfirmDeleteModal quarry={deleting} onClose={() => setDeleting(null)} />}
      {linking && <QuarryMaterialsModal quarry={linking} onClose={() => setLinking(null)} />}
      {managingPosts && (
        <QuarryPostsModal quarry={managingPosts} onClose={() => setManagingPosts(null)} />
      )}
      {provisioning && (
        <ProvisionTokenModal quarry={provisioning} onClose={() => setProvisioning(null)} />
      )}
      {agentFor && <QuarryAgentModal quarry={agentFor} onClose={() => setAgentFor(null)} />}
      {mapFor && mapPoint && (
        <LocationDialog
          point={mapPoint}
          title={mapFor.name}
          open
          onOpenChange={(v) => !v && setMapFor(null)}
        />
      )}
    </div>
  );
}

export function Quarries() {
  const { t } = useTranslation();
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [scaleFilter, setScaleFilter] = useState<ScaleFilter>('all');
  const { data: quarries } = useQuarries();
  const { data: districts } = useDistricts();

  const districtMap = useMemo(
    () => new Map((districts ?? []).map((d) => [d.id, d])),
    [districts],
  );

  return (
    <div className="grid gap-5">
      <p className="text-muted-foreground text-sm">{t('main_subtitle')}</p>

      <Stats quarries={quarries ?? []} districtCount={districts?.length ?? 0} />

      <div className="overflow-hidden rounded-2xl border bg-card">
        <header className="flex flex-wrap items-center gap-3 border-b border-[#f1f5f9] px-[18px] py-4">
          <div className="flex items-center gap-[9px]">
            <Eyebrow className="text-slate-400">{t('m_registry')}</Eyebrow>
            <CountPill>{quarries?.length ?? 0}</CountPill>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('q_search')}
                className="w-full pl-9 sm:w-60"
              />
            </div>
            <Select
              value={districtFilter || 'all'}
              onValueChange={(v) => setDistrictFilter(v === 'all' ? '' : v)}
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('q_all_districts')}</SelectItem>
                {districts?.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {districtName(d)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={scaleFilter} onValueChange={(v) => setScaleFilter(v as ScaleFilter)}>
              <SelectTrigger className="w-40" aria-label={t('scale_field')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  {t('scale_field')}: {t('scale_filter_all')}
                </SelectItem>
                <SelectItem value="yes">{t('scale_yes')}</SelectItem>
                <SelectItem value="no">{t('scale_no')}</SelectItem>
              </SelectContent>
            </Select>
            <Button onClick={() => setModalOpen(true)}>
              <PlusIcon />
              {t('q_add')}
            </Button>
          </div>
        </header>

        <QuarryTable
          search={search}
          districtFilter={districtFilter}
          scaleFilter={scaleFilter}
          districtMap={districtMap}
        />
      </div>

      {modalOpen && <NewQuarryModal onClose={() => setModalOpen(false)} />}
    </div>
  );
}
