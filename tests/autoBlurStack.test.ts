import { describe, expect, it } from 'vitest'
import { findNotices } from '../src/shared/privacy/notices'
import type { Box } from '../src/shared/privacy/protocol'
import { inside } from './autoBlurFixtures'
import { HD, lookOf } from './autoBlurScanFixtures'

/*
 * A pushed stack of toasts, row by row (docs/design/auto-blur.md §6.13): each condition of the rule, one scenario
 * that needs it. Toasts as Windows stacks them at 1080p60: 364×104, 12 px from the right edge, the bottom slot 12 px
 * above a 48 px taskbar, each slot above 8 px higher; each slides in from the right over 0.3 s and out the same way
 * (or at once with animations off, or vanishes when clicked), and moves to another slot over 0.25 s.
 */

type Toast = (t: number) => Box | null
const screen = { capture: { method: 'native' as const, cursorInVideo: true, region: null, target: 'screen' as const, fps: 60 } }
const ease01 = (u: number): number => Math.max(0, Math.min(1, u))
const W = 364
const X = 1920 - 12 - W
const low = (h = 104): number => 1080 - 48 - 12 - h
const LOW = low()
const HIGH = LOW - 8 - 104

interface Spec {
  from: number
  to: number
  y0: number
  moves?: [number, number][]
  slide?: number
  move?: number
  vanish?: boolean
  h?: number
}
const toastOf = (sp: Spec): Toast => (t) => {
  const slide = sp.slide ?? 0.3
  const move = sp.move ?? 0.25
  if (t < sp.from - 1e-6 || (sp.vanish ? t >= sp.to - 1e-6 : t >= sp.to + slide - 1e-6)) return null
  const xin = slide > 0 ? X + (1 - ease01((t - sp.from) / slide)) * (W + 12) : X
  const xout = !sp.vanish && slide > 0 && t >= sp.to - 1e-6 ? X + ease01((t - sp.to) / slide) * (W + 12) : X
  const x = Math.max(xin, xout)
  if (x >= 1920) return null
  let y = sp.y0
  for (const [when, y1] of sp.moves ?? []) if (t >= when - 1e-6) y += (y1 - y) * (move > 0 ? ease01((t - when) / move) : 1)
  return [x, y, Math.min(W, 1920 - x), sp.h ?? 104]
}
/**
 * findNotices at 60 fps over toasts `specs` and `extra` changes: the toast frames no notice holds, the first and last
 * toast frames, the notices, and the last notice's end.
 */
const run = (specs: (Spec | Toast)[], seconds: number, extra: (t: number) => Box[] = () => []) => {
  const toasts = specs.map((sp) => (typeof sp === 'function' ? sp : toastOf(sp)))
  const look = lookOf(HD, 60, seconds, (_i, t) => {
    const changed: Box[] = []
    for (const at of toasts) {
      const now = at(t)
      const before = at(t - 2 / 60)
      if (now && before && now.every((v, k) => Math.abs(v - before[k]) < 0.5)) continue
      if (now) changed.push(now)
      if (before) changed.push(before)
    }
    changed.push(...extra(t))
    return { changed }
  })
  const found = findNotices(look, screen)
  const bad: string[] = []
  let first = Infinity
  let last = 0
  for (let k = 0; k < seconds * 60; k++) {
    const t = Math.round((k / 60) * 1e6) / 1e6
    toasts.forEach((at, i) => {
      const b = at(t)
      if (!b) return
      first = Math.min(first, t)
      last = Math.max(last, t)
      if (!found.some((n) => t >= n.start - 1e-9 && t < n.end && inside({ x: b[0], y: b[1], w: b[2], h: b[3] }, { x: n.box[0] - 0.5, y: n.box[1] - 0.5, w: n.box[2] + 1, h: n.box[3] + 1 }))) bad.push(`${'ABCDEFGH'[i]} ${t.toFixed(3)}`)
    })
  }
  return { bad, first, last, found, end: Math.max(0, ...found.map((n) => n.end)) }
}
describe('auto-blur §6.13: a pushed stack, row by row', () => {
  it('A cover starts at the first source frame its change can show in, also when that frame was not analysed (a microsecond before its worked-out time, the look data rounding its times)', () => {
    // At 60 fps every second frame is analysed; a toast first showing at 10.083 s is seen at 10.1 s. 10.066667 s is
    // rounded up in the look data, so the frame after it, worked out, came out after 10.083333 s.
    const alone = run([{ from: 10.08, to: 15, y0: LOW }], 30)
    expect(alone.bad).toEqual([])
    // The same for a stack's arrival: B arrives at 12.08 s and pushes A.
    const pushed = run([{ from: 10, to: 16, y0: LOW, moves: [[12.08, HIGH]] }, { from: 12.08, to: 18, y0: LOW }], 30)
    expect(pushed.bad).toEqual([])
  })
})
