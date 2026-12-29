export function Segment<T extends string>({
  label,
  value,
  options,
  onChange,
  className = '',
}: {
  label: string
  value: T
  options: { id: T; label: string }[]
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div className={`${className || 'flex'} rounded-lg border border-slate-200 bg-slate-50 p-0.5`} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors duration-[180ms] sm:py-1 ${
            value === option.id ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-400 hover:text-sky-600'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
