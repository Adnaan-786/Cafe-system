'use client';

import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslations } from 'use-intl';
import { clearKdsThemeOverride } from '@/lib/i18n/server-language';
import { useThemeMode, type ThemeMode } from '@/store/theme';
import api from '@/lib/api';

const CYCLE: readonly ThemeMode[] = ['light', 'dark', 'system'];

let transitionTimer: ReturnType<typeof setTimeout> | null = null;

/** Triggers a smooth cross-fade transition on root when switching theme modes or effects. */
export function triggerThemeTransition(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const root = document?.documentElement;
  if (!root?.classList) return;
  root.classList.add('velora-theme-transition');
  if (transitionTimer !== null) clearTimeout(transitionTimer);
  transitionTimer = setTimeout(() => {
    root.classList.remove('velora-theme-transition');
    transitionTimer = null;
  }, 400);
}

/** Theme toggle for app chrome; optimistically updates store
 * and rolls back on persistence failure. */
export function useThemeModeToggle() {
  const t = useTranslations('settings');
  const mode = useThemeMode((s) => s.mode);
  const setMode = useThemeMode((s) => s.setMode);
  const markUserSelected = useThemeMode((s) => s.markUserSelected);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const save = async (next: ThemeMode) => {
    if (savingRef.current) return;
    if (next === mode) {
      clearKdsThemeOverride();
      return;
    }
    const previous = mode;
    savingRef.current = true;
    setSaving(true);
    triggerThemeTransition();
    markUserSelected();
    setMode(next);
    try {
      await api.put('/settings/theme_mode', { value: next });
      clearKdsThemeOverride();
    } catch {
      setMode(previous);
      toast.error(t('saveFailed'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const cycle = () => {
    const next = CYCLE[(CYCLE.indexOf(mode) + 1) % CYCLE.length];
    void save(next);
  };

  return { mode, saving, save, cycle };
}
