/**
 * Karyer joylashuvi: kiritish (adminka) va ko'rsatish (karyer sahifasi).
 *
 * Xarita kutubxonasi yo'q va kerak ham emas: admin nuqtani o'zi biladigan
 * xaritada (Google, Yandex) topadi va koordinatani yoki havolani shu yerga
 * qo'yadi; ko'rish uchun OpenStreetMap'ning rasmiy embed sahifasi yetarli,
 * ochish esa foydalanuvchining odatiy xarita ilovasida bo'ladi.
 */
import { useTranslation } from '@karier/i18n';
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  MapPinIcon,
  MapPinOffIcon,
  XIcon,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { cn } from './lib/utils';
import { Input } from './ui/input';

export interface LatLng {
  lat: number;
  lng: number;
}

// ── parsing ─────────────────────────────────────────────────────────────────

const valid = (lat: number, lng: number): LatLng | null =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? { lat: round(lat), lng: round(lng) }
    : null;

/** 6 xona ≈ 11 sm — karyer uchun ortig'i bilan, bundan ko'pi shovqin. */
const round = (n: number) => Math.round(n * 1e6) / 1e6;

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const PAIR = new RegExp(`${NUM}\\s*,\\s*${NUM}`);

function pairFrom(text: string | null | undefined, lngFirst = false): LatLng | null {
  const m = text?.match(PAIR);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return lngFirst ? valid(b, a) : valid(a, b);
}

/** 40°07'24.2"N 67°50'31.6"E — Google nuqtani bosganda shunday ko'rsatadi. */
function parseDms(text: string): LatLng | null {
  const re = /(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″]|'')?\s*([NSEW])/gi;
  const parts = [...text.matchAll(re)];
  if (parts.length !== 2) return null;
  let lat: number | null = null;
  let lng: number | null = null;
  for (const [, d, m, s, hemi] of parts) {
    const value = Number(d) + Number(m) / 60 + Number(s!.replace(',', '.')) / 3600;
    const h = hemi!.toUpperCase();
    if (h === 'N' || h === 'S') lat = h === 'S' ? -value : value;
    else lng = h === 'W' ? -value : value;
  }
  return lat == null || lng == null ? null : valid(lat, lng);
}

function parseUrl(text: string): LatLng | 'short' | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const q = url.searchParams;

  // Qisqa havola (maps.app.goo.gl, yandex.uz/maps/-/...) ichida koordinata
  // yo'q — uni ochish uchun tashqi so'rov kerak, brauzer CORS'da to'xtaydi.
  if (host === 'maps.app.goo.gl' || host === 'goo.gl' || /\/maps\/-\//.test(url.pathname)) {
    return 'short';
  }

  if (host.includes('yandex')) {
    // Yandex'da tartib teskari: uzunlik, keyin kenglik. `pt` — qo'yilgan
    // belgi (aniq nuqta), `ll` — ekran markazi.
    return (
      pairFrom(q.get('pt'), true) ??
      pairFrom(q.get('whatshere[point]'), true) ??
      pairFrom(q.get('ll'), true)
    );
  }

  if (host.includes('openstreetmap')) {
    const lat = Number(q.get('mlat'));
    const lng = Number(q.get('mlon'));
    if (q.get('mlat') && q.get('mlon')) return valid(lat, lng);
    const m = url.hash.match(/map=\d+\/(-?[\d.]+)\/(-?[\d.]+)/);
    return m ? valid(Number(m[1]), Number(m[2])) : null;
  }

  if (host.includes('google')) {
    // `!3d..!4d..` — bosilgan joyning o'zi; `@lat,lng` — faqat ekran markazi,
    // shuning uchun oxirgi navbatda.
    const pin = url.href.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/);
    if (pin) return valid(Number(pin[1]), Number(pin[2]));
    for (const key of ['q', 'query', 'll', 'destination', 'center']) {
      const p = pairFrom(q.get(key));
      if (p) return p;
    }
    const fromPath = pairFrom(decodeURIComponent(url.pathname).match(/\/place\/([^/]+)/)?.[1]);
    if (fromPath) return fromPath;
    const at = url.pathname.match(/@(-?[\d.]+),(-?[\d.]+)/);
    return at ? valid(Number(at[1]), Number(at[2])) : null;
  }

  return null;
}

