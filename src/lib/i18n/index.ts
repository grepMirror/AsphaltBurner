import { useSyncExternalStore } from 'react'
import { fr } from './dictionary'

/**
 * Translation core. The English text is the key: `t('Calendar')` returns "Calendar" in English and the
 * French entry in `fr.ts` otherwise. A key missing from `fr.ts` fails `tsc`, so both languages stay complete.
 * Placeholders are written `{name}` and filled from the params object.
 */
export type Lang = 'fr' | 'en'
export type Key = keyof typeof fr
type Params = Record<string, string | number>

export const LANGS: { id: Lang; label: string }[] = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
]

const KEY = 'asphaltburner.lang'
const LOCALE: Record<Lang, string> = { fr: 'fr-FR', en: 'en-GB' }

function readLang(): Lang {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw === 'en' || raw === 'fr') return raw
  } catch {
    /* keep the default */
  }
  return 'fr'
}

let current: Lang = readLang()
const listeners = new Set<() => void>()

if (typeof document !== 'undefined') document.documentElement.lang = current

export function getLang(): Lang {
  return current
}

export function setLang(lang: Lang): void {
  if (lang === current) return
  current = lang
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    /* the choice still applies for this visit */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lang
  listeners.forEach((listen) => listen())
}

function subscribe(listen: () => void): () => void {
  listeners.add(listen)
  return () => listeners.delete(listen)
}

/** Translate a key. Usable outside React (lib code): it always reads the current language. */
export function t(key: Key, params?: Params): string {
  let text: string = current === 'fr' ? fr[key] : key
  if (params) for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value))
  return text
}

/** Singular or plural by count. French uses the singular for 0 and 1. */
export function plural(count: number, one: Key, other: Key, params?: Params): string {
  const singular = current === 'fr' ? count <= 1 : count === 1
  return t(singular ? one : other, { count, ...params })
}

/** The current language. Re-renders the component when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang)
}

/** Re-renders the component when the language changes, and returns `t`. */
export function useT(): typeof t {
  useLang()
  return t
}

/** Number with the locale separators (`1 234,5` in French). */
export function num(value: number, digits = 0): string {
  return new Intl.NumberFormat(LOCALE[current], { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)
}

/** Date or time with the locale of the current language. */
export function fmtDate(value: Date | string | number, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALE[current], options).format(new Date(value))
}

/** Locale tag for `toLocaleString` calls. */
export function locale(): string {
  return LOCALE[current]
}

/** Upper-cases the first letter (French month and weekday names are lower case in Intl). */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Month name, `month` 0 = January. */
export function monthName(month: number, style: 'long' | 'short' = 'long'): string {
  return capitalize(new Intl.DateTimeFormat(LOCALE[current], { month: style }).format(new Date(2026, month, 1)))
}

/** Weekday name, `index` 0 = Monday (the app's weeks start on Monday). */
export function weekdayName(index: number, style: 'long' | 'short' = 'short'): string {
  // 5 January 2026 is a Monday.
  return capitalize(new Intl.DateTimeFormat(LOCALE[current], { weekday: style }).format(new Date(2026, 0, 5 + index)))
}
