'use client';

import { useEffect, useId, useSyncExternalStore } from 'react';
import { Check, Palette, Sparkles } from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { accents, accentTokens, normalizeColor } from '@/lib/theme-palette.mjs';
import { triggerThemeTransition, useThemeModeToggle } from '@/hooks/useThemeModeToggle';
import { ThemeModePreviewGrid } from '@/components/layout/ThemeModePreviewGrid';
import { cn } from '@/lib/utils';

const changed = 'flo:accent-changed';
const effectChanged = 'velora:effect-changed';

export type VeloraEffect = 'royal-glow' | 'velvet-matte' | 'gilded-aura';

const VELORA_EFFECTS: ReadonlyArray<{
  id: VeloraEffect;
  name: string;
  hint: string;
}> = [
  { id: 'royal-glow', name: 'Royal Glow', hint: 'Warm espresso lighting & subtle card sheen' },
  { id: 'gilded-aura', name: 'Gilded Aura', hint: 'Luminous gold borders & deeper ambient glow' },
  { id: 'velvet-matte', name: 'Velvet Matte', hint: 'Low-glare matte surfaces for bright counters' },
];

function isVeloraEffect(value: string | null): value is VeloraEffect {
  return value === 'royal-glow' || value === 'velvet-matte' || value === 'gilded-aura';
}

function subscribe(callback: () => void) {
  window.addEventListener(changed, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(changed, callback);
    window.removeEventListener('storage', callback);
  };
}

function subscribeEffect(callback: () => void) {
  window.addEventListener(effectChanged, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(effectChanged, callback);
    window.removeEventListener('storage', callback);
  };
}

function useAccent() {
  const userId = useAuthStore((state) => state.user?.id);
  const key = userId == null ? null : `flo-accent:user:${userId}`;
  const color = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return key ? normalizeColor(localStorage.getItem(key)) : null;
      } catch {
        return null;
      }
    },
    () => null,
  );

  return {
    color,
    select(next: string | null) {
      if (!key) return;
      triggerThemeTransition();
      try {
        if (next) localStorage.setItem(key, next);
        else localStorage.removeItem(key);
        window.dispatchEvent(new Event(changed));
      } catch {
        // The existing theme remains active when browser storage is unavailable.
      }
    },
  };
}

function useVeloraEffect() {
  const userId = useAuthStore((state) => state.user?.id);
  const key = userId == null ? 'velora-effect:guest' : `velora-effect:user:${userId}`;
  const effect = useSyncExternalStore<VeloraEffect>(
    subscribeEffect,
    () => {
      try {
        const stored = localStorage.getItem(key);
        return isVeloraEffect(stored) ? stored : 'royal-glow';
      } catch {
        return 'royal-glow';
      }
    },
    () => 'royal-glow',
  );

  return {
    effect,
    selectEffect(next: VeloraEffect) {
      triggerThemeTransition();
      try {
        if (next === 'royal-glow') localStorage.removeItem(key);
        else localStorage.setItem(key, next);
        window.dispatchEvent(new Event(effectChanged));
      } catch {
        // Ignore storage errors and keep active effect.
      }
    },
  };
}

export function AccentTheme() {
  const { color } = useAccent();
  const { effect } = useVeloraEffect();

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (effect === 'royal-glow') {
      delete document.documentElement.dataset.veloraEffect;
    } else {
      document.documentElement.dataset.veloraEffect = effect;
    }
  }, [effect]);

  const tokens = accentTokens(color);
  if (!tokens) return null;
  const declarations = Object.entries(tokens)
    .map(([key, value]) => `${key}:${value}`)
    .join(';');
  return <style>{`:root:root{${declarations}}`}</style>;
}

export function AccentThemePicker({ showModeSelector = false }: { showModeSelector?: boolean }) {
  const { color, select } = useAccent();
  const { effect, selectEffect } = useVeloraEffect();
  const { mode, saving, save } = useThemeModeToggle();
  const pickerId = useId();

  return (
    <div className={cn('space-y-6', !showModeSelector && 'mt-6 border-t border-border pt-5')}>
      {showModeSelector && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            <Sparkles className="size-3.5 text-brand" />
            <span>Display Mode</span>
          </div>
          <ThemeModePreviewGrid mode={mode} saving={saving} onSelect={(next) => void save(next)} />
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="size-4 text-brand" />
            <h3 className="font-semibold text-foreground">Signature Palette</h3>
          </div>
          {color && (
            <button
              type="button"
              onClick={() => select(null)}
              className="text-xs font-medium text-brand hover:underline"
            >
              Reset to Default
            </button>
          )}
        </div>
        <div
          className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
          role="group"
          aria-label="Accent color presets"
        >
          {accents.map((accent) => {
            const active = (color ?? accents[0].color) === accent.color;
            return (
              <button
                key={accent.color}
                type="button"
                aria-pressed={active}
                className={cn(
                  'group relative flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-start text-sm transition-all duration-200',
                  active
                    ? 'border-brand bg-brand-light/45 shadow-sm'
                    : 'border-border bg-card/70 hover:border-brand/50 hover:-translate-y-0.5',
                )}
                onClick={() => select(accent.color === accents[0].color ? null : accent.color)}
              >
                <span
                  aria-hidden="true"
                  className="size-5 shrink-0 rounded-full border border-white/20 shadow-inner transition-transform duration-200 group-hover:scale-110"
                  style={{
                    background: `radial-gradient(circle at 30% 30%, color-mix(in srgb, ${accent.color} 70%, white), ${accent.color})`,
                  }}
                />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                  {accent.name}
                </span>
                {active && <Check className="size-3.5 shrink-0 text-brand" />}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/80 bg-muted/40 px-3.5 py-2.5">
          <label htmlFor={pickerId} className="text-xs font-medium text-foreground">
            Custom Accent
          </label>
          <input
            id={pickerId}
            type="color"
            value={color ?? accents[0].color}
            onChange={(event) => select(normalizeColor(event.currentTarget.value))}
            className="h-8 w-11 cursor-pointer rounded-lg border border-border bg-card p-0.5"
          />
          <span className="font-mono text-xs text-muted-foreground">{color ?? accents[0].color}</span>
        </div>
      </div>

      <div className="space-y-3 border-t border-border/80 pt-5">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-brand" />
          <h3 className="font-semibold text-foreground">Atmosphere Effect</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5" role="group" aria-label="Atmosphere effects">
          {VELORA_EFFECTS.map((item) => {
            const active = effect === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectEffect(item.id)}
                className={cn(
                  'flex flex-col gap-1 rounded-xl border px-3 py-2.5 text-start transition-all duration-200',
                  active
                    ? 'border-brand bg-brand-light/45 shadow-sm'
                    : 'border-border bg-card/70 hover:border-brand/50 hover:-translate-y-0.5',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{item.name}</span>
                  {active && <Check className="size-3.5 shrink-0 text-brand" />}
                </div>
                <span className="text-[11px] leading-snug text-muted-foreground">{item.hint}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