export type ParsedLocation = LatLng | 'short' | 'invalid' | null;

/**
 * Admin yopishtirgan matndan nuqta.
 *
 * Qabul qiladi: `40.1234, 67.8421`, `40.1234 67.8421`, DMS
 * (`40°07'24"N 67°50'31"E`), Google / Yandex / OpenStreetMap havolalari.
 * Bo'sh matn — `null` (joylashuv yo'q), tanilmagan — `'invalid'`.
 */
export function parseLocation(input: string): ParsedLocation {
  const text = input.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return parseUrl(text) ?? 'invalid';
  const dms = parseDms(text);
  if (dms) return dms;
  const m = text.match(/^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!m) return 'invalid';
  const a = Number(m[1]);
  const b = Number(m[2]);
  // Odatda kenglik birinchi (Google tartibi). Birinchisi kenglik bo'la
  // olmasa — demak teskari yozilgan.
  return (Math.abs(a) > 90 && Math.abs(b) <= 90 ? valid(b, a) : valid(a, b)) ?? 'invalid';
}

export const formatLatLng = ({ lat, lng }: LatLng) => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

// ── links ───────────────────────────────────────────────────────────────────

export const googleMapsUrl = ({ lat, lng }: LatLng) =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export const yandexMapsUrl = ({ lat, lng }: LatLng) =>
  `https://yandex.uz/maps/?pt=${lng},${lat}&z=15&l=map`;

