/**
 * "Tarozi bor / yo'q" — karyerning eng katta farqi.
 *
 * Aksariyat karyerlarda tarozi yo'q: u yerda agent faqat kamera, jonli video
 * va onlayn/oflayn holat uchun turadi, qatnov esa soni bo'yicha sanaladi.
 * Bayroq adminkada belgilanadi; saytlar shunga qarab vazn, netto, hajm va
 * tarozi holatini ko'rsatadi yoki umuman chizmaydi.
 */
import { useTranslation } from '@karier/i18n';
import { CheckIcon, ScaleIcon, VideoIcon } from 'lucide-react';

import { cn } from './lib/utils';
import { TONE_CHIP } from './status';

/** Kichik belgi: jadval qatori va karyer kartasi uchun. */
export function ScaleBadge({ hasScale, className }: { hasScale: boolean; className?: string }) {
  const { t } = useTranslation();
  const Icon = hasScale ? ScaleIcon : VideoIcon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-2xs font-semibold whitespace-nowrap',
        TONE_CHIP[hasScale ? 'info' : 'neutral'],
        className,
      )}
    >
      <Icon className="size-3" strokeWidth={2} aria-hidden />
      {t(hasScale ? 'scale_badge_yes' : 'scale_badge_no')}
    </span>
  );
}

/**
 * Ikki kartali tanlagich (radiogroup). Har kartada nima o'zgarishi yozilgan —
 * admin "yo'q"ni bosganda qaysi bo'limlar yo'qolishini oldindan bilsin.
 */
export function ScaleChoice({
  value,
  onChange,
  disabled,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const options = [
    { v: true, icon: ScaleIcon, title: t('scale_yes'), hint: t('scale_yes_hint') },
    { v: false, icon: VideoIcon, title: t('scale_no'), hint: t('scale_no_hint') },
  ];

  return (
    <div className="grid gap-1.5">
      <span className="text-sm leading-none font-medium">{t('scale_field')}</span>
      <div role="radiogroup" aria-label={t('scale_field')} className="grid gap-2 sm:grid-cols-2">
        {options.map(({ v, icon: Icon, title, hint }) => {
          const selected = value === v;
          return (
            <button
              key={String(v)}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(v)}
              className={cn(
                'relative grid gap-1.5 rounded-xl border p-3 text-left transition-colors outline-none',
                'focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60',
                selected
                  ? 'border-primary bg-primary/[0.04] ring-1 ring-primary'
                  : 'bg-card hover:border-slate-300 hover:bg-surface-subtle',
              )}
            >
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    'grid size-7 place-items-center rounded-lg',
                    selected ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground',
                  )}
                >
                  <Icon className="size-4" strokeWidth={1.8} aria-hidden />
                </span>
                <b className="text-sm text-foreground">{title}</b>
                <span
                  className={cn(
                    'ml-auto grid size-[18px] place-items-center rounded-full border',
                    selected ? 'border-primary bg-primary text-primary-foreground' : 'border-slate-300',
                  )}
                  aria-hidden
                >
                  {selected && <CheckIcon className="size-3" strokeWidth={3} />}
                </span>
              </span>
              <span className="text-xs leading-snug text-muted-foreground">{hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
