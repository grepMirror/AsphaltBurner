import { useEffect, useRef, type MutableRefObject } from 'react'
import { drawRunner } from '../lib/stickRunner'

/** Seconds one scene stays on screen before it crossfades to the next (run, cycle, swim). */
const SCENE_SECONDS = 8
const FADE_SECONDS = 1.2
const BURST_SECONDS = 1.1
/** Phones redraw at this rate: the backdrop must stay cheap there. */
const PHONE_FPS = 30

type Burst = { x: number; y: number; age: number }
type Draw = { w: number; h: number; s: number; t: number; px: number }
type Scene = (ctx: CanvasRenderingContext2D, d: Draw) => void

type Props = {
  /** Typing and a successful sign-in raise this; it decays by itself. */
  energy: MutableRefObject<number>
  /** The user paused the animation: draw one still frame instead. */
  paused: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function positiveMod(value: number, mod: number): number {
  return ((value % mod) + mod) % mod
}

/**
 * Where an athlete is along the screen: they cross it left to right and come back in at the left,
 * so they are seen even while the card covers the middle for a moment.
 */
function travelX(d: Draw, speed: number, start: number): number {
  const margin = 140 * d.s
  return positiveMod(d.w * start + d.t * speed * d.s, d.w + margin * 2) - margin + d.px * 0.6
}

/** Track lanes slide under a runner; speed lines rush past. */
function runScene(ctx: CanvasRenderingContext2D, d: Draw) {
  const { w, h, s, t, px } = d
  // The auth card sits mid-screen, so the track runs below it.
  const gy = h * 0.93

  ctx.save()
  ctx.strokeStyle = 'rgba(14,165,233,0.22)'
  ctx.lineWidth = 1.5
  ctx.setLineDash([22 * s, 18 * s])
  for (let lane = 0; lane < 3; lane += 1) {
    // A growing offset slides the dashes to the left: the ground flows back as the runner goes right.
    ctx.lineDashOffset = t * 150 * s - px * 0.5 + lane * 30 * s
    ctx.beginPath()
    ctx.moveTo(0, gy - 26 * s + lane * 26 * s)
    ctx.lineTo(w, gy - 26 * s + lane * 26 * s)
    ctx.stroke()
  }
  ctx.restore()

  ctx.save()
  ctx.strokeStyle = 'rgba(14,165,233,0.3)'
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  for (let i = 0; i < 9; i += 1) {
    const seed = ((i * 53) % 17) / 17
    const x = positiveMod(seed * (w + 200) - t * 260 * s, w + 200) - 100
    const y = gy - 110 * s + ((i * 37) % 5) * 16 * s
    const len = (40 + ((i * 29) % 40)) * s
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + len, y)
    ctx.stroke()
  }
  ctx.restore()

  // Stick runner: the stride follows the distance covered.
  drawRunner(ctx, travelX(d, 70, 0.3), gy, s, t * 6)
}

