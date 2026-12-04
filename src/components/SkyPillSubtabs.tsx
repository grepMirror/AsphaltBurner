import type { ReactNode } from 'react'

export type SkyPillOption<T extends string> = {
  id: T
  label: string
  icon?: (on: boolean) => ReactNode
}

/**
 * Frosted Sky Glass Rail — StrideSky liquid-glass subtabs.
 * Soft translucent rail + white active thumb (not opaque sky track).
 */
export function SkyPillSubtabs<T extends string>({
  label,
  value,
  options,
  onChange,
  className = '',
}: {
  label: string
  value: T
  options: SkyPillOption<T>[]
  onChange: (id: T) => void
  className?: string
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`inline-flex max-w-full items-center gap-1.5 overflow-x-auto rounded-2xl border border-white/95 bg-white/60 p-1.5 shadow-sky-sm backdrop-blur-xl ${className}`}
    >
      {options.map((option) => {
        const on = value === option.id
        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={on}
            aria-label={option.label}
            title={option.label}
            onClick={() => onChange(option.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs transition-all duration-[180ms] ${
              on
                ? 'border border-sky-200/80 bg-white font-bold text-sky-700 shadow-sky-sm'
                : 'font-medium text-slate-600 hover:bg-white/50 hover:text-sky-700'
            }`}
          >
            {option.icon ? <span className="inline-flex h-3.5 w-3.5 items-center justify-center [&>svg]:h-3.5 [&>svg]:w-3.5">{option.icon(on)}</span> : null}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
