import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { addLookFrames, emptyLook, type LookData } from '../src/shared/privacy/look'
import { findNotices, type Notice } from '../src/shared/privacy/notices'
import { parseLookFrames, type Box } from '../src/shared/privacy/protocol'
import { inside, lookOf, tilesOf } from './autoBlurScanFixtures'

/*
 * The stack corpus's families (docs/design/auto-blur.md §6.13): a case or two of each, built as the corpus builds them.
 * Windows' toasts at display scale s are 364s wide, 12s from the right edge, the bottom slot 12s above a 48s taskbar
 * and each slot above 8s higher; a toast slides in from the right over 0.3 s and out the same way, or appears and
 * vanishes at once with animations off, and moves a slot over 0.25 s. At each analysed frame a toast that moved since
 * the analysed frame before changes its box then and now; the page's changes add theirs, also under a toast (a
 * see-through toast), but for the opaque family's. Each case checks every toast frame is held by a notice, and what
 * the family is about: that the cover ends with the toasts, or that a page without toasts gets none.
 */

type Toast = (t: number) => Box | null
interface Size {
  width: number
  height: number
}
const HD: Size = { width: 1920, height: 1080 }
const QHD: Size = { width: 2560, height: 1440 }
const ease01 = (u: number): number => Math.max(0, Math.min(1, u))

interface Geo {
  size: Size
  s: number
  W: number
  X: number
  low: (h?: number) => number
  LOW: number
  HIGH: number
  TOP3: number
}
const geoOf = (size: Size, s: number): Geo => {
  const low = (h = 104 * s): number => size.height - 48 * s - 12 * s - h
  const LOW = low()
  const HIGH = LOW - 8 * s - 104 * s
  return { size, s, W: 364 * s, X: size.width - 12 * s - 364 * s, low, LOW, HIGH, TOP3: HIGH - 8 * s - 104 * s }
}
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
const OFF = { slide: 0, move: 0, vanish: true } as const
const toastOf = (g: Geo, sp: Spec): Toast => (t) => {
  const slide = sp.slide ?? 0.3
  const move = sp.move ?? 0.25
  if (t < sp.from - 1e-6 || (sp.vanish ? t >= sp.to - 1e-6 : t >= sp.to + slide - 1e-6)) return null
  const xin = slide > 0 ? g.X + (1 - ease01((t - sp.from) / slide)) * (g.W + 12 * g.s) : g.X
  const xout = !sp.vanish && slide > 0 && t >= sp.to - 1e-6 ? g.X + ease01((t - sp.to) / slide) * (g.W + 12 * g.s) : g.X
  const x = Math.max(xin, xout)
  if (x >= g.size.width) return null
  let y = sp.y0
  for (const [when, y1] of sp.moves ?? []) if (t >= when - 1e-6) y += (y1 - y) * (move > 0 ? ease01((t - when) / move) : 1)
  return [x, y, Math.min(g.W, g.size.width - x), sp.h ?? 104 * g.s]
}
/**
 * Toasts as Windows stacks them: each new one at the bottom, lifting the ones showing by its height and 8s (at once with
 * `instant`, which also makes them appear and vanish at once) and, with `closeUp`, letting them down when it goes. Each
 * toast: [from, to, height, vanishes].
 */
const lifted = (g: Geo, ts: [number, number, number, boolean][], instant: boolean, closeUp: boolean): Toast[] => {
  const move = instant ? 0 : 0.25
  const slide = instant ? 0 : 0.3
  const step = (t: number, at: number): number => (move > 0 ? ease01((t - at) / move) : t >= at - 1e-6 ? 1 : 0)
  return ts.map(([from, to, h, vanish], i) => (t: number): Box | null => {
    if (t < from - 1e-6 || (vanish || instant ? t >= to - 1e-6 : t >= to + slide - 1e-6)) return null
    const x = slide > 0 ? Math.max(g.X + (1 - ease01((t - from) / slide)) * (g.W + 12 * g.s), !vanish && t >= to - 1e-6 ? g.X + ease01((t - to) / slide) * (g.W + 12 * g.s) : g.X) : g.X
    if (x >= g.size.width) return null
    let lift = 0
    for (const [oFrom, oTo, oH, oVanish] of ts.slice(i + 1)) {
      if (oFrom >= to) continue
      const gone = oVanish || instant ? oTo : oTo + slide
      lift += (oH + 8 * g.s) * step(t, oFrom) * (closeUp && gone < to ? 1 - step(t, gone) : 1)
    }
    return [x, g.low(h) - lift, Math.min(g.W, g.size.width - x), h]
  })
}
/** The page above the taskbar. */
const pageOf = (g: Geo): Box => [0, 0, g.size.width, g.size.height - 48 * g.s]
/** Changes of `box` during each span. */
const during = (spans: [number, number][], box: Box) => (t: number): Box[] => (spans.some(([a, b]) => t >= a && t < b) ? [box] : [])

interface Case {
  size: Size
  fps: number
  seconds: number
  toasts: Toast[]
  /** Other changes at each analysed frame (the page, a widget, a pop-up). */
  extra?: (t: number) => Box[]
  /** Changes behind a toast that shows unmoved are hidden (transparency effects off). */
  opaque?: boolean
  /** Real look data: the toasts are the truth only. */
  look?: LookData
}
const screen = (fps: number) => ({ capture: { method: 'native' as const, cursorInVideo: true, region: null, target: 'screen' as const, fps } })
/** `b` minus `h`: up to four boxes. */
const minus = (b: Box, h: Box): Box[] => {
  const [x0, y0, x1, y1] = [b[0], b[1], b[0] + b[2], b[1] + b[3]]
  const [hx0, hy0, hx1, hy1] = [h[0], h[1], h[0] + h[2], h[1] + h[3]]
  if (hx1 <= x0 || hx0 >= x1 || hy1 <= y0 || hy0 >= y1) return [b]
  const my0 = Math.max(y0, hy0)
  const my1 = Math.min(y1, hy1)
  const out: Box[] = [[x0, y0, x1 - x0, hy0 - y0], [x0, hy1, x1 - x0, y1 - hy1], [x0, my0, hx0 - x0, my1 - my0], [hx1, my0, x1 - hx1, my1 - my0]]
  return out.filter((r) => r[2] > 1e-6 && r[3] > 1e-6)
}
/**
 * findNotices on a case: the toast frames no notice holds (each notice's box widened by half a pixel), the last toast
 * frame, the notices, the last one's end, and the notices over no toast in any frame they show (false).
 */
const run = (c: Case) => {
  const step = Math.max(1, Math.ceil(c.fps / 30 - 1e-9))
  const look =
    c.look ??
    lookOf(c.size, c.fps, c.seconds, (_i, t) => {
      const changed: Box[] = []
      const still: Box[] = []
      for (const at of c.toasts) {
        const now = at(t)
        const before = at(t - step / c.fps)
        if (now && before && now.every((v, k) => Math.abs(v - before[k]) < 0.5)) {
          still.push(now)
          continue
        }
        if (now) changed.push(now)
        if (before) changed.push(before)
      }
      let extra = c.extra ? c.extra(t) : []
      if (c.opaque) for (const h of still) extra = extra.flatMap((b) => minus(b, h))
      return { changed: [...changed, ...extra] }
    })
  const found = findNotices(look, screen(c.fps))
  const holds = (n: Notice, b: Box): boolean => inside(b, [n.box[0] - 0.5, n.box[1] - 0.5, n.box[2] + 1, n.box[3] + 1])
  const overlaps = (n: Notice, b: Box): boolean => b[0] < n.box[0] + n.box[2] && n.box[0] < b[0] + b[2] && b[1] < n.box[1] + n.box[3] && n.box[1] < b[1] + b[3]
  const bad: string[] = []
  const real = new Set<Notice>()
  let last = -1
  for (let k = 0; k < Math.round(c.seconds * c.fps); k++) {
    const t = Math.round((k / c.fps) * 1e6) / 1e6
    c.toasts.forEach((at, i) => {
      const b = at(t)
      if (!b) return
      last = t
      const on = found.filter((n) => t >= n.start - 1e-9 && t < n.end)
      for (const n of on) if (overlaps(n, b)) real.add(n)
      if (!on.some((n) => holds(n, b))) bad.push(`${'ABCDEFGHIJKLMNOP'[i] ?? i} ${t.toFixed(3)}`)
    })
  }
  return { bad, last, found, end: Math.max(0, ...found.map((n) => n.end)), falseOnes: found.filter((n) => !real.has(n)) }
}
/** Whether a notice covers some of [a, b] by more than a frame or two at either end (the corner is not left empty). */
const coversIn = (found: readonly Notice[], a: number, b: number): boolean => found.some((n) => n.start < b - 0.5 && n.end > a + 0.6)

