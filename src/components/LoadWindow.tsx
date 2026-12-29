import { useXAxisScale, useYAxisScale } from 'recharts'

type LoadRow = { label: string; bandLow: number | null; bandHigh: number | null }

/** The ±20% range around the previous bar, drawn behind each bar of a load chart. */
export function LoadWindow({ rows }: { rows: LoadRow[] }) {
  const xScale = useXAxisScale()
  const yScale = useYAxisScale()
  if (!xScale || !yScale) return null
  return (
    <g>
      {rows.map((row, index) => {
        if (row.bandLow == null || row.bandHigh == null) return null
        const start = xScale(row.label, { position: 'start' })
        const end = xScale(row.label, { position: 'end' })
        const top = yScale(row.bandHigh)
        const bottom = yScale(row.bandLow)
        if (start == null || end == null || top == null || bottom == null) return null
        const slot = end - start
        const width = Math.min(52, slot * 0.62)
        return <rect key={index} x={start + (slot - width) / 2} y={top} width={width} height={Math.max(0, bottom - top)} rx={3} fill="rgba(14,165,233,0.08)" />
      })}
    </g>
  )
}
