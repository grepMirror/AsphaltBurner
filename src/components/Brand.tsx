/** The name as shown: AsphaltBurner, with Burner in bold. One element, so a flex gap cannot split it. */
export function Wordmark() {
  return (
    <span>
      Asphalt<strong>Burner</strong>
    </span>
  )
}

/** The AsphaltBurner wordmark with its mark. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`ab-brand ${compact ? 'text-base' : ''}`}>
      <span className="ab-brand-mark">
        <img src={`${import.meta.env.BASE_URL}icons/icon_asphaltbuner.svg`} alt="" width={28} height={28} />
      </span>
      <Wordmark />
    </span>
  )
}