/** A seeded random source (a hashed seed, then an LCG), as the corpus's pages draw theirs. */
const rngOf = (seed: number): (() => number) => {
  let s = Math.imul((seed >>> 0) ^ 0x2545f491, 0x9e3779b1) >>> 0
  s = Math.imul(s ^ (s >>> 15), 0x85ebca6b) >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
/**
 * A 10-minute page of an ordinary screen recording, drawn at random as the corpus draws its no-toast pages: scrolls and
 * page and window changes every 2-20 s, bursts of typing, the pointer (now and then over the corner), the taskbar's clock
 * and an icon flashing, maybe a video, a side panel, a chat bubble, a scroll bar thumb and a back-to-top button; with
 * `popups` also pop-ups the user opens in the corners now and then (a tray flyout above the taskbar, a chat card above
 * its bubble, a download panel at the top right, 3-60 s each, opening and closing at once or over 0.2 s). `quiet` keeps
 * the page still for a while (a stack's push seen), `popFrom` and `videoFrom` are where the pop-ups and the video may
 * start. Returns its setup, the changes at a time and the pop-ups' spans and boxes.
 */
const busyPage = (seed: number, o: { popups: boolean; salt: number; quiet?: [number, number]; popFrom: number; videoFrom: number }) => {
  const r = rngOf(seed + o.salt)
  const setups: [Size, number][] = [[HD, 1], [HD, 1.25], [QHD, 1.5], [{ width: 3840, height: 2160 }, 1.5]]
  const [size, s] = setups[Math.floor(r() * setups.length)]
  const fps = r() < 0.5 ? 30 : 60
  const { width: Wf, height: Hf } = size
  const P: Box = [0, 0, Wf, Hf - 48 * s]
  const seconds = 600
  const events: [number, number, Box][] = []
  for (let t = r() * 5; t < seconds; t += 2 + r() * 18) {
    const k = r()
    const box: Box = k < 0.55 ? P : k < 0.65 ? [0, 0, Wf, Hf] : k < 0.85 ? [Wf / 2, 0, Wf / 2, Hf - 48 * s] : [0, 0, (Wf * 2) / 3, Hf - 48 * s]
    events.push([t, t + 0.15 + r() * 1.35, box])
  }
  for (let t = r() * 30; t < seconds; t += 10 + r() * 50) {
    const y = 100 * s + r() * (Hf - 300 * s)
    const x0 = 40 * s + r() * Wf * 0.3
    const long = 1 + r() * 5
    for (let u = 0; u < long; u += 0.1) events.push([t + u, t + u + 0.05, [x0 + u * 60 * s, y, 24 * s, 28 * s]])
  }
  for (let t = r() * 5; t < seconds; t += 3 + r() * 12) {
    const long = 1 + r() * 3
    const corner = r() < 0.3
    const x0 = corner ? Wf - 500 * s : r() * Wf * 0.8
    const y0 = corner ? Hf - 450 * s : r() * Hf * 0.8
    const vx = (r() - 0.5) * 600 * s
    const vy = (r() - 0.5) * 400 * s
    for (let u = 0; u < long; u += 1 / 30) events.push([t + u, t + u + 1 / 30, [Math.max(0, Math.min(Wf - 32 * s, x0 + vx * u)), Math.max(0, Math.min(Hf - 32 * s, y0 + vy * u)), 32 * s, 32 * s]])
  }
  const flashes: [number, number][] = []
  for (let t = 30 + r() * 120; t < seconds; t += 120 + r() * 180) flashes.push([t, Wf * 0.3 + Math.floor(r() * 10) * 48 * s])
  const video = r() < 0.4 ? ([r() < 0.5 ? Wf - 420 * s : Wf * 0.3, Hf * 0.35, 400 * s, 225 * s] as Box) : null
  const videoSpan: [number, number] = [o.videoFrom + r() * 200, 300 + r() * 300]
  const panel = r() < 0.5
  const chat = r() < 0.5
  const thumb = r() < 0.7
  const top = r() < 0.5
  const pops: [number, number, Box][] = []
  if (o.popups)
    for (let t = o.popFrom + r() * 40; t < seconds - 70; t += 30 + r() * 90) {
      const k = r()
      const long = 3 + r() * 57
      const box: Box = k < 0.4 ? [Wf - 372 * s, Hf - 48 * s - 312 * s, 360 * s, 300 * s] : k < 0.75 ? [Wf - 300 * s, Hf - 48 * s - 340 * s, 280 * s, 250 * s] : [Wf - 412 * s, 12 * s, 400 * s, 200 * s]
      const open = r() < 0.5 ? 1 / 30 : 0.2
      pops.push([t, t + long + open, box])
      events.push([t, t + open, box], [t + long, t + long + open, box])
    }
  const bySec = new Map<number, [number, number, Box][]>()
  for (const e of events)
    for (let k = Math.floor(e[0]); k <= Math.floor(e[1]); k++) {
      if (!bySec.has(k)) bySec.set(k, [])
      bySec.get(k)!.push(e)
    }
  const scrollEnds = events.filter((e) => e[2] === P).map((e) => e[1])
  const extra = (t: number): Box[] => {
    if (o.quiet && t >= o.quiet[0] && t < o.quiet[1]) return []
    const out: Box[] = []
    for (const [a, b, box] of bySec.get(Math.floor(t)) ?? []) if (t >= a && t < b) out.push(box)
    if (t % 60 < 0.1) out.push([Wf - 90 * s, Hf - 40 * s, 70 * s, 35 * s])
    for (const [a, x] of flashes) if (t >= a && t < a + 4 && (t - a) % 0.5 < 0.1) out.push([x, Hf - 46 * s, 44 * s, 44 * s])
    if (video && t >= videoSpan[0] && t < videoSpan[1]) out.push(video)
    if (panel) {
      const ph = t % 47
      const w = 360 * s
      if (ph >= 20 && ph < 20.3) out.push([Wf - w * ease01((ph - 20) / 0.3), 80 * s, w, Hf - 48 * s - 80 * s])
      if (ph >= 35 && ph < 35.3) out.push([Wf - w, 80 * s, w, Hf - 48 * s - 80 * s])
    }
    if (chat && t % 9 < 0.1) out.push([Wf - 80 * s, Hf - 48 * s - 80 * s, 60 * s, 60 * s])
    if (thumb && scrollEnds.some((b) => t >= b - 0.5 && t < b + 0.4)) out.push([Wf - 17 * s, Hf * 0.3, 17 * s, 200 * s])
    if (top && scrollEnds.some((b) => Math.abs(t - (b + 1 / fps)) < 0.5 / fps)) out.push([Wf - 68 * s, Hf - 48 * s - 68 * s, 48 * s, 48 * s])
    return out
  }
  return { size, s, fps, seconds, extra, pops }
}

/**
 * Real look data: the helper's look caches of cached e2e recordings (gzipped JSON, base64), with, for A16's toast
 * fixtures, the planted items in their toasts by source frame (scripts/privacy/make-track-fixtures.mjs's truth).
 */
const REAL = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/autoblur-real-looks.json'), 'utf8')) as Record<'toast-push' | 'toasts' | 'a1', { look: string; items?: Record<string, [number, number, number, number, number][]> }>
/** A real look cache and the planted items in its toasts, as toasts. */
const realLook = (name: keyof typeof REAL): { look: LookData; toasts: Toast[]; fps: number; seconds: number; size: Size } => {
  const rec = REAL[name]
  const raw = JSON.parse(gunzipSync(Buffer.from(rec.look, 'base64')).toString('utf8'))
  const look = emptyLook({ width: raw.width, height: raw.height }, raw.fps)
  addLookFrames(look, parseLookFrames(raw.frames)!)
  const byFrame = Object.values(rec.items ?? {}).map((list) => new Map(list.map(([n, ...b]) => [n, b as Box])))
  const step = look.step
  return { look, fps: raw.fps, size: { width: raw.width, height: raw.height }, seconds: (raw.frames.length * step) / raw.fps, toasts: byFrame.map((m) => (t: number) => m.get(Math.round(t * raw.fps)) ?? null) }
}

/**
 * A picture-in-picture window at the bottom right, as check-r1's stack-video cases make it: opened at once at `open` and
 * closed at once at `close`; between, a box of 40-70% of it changes at each analysed frame (a talking head), and every
 * `cadence`-th analysed frame repeats the one before (a 24 or 25 fps video in a 30 fps recording).
 */
const pip = (V: Box, open: number, close: number, cadence: number, fps = 30) => {
  const rng = (seed: number): (() => number) => {
    let s = Math.imul((seed >>> 0) ^ 0x2545f491, 0x9e3779b1) >>> 0
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 4294967296
    }
  }
  return (t: number): Box[] => {
    if (t < open - 1e-6 || t >= close + 1 / fps - 1e-6) return []
    const f = Math.round(t * fps)
    const f0 = Math.round(open * fps)
    if (f === f0 || f === Math.round(close * fps)) return [V]
    if ((f - f0) % cadence === cadence - 1) return []
    const r = rng(f * 7919 + V[2])
    const w = V[2] * (0.4 + 0.3 * r())
    const h = V[3] * (0.5 + 0.4 * r())
    return [[V[0] + (V[2] - w) * (0.3 + 0.4 * r()), V[1] + (V[3] - h) * r(), w, h]]
  }
}

/**
 * The same window as check-r3's pip-edge cases make it: its motion box (40-70% of the window wide) anywhere in it, or
 * reaching its right edge (a talking head framed right, a pan); `cadence` 0 for a 30 fps video, repeating no frame.
 */
const pipMotion = (V: Box, open: number, close: number, cadence: number, atEdge: boolean, fps = 30) => {
  const rng = (seed: number): (() => number) => {
    let s = Math.imul((seed >>> 0) ^ 0x2545f491, 0x9e3779b1) >>> 0
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 4294967296
    }
  }
  return (t: number): Box[] => {
    if (t < open - 1e-6 || t >= close + 1 / fps - 1e-6) return []
    const f = Math.round(t * fps)
    const f0 = Math.round(open * fps)
    if (f === f0 || f === Math.round(close * fps)) return [V]
    if (cadence && (f - f0) % cadence === cadence - 1) return []
    const r = rng(f * 7919 + V[2] * 3 + (atEdge ? 1 : 2))
    const w = V[2] * (0.4 + 0.3 * r())
    const h = V[3] * (0.5 + 0.4 * r())
    const x = atEdge ? V[0] + V[2] - w : V[0] + (V[2] - w) * r()
    return [[x, V[1] + (V[3] - h) * r(), w, h]]
  }
}

/**
 * Real look data with `ins` seconds inserted at T, the screen still in them but for the toasts' changes (each toast that
 * moved since the analysed frame before changes its box then and now), its frames from T shifted by `ins` (the corpus's
 * check-r1 real-after-stack cases).
 */
