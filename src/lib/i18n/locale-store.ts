"use client";

import * as React from "react";
import { create } from "zustand";
import { DICTIONARIES, type AppDictionary, type AppLocale } from "./dictionaries";

export const LOCALE_STORAGE_KEY = "workspace_os_locale_v1";

interface LocaleStoreState {
  locale: AppLocale;
  hydrated: boolean;
  hydrate: () => void;
  setLocale: (locale: AppLocale) => void;
  toggleLocale: () => void;
}

function applyDocumentLang(locale: AppLocale): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale;
  }
}

export const useLocaleStore = create<LocaleStoreState>((set, get) => ({
  locale: "vi",
  hydrated: false,

  hydrate: () => {
    if (get().hydrated || typeof window === "undefined") return;
    let resolved: AppLocale = "vi";
    try {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved === "en" || saved === "vi") {
        resolved = saved;
      }
    } catch {
      // ignore storage errors
    }
    applyDocumentLang(resolved);
    set({ locale: resolved, hydrated: true });
  },

  setLocale: (locale) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      } catch {
        // ignore storage errors
      }
    }
    applyDocumentLang(locale);
    set({ locale, hydrated: true });
  },

  toggleLocale: () => {
    const next: AppLocale = get().locale === "vi" ? "en" : "vi";
    get().setLocale(next);
  },
}));

export function useI18n(): {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  toggleLocale: () => void;
  t: AppDictionary;
} {
  const locale = useLocaleStore((s) => s.locale);
  const hydrate = useLocaleStore((s) => s.hydrate);
  const setLocale = useLocaleStore((s) => s.setLocale);
  const toggleLocale = useLocaleStore((s) => s.toggleLocale);

  React.useEffect(() => {
    hydrate();
  }, [hydrate]);

  return {
    locale,
    setLocale,
    toggleLocale,
    t: DICTIONARIES[locale],
  };
}
