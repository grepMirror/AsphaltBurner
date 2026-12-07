type Point = { x: number; y: number }

type RunnerOptions = {
  /** Stroke and head color. */
  color?: string
  /** 1 runs to the right, -1 to the left. Values in between squeeze the figure, like a turn. */
  facing?: number
}

const DEFAULT_COLOR = 'rgba(3,105,161,0.72)'

/**
 * A stick runner in side view. `x` is the body center, `groundY` the line under the feet,
 * `scale` the size (1 is about 82 px tall), `phase` the stride in radians: one full turn is two steps.
 */
export function drawRunner(ctx: CanvasRenderingContext2D, x: number, groundY: number, scale: number, phase: number, options: RunnerOptions = {}) {
  const { color = DEFAULT_COLOR, facing = 1 } = options
  const s = scale
  const bob = Math.abs(Math.sin(phase)) * 3 * s
  const hip: Point = { x: 0, y: groundY - 36 * s - bob }
  const neck: Point = { x: 5 * s, y: groundY - 68 * s - bob }
  const head: Point = { x: 10 * s, y: groundY - 82 * s - bob }

  const leg = (p: number): Point[] => {
    const thigh = 0.7 * Math.sin(p)
    const knee = { x: hip.x + 18 * s * Math.sin(thigh), y: hip.y + 18 * s * Math.cos(thigh) }
    const shin = thigh - 0.9 * Math.max(0, Math.cos(p))
    return [hip, knee, { x: knee.x + 16 * s * Math.sin(shin), y: knee.y + 16 * s * Math.cos(shin) }]
  }
  const arm = (p: number): Point[] => {
    const upper = -0.8 * Math.sin(p)
    const elbow = { x: neck.x + 12 * s * Math.sin(upper), y: neck.y + 12 * s * Math.cos(upper) + 2 * s }
    return [neck, elbow, { x: elbow.x + 10 * s * Math.sin(upper + 1.2), y: elbow.y + 10 * s * Math.cos(upper + 1.2) }]
  }
  const stroke = (points: Point[]) => {
    ctx.beginPath()
    points.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)))
    ctx.stroke()
  }

  ctx.save()
  ctx.translate(x, 0)
  ctx.scale(facing, 1)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 3.2 * s
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  stroke(leg(phase))
  stroke(leg(phase + Math.PI))
  stroke(arm(phase + Math.PI))
  stroke(arm(phase))
  stroke([hip, neck])
  ctx.beginPath()
  ctx.arc(head.x, head.y, 8 * s, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}