const insertedLook = (real: LookData, T: number, ins: number, toasts: Toast[]): LookData => {
  const d = emptyLook(real.size, real.fps)
  const dt = real.step / real.fps
  const frames: LookData['frames'] = real.frames.filter((f) => f.t < T - 1e-9)
  for (let j = 0; j < Math.round(ins / dt); j++) {
    const t = Math.round((T + j * dt) * 1e6) / 1e6
    const changed: Box[] = []
    for (const at of toasts) {
      const now = at(t)
      const before = at(t - dt)
      if (now && before && now.every((v, k) => Math.abs(v - before[k]) < 0.5)) continue
      if (now) changed.push(now)
      if (before) changed.push(before)
    }
    frames.push({ t, key: j % 15 === 0, tiles: tilesOf(real.size, changed, real.k), moves: [] })
  }
  for (const f of real.frames) if (f.t >= T - 1e-9) frames.push({ ...f, t: Math.round((f.t + ins) * 1e6) / 1e6 })
  addLookFrames(d, frames)
  return d
}

describe('auto-blur §6.13: the stack corpus, a case of each family', () => {
  const g = geoOf(HD, 1)
  const P = pageOf(g)
  const pushed = (o: Partial<Spec> = {}): Spec[] => [
    { from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH]], ...o },
    { from: 12, to: 18, y0: g.LOW, ...o }
  ]

  it('review: the push the review found, A pushed up a slot by B, is covered at both slots and ends with B (f1ToastPush, a 60 s recording)', () => {
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: pushed().map((sp) => toastOf(g, sp)) })
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it('check1: a pushed stack behind a page above the taskbar that changes every 10 s ends with its last toast (f11Busy, 300 s)', () => {
    const r = run({ size: HD, fps: 60, seconds: 300, toasts: pushed().map((sp) => toastOf(g, sp)), extra: (t) => (t >= 20 && (t - 20) % 10 < 0.2 ? [P] : []) })
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(19)
  })

  it('check2: a picture-in-picture video changing just above the slots for two minutes keeps the stack covered no longer than 30 s past its last toast (f11Variants)', () => {
    const r = run({ size: HD, fps: 60, seconds: 120, toasts: pushed().map((sp) => toastOf(g, sp)), extra: (t) => (t % 0.1 < 0.1 ? [[1500, 560, 400, 225]] : []) })
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 30)
  })

  it("check2: a push hidden in a change with the page shows late, so the next toast's first strip shows more than 0.17 s before it: the stack is covered from that strip (f11Variants, page 0.6 s every 3 s, phase 2.65)", () => {
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: pushed().map((sp) => toastOf(g, sp)), extra: (t) => (t >= 2.65 && (t - 2.65) % 3 < 0.6 ? [P] : []) })
    expect(r.bad).toEqual([])
  })

  it('check3: a third toast arriving while the page changes, pushing two up a slot each, is covered to its going (stack3 R2-3 three)', () => {
    const toasts = ([
      { from: 10, to: 22, y0: g.LOW, moves: [[12, g.HIGH], [20, g.TOP3]] },
      { from: 12, to: 24, y0: g.LOW, moves: [[20, g.HIGH]] },
      { from: 20, to: 26, y0: g.LOW }
    ] as Spec[]).map((sp) => toastOf(g, sp))
    const r = run({ size: HD, fps: 60, seconds: 60, toasts, extra: during([[19.9, 20.5]], P) })
    expect(r.bad).toEqual([])
  })

  it('check4: animations off, a toast appearing in the emptied corner 12 s after the stack and shown 15 s is covered, and, as it may be the newer toast of one replaced in its slot at once going, so is the corner back to the going that emptied it (lateOff)', () => {
    const toasts = ([{ from: 10, to: 14, y0: g.LOW, moves: [[12, g.HIGH]], ...OFF }, { from: 12, to: 16, y0: g.LOW, ...OFF }, { from: 28, to: 43, y0: g.LOW, ...OFF }] as Spec[]).map((sp) => toastOf(g, sp))
    const r = run({ size: HD, fps: 60, seconds: 90, toasts })
    expect(r.bad).toEqual([])
    // C appearing at once in rows B's going emptied 12 s before reads the same as the newer toast of B replaced at once going,
    // and C vanishing at 43 s as a newer toast appearing (the phantom twin): the corner is covered from B's going, at most
    // 30 s before C came, to 30 s after C's vanishing, no longer (the owner's decision of 2 Dec 2026, privacy first for K10;
    // before it, the empty corner was not covered).
    expect(coversIn(r.found, 16, 28)).toBe(true)
    expect(r.end).toBeCloseTo(43 + 30, 1)
  })

  it('fixers: animations off, a toast 160 px high pushing two of 104 px up at once is covered with them (tallPush)', () => {
    const r = run({ size: HD, fps: 60, seconds: 40, toasts: lifted(g, [[10, 20, 104, true], [12, 21, 104, true], [14, 22, 160, true]], true, false) })
    expect(r.bad).toEqual([])
  })

  it("a16-real: the A16 toast-push and toasts fixtures' look data, from the helper: every planted item in their toasts is covered, and the pushed stack makes no union with its first toast", () => {
    for (const name of ['toast-push', 'toasts'] as const) {
      const c = realLook(name)
      const r = run({ ...c, look: c.look })
      expect(r.bad, name).toEqual([])
      if (name === 'toast-push') expect(r.found.filter((n) => n.stacked)).toEqual([])
    }
  })

  it('new-long-gaps: animations off, a toast 25 s after the push, shown 15 s, is covered, and so is the corner between the stack and it, back to the going that emptied it (both readings: it may be the newer toast of one replaced in its slot at once going)', () => {
    const toasts = ([{ from: 10, to: 25, y0: g.LOW, moves: [[12, g.HIGH]], ...OFF }, { from: 12, to: 27, y0: g.LOW, ...OFF }, { from: 37, to: 52, y0: g.LOW, ...OFF }] as Spec[]).map((sp) => toastOf(g, sp))
    const r = run({ size: HD, fps: 60, seconds: 72, toasts })
    expect(r.bad).toEqual([])
    // Covered back to B's going at 27 s (10 s before C came) and on to 30 s after C's vanishing at 52 s or the recording's end
    // at 72 s, the earlier (the owner's decision of 2 Dec 2026, privacy first for K10; before it, the corner was not covered).
    expect(coversIn(r.found, 27, 37)).toBe(true)
    expect(r.end).toBeCloseTo(Math.min(52 + 30, 72), 1)
  })

  it('new-anim-off: animations off, a toast appearing in the emptied corner 20 s after the stack is covered, and so is the corner until it comes, back to the going that emptied it (both readings: it may be the newer toast of one replaced in its slot at once going)', () => {
    const toasts = [...pushed(OFF), { from: 38, to: 43, y0: g.LOW, ...OFF }].map((sp) => toastOf(g, sp))
    const r = run({ size: HD, fps: 60, seconds: 63, toasts })
    expect(r.bad).toEqual([])
    // Covered back to B's going at 18 s (20 s before C came) and on to 30 s after C's vanishing at 43 s or the recording's end
    // at 63 s, the earlier (the owner's decision of 2 Dec 2026, privacy first for K10; before it, the corner was not covered).
    expect(coversIn(r.found, 18, 38)).toBe(true)
    expect(r.end).toBeCloseTo(Math.min(43 + 30, 63), 1)
  })

  it('new-click: the last toast of a stack clicked as its app opens over the page is covered to its going, and, as it may as well have stayed through that change, as long as a held toast', () => {
    const toasts = ([{ from: 10, to: 14, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 20, y0: g.LOW, vanish: true }] as Spec[]).map((sp) => toastOf(g, sp))
    const r = run({ size: HD, fps: 60, seconds: 80, toasts, extra: during([[20, 20.4]], P) })
    expect(r.bad).toEqual([])
    // B clicked as its app opens looks the same as the page changing under B as it stays: covered 30 s from the last frame
    // of its slide-in (12.3 s), no longer (the owner's decision of 2 Dec 2026, privacy first for K11; before it, the stack
    // ended with the page's change at 20.4 s).
    expect(r.end).toBeCloseTo(12.3 + 30, 1)
  })

  it("new-scroll: a third toast's push while the page scrolls 0.8 s from just before it is covered", () => {
    const toasts = ([
      { from: 10, to: 17, y0: g.LOW, moves: [[12, g.HIGH], [14, g.TOP3]] },
      { from: 12, to: 19, y0: g.LOW, moves: [[14, g.HIGH]] },
      { from: 14, to: 21, y0: g.LOW }
    ] as Spec[]).map((sp) => toastOf(g, sp))
    const r = run({ size: HD, fps: 60, seconds: 60, toasts, extra: during([[13.8, 14.6]], P) })
    expect(r.bad).toEqual([])
  })

  it('new-distractors: a side panel sliding open and shut over the corner every 15 s neither ends a stack going late early nor keeps it on after its last toast', () => {
    const panel = (t: number): Box[] => {
      const ph = t % 15
      if (ph >= 6.5 && ph < 6.8) return [[1920 - 360 * ease01((ph - 6.5) / 0.3), 80, 360, 1080 - 48 - 80]]
      if (ph >= 13.5 && ph < 13.8) return [[1920 - 360, 80, 360, 1080 - 48 - 80]]
      return []
    }
    const scrolls = (t: number): Box[] => (t >= 5.5 && (t - 5.5) % 7 < 0.5 ? [P] : [])
    const r = run({ size: HD, fps: 60, seconds: 70, toasts: ([{ from: 10, to: 26, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 36, y0: g.LOW }] as Spec[]).map((sp) => toastOf(g, sp)), extra: (t) => [...scrolls(t), ...panel(t)] })
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it('new-top-right: animations off, a stack at the top right, the newest at the top, and a toast into its emptied corner 20 s after it', () => {
    const TOP = 12
    const DOWN = TOP + 8 + 104
    const toasts = ([{ from: 10, to: 16, y0: TOP, moves: [[12, DOWN]], ...OFF }, { from: 12, to: 18, y0: TOP, ...OFF }, { from: 38, to: 43, y0: TOP, ...OFF }] as Spec[]).map((sp) => toastOf(g, sp))
    const r = run({ size: HD, fps: 60, seconds: 70, toasts })
    expect(r.bad).toEqual([])
    // At the top the slot toasts come to is the top one: C, appearing at once in rows B's going emptied 20 s before, may be the
    // newer toast of one replaced in its slot at once going, so the corner is covered back to that going, and on to 30 s
    // after C's vanishing or the recording's end at 70 s, the earlier (the owner's decision of 2 Dec 2026, privacy first for
    // K10; before it, the corner was not covered).
    expect(coversIn(r.found, 18, 38)).toBe(true)
    expect(r.end).toBeCloseTo(Math.min(43 + 30, 70), 1)
  })

  it('twins: animations off, a toast appearing hidden by the page and vanishing at once, and one appearing at once and vanishing hidden by the page (the same look data), are each covered', () => {
    const flashPages = during([[20, 20.5], [30, 30.5]], P)
    for (const c of [{ from: 20.2, to: 25 }, { from: 25, to: 30.2 }]) {
      const toasts = [...pushed(OFF), { ...c, y0: g.LOW, ...OFF }].map((sp) => toastOf(g, sp))
      const r = run({ size: HD, fps: 60, seconds: 60, toasts, extra: flashPages })
      expect(r.bad, `C ${c.from}-${c.to}`).toEqual([])
    }
  })

  it("opaque: with the toasts opaque (transparency effects off), a third toast's push while the page scrolls 0.3 s is covered", () => {
    const toasts = ([
      { from: 10, to: 17, y0: g.LOW, moves: [[12, g.HIGH], [14, g.TOP3]] },
      { from: 12, to: 19, y0: g.LOW, moves: [[14, g.HIGH]] },
      { from: 14, to: 21, y0: g.LOW }
    ] as Spec[]).map((sp) => toastOf(g, sp))
    const r = run({ size: HD, fps: 60, seconds: 60, toasts, extra: during([[14, 14.3]], P), opaque: true })
    expect(r.bad).toEqual([])
  })

  it('random-fxE: six toasts of 104 and 160 px in bursts, the page changing at random (scenario 463)', () => {
    const ts: [number, number, number, boolean][] = [[7.4193, 15.291, 160, false], [7.5235, 15.7537, 160, false], [11.4115, 16.3125, 104, false], [13.3081, 19.2969, 104, false], [15.7783, 23.7222, 104, false], [20.5749, 25.9967, 160, false]]
    const pages: [number, number][] = [[9.3259, 9.8816], [17.0753, 17.5935], [19.6284, 19.9817], [21.0993, 22.0294], [27.272, 27.8137], [35.8886, 36.6471], [41.3595, 42.2919], [46.6438, 46.9322], [50.3421, 50.768], [51.461, 51.8978], [55.8608, 56.2309], [57.3038, 57.9841]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // (The first toast, before the push: the first notice's from its first strip.)
    expect(r.bad.filter((x) => Number(x.slice(2)) >= 7.6)).toEqual([])
  })

  it("random-fxE: a toast coming into the emptied slot 0.3 s before the next one pushes it, 0.4 s before that push shows, is the push's and covered with its stack: the push is looked for the slide's 0.5 s before it shows (scenario 113, toasts closing up)", () => {
    const ts: [number, number, number, boolean][] = [[7.5521, 11.231, 104, false], [8.8461, 12.2524, 104, false], [13.0767, 17.1778, 104, true], [13.382, 20.0881, 104, true], [15.4954, 19.636, 104, false]]
    const pages: [number, number][] = [[8.5707, 9.4375], [9.9217, 10.4726], [22.1569, 22.5681], [33.0646, 33.911], [37.6663, 38.4357], [39.1115, 39.6479], [43.4852, 43.9456], [50.3748, 50.6034], [52.2732, 52.9489], [58.702, 58.9153]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, true), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // (The first toast while the page hides the second's push, before 11.2 s: a push the page hides, §6.13.)
    expect(r.bad.filter((x) => Number(x.slice(2)) >= 12)).toEqual([])
  })

  it('random-fxE-scaled: the same generator at 1440p and 150%, toasts closed by hand among them (scenario 245)', () => {
    const g15 = geoOf(QHD, 1.5)
    const ts: [number, number, number, boolean][] = [[7.2106, 15.0764, 240, true], [7.4576, 16.2147, 156, false], [7.7917, 15.0402, 156, true], [12.4155, 20.4625, 156, false], [16.5149, 22.5698, 240, false]]
    const pages: [number, number][] = [[17.896, 18.2131], [23.0606, 23.9709]]
    const r = run({ size: QHD, fps: 60, seconds: 60, toasts: lifted(g15, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [pageOf(g15)] : []) })
    expect(r.bad.filter((x) => Number(x.slice(2)) >= 7.9)).toEqual([])
  })

  it("random-fxE: a toast 160 px high and one of 104 px sliding in 0.29 s apart are two toasts slid in together: their appearance grew from its first strip by half that strip's height, which is enough (scenario 910)", () => {
    // At 1080p (tiles of 32 px) the first strip is the 160 px toast's six rows and the second toast's lift adds three.
    const ts: [number, number, number, boolean][] = [[6.0583, 9.2905, 104, false], [10.498, 17.6204, 160, false], [10.7832, 17.7516, 104, true], [11.0177, 16.5018, 104, false], [15.3951, 20.2763, 104, false], [19.9459, 23.321, 104, false]]
    const pages: [number, number][] = [[18.8826, 19.6224], [41.8506, 42.6868], [46.3227, 46.8609]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    expect(r.bad).toEqual([])
  })

  it('random2: a session at 1080p and 125%, three bursts about 28 s apart, toasts clicked among them, the page changing (session 926)', () => {
    const g125 = geoOf(HD, 1.25)
    const ts: [number, number, number, boolean][] = [[4.8715, 15.0547, 130, false], [7.6869, 17.8702, 130, false], [35.4716, 45.6548, 130, true], [59.7418, 69.9251, 130, true], [60.0059, 70.1891, 130, false], [62.3469, 75.2467, 130, false]]
    const pages: [number, number][] = [[6.4271, 6.9046], [14.4149, 14.9541], [43.0837, 43.5618]]
    const r = run({ size: HD, fps: 60, seconds: 90, toasts: lifted(g125, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [pageOf(g125)] : []) })
    expect(r.bad).toEqual([])
  })

  it('check-r1: a picture-in-picture video playing in the corner after a pushed stack, a frame repeating every fifth (24 fps in a 30 fps recording), no longer keeps the stack followed: its cover ends with its last toast', () => {
    const V: Box = [1920 - 16 - 384, 1080 - 48 - 16 - 216, 384, 216]
    const r = run({ size: HD, fps: 30, seconds: 160, toasts: pushed().map((sp) => toastOf(g, sp)), extra: pip(V, 20, 120, 5) })
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it('check-r1: with no toast, a picture-in-picture video in the corner makes no notice: a box of its motion and the motion after it are no push, the box never settling', () => {
    const V: Box = [1920 - 16 - 384, 1080 - 48 - 16 - 216, 384, 216]
    expect(run({ size: HD, fps: 30, seconds: 300, toasts: [], extra: pip(V, 20, 260, 5) }).found).toEqual([])
  })

  it("check-r1: with no toast, a picture-in-picture video in the corner makes no notice though its motion reaches near the frame's right edge: only a strip reaching the column's last tile, narrower than the column, is a toast sliding in that makes a push whose box never settles one", () => {
    // A 400x225 window (its right edge 16 px from the frame's): the talking head's motion reaches the tile before the last.
    const V: Box = [1920 - 16 - 400, 1080 - 48 - 16 - 225, 400, 225]
    for (const cadence of [5, 6]) expect(run({ size: HD, fps: 30, seconds: 300, toasts: [], extra: pip(V, 20, 260, cadence) }).found, `every ${cadence}th frame repeating`).toEqual([])
  })

  it("check-r3: with no toast, a picture-in-picture video makes no notice from a box of its motion going with motion just beyond it: such a going is a push (of a toast taller than its pusher) only when the box was seen still two analysed frames in a row before it, which a video never is, also one repeating a frame every sixth", () => {
    // 30 s of video from 10 s: a 384x216 window playing 25 fps (every sixth analysed frame repeats the one before), its
    // motion anywhere in it; a 400x225 window playing 30 fps, its motion reaching the window's right edge.
    const small: Box = [1920 - 16 - 384, 1080 - 48 - 16 - 216, 384, 216]
    expect(run({ size: HD, fps: 30, seconds: 80, toasts: [], extra: pipMotion(small, 10, 40, 6, false) }).found, 'a 25 fps video').toEqual([])
    const wide: Box = [1920 - 16 - 400, 1080 - 48 - 16 - 225, 400, 225]
    expect(run({ size: HD, fps: 30, seconds: 80, toasts: [], extra: pipMotion(wide, 10, 40, 0, true) }).found, 'a 30 fps video at the right edge').toEqual([])
  })

  it("check-r3: a toast 260 px high pushed by two of 104 px at 1440p and 100% is covered: the next toast shows sliding into its box only in its bottom row of tiles (48 px), from three and four tiles right of the box's left edge, while the pushed toast's move fills the rows above, and a strip that far in is one sliding in", () => {
    const g1 = geoOf(QHD, 1)
    const ts: [number, number, number, boolean][] = [[10, 17, 260, false], [12, 18, 104, false], [14, 19, 104, false]]
    expect(run({ size: QHD, fps: 60, seconds: 30, toasts: lifted(g1, ts, false, false) }).bad).toEqual([])
  })

  it("random2: a lone row a toast swept as it closed up still counts as one it left, though no toast held it: the lone row held next to it is that toast's and goes with it (session 79, 1920x1200)", () => {
    const g12 = geoOf({ width: 1920, height: 1200 }, 1)
    const ts: [number, number, number, boolean][] = [[6.626, 13.2651, 104, false], [7.9499, 12.9499, 160, false], [10.3956, 16.5695, 104, false], [18.0803, 23.0803, 104, false], [50.1117, 55.1117, 104, false], [53.7194, 58.7194, 104, false], [60.1298, 65.1298, 104, false]]
    const pages: [number, number, number][] = [[61.3645, 61.5535, 1], [78.8771, 79.1958, 0], [87.0678, 87.3592, 0], [88.5531, 89.1088, 1]]
    const r = run({ size: g12.size, fps: 60, seconds: 90, toasts: lifted(g12, ts, false, true), extra: (t) => pages.filter(([a, b]) => t >= a && t < b).map(([, , k]): Box => (k ? [960, 0, 960, 1152] : pageOf(g12))) })
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 23.5, 50)).toBe(false)
  })

  it("check-r1: a pushed stack inserted into A1's real look data (pages with transitions) adds no notice after its toasts, with animations on or off: a strip of a transition mostly below the slot toasts come to is no toast's", () => {
    const c = realLook('a1')
    const g1 = geoOf(c.size, 1)
    for (const T of [0, 10])
      for (const o of [{}, OFF]) {
        const toasts = ([{ from: T + 10, to: T + 16, y0: g1.LOW, moves: [[T + 12, g1.HIGH]], ...o }, { from: T + 12, to: T + 18, y0: g1.LOW, ...o }] as Spec[]).map((sp) => toastOf(g1, sp))
        const r = run({ size: c.size, fps: c.fps, seconds: c.seconds + 20, toasts, look: insertedLook(c.look, T, 20, toasts) })
        expect(r.bad, `at ${T}`).toEqual([])
        expect(r.found.filter((n) => n.end > T + 18.5), `at ${T}`).toEqual([])
      }
  })

  it("check-r1: toasts whose box falls outside 12-30% of the frame's width at their display setup are found, by their width in pixels where it is outside 12-35% too, a Windows toast's from 100% to 200%: a lone toast and a pushed stack at 4K and 3840x1080 at 100%, 1080p at 175% and 200%, 1440p at 200%", () => {
    const setups: [Size, number][] = [[{ width: 3840, height: 2160 }, 1], [{ width: 3840, height: 1080 }, 1], [HD, 1.75], [HD, 2], [QHD, 2]]
    for (const [size, s] of setups) {
      const gs = geoOf(size, s)
      const lone = run({ size, fps: 30, seconds: 30, toasts: [toastOf(gs, { from: 10, to: 15, y0: gs.LOW })] })
      expect(lone.bad, `a lone toast, ${size.width}x${size.height} at ${s * 100}%`).toEqual([])
      const stack = run({ size, fps: 30, seconds: 40, toasts: ([{ from: 10, to: 16, y0: gs.LOW, moves: [[12, gs.HIGH]] }, { from: 12, to: 18, y0: gs.LOW }] as Spec[]).map((sp) => toastOf(gs, sp)) })
      expect(stack.bad, `a pushed stack, ${size.width}x${size.height} at ${s * 100}%`).toEqual([])
    }
  })

  it("A box up to 840 px wide is a toast's where it is over 35% of the frame's width: at 1080p and a custom 215% display scale (a toast 783 px wide, its box 832 px, 43% of the frame), and at 1440p and a custom 220% (a toast 801 px wide, its box 816 px, 32% of the frame), a lone toast and a pushed stack are found", () => {
    for (const [size, s] of [[HD, 2.15], [QHD, 2.2]] as [Size, number][]) {
      const gs = geoOf(size, s)
      const lone = run({ size, fps: 30, seconds: 30, toasts: [toastOf(gs, { from: 10, to: 15, y0: gs.LOW })] })
      expect(lone.bad, `a lone toast, ${size.width}x${size.height} at ${s * 100}%`).toEqual([])
      const stack = run({ size, fps: 30, seconds: 40, toasts: ([{ from: 10, to: 16, y0: gs.LOW, moves: [[12, gs.HIGH]] }, { from: 12, to: 18, y0: gs.LOW }] as Spec[]).map((sp) => toastOf(gs, sp)) })
      expect(stack.bad, `a pushed stack, ${size.width}x${size.height} at ${s * 100}%`).toEqual([])
    }
  })

  it("A box up to 35% of the frame's width is a toast's where it is over 840 px: at the display scales laptops ship at whose toast box is over 840 px and 30% of the frame (3840x2400 and 3456x2160 at 300%, 2736x1824, 2880x1800, 2880x1920 and 3000x2000 at 250%, 2560x1600 and 1440p at 225%), a lone toast and a pushed stack are found", () => {
    // At 3840x2400 and 300% the tile is 72 px: a toast 1,092 px wide slides in through a box of 1,176 px, 30.6% of the frame.
    const setups: [Size, number][] = [
      [{ width: 3840, height: 2400 }, 3],
      [{ width: 3456, height: 2160 }, 3],
      [{ width: 2736, height: 1824 }, 2.5],
      [{ width: 2880, height: 1800 }, 2.5],
      [{ width: 2880, height: 1920 }, 2.5],
      [{ width: 3000, height: 2000 }, 2.5],
      [{ width: 2560, height: 1600 }, 2.25],
      [QHD, 2.25]
    ]
    for (const [size, s] of setups) {
      const gs = geoOf(size, s)
      const lone = run({ size, fps: 30, seconds: 30, toasts: [toastOf(gs, { from: 10, to: 15, y0: gs.LOW })] })
      expect(lone.bad, `a lone toast, ${size.width}x${size.height} at ${s * 100}%`).toEqual([])
      const stack = run({ size, fps: 30, seconds: 40, toasts: ([{ from: 10, to: 16, y0: gs.LOW, moves: [[12, gs.HIGH]] }, { from: 12, to: 18, y0: gs.LOW }] as Spec[]).map((sp) => toastOf(gs, sp)) })
      expect(stack.bad, `a pushed stack, ${size.width}x${size.height} at ${s * 100}%`).toEqual([])
    }
  })

  /** A random2 session: its setup, toasts ([from, to, height, vanishes]) and page changes ([from, to, 0: the page, 1: its right half]). */
  const session = (size: Size, s: number, closeUp: boolean, ts: [number, number, number, boolean][], pages: [number, number, number][]) => {
    const gs = geoOf(size, s)
    const half: Box = [size.width / 2, 0, size.width / 2, size.height - 48 * s]
    return run({ size, fps: 60, seconds: 90, toasts: lifted(gs, ts, false, closeUp), extra: (t) => pages.filter(([a, b]) => t >= a && t < b).map(([, , k]) => (k ? half : pageOf(gs))) })
  }

  it('random2: a stack is followed 30 s after the last change that could have brought a toast, no less: a burst 23 s after the last arrival, its push in the page, is the same stack (session 45, 1440p at 150%)', () => {
    const r = session(QHD, 1.5, false, [[3.2567, 8.2567, 156, false], [10.5634, 15.5634, 156, false], [12.6581, 17.6581, 156, false], [15.7182, 20.7182, 156, true], [39.1506, 44.1506, 156, false], [39.2347, 44.2347, 240, true], [39.379, 44.379, 156, false]], [[0.6644, 1.3891, 1], [6.0971, 6.3081, 1], [48.0615, 48.8442, 0], [49.9875, 50.7067, 0], [55.3276, 55.94, 1], [60.5333, 60.9269, 0], [63.806, 64.0723, 0]])
    expect(r.bad).toEqual([])
  })

  it('random2: a toast that came unseen is covered from a change with the page up to 30 s before the change that shows it, no less (session 548, 1440p at 150%)', () => {
    const r = session(QHD, 1.5, true, [[5.4301, 10.4301, 156, false], [7.2743, 12.2743, 156, false], [46.9423, 51.9423, 156, false]], [[1.6698, 2.0367, 0], [3.8359, 4.229, 0], [10.9757, 11.2917, 0], [31.5866, 32.053, 0], [47.231, 47.458, 0], [54.1755, 55.0235, 0], [71.6425, 71.9819, 1]])
    expect(r.bad).toEqual([])
  })

  it('random2: a change with the page counts as right before a change of the stack within 0.5 s of it, no less (session 26, 1920x1200)', () => {
    const r = session({ width: 1920, height: 1200 }, 1, false, [[3.3604, 8.3604, 104, false], [5.5389, 10.5389, 104, false], [17.2746, 23.8195, 104, false], [19.8599, 24.8599, 104, false], [27.4848, 32.4848, 104, false], [56.7527, 61.7527, 104, false], [56.827, 65.3592, 104, false], [59.3983, 64.3983, 104, false]], [[2.3603, 2.6799, 0], [5.6897, 5.9899, 0], [13.5241, 14.1642, 1], [23.2851, 23.4823, 1], [28.3464, 28.6808, 1], [29.6846, 30.5031, 1], [35.4519, 36.2224, 1], [38.9297, 39.1946, 0], [52.9727, 53.6637, 0], [56.5494, 56.9779, 1], [58.4822, 59.1203, 0], [62.0397, 62.726, 0], [64.6004, 64.9102, 0], [70.5404, 71.0072, 0], [72.9814, 73.9112, 0], [89.3382, 90.0562, 1]])
    // (The first two toasts, their push hidden in the page, are never a notice's.)
    expect(r.bad.filter((x) => Number(x.slice(2)) >= 12)).toEqual([])
  })

  it('a toast closing up a slot at 1440p and 100% moves by two rows of tiles (48 px each): rows drifting by two are a toast moving, read as one, so the rows it left are emptied and the cover ends with it', () => {
    // A pushed by B at 12 s; B is clicked at 15 s (it vanishes) and A drops into its slot; A slides out at 20 s.
    const g = geoOf(QHD, 1)
    const r = run({ size: QHD, fps: 60, seconds: 60, toasts: lifted(g, [[10, 20, 104, false], [12, 15, 104, true]], false, true) })
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it('random2: a toast is across the column when its change reaches within a tile of the box on either side: at 1440p and 150% a toast at rest ends a tile short of the box its slide-in reached (session 191)', () => {
    const r = session(QHD, 1.5, true, [[5.6799, 12.9468, 240, false], [8.6831, 13.6831, 156, false], [17.6606, 22.6606, 156, false], [33.3025, 38.3025, 240, true], [63.8784, 68.8784, 156, false], [67.1636, 72.1636, 156, false]], [[3.1662, 3.5475, 0], [12.7984, 13.7194, 1], [27.0662, 27.3973, 0], [33.5114, 34.1662, 0], [41.2128, 41.4311, 1], [46.8744, 47.8144, 1], [63.4946, 63.8395, 0], [66.7056, 67.0808, 0], [68.5906, 68.8119, 0], [70.8627, 71.3068, 1], [84.9439, 85.7305, 1]])
    expect(r.bad).toEqual([])
  })

  it('animations off at 1440p and 100%: a change in one frame alone across three rows of tiles is read from its middle row (its end rows are shared with the toasts beside): the bottom toast vanishing under a row in doubt is a going', () => {
    // Toasts three rows of tiles high, each sharing a row with the one beside. A pushed by B at 12 s; the page changes
    // 14-14.3 s across A's rows (the row it shares with B too); B vanishes at 16 s and A at 18 s; a panel as large as a
    // toast opens at once over the slot toasts come to at 44.5 s and closes at once at 45.5 s, 32.5 s after the push.
    const g = geoOf(QHD, 1)
    const panel = (t: number): Box[] => (Math.abs(t - 44.5) < 0.01 || Math.abs(t - 45.5) < 0.01 ? [[g.X, g.LOW, g.W, 104]] : [])
    const toasts = [toastOf(g, { from: 10, to: 18, y0: g.LOW, moves: [[12, g.HIGH]], ...OFF }), toastOf(g, { from: 12, to: 16, y0: g.LOW, ...OFF })]
    const r = run({ size: QHD, fps: 60, seconds: 60, toasts, extra: (t) => [...during([[14, 14.3]], [0, g.HIGH, 2560, 104])(t), ...panel(t)] })
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 19, 60)).toBe(false)
  })

  it('random2: a toast that moved in from rows in doubt was already in the stack, not one that came unseen: its cover does not reach back to a change with the page before (session 142, 1440p at 150%)', () => {
    const r = session(QHD, 1.5, true, [[5.4759, 10.4759, 156, false], [8.9201, 14.1686, 240, false], [36.764, 41.764, 156, false], [40.476, 46.3819, 156, false], [44.3991, 49.3991, 156, false]], [[12.7903, 13.5436, 0], [23.8465, 24.3882, 1], [38.2714, 38.4963, 0], [89.2157, 90.0862, 0]])
    expect(r.bad).toEqual([])
    // No toast shows from 14.5 s to 36.8 s.
    expect(coversIn(r.found, 15.1, 36.2)).toBe(false)
  })

  it('random2: a push starts within 0.17 s of the going, the move beyond the box showing that late at 4K and 150%: two toasts pushing the first are a push, covered (session 52)', () => {
    const r = session({ width: 3840, height: 2160 }, 1.5, true, [[5.5482, 14.5261, 240, false], [29.1038, 38.0817, 156, false], [30.821, 39.7988, 156, false], [43.5702, 52.5481, 156, false], [58.4466, 67.4245, 156, false], [58.775, 67.7528, 156, false], [59.9842, 68.9621, 240, false], [69.291, 78.2688, 156, false], [73.2206, 82.1985, 156, false]], [[12.3247, 13.028, 0], [40.0723, 40.6251, 0]])
    expect(r.bad).toEqual([])
  })

  it('random2: animations on, a change in one frame across rows of which one holds a toast is not covered back to a going taller than a toast before (session 428, 1080p)', () => {
    const r = session(HD, 1, true, [[6.9299, 17.2174, 104, false], [10.0169, 20.3043, 160, false], [22.95, 33.2375, 104, false], [24.1945, 34.482, 160, false], [50.0966, 60.3841, 104, false], [52.0731, 62.3606, 104, false], [56.4915, 66.779, 104, false], [57.5318, 67.8193, 160, false], [59.3296, 69.6616, 160, false]], [[1.5134, 2.1609, 1], [15.543, 16.4796, 0], [23.7415, 24.478, 0], [31.2251, 31.5218, 1], [34.3262, 35.1227, 0], [35.3379, 35.8489, 0], [47.9942, 48.7749, 0], [52.9049, 53.1393, 0], [57.8263, 58.545, 1], [61.1445, 61.5184, 0]])
    // No toast shows from 20.6 s to 22.95 s. (E's frames 59.55-60.68 s go uncovered here at 1907446 too.)
    expect(coversIn(r.found, 20.7, 22.9)).toBe(false)
  })

  it('random2: a toast seen going from rows of which one held a toast was seen coming: its rows are not covered back to the going that emptied the others (session 523, 1080p at 125%)', () => {
    const r = session(HD, 1.25, false, [[6.8006, 15.3956, 130, false], [10.2648, 15.2648, 130, false], [40.1227, 45.1227, 130, false], [40.3083, 45.3083, 130, false], [74.6257, 79.6257, 130, false], [74.8325, 79.8325, 130, false], [78.2465, 83.2465, 200, false]], [[3.3275, 3.4984, 1], [5.0448, 5.2765, 0], [13.2272, 13.6678, 0], [27.6515, 28.1363, 0], [28.7335, 29.0187, 0], [42.1365, 42.9271, 0], [49.0143, 49.893, 0], [63.1886, 63.6998, 0]])
    expect(r.bad).toEqual([])
    // No toast shows from 15.4 s to 40.1 s: the corner is covered again from the change with the page at 27.65 s that may
    // have brought the toasts seen at 40 s, not before.
    expect(coversIn(r.found, 16.3, 27.6)).toBe(false)
  })

  it('random2: animations off, a going whose change reaches beyond its box by less than half a toast is no push where no next toast slides in, so the cover ends with the last toast (session 133, 1080p at 125%)', () => {
    const g125 = geoOf(HD, 1.25)
    const ts: [number, number, number, boolean][] = [[4.865, 9.865, 130, true], [21.111, 26.111, 130, true], [30.9571, 38.3493, 130, true], [46.6435, 55.019, 130, true], [69.5425, 76.8063, 130, true], [72.5002, 77.5002, 200, true]]
    const pages: [number, number, number][] = [[0.7901, 1.0224, 1], [20.1552, 20.7681, 0], [32.6693, 33.4847, 1], [39.5582, 39.7409, 0], [45.8717, 46.0864, 0], [65.4882, 65.6863, 0], [76.0941, 76.2472, 0]]
    const half: Box = [960, 0, 960, 1080 - 48 * 1.25]
    const r = run({ size: HD, fps: 60, seconds: 90, toasts: lifted(g125, ts, true, true), extra: (t) => pages.filter(([a, b]) => t >= a && t < b).map(([, , k]) => (k ? half : pageOf(g125))) })
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it("random2: a toast coming into the bottom slot while the page changes across the corner, pushing up the one there, is covered: the change that shows it right after the page is read both ways, as the going of the toast seen there before and as an arrival whose start the page hid (session 842, 4K at 150%)", () => {
    const r = session({ width: 3840, height: 2160 }, 1.5, true, [[4.0102, 9.0102, 156, false], [4.2217, 9.2217, 156, false], [21.6332, 30.407, 156, false], [21.8696, 26.8696, 156, false], [30.4847, 35.4847, 156, false], [34.2453, 39.2453, 156, true], [34.3678, 39.3678, 156, false], [58.0454, 63.0454, 156, false], [60.5621, 69.1709, 156, false], [64.1373, 69.1373, 240, false]], [[7.7394, 7.8978, 0], [12.0236, 12.2813, 0], [14.9734, 15.86, 1], [31.0964, 31.8899, 1], [33.7485, 34.6308, 0], [37.3192, 37.8889, 0], [44.3638, 44.57, 0], [49.2997, 50.1269, 0], [62.0253, 62.6481, 0], [66.0872, 66.6338, 0], [85.9932, 86.2962, 0]])
    // G comes at 34.37 s under the page's change of 33.75-34.63 s. (E, pushed up there, and F, which came under the page
    // too, go uncovered from that change at every version.)
    expect(r.bad.filter((x) => x[0] === 'G')).toEqual([])
  })

  it("random-fxE: a notice found from the second reading of a going right after the page has its own going read as any notice's: the toast coming into its slot as it goes, and the stack that toast's push starts, are covered (scenario 724)", () => {
    const ts: [number, number, number, boolean][] = [[6.4031, 15.19, 104, false], [8.1012, 12.8657, 104, false], [8.2458, 17.0519, 104, false], [11.9415, 20.1724, 104, false], [12.9749, 16.7949, 160, false], [14.2454, 21.8548, 104, false]]
    const pages: [number, number][] = [[3.0765, 3.4676], [7.937, 8.532], [13.3448, 14.112], [17.4596, 18.022], [24.1574, 25.009], [29.1982, 29.6833], [36.1036, 36.4809], [38.3387, 38.6702], [52.9018, 53.7167]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // B and C come under the page's change of 7.94-8.53 s, pushing A up; D comes at 11.94 s. (A, B and C go uncovered in
    // part from that change at every version: a push the page hides.)
    expect(r.bad.filter((x) => 'DEF'.includes(x[0]) && Number(x.slice(2)) >= 12.25)).toEqual([])
  })

  it("random-fxE: a toast sliding out of a notice's box over fewer of its rows is tried as toasts appearing at once, and their going right after the next toast's slide-in is read both ways: that toast is covered from where it rests (scenario 926)", () => {
    const ts: [number, number, number, boolean][] = [[7.8351, 10.8475, 104, false], [11.9515, 20.6315, 160, false], [14.7005, 18.4141, 104, false], [18.915, 24.7434, 104, true]]
    const pages: [number, number][] = [[3.8414, 4.7305], [14.3639, 15.1515], [27.2809, 28.0475], [38.9031, 39.1476], [47.2801, 47.6587], [52.7338, 53.1251], [58.6118, 58.9265]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // B (160 px high) comes at 11.95 s; C comes under the page's change of 14.36-15.15 s, pushing B up, and slides out of
    // B's box at 18.41 s, its going; D slides into the slot at 18.92 s, pushing B up again, and vanishes at 24.74 s. (B goes
    // uncovered from that change, and D until it rests, at every version: pushes the page or the slide-in hides.) C's strips
    // sliding out are tried as toasts appearing at once, and their going comes right after D's slide-in changed the box.
    // Read only as goings, they took D's arrival, and D went uncovered.
    expect(r.bad.filter((x) => x[0] === 'D' && Number(x.slice(2)) >= 19.2)).toEqual([])
  })

  it("random-fxE: a toast's going over fewer of a notice's rows is tried as a toast appearing at once though the next frames change it further: as the upper toast of a stack slides out, the next toast's push of the one left is a push, covered (scenario 635)", () => {
    const ts: [number, number, number, boolean][] = [[5.5198, 11.029, 104, false], [6.7661, 15.2412, 104, false], [11.7429, 17.6542, 160, false], [15.7447, 20.9352, 160, false]]
    const pages: [number, number][] = [[2.2248, 2.9388], [3.9858, 4.513], [5.4312, 5.93], [9.8569, 10.4341], [13.7987, 14.4314], [20.7948, 21.69], [25.2693, 25.898], [29.679, 30.1806], [37.9823, 38.4764], [40.7966, 41.7164], [42.7371, 42.8938], [48.9554, 49.1832], [51.5318, 52.2714], [54.8231, 55.0466]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // B comes at 6.77 s, pushing A up; A slides out at 11.03 s, and C (160 px high) slides in at 11.74 s, pushing B up into
    // A's slot. Not tried as a toast appearing at once (the next frame changes it further), A's going over the stack's upper
    // rows left nothing in that slot for C's push of B to push: B went uncovered from A's going to its own, 11.37-15.23 s,
    // and C until it rested, 11.75-12 s, at every earlier version. (A goes uncovered from the page's change of 5.43-5.93 s
    // it came under to B's push, and B from A's going to C's push, 11.37-11.73 s, at every version.)
    expect(r.bad.filter((x) => (x[0] === 'B' && Number(x.slice(2)) >= 11.75) || x[0] === 'C')).toEqual([])
  })

  it("random-fxE: a toast sliding into a notice's slot as the notice slides out, the box not quiet within half a second of the going, is tried as an appearance where it rests, as it always was: its box is its own, so the next toast's push of it is a push, covered until that toast vanishes (scenario 906)", () => {
    const ts: [number, number, number, boolean][] = [[5.6141, 8.9012, 160, false], [9.1346, 17.3676, 104, false], [13.6175, 21.3996, 104, true]]
    const pages: [number, number][] = [[1.8585, 2.5134], [9.6011, 9.8951], [14.8738, 15.4741], [20.4842, 20.6439], [28.3352, 29.1824], [32.8093, 33.0129], [35.9508, 36.7149], [37.919, 38.3257], [39.8899, 40.5189], [54.4202, 55.0177]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, true), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // A (160 px high) slides out at 8.9 s as B (104 px) slides in at 9.13 s; C pushes B up at 13.62 s, B slides out at
    // 17.37 s and C vanishes at 21.4 s. Tried as an arrival within A's going, B took A's taller box, so C's push of it read
    // as B going and C appearing at once over it, and C's cover ended with B's going at 17.73 s.
    expect(r.bad).toEqual([])
  })

  it("random-fxE: a going right after a change across the box by regions not its own is read both ways when what went was no notice too: the toasts arriving in the slot as the page or the next toast hides their start are covered (scenario 526)", () => {
    const ts: [number, number, number, boolean][] = [[5.4154, 13.9218, 104, false], [5.7053, 11.4438, 160, false], [7.1317, 14.2167, 104, false], [8.497, 11.7167, 104, false], [12.5515, 19.4999, 104, true], [16.9107, 22.4468, 104, true]]
    const pages: [number, number][] = [[0.6699, 1.2559], [5.4679, 6.0346], [12.0891, 12.6958], [17.2628, 18.142], [24.0951, 24.8593], [27.6625, 28.1579], [28.79, 29.6418], [32.357, 33.0963], [36.2684, 36.9962], [38.2591, 38.5775], [42.4214, 42.9116], [49.2686, 49.9626], [54.1489, 54.5072], [59.2482, 59.9333]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // C rests in the slot at 7.43 s; D slides in at 8.5 s, pushing C up, and rests at 8.8 s. C's reading there lived 1.37 s,
    // no notice, and its going came right after D's slide-in changed the whole box. D's slide-out at 11.72 s is read as a
    // change that lives 1.1 s, no notice, going at 12.83 s as E rests in the slot, right after the page's change of
    // 12.09-12.7 s; F pushes E up at 16.91 s. Read only as goings, those two took D's and E's arrivals, and D, E and F went
    // uncovered (the whole case, 2,295 frames, at every earlier version). (A, B and C go uncovered at every version: A and B
    // come under the page's change of 5.47-6.03 s, and C is pushed up 1.37 s after it rests, before it is a notice.)
    expect(r.bad.filter((x) => (x[0] === 'D' && Number(x.slice(2)) >= 8.8) || (x[0] === 'E' && Number(x.slice(2)) >= 12.85) || x[0] === 'F')).toEqual([])
  })

  it("random-fxE: a going right after the page's change across the box is read both ways when the box goes on changing after it too: a toast sliding into the slot as the notice slides out is covered from the going (scenario 212)", () => {
    const ts: [number, number, number, boolean][] = [[6.546, 10.3651, 104, false], [10.5895, 19.5089, 160, false], [13.2375, 18.1992, 104, false], [16.8063, 20.0181, 160, false], [21.4093, 29.9856, 104, false]]
    const pages: [number, number][] = [[6.0393, 6.3878], [9.6591, 10.167], [13.7523, 14.4515], [22.1437, 22.8735], [26.6492, 27.5274], [31.212, 31.4871], [36.8776, 37.0556], [42.7223, 43.0787], [45.4761, 45.67], [48.1883, 48.9973], [51.6954, 52.0063], [57.6148, 57.8216]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, false), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // A slides out at 10.37 s, 0.2 s after the page's change of 9.66-10.17 s, and B (160 px high) slides into the slot at
    // 10.59 s, so the box is not quiet within half a second of A's going. Read only as a going there, it left B to be tried
    // where it rests, and B's slide-in went uncovered, 10.6-10.87 s, at every earlier version.
    expect(r.bad).toEqual([])
  })

  it("random-fxE: the second reading of a going right after the page's change across the box takes a going of its own only when it is a notice: the next toast sliding into the slot is covered (scenario 585)", () => {
    const ts: [number, number, number, boolean][] = [[5.9673, 9.1633, 104, false], [6.0741, 10.4315, 104, true], [9.3855, 13.4682, 104, false]]
    const pages: [number, number][] = [[3.1863, 3.7255], [8.3268, 9.0567], [11.4341, 11.7578], [14.6805, 15.1945], [19.9125, 20.097], [22.5776, 23.3185], [29.2918, 29.7685], [34.1499, 34.5671], [38.4271, 39.1041], [40.3729, 40.8491], [46.1312, 46.3891], [59.475, 59.9146]]
    const r = run({ size: HD, fps: 60, seconds: 60, toasts: lifted(g, ts, false, true), extra: (t) => (pages.some(([a, b]) => t >= a && t < b) ? [P] : []) })
    // A and B come together at 5.97-6.07 s, B pushing A up; A slides out at 9.16 s, right after the page's change of
    // 8.33-9.06 s, and C slides in at 9.39 s, pushing B up into A's slot; B vanishes at 10.43 s. The stack's going is read
    // both ways; its second readings, the box changing on as A slides out and C slides in, live 0.5-1.2 s, no notice.
    // Taking their goings, they took C's arrival, and C went uncovered from 9.7 s (245 frames). (B goes uncovered from
    // C's push to its vanishing, 9.7-10.42 s, at every version.)
    expect(r.bad.filter((x) => x[0] === 'C')).toEqual([])
  })

  it("random2: animations off, a toast in the slot a toast vanished from right after the page changed, 0.3 s later, is covered: the vanishing's second reading, no notice, takes no going of its own (session 94, 1440p at 150%)", () => {
    const g150 = geoOf(QHD, 1.5)
    const ts: [number, number, number, boolean][] = [[3.5104, 8.5104, 156, true], [26.0001, 34.0051, 156, true], [34.3212, 39.3212, 156, true], [36.8508, 41.8508, 156, true], [37.9237, 44.1786, 156, true], [58.5511, 67.008, 156, true], [60.7933, 65.7933, 156, true]]
    const pages: [number, number, number][] = [[1.0106, 1.9274, 0], [25.4882, 25.9448, 0], [31.6485, 32.0865, 1], [33.385, 34.0195, 0], [41.8196, 42.7343, 0], [49.132, 50.0793, 0], [51.7307, 52.101, 1], [74.8463, 75.0587, 1], [86.001, 86.5593, 0]]
    const half: Box = [1280, 0, 1280, 1440 - 48 * 1.5]
    const r = run({ size: QHD, fps: 60, seconds: 90, toasts: lifted(g150, ts, true, true), extra: (t) => pages.filter(([a, b]) => t >= a && t < b).map(([, , k]) => (k ? half : pageOf(g150))) })
    expect(r.bad).toEqual([])
  })

  it("random2: a toast's slide-out over fewer of a stack's rows, tried as a toast appearing at once, is covered at most 30 s as a toast in doubt, though the next toasts push it 36 s later; they are covered from their push (session 760, 4K at 150%)", () => {
    const r = session({ width: 3840, height: 2160 }, 1.5, true, [[5.6039, 11.5828, 156, false], [5.6622, 10.6622, 156, true], [8.1822, 13.1822, 156, false], [45.8015, 50.8015, 240, false], [47.3192, 52.3192, 240, false]], [[2.1733, 2.6418, 1], [7.7651, 8.6182, 0], [10.4506, 11.3643, 1], [41.3598, 41.7363, 0], [54.5602, 54.7304, 1], [62.9912, 63.1427, 1], [69.1428, 69.7854, 0], [70.522, 70.8647, 0], [75.3471, 75.9157, 1], [85.1152, 85.3802, 0]])
    // A slides out from 11.58 s, over fewer of the stack's rows, right after the change with half the page of 10.45-11.36 s.
    // (The stack's toasts the page hid go uncovered in part at every version.)
    expect(r.found.filter((n) => n.start < 12 && n.end > 42)).toEqual([])
    expect(r.bad.filter((x) => 'DE'.includes(x[0]))).toEqual([])
  })

  it("random2: a toast appearing at once as a notice goes, over fewer of its rows, is covered at most 30 s as a toast in doubt, though the next toasts push it 61 s later; they are covered from their push (session 576, 4K at 150%)", () => {
    const r = session({ width: 3840, height: 2160 }, 1.5, false, [[3.2797, 8.2797, 156, true], [3.4367, 8.4367, 240, false], [37.341, 42.341, 156, false], [67.9135, 72.9135, 240, false], [69.0054, 74.0054, 156, false], [69.108, 74.108, 156, false]], [[2.8228, 3.4292, 0], [10.2672, 10.4369, 0], [29.718, 30.0724, 1], [31.0272, 31.8102, 1], [38.1232, 38.3808, 1], [44.6379, 45.4858, 0], [48.2342, 48.4768, 0], [56.8354, 57.504, 0], [61.6587, 62.0602, 0], [63.5901, 64.068, 1], [72.4694, 72.6859, 1], [80.902, 81.5906, 0], [86.729, 87.2143, 0]])
    // A, the upper of the two toasts that came together, vanishes at 8.28 s: the notice of both goes over A's rows only.
    expect(r.found.filter((n) => n.start < 9 && n.end > 39)).toEqual([])
    expect(r.bad.filter((x) => 'CDEF'.includes(x[0]))).toEqual([])
  })

  it("random2: animations off, a toast appearing at once in the slot a toast as tall vanished from 7 s before is a notice of its own: its change spans the slot's rows within a row, so the vanishing's second reading is no notice and takes no going of its own (session 544, 4K at 150%)", () => {
    const size = { width: 3840, height: 2160 }
    const g150 = geoOf(size, 1.5)
    const ts: [number, number, number, boolean][] = [[6.3251, 11.3251, 240, true], [38.1415, 43.1415, 156, true], [50.3631, 55.3631, 156, true], [74.4817, 79.4817, 156, true], [74.5625, 81.6068, 156, true]]
    const pages: [number, number, number][] = [[2.1299, 2.5442, 0], [7.9445, 8.459, 0], [11.1877, 11.4383, 0], [13.8449, 14.3808, 1], [21.0843, 21.8846, 0], [25.639, 26.4797, 0], [29.724, 29.881, 0], [38.0959, 38.5581, 0], [44.4978, 44.8114, 0], [46.6349, 46.8477, 0], [52.8101, 53.2216, 0], [62.1468, 62.808, 0], [64.9765, 65.3809, 0], [67.9478, 68.8698, 0], [71.0771, 72.0128, 0], [72.903, 73.1305, 1], [80.0743, 80.8925, 0], [87.0856, 87.8187, 0]]
    const half: Box = [1920, 0, 1920, 2160 - 48 * 1.5]
    const r = run({ size, fps: 60, seconds: 90, toasts: lifted(g150, ts, true, true), extra: (t) => pages.filter(([a, b]) => t >= a && t < b).map(([, , k]) => (k ? half : pageOf(g150))) })
    // B vanishes at 43.14 s and C appears at once in its slot at 50.36 s. Read as spanning the slot only where its rows are
    // the slot's exactly, C's change covered fewer of them, so the vanishing's second reading (a toast appearing at once in
    // B's place) was a notice whose going took C's arrival, and C went uncovered (297 frames). (A and B go uncovered at
    // every version.)
    expect(r.bad.filter((x) => x[0] === 'C')).toEqual([])
  })

  it('no-toast-real: the look data of a cached e2e recording with no toast (A1: eight pages with scrolls, 60 s) give no notice', () => {
    const c = realLook('a1')
    expect(findNotices(c.look, screen(c.fps))).toEqual([])
  })

  it('no-toast-synthetic: a box in the corner living 40 s, and one in the middle of the frame, are no notice (test 149)', () => {
    const at = (t: number, times: number[]): boolean => times.some((x) => Math.abs(t - x) < 1e-6)
    const forty = lookOf(HD, 30, 60, (_i, t) => (at(t, [5, 45]) ? { changed: [[1440, 864, 448, 160]] } : {}))
    const middle = lookOf(HD, 30, 60, (_i, t) => (at(t, [10, 15]) ? { changed: [[736, 448, 448, 160]] } : {}))
    expect(findNotices(forty, screen(30))).toEqual([])
    expect(findNotices(middle, screen(30))).toEqual([])
  })

  it('no-toast-random: a 10-minute page with no toast and no pop-up gets no notice', () => {
    const p = busyPage(1, { popups: false, salt: 0, popFrom: 10, videoFrom: 0 })
    expect(run({ size: p.size, fps: p.fps, seconds: p.seconds, toasts: [], extra: p.extra }).found).toEqual([])
  }, 60_000)

  it('no-toast-popups: on a 10-minute page with corner pop-ups the user opens, every notice is one of them (the corner rule), never a stack', () => {
    const p = busyPage(1, { popups: true, salt: 100000, popFrom: 10, videoFrom: 0 })
    const r = run({ size: p.size, fps: p.fps, seconds: p.seconds, toasts: [], extra: p.extra })
    for (const n of r.found) expect(p.pops.some(([a, b, box]) => n.start < b && a < n.end && inside(n.box, [box[0] - 64, box[1] - 64, box[2] + 128, box[3] + 128]))).toBe(true)
    expect(r.found.filter((n) => n.stacked)).toEqual([])
  }, 60_000)

  it('speed: a 10-minute chat with animations off, a toast every 3 s pushing the one before up at once and the page scrolling every 7 s, is covered in every frame', () => {
    const chat: Toast[] = Array.from({ length: 196 }, (_, i) => (t: number): Box | null => (t < 10 + 3 * i - 1e-6 || t >= 15 + 3 * i - 1e-6 ? null : [g.X, t >= 13 + 3 * i - 1e-6 ? g.HIGH : g.LOW, g.W, 104]))
    const r = run({ size: HD, fps: 60, seconds: 600, toasts: chat, extra: (t) => (t % 7 < 0.6 ? [P] : []) })
    expect(r.bad).toEqual([])
  }, 60_000)

  it("new-after-stack: after a pushed stack on a busy page with pop-ups, the corner is covered again only from a change that may have brought a toast: a strip at the edge is one reaching the frame's last column of tiles, and a change with the page counts from its first frame", () => {
    // Seed 12 at 1440p and 150%, a pop-up opened at 48.9 s; seed 13 at 4K and 150%, a pop-up the stack takes for a toast
    // opened at 67.6 s, a change with the page starting more than 30 s before it going on to 38.8 s.
    for (const [seed, to] of [[12, 48.5], [13, 67]] as const) {
      const p = busyPage(seed, { popups: true, salt: 300000, quiet: [9, 19.5], popFrom: 25, videoFrom: 30 })
      const gp = geoOf(p.size, p.s)
      const toasts = ([{ from: 10, to: 16, y0: gp.LOW, moves: [[12, gp.HIGH]] }, { from: 12, to: 18, y0: gp.LOW }] as Spec[]).map((sp) => toastOf(gp, sp))
      const r = run({ size: p.size, fps: p.fps, seconds: p.seconds, toasts, extra: p.extra })
      expect(r.bad, `seed ${seed}`).toEqual([])
      expect(coversIn(r.found, 19, to), `seed ${seed}`).toBe(false)
    }
  }, 60_000)

  it('new-after-stack: long after a pushed stack, a busy page, with corner pop-ups or not, gets the notices the same page gets without the stack', () => {
    for (const [seed, popups, variants] of [[15, true, [{}, OFF]], [6, false, [{}]]] as const) {
      const p = busyPage(seed, { popups, salt: popups ? 300000 : 200000, quiet: [9, 19.5], popFrom: 25, videoFrom: 30 })
      const gp = geoOf(p.size, p.s)
      const without = run({ size: p.size, fps: p.fps, seconds: p.seconds, toasts: [], extra: p.extra }).found.filter((n) => n.start > 19)
      for (const o of variants) {
        const toasts = ([{ from: 10, to: 16, y0: gp.LOW, moves: [[12, gp.HIGH]], ...o }, { from: 12, to: 18, y0: gp.LOW, ...o }] as Spec[]).map((sp) => toastOf(gp, sp))
        const withStack = run({ size: p.size, fps: p.fps, seconds: p.seconds, toasts, extra: p.extra })
        expect(withStack.bad, `seed ${seed}`).toEqual([])
        expect(withStack.found.filter((n) => n.start > 19), `seed ${seed}`).toEqual(without)
      }
    }
  }, 60_000)
})
