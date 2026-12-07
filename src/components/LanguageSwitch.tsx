import type { ReactNode } from 'react'
import { setLang, useLang, useT, type Lang } from '../lib/i18n'

/** French / English switch. Shared by the sign-in page and the profile popup. */
export function LanguageSwitch() {
  const t = useT()
  const lang = useLang()
  return (
    <div role="group" aria-label={t('Language')} className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
      <LangOption id="fr" active={lang === 'fr'} label="Français" flag={<FrenchFlag />} />
      <LangOption id="en" active={lang === 'en'} label="English" flag={<BritishFlag />} />
    </div>
  )
}

function LangOption({ id, active, label, flag }: { id: Lang; active: boolean; label: string; flag: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      title={label}
      onClick={() => setLang(id)}
      className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 transition-colors ${
        active ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'
      }`}
    >
      {flag}
      <span className="text-xs font-medium">{label}</span>
    </button>
  )
}

function FrenchFlag() {
  return (
    <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true" className="shrink-0 overflow-hidden rounded-[2px]">
      <rect width="6" height="12" fill="#002395" />
      <rect x="6" width="6" height="12" fill="#fff" />
      <rect x="12" width="6" height="12" fill="#ED2939" />
    </svg>
  )
}

function BritishFlag() {
  return (
    <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true" className="shrink-0 overflow-hidden rounded-[2px]">
      <rect width="18" height="12" fill="#012169" />
      <path d="M0 0 18 12M18 0 0 12" stroke="#fff" strokeWidth="2.4" />
      <path d="M0 0 18 12M18 0 0 12" stroke="#C8102E" strokeWidth="1.2" />
      <path d="M9 0v12M0 6h18" stroke="#fff" strokeWidth="4" />
      <path d="M9 0v12M0 6h18" stroke="#C8102E" strokeWidth="2.2" />
    </svg>
  )
}
