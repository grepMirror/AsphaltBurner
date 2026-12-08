import L from 'leaflet'
import { useEffect, useRef } from 'react'
import { DEFAULT_HR_METHOD, DEFAULT_REST_HR, DEFAULT_ZONES, INTENSITY_COLOR, intensityOf, type HrMethod, type ZoneEdges } from '../lib/intensity'
import { plural, useT } from '../lib/i18n'
import type { Activity } from '../types'

/** Standard colorful OSM basemap (Leaflet default style) for the whole app. */
const OSM_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

export function ActivityMap({
  activities,
  selectedId,
  maxHr,
  split = DEFAULT_ZONES,
  restHr = DEFAULT_REST_HR,
  method = DEFAULT_HR_METHOD,
  compact = false,
  onSelect,
}: {
  activities: Activity[]
  selectedId: string | null
  maxHr: number
  split?: ZoneEdges
  restHr?: number
  method?: HrMethod
  /** Sidebar preview: shorter frame, no zoom chrome or route count. */
  compact?: boolean
  onSelect: (id: string) => void
}) {
  useT()
  const hostRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const fitRef = useRef(() => {})
  const compactRef = useRef(compact)
  compactRef.current = compact

  useEffect(() => {
    const host = hostRef.current
    if (!host || mapRef.current) return
    host.replaceChildren()
    const map = L.map(host, { zoomControl: !compactRef.current, attributionControl: !compactRef.current, maxZoom: 19 })
    map.setView([45.9, 6.15], 10)
    L.tileLayer(OSM_URL, {
      attribution: OSM_ATTR,
      maxZoom: 19,
    }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    const timer = window.setTimeout(() => map.invalidateSize(), 150)
    let wasHidden = host.clientWidth === 0
    const observer = new ResizeObserver(() => {
      map.invalidateSize()
      if (wasHidden && host.clientWidth > 0) fitRef.current()
      wasHidden = host.clientWidth === 0
    })
    observer.observe(host)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  const signature = `${maxHr}|${restHr}|${method}|${split.join(',')}|${selectedId ?? ''}|${activities.map((activity) => activity.id).join(',')}|${compact ? 'c' : 'f'}`

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return
    layer.clearLayers()
    const bounds = L.latLngBounds([])
    for (const activity of activities) {
      if (activity.track.length < 2) continue
      const selected = activity.id === selectedId
      const level = intensityOf(activity, maxHr, split, { restHr, method })
      const line = L.polyline(activity.track, {
        color: selected ? '#0284C7' : level ? INTENSITY_COLOR[level] : '#64748b',
        weight: selected ? (compact ? 4 : 5) : 3,
        opacity: selected ? 1 : 0.88,
      })
      line.on('click', () => onSelectRef.current(activity.id))
      line.addTo(layer)
      bounds.extend(line.getBounds())
    }

    const fit = () => {
      const selected = activities.find((activity) => activity.id === selectedId)
      const pad = compact ? 18 : 36
      if (selected && selected.track.length >= 2) {
        map.fitBounds(L.latLngBounds(selected.track), { padding: [pad, pad], maxZoom: compact ? 13 : 14 })
      } else if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [compact ? 16 : 28, compact ? 16 : 28], maxZoom: 12 })
      }
    }
    fitRef.current = fit
    map.invalidateSize()
    fit()
    window.requestAnimationFrame(fit)
  }, [signature, activities, selectedId, maxHr, split, restHr, method, compact])

  const mapped = activities.filter((activity) => activity.track.length >= 2).length

  return (
    <div
      className={
        compact
          ? 'relative h-[160px] overflow-hidden rounded-xl border border-slate-200'
          : 'relative h-full min-h-[320px] overflow-hidden rounded-xl border border-slate-200 lg:min-h-[520px]'
      }
    >
      <div ref={hostRef} className="absolute inset-0 h-full w-full" />
      {compact ? null : (
        <p className="pointer-events-none absolute right-3 top-3 z-[400] rounded-md bg-white/90 px-2 py-1 text-xs text-slate-600 shadow-sm">
          {plural(mapped, '{count} route on the map', '{count} routes on the map')}
        </p>
      )}
    </div>
  )
}
