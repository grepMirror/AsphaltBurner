import L from 'leaflet'
import { useEffect, useRef } from 'react'
import { DEFAULT_HR_METHOD, DEFAULT_REST_HR, DEFAULT_ZONES, INTENSITY_COLOR, intensityOf, type HrMethod, type ZoneEdges } from '../lib/intensity'
import { plural, useT } from '../lib/i18n'
import type { Activity } from '../types'

export function ActivityMap({
  activities,
  selectedId,
  maxHr,
  split = DEFAULT_ZONES,
  restHr = DEFAULT_REST_HR,
  method = DEFAULT_HR_METHOD,
  onSelect,
}: {
  activities: Activity[]
  selectedId: string | null
  maxHr: number
  split?: ZoneEdges
  restHr?: number
  method?: HrMethod
  onSelect: (id: string) => void
}) {
  useT()
  const hostRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const fitRef = useRef(() => {})

  useEffect(() => {
    const host = hostRef.current
    if (!host || mapRef.current) return
    host.replaceChildren()
    const map = L.map(host, { zoomControl: true, maxZoom: 16 })
    map.setView([45.9, 6.15], 10)
    const attribution = 'Tiles &copy; Esri'
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution,
      maxZoom: 16,
    }).addTo(map)
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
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

  const signature = `${maxHr}|${restHr}|${method}|${split.join(',')}|${selectedId ?? ''}|${activities.map((activity) => activity.id).join(',')}`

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
        color: selected ? '#f8fafc' : level ? INTENSITY_COLOR[level] : '#94a3b8',
        weight: selected ? 5 : 3,
        opacity: selected ? 1 : 0.82,
      })
      line.on('click', () => onSelectRef.current(activity.id))
      line.addTo(layer)
      bounds.extend(line.getBounds())
    }

    const fit = () => {
      const selected = activities.find((activity) => activity.id === selectedId)
      if (selected && selected.track.length >= 2) {
        map.fitBounds(L.latLngBounds(selected.track), { padding: [36, 36], maxZoom: 14 })
      } else if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [28, 28], maxZoom: 12 })
      }
    }
    fitRef.current = fit
    map.invalidateSize()
    fit()
    window.requestAnimationFrame(fit)
  }, [signature, activities, selectedId, maxHr, split, restHr, method])

  const mapped = activities.filter((activity) => activity.track.length >= 2).length

  return (
    <div className="relative h-full min-h-[320px] lg:min-h-[520px] overflow-hidden rounded-xl border border-white/10">
      <div ref={hostRef} className="absolute inset-0" />
      <p className="pointer-events-none absolute right-3 top-3 z-[400] rounded-md bg-black/70 px-2 py-1 text-xs text-white/80">
        {plural(mapped, '{count} route on the map', '{count} routes on the map')}
      </p>
    </div>
  )
}
