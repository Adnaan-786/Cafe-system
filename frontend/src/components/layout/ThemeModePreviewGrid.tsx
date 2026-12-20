'use client';

import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/lib/utils';

export function ThemeModePreviewGrid({
  mode,
  saving,
  onSelect,
}: {
  mode: 'light' | 'dark' | 'system';
  saving?: boolean;
  onSelect: (next: 'light' | 'dark' | 'system') => void;
}) {
  const t = useTranslations('settings');
  const modes = [
    {
      id: 'light' as const,
      label: t('themeLight'),
      previewClass: 'velora-preview-light',
      Icon: Sun,
    },
    {
      id: 'dark' as const,
      label: t('themeDark'),
      previewClass: 'velora-preview-dark',
      Icon: Moon,
    },
    {
      id: 'system' as const,
      label: t('themeSystem'),
      previewClass: 'velora-preview-system',
      Icon: Monitor,
    },
  ];

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      role="radiogroup"
      aria-label={t('themeTitle')}
    >
      {modes.map(({ id, label, previewClass, Icon }) => {
        const active = mode === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={saving}
            onClick={() => onSelect(id)}
            className={cn(
              'group relative flex flex-col gap-2.5 rounded-xl border-2 p-2.5 text-start transition-all duration-200',
              active
                ? 'border-brand bg-brand-light/40 shadow-sm'
                : 'border-border bg-card/60 hover:border-brand/50 hover:-translate-y-0.5',
              saving && 'opacity-60 cursor-not-allowed',
            )}
          >
            <div className={cn('velora-preview-window', previewClass)} aria-hidden="true">
              <div className="velora-preview-side p-1.5 flex flex-col gap-1">
                <div className="velora-preview-pill h-1.5 w-3/4 rounded-full opacity-90" />
                <div className="h-1 w-1/2 rounded-full bg-current opacity-20" />
                <div className="h-1 w-2/3 rounded-full bg-current opacity-15" />
              </div>
              <div className="p-1.5 flex flex-col gap-1.5">
                <div className="velora-preview-pill h-1.5 w-1/3 rounded-full" />
                <div className="grid grid-cols-2 gap-1 flex-1">
                  <div className="velora-preview-card rounded-sm" />
                  <div className="velora-preview-card rounded-sm" />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-flex size-6 shrink-0 items-center justify-center rounded-lg transition-colors',
                    active
                      ? 'bg-brand text-primary-foreground'
                      : 'bg-muted text-muted-foreground group-hover:text-foreground',
                  )}
                >
                  <Icon className="size-3.5" />
                </span>
                <span className="text-sm font-semibold text-foreground truncate">{label}</span>
              </div>
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex size-4 shrink-0 items-center justify-center rounded-full border transition-all',
                  active ? 'border-brand bg-brand text-primary-foreground' : 'border-border',
                )}
              >
                {active && <Check className="size-2.5 stroke-[3]" />}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
