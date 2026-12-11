import { useCallback, useEffect, useState } from 'react';
import { ModifierOptionId, OrderType } from '../domain/types';

export type ComfortTextSize = 'default' | 'large' | 'xlarge';
export type SurfaceKey = 'pos' | 'kds' | 'customer' | 'admin';

export interface ComfortSettings {
  textSize: ComfortTextSize;
  reduceMotion: boolean;
}

const COMFORT_STORAGE_KEY = 'alba_comfort_v1';
const HINTS_STORAGE_KEY = 'alba_hints_dismissed_v1';
const SESSION_PREFS_KEY = 'alba_session_prefs_v1';
const DRAFT_PREFIX = 'alba_draft_v1_';

interface SessionPrefs {
  posOrderType: OrderType;
  recentPosProductIds: string[];
  productDefaultOptions: Record<string, ModifierOptionId[]>;
}

const DEFAULT_COMFORT: ComfortSettings = {
  textSize: 'default',
  reduceMotion: false,
};

const DEFAULT_SESSION_PREFS: SessionPrefs = {
  posOrderType: 'DINE_IN',
  recentPosProductIds: [],
  productDefaultOptions: {},
};

const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function subscribePreferences(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getComfortSettings(): ComfortSettings {
  if (typeof window === 'undefined') return DEFAULT_COMFORT;
  try {
    const raw = window.localStorage.getItem(COMFORT_STORAGE_KEY);
    if (!raw) return DEFAULT_COMFORT;
    const parsed = JSON.parse(raw) as Partial<ComfortSettings>;
    return {
      textSize:
        parsed.textSize === 'large' || parsed.textSize === 'xlarge'
          ? parsed.textSize
          : 'default',
      reduceMotion: Boolean(parsed.reduceMotion),
    };
  } catch {
    return DEFAULT_COMFORT;
  }
}

export function applyComfortToDom(settings: ComfortSettings): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.setAttribute('data-text-size', settings.textSize);
  html.setAttribute(
    'data-reduce-motion',
    settings.reduceMotion ? 'true' : 'false'
  );
}

// explain:start theme-and-comfort
export function setComfortSettings(next: Partial<ComfortSettings>): ComfortSettings {
  const merged: ComfortSettings = {
    ...getComfortSettings(),
    ...next,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(COMFORT_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Storage blocked or quota exceeded — continue cleanly in memory
    }
  }
  applyComfortToDom(merged);
  notifyListeners();
  return merged;
}
// explain:end theme-and-comfort

export function useComfortSettings(): [
  ComfortSettings,
  (next: Partial<ComfortSettings>) => void
] {
  const [settings, setSettings] = useState<ComfortSettings>(() =>
    getComfortSettings()
  );

  useEffect(() => {
    applyComfortToDom(settings);
    return subscribePreferences(() => {
      setSettings(getComfortSettings());
    });
  }, []);

  const update = useCallback((next: Partial<ComfortSettings>) => {
    const updated = setComfortSettings(next);
    setSettings(updated);
  }, []);

  return [settings, update];
}

function getDismissedHints(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(HINTS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function isSurfaceHintDismissed(surface: SurfaceKey): boolean {
  return Boolean(getDismissedHints()[surface]);
}

export function dismissSurfaceHint(surface: SurfaceKey): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getDismissedHints();
    current[surface] = true;
    window.sessionStorage.setItem(HINTS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
  notifyListeners();
}

export function reopenSurfaceHint(surface: SurfaceKey): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getDismissedHints();
    delete current[surface];
    window.sessionStorage.setItem(HINTS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
  notifyListeners();
}

export function useSurfaceHint(surface: SurfaceKey): {
  visible: boolean;
  dismiss: () => void;
  reopen: () => void;
} {
  const [visible, setVisible] = useState<boolean>(
    () => !isSurfaceHintDismissed(surface)
  );

  useEffect(() => {
    setVisible(!isSurfaceHintDismissed(surface));
    return subscribePreferences(() => {
      setVisible(!isSurfaceHintDismissed(surface));
    });
  }, [surface]);

  const dismiss = useCallback(() => dismissSurfaceHint(surface), [surface]);
  const reopen = useCallback(() => reopenSurfaceHint(surface), [surface]);

  return { visible, dismiss, reopen };
}

function getSessionPrefs(): SessionPrefs {
  if (typeof window === 'undefined') return DEFAULT_SESSION_PREFS;
  try {
    const raw = window.sessionStorage.getItem(SESSION_PREFS_KEY);
    if (!raw) return DEFAULT_SESSION_PREFS;
    const parsed = JSON.parse(raw) as Partial<SessionPrefs>;
    return {
      posOrderType:
        parsed.posOrderType === 'TAKE_AWAY' ? 'TAKE_AWAY' : 'DINE_IN',
      recentPosProductIds: Array.isArray(parsed.recentPosProductIds)
        ? parsed.recentPosProductIds
        : [],
      productDefaultOptions:
        parsed.productDefaultOptions &&
        typeof parsed.productDefaultOptions === 'object'
          ? parsed.productDefaultOptions
          : {},
    };
  } catch {
    return DEFAULT_SESSION_PREFS;
  }
}

function saveSessionPrefs(next: SessionPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  notifyListeners();
}

export function getSessionPosOrderType(): OrderType {
  return getSessionPrefs().posOrderType;
}

export function setSessionPosOrderType(type: OrderType): void {
  const prefs = getSessionPrefs();
  saveSessionPrefs({ ...prefs, posOrderType: type });
}

export function getRecentPosProductIds(): string[] {
  return getSessionPrefs().recentPosProductIds;
}

export function recordRecentPosProduct(productId: string): void {
  const prefs = getSessionPrefs();
  const deduped = [
    productId,
    ...prefs.recentPosProductIds.filter((id) => id !== productId),
  ].slice(0, 6);
  saveSessionPrefs({ ...prefs, recentPosProductIds: deduped });
}

export function getProductOptionDefaults(
  productId: string
): ModifierOptionId[] | undefined {
  return getSessionPrefs().productDefaultOptions[productId];
}

export function setProductOptionDefaults(
  productId: string,
  optionIds: ModifierOptionId[]
): void {
  const prefs = getSessionPrefs();
  saveSessionPrefs({
    ...prefs,
    productDefaultOptions: {
      ...prefs.productDefaultOptions,
      [productId]: [...optionIds],
    },
  });
}

export function saveFormDraft<T>(draftKey: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${DRAFT_PREFIX}${draftKey}`,
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadFormDraft<T>(draftKey: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${DRAFT_PREFIX}${draftKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; data: T };
    return parsed?.data ?? null;
  } catch {
    return null;
  }
}

export function clearFormDraft(draftKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(`${DRAFT_PREFIX}${draftKey}`);
  } catch {
    // Ignore storage errors
  }
}