/** Rolling road with a rider; the wheels turn with the distance the road covers. */
function cycleScene(ctx: CanvasRenderingContext2D, d: Draw) {
  const { w, h, s, t, px } = d
  const gy = h * 0.94
  const r = 24 * s
  const cx = w * 0.5 + px * 0.6
  const wheelY = gy - r
  const roll = t * 120 * s

  ctx.save()
  ctx.strokeStyle = 'rgba(14,165,233,0.35)'
  ctx.lineWidth = 2
  ctx.beginPath()
  for (let x = 0; x <= w + 12; x += 12) {
    const y = gy + Math.sin((x + roll) * 0.03) * 2 * s
    if (x === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()
  ctx.restore()

  const rear = { x: cx - 46 * s, y: wheelY }
  const front = { x: cx + 46 * s, y: wheelY }
  ctx.save()
  ctx.strokeStyle = 'rgba(3,105,161,0.72)'
  ctx.lineWidth = 2.4 * s
  ctx.lineCap = 'round'
  for (const wheel of [rear, front]) {
    ctx.beginPath()
    ctx.arc(wheel.x, wheel.y, r, 0, Math.PI * 2)
    ctx.stroke()
    const angle = roll / r
    ctx.beginPath()
    for (let k = 0; k < 6; k += 1) {
      const a = angle + (k * Math.PI) / 3
      ctx.moveTo(wheel.x, wheel.y)
      ctx.lineTo(wheel.x + Math.cos(a) * r, wheel.y + Math.sin(a) * r)
    }
    ctx.stroke()
  }

  const bottom = { x: cx, y: wheelY + 6 * s }
  const seat = { x: cx - 12 * s, y: wheelY - 30 * s }
  const bar = { x: cx + 34 * s, y: wheelY - 34 * s }
  const head = { x: seat.x + 4 * s, y: seat.y - 26 * s }
  ctx.beginPath()
  ctx.moveTo(rear.x, rear.y)
  ctx.lineTo(bottom.x, bottom.y)
  ctx.lineTo(front.x, front.y)
  ctx.moveTo(bottom.x, bottom.y)
  ctx.lineTo(seat.x, seat.y)
  ctx.lineTo(rear.x, rear.y)
  ctx.moveTo(seat.x, seat.y)
  ctx.lineTo(bar.x, bar.y)
  ctx.lineTo(front.x, front.y)
  ctx.moveTo(seat.x, seat.y)
  ctx.lineTo(head.x - 2 * s, head.y + 9 * s)
  ctx.lineTo(bar.x, bar.y)
  ctx.stroke()
  ctx.fillStyle = 'rgba(3,105,161,0.72)'
  ctx.beginPath()
  ctx.arc(head.x, head.y, 7 * s, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Layered water with lane ropes and buoys, and a swimmer breathing above the surface. */
function swimScene(ctx: CanvasRenderingContext2D, d: Draw) {
  const { w, h, s, t } = d
  // The card sits mid-screen, so the water starts below it.
  const waterY = h * (w < h ? 0.86 : 0.84)
  const layers = [
    { amp: 7, speed: 1.6, offset: 0, drop: 0, color: 'rgba(125,211,252,0.42)' },
    { amp: 10, speed: 1.1, offset: 1.7, drop: 22, color: 'rgba(56,189,248,0.3)' },
    { amp: 13, speed: 0.8, offset: 3.1, drop: 46, color: 'rgba(14,165,233,0.18)' },
  ]
  const surfaceAt = (layer: (typeof layers)[number], x: number) =>
    waterY + layer.drop * s + Math.sin(x * 0.012 + t * layer.speed + layer.offset) * layer.amp * s
  const wave = (layer: (typeof layers)[number]) => {
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let x = 0; x <= w + 14; x += 14) ctx.lineTo(x, surfaceAt(layer, x))
    ctx.lineTo(w, h)
    ctx.closePath()
    ctx.fillStyle = layer.color
    ctx.fill()
  }
  for (const layer of layers) wave(layer)

  const rope = waterY - 14 * s
  ctx.save()
  ctx.strokeStyle = 'rgba(14,165,233,0.45)'
  ctx.lineWidth = 2
  ctx.setLineDash([10 * s, 8 * s])
  // The rope flows back to the left as the swimmer goes right.
  ctx.lineDashOffset = t * 60 * s
  ctx.beginPath()
  ctx.moveTo(0, rope)
  ctx.lineTo(w, rope)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(14,165,233,0.55)'
  for (let bx = positiveMod(-t * 60 * s, 60 * s); bx < w; bx += 60 * s) {
    ctx.beginPath()
    ctx.arc(bx, rope, 3 * s, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  // Stick swimmer in side view, freestyle: head above the surface, the body just under it.
  // Each arm goes round the shoulder: over the water to reach forward, then under it to pull back.
  const k = s * 1.3
  const sx = travelX(d, 50, 0.65)
  const surface = surfaceAt(layers[0], sx)
  const bob = Math.sin(t * 5) * 1.5 * k
  const shoulder = { x: sx, y: surface + 2 * k + bob }
  const hip = { x: sx - 36 * k, y: surface + 5 * k + bob }
  const head = { x: sx + 13 * k, y: surface - 2 * k + bob }
  const arm = (angle: number) => [
    shoulder,
    { x: shoulder.x + 13 * k * Math.cos(angle - 0.4), y: shoulder.y - 13 * k * Math.sin(angle - 0.4) },
    { x: shoulder.x + 25 * k * Math.cos(angle), y: shoulder.y - 25 * k * Math.sin(angle) },
  ]
  const leg = (kick: number) => [
    hip,
    { x: hip.x - 12 * k, y: hip.y + Math.sin(kick) * 5 * k },
    { x: hip.x - 26 * k, y: hip.y + Math.sin(kick + 0.9) * 8 * k },
  ]
  const stroke = (points: { x: number; y: number }[]) => {
    ctx.beginPath()
    points.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)))
    ctx.stroke()
  }
  ctx.save()
  ctx.strokeStyle = 'rgba(3,105,161,0.72)'
  ctx.fillStyle = 'rgba(3,105,161,0.72)'
  ctx.lineWidth = 3.2 * k
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  stroke(leg(t * 16))
  stroke(leg(t * 16 + Math.PI))
  stroke([hip, shoulder, head])
  stroke(arm(-t * 5.5))
  stroke(arm(-t * 5.5 + Math.PI))
  ctx.restore()

  // The surface wave goes over the swimmer again, so the body reads as being in the water.
  wave(layers[0])

  // The head stays above the water, drawn last so the wave does not tint it.
  ctx.save()
  ctx.fillStyle = 'rgba(3,105,161,0.72)'
  ctx.beginPath()
  ctx.arc(head.x, head.y, 7 * k, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

const SCENES: Scene[] = [runScene, cycleScene, swimScene]

function drawBursts(ctx: CanvasRenderingContext2D, bursts: Burst[], s: number) {
  ctx.save()
  for (const burst of bursts) {
    const life = 1 - burst.age / BURST_SECONDS
    const radius = (16 + burst.age * 220) * s
    ctx.globalAlpha = life * 0.7
    ctx.strokeStyle = 'rgb(14,165,233)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(burst.x, burst.y, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = life * 0.12
    ctx.fillStyle = 'rgb(56,189,248)'
    ctx.beginPath()
    ctx.arc(burst.x, burst.y, radius * 0.6, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/**
 * Full-screen canvas behind the sign-in card. Line art of running, cycling and swimming in the
 * sky palette, one scene at a time. Pointer moves add parallax, clicks outside the card send a
 * ripple, typing speeds the scene up. Still frame for reduced motion or when paused.
 */
export function SportBackdrop({ energy, paused }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const animate = !paused && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const coarse = window.matchMedia('(pointer: coarse)').matches
    const view = { w: 1, h: 1, s: 1 }
    const pointer = { target: 0.5, smooth: 0.5 }
    const bursts: Burst[] = []
    let clock = 0
    let distance = 0
    let raf = 0
    let last = 0
    let lastDraw = 0

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2)
      view.w = Math.max(1, rect.width)
      view.h = Math.max(1, rect.height)
      view.s = clamp(view.h / 640, 0.6, 1.25)
      canvas.width = Math.round(view.w * dpr)
      canvas.height = Math.round(view.h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const paint = () => {
      const { w, h, s } = view
      ctx.clearRect(0, 0, w, h)
      const sky = ctx.createLinearGradient(0, 0, 0, h)
      sky.addColorStop(0, '#F8FCFF')
      sky.addColorStop(1, '#E0F2FE')
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, w, h)

      const px = coarse ? 0 : (pointer.smooth - 0.5) * -28
      const draw: Draw = { w, h, s, t: distance, px }
      const local = clock % SCENE_SECONDS
      const index = Math.floor(clock / SCENE_SECONDS) % SCENES.length
      const fadeAt = SCENE_SECONDS - FADE_SECONDS
      const layer = (scene: Scene, alpha: number) => {
        ctx.save()
        ctx.globalAlpha = alpha
        scene(ctx, draw)
        ctx.restore()
      }
      if (local > fadeAt) {
        const mix = (local - fadeAt) / FADE_SECONDS
        layer(SCENES[index], 1 - mix)
        layer(SCENES[(index + 1) % SCENES.length], mix)
      } else {
        layer(SCENES[index], 1)
      }
      drawBursts(ctx, bursts, s)
    }

    const frame = (now: number) => {
      if (document.hidden) {
        raf = 0
        return
      }
      raf = requestAnimationFrame(frame)
      if (coarse && now - lastDraw < 1000 / PHONE_FPS) return
      const dt = clamp((now - last) / 1000, 0, 0.05)
      last = now
      lastDraw = now
      clock += dt
      distance += dt * (1 + energy.current) * (coarse ? 0.8 : 1)
      energy.current = Math.max(0, energy.current - dt * 0.8)
      pointer.smooth += (pointer.target - pointer.smooth) * Math.min(1, dt * 5)
      for (const burst of bursts) burst.age += dt
      while (bursts.length && bursts[0].age > BURST_SECONDS) bursts.shift()
      paint()
    }

    const start = () => {
      if (raf) return
      last = performance.now()
      lastDraw = 0
      raf = requestAnimationFrame(frame)
    }

    const observer = new ResizeObserver(() => {
      resize()
      if (!animate) paint()
    })
    observer.observe(canvas)
    resize()

    const onMove = (event: PointerEvent) => {
      if (coarse) return
      pointer.target = clamp(event.clientX / view.w, 0, 1)
    }
    const onDown = (event: PointerEvent) => {
      // Clicks on the card or its controls belong to the form, not the backdrop.
      if ((event.target as Element | null)?.closest?.('[data-auth-ui]')) return
      const rect = canvas.getBoundingClientRect()
      bursts.push({ x: event.clientX - rect.left, y: event.clientY - rect.top, age: 0 })
    }
    const onVisibility = () => {
      if (!document.hidden && animate) start()
    }

    if (animate) {
      start()
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerdown', onDown)
      document.addEventListener('visibilitychange', onVisibility)
    } else {
      paint()
    }

    return () => {
      cancelAnimationFrame(raf)
      raf = 0
      observer.disconnect()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onDown)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [paused, energy])

  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
}