/** OpenStreetMap'ning kalitsiz, rasmiy embed sahifasi — belgi bilan. */
function osmEmbedUrl({ lat, lng }: LatLng, span = 0.012): string {
  const bbox = [lng - span, lat - span * 0.6, lng + span, lat + span * 0.6].join(',');
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`;
}

/** API'dagi ikki ustundan nuqta — biri yo'q bo'lsa nuqta ham yo'q. */
export function latLngOf(q: { latitude: number | null; longitude: number | null } | undefined) {
  return q && q.latitude != null && q.longitude != null
    ? { lat: q.latitude, lng: q.longitude }
    : null;
}

// ── pieces ──────────────────────────────────────────────────────────────────

function MapLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary/[0.04] hover:text-primary"
    >
      {children}
      <ExternalLinkIcon className="size-3 opacity-60" aria-hidden />
    </a>
  );
}

/** Xarita ko'rinishi. Iframe sichqonchani "yutmasin" deb ustida havola turadi:
 * bosilganda xarita to'liq ekranda (Google Maps) ochiladi. */
export function LocationPreview({
  point,
  className,
  title,
}: {
  point: LatLng;
  className?: string;
  title?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={cn('relative overflow-hidden rounded-xl border bg-surface-subtle', className)}>
      <iframe
        title={title ?? t('loc_field')}
        src={osmEmbedUrl(point)}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="pointer-events-none size-full border-0"
      />
      <a
        href={googleMapsUrl(point)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('loc_open')}
        className="group absolute inset-0 flex items-end justify-end p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="inline-flex items-center gap-1 rounded-md bg-card/95 px-2 py-1 text-2xs font-semibold text-primary shadow-sm transition-transform group-hover:-translate-y-0.5">
          <ExternalLinkIcon className="size-3" aria-hidden />
          {t('loc_open')}
        </span>
      </a>
    </div>
  );
}

function CopyCoords({ point }: { point: LatLng }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(formatLatLng(point));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard yo'q — matnni qo'lda belgilash mumkin */
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      title={t('loc_copy')}
      aria-label={t('loc_copy')}
      className="inline-flex items-center gap-1.5 rounded-md px-1 font-mono text-2xs text-muted-foreground tabular-nums hover:text-foreground"
    >
      {formatLatLng(point)}
      {copied ? (
        <CheckIcon className="size-3 text-success" aria-hidden />
      ) : (
        <CopyIcon className="size-3" aria-hidden />
      )}
    </button>
  );
}

/** Karyer sahifasidagi joylashuv bloki: xarita, koordinata va ochish tugmalari. */
export function LocationCard({ point }: { point: LatLng | null }) {
  const { t } = useTranslation();
  if (!point) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-dashed px-3 py-3 text-data text-muted-foreground">
        <MapPinOffIcon className="size-4 shrink-0" strokeWidth={1.7} aria-hidden />
        {t('loc_none')}
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <LocationPreview point={point} className="h-[180px]" />
      <div className="flex flex-wrap items-center gap-1.5">
        <MapLink href={googleMapsUrl(point)}>Google Maps</MapLink>
        <MapLink href={yandexMapsUrl(point)}>{t('loc_yandex')}</MapLink>
      </div>
      <CopyCoords point={point} />
    </div>
  );
}

/** Ma'lumot qatoridagi qisqa havola: koordinata, bosilsa xaritada ochiladi. */
export function LocationLink({ point }: { point: LatLng | null }) {
  const { t } = useTranslation();
  if (!point) return <span className="font-normal text-muted-foreground">{t('loc_unset')}</span>;
  return (
    <a
      href={googleMapsUrl(point)}
      target="_blank"
      rel="noopener noreferrer"
      title={t('loc_open')}
      className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
    >
      <MapPinIcon className="size-3.5" strokeWidth={2} aria-hidden />
      {/* 5 xona (~1 m) — qator ichida o'qiladigan uzunlik. */}
      <span className="tabular-nums">
        {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
      </span>
    </a>
  );
}

/**
 * Adminka maydoni. Matn erkin (koordinata yoki havola), natija esa darhol
 * ko'rinadi: tanildimi, qaysi nuqta, xaritada qayerda.
 *
 * `onChange` ga `'invalid'` ham beriladi — forma saqlashni to'xtatsin, aks
 * holda noto'g'ri yozilgan nuqta jimgina "joylashuv yo'q" bo'lib ketardi.
 */
export function LocationField({
  initial,
  onChange,
  disabled,
}: {
  initial: LatLng | null;
  onChange: (v: LatLng | null | 'invalid') => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(initial ? formatLatLng(initial) : '');
  const parsed = parseLocation(text);
  const point = parsed && typeof parsed === 'object' ? parsed : null;

  function update(next: string) {
    setText(next);
    const p = parseLocation(next);
    onChange(p === 'short' ? 'invalid' : p);
  }

  return (
    <div className="grid gap-1.5">
      <label htmlFor="quarry-location" className="text-sm leading-none font-medium">
        {t('loc_field')}{' '}
        <span className="font-normal text-muted-foreground">({t('loc_optional')})</span>
      </label>
      <div className="relative">
        <MapPinIcon
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
          aria-hidden
        />
        <Input
          id="quarry-location"
          value={text}
          disabled={disabled}
          onChange={(e) => update(e.target.value)}
          placeholder={t('loc_ph')}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={parsed === 'invalid' || parsed === 'short'}
          className="pr-9 pl-9"
        />
        {text && !disabled && (
          <button
            type="button"
            onClick={() => update('')}
            aria-label={t('loc_clear')}
            title={t('loc_clear')}
            className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:bg-secondary hover:text-foreground"
          >
            <XIcon className="size-3.5" />
          </button>
        )}
      </div>

      {parsed === 'invalid' ? (
        <p className="m-0 text-xs text-destructive">{t('loc_invalid')}</p>
      ) : parsed === 'short' ? (
        <p className="m-0 text-xs text-destructive">{t('loc_short_link')}</p>
      ) : point ? (
        <div className="grid gap-2">
          <p className="m-0 flex items-center gap-1.5 text-xs text-success">
            <CheckIcon className="size-3.5" strokeWidth={2.5} aria-hidden />
            <span className="font-mono tabular-nums">{formatLatLng(point)}</span>
          </p>
          <LocationPreview point={point} className="h-[150px]" />
        </div>
      ) : (
        <p className="m-0 text-xs text-muted-foreground">{t('loc_hint')}</p>
      )}
    </div>
  );
}
