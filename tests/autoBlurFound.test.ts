import { describe, expect, it } from 'vitest'
import type { FindResult, FoundCover } from '../src/shared/api/privacy'
import { coverIndex, coversAt, containsOver } from '../src/shared/privacy/covers'
import { boxAt, coverSlack, drawnBox, pathKeys, writePath, type CoverKey } from '../src/shared/privacy/coverPath'
import { MAX_COVERS } from '../src/shared/privacy/coverData'
import { foundColour, foundCovers, groupExtras, hideLength, limitCovers, withFoundCovers } from '../src/shared/privacy/found'
import { COVER_DARK } from '../src/shared/privacy/kinds'
import { findNotices } from '../src/shared/privacy/notices'
import type { Box } from '../src/shared/privacy/protocol'
import type { Cover, FindRecord, Project, RejectedPlace } from '../src/shared/types'
import { base, coverOf, inside, key, rng, seededCovers } from './autoBlurFixtures'
import { HD, lookOf, move } from './autoBlurScanFixtures'

/*
 * Notifications, found covers and Find again (docs/design/auto-blur.md §5.10, §6.1, §6.13; §17.1 tests
 * 149-152, 234 and 235).
 */

const SLOW = process.env.CI ? 6 : 1
const cpuMs = (fn: () => void): number => {
  const t0 = process.cpuUsage()
  fn()
  const d = process.cpuUsage(t0)
  return (d.user + d.system) / 1000
}

const screen = { capture: { method: 'native' as const, cursorInVideo: true, region: null, target: 'screen' as const, fps: 30 } }
const ok = (found: FoundCover[], over: Partial<Extract<FindResult, { ok: true }>> = {}): Extract<FindResult, { ok: true }> => ({ ok: true, projectId: 'rec-1', requestId: 'r1', found, failedReads: 0, thinSpans: '', stopped: false, readTo: null, reader: 'pp-ocrv6-tiny+small-careful-long', ...over })
const fc = (group: string, start: number, end: number, keys: CoverKey[], over: Partial<FoundCover> = {}): FoundCover => ({ kind: 'email', score: 0.9, group, start, end, path: writePath(keys), color: '#202020', ...over })
const record = (kinds: FindRecord['kinds']): FindRecord => ({ at: '2026-11-23T12:00:00.000Z', kinds, listened: false, reader: 'pp-ocrv6-tiny+small-careful-long' })

/*
 * Windows' toasts at 1080p60 (§6.13): 364×104, 12 px from the right edge, the bottom slot 12 px above a 48 px taskbar,
 * the slot above 8 px higher; each slides in from the right over 0.3 s and out the same way (or vanishes at once when
 * clicked), and moves to another slot over 0.25 s at each of its moves.
 */
type Toast = (t: number) => Box | null
const TOAST_W = 364
const TOAST_H = 104
const TOAST_X = 1920 - 12 - TOAST_W
const TOAST_LOW = 1080 - 48 - 12 - TOAST_H
const TOAST_HIGH = TOAST_LOW - 8 - TOAST_H
const ease01 = (u: number): number => Math.max(0, Math.min(1, u))
const winToast = (from: number, to: number, y0: number, moves: [number, number][] = [], vanish = false): Toast => (t) => {
  if (t < from - 1e-6 || (vanish ? t >= to - 1e-6 : t >= to + 0.3 - 1e-6)) return null
  const x = Math.max(TOAST_X + (1 - ease01((t - from) / 0.3)) * (TOAST_W + 12), !vanish && t >= to ? TOAST_X + ease01((t - to) / 0.3) * (TOAST_W + 12) : TOAST_X)
  if (x >= 1920) return null
  let y = y0
  for (const [when, y1] of moves) if (t >= when - 1e-6) y += (y1 - y) * ease01((t - when) / 0.25)
  return [x, y, Math.min(TOAST_W, 1920 - x), TOAST_H]
}
/** Look data at 60 fps: each analysed frame's changed tiles are where a toast was or is when it moved since the last one, and `extra`'s. */
const toastLook = (toasts: Toast[], seconds: number, extra: (t: number) => Box[] = () => []) =>
  lookOf(HD, 60, seconds, (_i, t) => {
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
/** The source frames of the first `seconds` where a toast shows and no notice holds its box. */
const uncoveredToasts = (found: readonly { start: number; end: number; box: Box }[], toasts: Toast[], seconds: number): string[] => {
  const bad: string[] = []
  for (let k = 0; k < seconds * 60; k++) {
    const t = Math.round((k / 60) * 1e6) / 1e6
    toasts.forEach((at, i) => {
      const b = at(t)
      if (b && !found.some((n) => t >= n.start - 1e-9 && t < n.end && inside({ x: b[0], y: b[1], w: b[2], h: b[3] }, { x: n.box[0] - 0.5, y: n.box[1] - 0.5, w: n.box[2] + 1, h: n.box[3] + 1 }))) bad.push(`${'ABC'[i]} ${t.toFixed(3)}`)
    })
  }
  return bad
}
/** The last source frame of the first `seconds` where a toast shows. */
const lastToastFrame = (toasts: Toast[], seconds: number): number => {
  let last = 0
  for (let k = 0; k < seconds * 60; k++) if (toasts.some((at) => at(Math.round((k / 60) * 1e6) / 1e6))) last = k / 60
  return last
}

/*
 * Toasts as Windows stacks them at any display scale `s` (§6.13): 364s wide, 12s from the right edge, the bottom slot 12s
 * above a 48s taskbar; each slides in over `slide` s (0: at once, animations off), sits at `y0` until each of its moves
 * (to another slot, over `move` s, or at once), and slides out at `to` or vanishes. `h` its height (Windows' toasts
 * differ: lines of text, an image, buttons).
 */
interface StackGeo {
  size: { width: number; height: number }
  s: number
  W: number
  X: number
  /** The bottom slot's top for a toast `h` high, and the slots above for 104s toasts. */
  low: (h?: number) => number
  LOW: number
  HIGH: number
  TOP3: number
}
const stackGeo = (size: { width: number; height: number }, s: number): StackGeo => {
  const low = (h = 104 * s): number => size.height - 48 * s - 12 * s - h
  const LOW = low()
  const HIGH = LOW - 8 * s - 104 * s
  return { size, s, W: 364 * s, X: size.width - 12 * s - 364 * s, low, LOW, HIGH, TOP3: HIGH - 8 * s - 104 * s }
}
interface ToastSpec {
  from: number
  to: number
  y0: number
  moves?: [number, number][]
  slide?: number
  move?: number
  vanish?: boolean
  h?: number
}
const specToast = (g: StackGeo, sp: ToastSpec): Toast => (t) => {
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
 * Toasts stacked as Windows stacks them, each at the bottom when it comes, lifting the ones showing by its height and 8s
 * (at once with `instant`, as animations off; then each slides and vanishes at once too), and, with `closeUp`, letting
 * them down again when it goes. Each toast: [from, to, height, vanishes].
 */
const liftToasts = (g: StackGeo, ts: [number, number, number, boolean][], instant: boolean, closeUp: boolean): Toast[] => {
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
/** Findnotices over toasts `specs` (and `extra` changes) at 60 fps: the toast frames no notice holds, the last toast frame and the last notice's end. */
const stackRun = (g: StackGeo, specs: ToastSpec[] | Toast[], seconds: number, extra: (t: number) => Box[] = () => []) => {
  const toasts = specs.map((sp) => (typeof sp === 'function' ? sp : specToast(g, sp)))
  const look = lookOf(g.size, 60, seconds, (_i, t) => {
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
  const found = findNotices(look, { capture: { ...screen.capture, fps: 60 } })
  const bad: string[] = []
  let last = 0
  for (let k = 0; k < seconds * 60; k++) {
    const t = Math.round((k / 60) * 1e6) / 1e6
    toasts.forEach((at, i) => {
      const b = at(t)
      if (!b) return
      last = Math.max(last, t)
      if (!found.some((n) => t >= n.start - 1e-9 && t < n.end && inside({ x: b[0], y: b[1], w: b[2], h: b[3] }, { x: n.box[0] - 0.5, y: n.box[1] - 0.5, w: n.box[2] + 1, h: n.box[3] + 1 }))) bad.push(`${'ABCDEFGH'[i]} ${t.toFixed(3)}`)
    })
  }
  return { bad, last, end: Math.max(0, ...found.map((n) => n.end)) }
}
const HD_GEO = stackGeo(HD, 1)

/** Every input box at every input key is inside the drawn box of some output cover. */
function everyBoxKept(input: readonly Cover[], output: readonly Cover[], slack = 0.001): boolean {
  const index = coverIndex(output)
  for (const c of input)
    for (const k of pathKeys(c)) {
      if (k.t >= c.end) continue
      const t = Math.max(k.t, c.start)
      const box = boxAt(c, t)!
      if (!coversAt(index, t, slack).some((o) => inside(box, drawnBox(o, t, slack)))) return false
    }
  return true
}

describe('auto-blur P4: notices and found covers', () => {
  it('149. findNotices: a toast in the bottom right for 5 s is found; one lasting 40 s, one in the middle, one in a window recording and one in an imported video are not; stacked toasts (finding 5) give each box and the union', () => {
    const toast: Box = [1440, 864, 448, 160]
    const at = (t: number, times: number[]): boolean => times.some((x) => Math.abs(t - x) < 1e-6)
    // Slides in over two frames at 10 s, goes at 15 s.
    const five = lookOf(HD, 30, 60, (_i, t) => (at(t, [10]) ? { changed: [[1664, 864, 224, 160]] } : at(t, [10 + 1 / 30, 15, 15 + 1 / 30]) ? { changed: [toast] } : {}))
    const found = findNotices(five, screen)
    expect(found).toHaveLength(1)
    expect(found[0].box).toEqual(toast)
    expect(found[0].start).toBeCloseTo(10, 4)
    expect(found[0].end).toBeCloseTo(15 + 2 / 30, 4)
    expect(found[0].stacked).toBe(false)
    // Showing at the recording's end: found, to the end.
    const toEnd = lookOf(HD, 30, 60, (_i, t) => (at(t, [50]) ? { changed: [toast] } : {}))
    expect(findNotices(toEnd, screen).map((n) => [n.start, n.end])).toEqual([[50, expect.closeTo(60, 4)]])
    // Too long, in the middle, a window recording, an imported video.
    const forty = lookOf(HD, 30, 60, (_i, t) => (at(t, [5, 45]) ? { changed: [toast] } : {}))
    expect(findNotices(forty, screen)).toEqual([])
    const middle = lookOf(HD, 30, 60, (_i, t) => (at(t, [10, 15]) ? { changed: [[736, 448, 448, 160]] } : {}))
    expect(findNotices(middle, screen)).toEqual([])
    expect(findNotices(five, { capture: { ...screen.capture, target: 'window' } })).toEqual([])
    expect(findNotices(five, { capture: { ...screen.capture, target: 'area', region: { x: 0, y: 0, w: 0.5, h: 0.5 } } })).toEqual([])
    expect(findNotices(five, { ...screen, source: { kind: 'import' } as unknown as Project['source'] })).toEqual([])
    // Two stacked: each box, and their union while both show.
    const low: Box = [1440, 928, 448, 96]
    const high: Box = [1440, 832, 448, 96]
    const stacked = lookOf(HD, 30, 60, (_i, t) => (at(t, [20, 26]) ? { changed: [low] } : at(t, [21, 27]) ? { changed: [high] } : {}))
    const s = findNotices(stacked, screen)
    expect(s.filter((n) => !n.stacked).map((n) => n.box)).toEqual([low, high])
    const union = s.filter((n) => n.stacked)
    expect(union).toHaveLength(1)
    expect(union[0].box).toEqual([1440, 832, 448, 192])
    expect(union[0].start).toBeCloseTo(21, 4)
    expect(union[0].end).toBeCloseTo(26 + 1 / 30, 4)
  })

  it('Stacked toasts sliding in from the edge, the second sharing a row of tiles with the first, are found each from the frame it starts sliding in, once, and their union while both show (found end to end: the first toast took in the second sliding in beside it, took its slide for its own changes, and no toast was found)', () => {
    // Two toasts slide in from the right edge over six analysed frames each, 0.33 s apart, rest 2.2 s and slide out; their shadows share the row of tiles at 64-96.
    const W = 1920
    const slide = (top: number, start: number, end: number) => (t: number): Box | null => {
      const f = Math.round((t - start) * 30)
      const g = Math.round((t - end) * 30)
      if (f < 0 || g > 6) return null
      const shown = f < 6 ? f + 1 : g < 0 ? 6 : 6 - g
      return shown > 0 ? [W - 64 * shown, top, 64 * shown, 96] : null
    }
    const a = slide(0, 0.3, 2.7)
    const b = slide(64, 0.6, 3.0)
    const look = lookOf(HD, 30, 4, (_i, t) => {
      const ra = Math.round((t - 0.3) * 30)
      const rb = Math.round((t - 0.6) * 30)
      const ga = Math.round((t - 2.7) * 30)
      const gb = Math.round((t - 3.0) * 30)
      const changed: Box[] = []
      // A region changes while it slides (in or out).
      if ((ra >= 0 && ra < 6) || (ga >= 0 && ga <= 6)) changed.push(a(t) ?? [W - 64, 0, 64, 96])
      if ((rb >= 0 && rb < 6) || (gb >= 0 && gb <= 6)) changed.push(b(t) ?? [W - 64, 64, 64, 96])
      return changed.length ? { changed } : {}
    })
    const found = findNotices(look, screen)
    const own = found.filter((x) => !x.stacked)
    expect(own.map((x) => x.box)).toEqual([[W - 384, 0, 384, 96], [W - 384, 64, 384, 96]])
    expect(own[0].start).toBeCloseTo(0.3, 4)
    expect(own[1].start).toBeCloseTo(0.6, 4)
    expect(own[0].end).toBeGreaterThan(2.7 + 6 / 30 - 1e-6)
    expect(own[1].end).toBeGreaterThan(3.0 + 6 / 30 - 1e-6)
    const union = found.filter((x) => x.stacked)
    expect(union.map((x) => x.box)).toEqual([[W - 384, 0, 384, 160]])
  })

  it("A toast on screen while the page under it scrolls is a notice: a move counts against a notice only when its region lies half or more inside the notice's box, as its changed tiles do; a box in the corner whose own content moves is none (found by a check: the helper reports a scroll's move with the scrolled region's box, around and under the toast, and any move overlapping a notice was taken for its own, so the toast was never found)", () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const PAGE: Box = [0, 0, 1920, 1032]
    /** Look data at 60 fps: the toasts' changes, and `region` changing and moving up 60 px during `spans` (its move in the look data, as the helper reports one). */
    const scrolled = (toasts: Toast[], seconds: number, spans: [number, number][], region: Box) =>
      lookOf(HD, 60, seconds, (_i, t) => {
        const changed: Box[] = []
        for (const at of toasts) {
          const now = at(t)
          const before = at(t - 2 / 60)
          if (now && before && now.every((v, k) => Math.abs(v - before[k]) < 0.5)) continue
          if (now) changed.push(now)
          if (before) changed.push(before)
        }
        const on = spans.some(([a, b]) => t >= a && t < b)
        return { changed: on ? [...changed, region] : changed, moves: on ? [move(region, 0, -60)] : [] }
      })
    // A toast sliding in at 10 s and out at 15 s, or appearing and vanishing at once; the page above the taskbar scrolls
    // 11.5-12.1 s, its move's box the whole page.
    const atOnce: Toast = (t) => (t >= 10 - 1e-6 && t < 15 - 1e-6 ? [TOAST_X, TOAST_LOW, TOAST_W, TOAST_H] : null)
    for (const [name, toast] of [['sliding', winToast(10, 15, TOAST_LOW)], ['animations off', atOnce]] as const) {
      const found = findNotices(scrolled([toast], 30, [[11.5, 12.1]], PAGE), at60)
      expect(uncoveredToasts(found, [toast], 30), name).toEqual([])
      expect(found.map((n) => n.box), name).toEqual([[1536, 896, 384, 128]])
    }
    // A pushed by B at 12 s, the page scrolling 10.8-11.1 s before the push: A is a notice, and the stack is found from it.
    const pushed = [winToast(10, 16, TOAST_LOW, [[12, TOAST_HIGH]]), winToast(12, 18, TOAST_LOW)]
    expect(uncoveredToasts(findNotices(scrolled(pushed, 30, [[10.8, 11.1]], PAGE), at60), pushed, 30)).toEqual([])
    // A web chat widget's message list docked at the bottom right (370x300), scrolling behind the see-through toast
    // 11.5-12.1 s: its region lies about 40% inside the toast's box, so neither its changed tiles nor its move are the toast's.
    const lone = [winToast(10, 15, TOAST_LOW)]
    expect(uncoveredToasts(findNotices(scrolled(lone, 30, [[11.5, 12.1]], [1540, 732, 370, 300]), at60), lone, 30)).toEqual([])
    // No toast: a pop-up opens at once in the corner at 20 s and closes at once at 26 s, the recording going on 34 s more (so
    // its closing is no box appearing that lasts to the end). At 23 s its list scrolls by a line: two lines of text change
    // (under a tenth of its box's tiles) and the helper finds their region's content moved, the region lying 62% inside the
    // pop-up's box. Its own content moved: it is no notice. Without that move it is one.
    const popup: Box = [1548, 720, 360, 300]
    const lines: Box[] = [[1488, 800, 128, 32], [1488, 864, 128, 32]]
    const scrolledOnce = (moves: boolean) =>
      lookOf(HD, 60, 60, (_i, t) => (Math.abs(t - 20) < 0.01 || Math.abs(t - 26) < 0.01 ? { changed: [popup] } : Math.abs(t - 23) < 0.01 ? { changed: lines, moves: moves ? [move([1488, 800, 128, 192], 0, -32)] : [] } : {}))
    expect(findNotices(scrolledOnce(true), at60)).toEqual([])
    expect(findNotices(scrolledOnce(false), at60).map((n) => [n.start, n.end])).toEqual([[expect.closeTo(20 - 1 / 60, 3), expect.closeTo(26 + 1 / 30, 3)]])
  })

  it("A toast arriving in a notice's box as the notice goes is no part of its going: one sliding in as a corner pop-up closes, or appearing at once over fewer of its rows, is a notice of its own (found by a check: since a move counts against a notice only when it lies half or more inside its box, a pop-up left open while the page scrolled is a notice, and its going took in such a toast and left it uncovered)", () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const PAGE: Box = [0, 0, 1920, 1032]
    const flyout: Box = [1548, 720, 360, 300]
    const panel: Box = [1508, 12, 400, 200]
    /** Look data at 60 fps: the toasts' changes, a pop-up the user opens at once at 20 s and closes at once at 40 s (no toast), and the page scrolling 25-25.6 s with its move. */
    const withPopup = (pop: Box, toasts: Toast[]) =>
      lookOf(HD, 60, 70, (_i, t) => {
        const changed: Box[] = []
        for (const at of toasts) {
          const now = at(t)
          const before = at(t - 2 / 60)
          if (now && before && now.every((v, k) => Math.abs(v - before[k]) < 0.5)) continue
          if (now) changed.push(now)
          if (before) changed.push(before)
        }
        if (Math.abs(t - 20) < 0.005 || Math.abs(t - 40) < 0.005) changed.push(pop)
        const on = t >= 25 && t < 25.6
        return { changed: on ? [...changed, PAGE] : changed, moves: on ? [move(PAGE, 0, -40)] : [] }
      })
    /** A toast appearing and vanishing at once (animations off) at the bottom or top slot. */
    const atOnce = (from: number, to: number, y: number): Toast => (t) => (t >= from - 1e-6 && t < to - 1e-6 ? [TOAST_X, y, TOAST_W, TOAST_H] : null)
    // The pop-up is a notice (a box of the corner, still while it shows: the scroll's move is the page's), and goes at 40 s.
    // A tray flyout at the bottom right: A slides in at 40 s as it closes, or appears at once in the next analysed frame
    // (40.033 s), in the bottom slot, over fewer of its rows. A download panel at the top right: A appears at once over its
    // top in the top slot at 35 s, its going, and vanishes at 41 s; or at 39.95 s, seen in the frame before the panel closes;
    // or in the frame the panel closes in, one region with its going (read both ways: the panel went, or A appeared at once in
    // its place, a notice as its own going covers fewer of the panel's rows).
    for (const [name, pop, toast] of [
      ['A sliding in as a tray flyout closes', flyout, winToast(40, 46, TOAST_LOW)],
      ['A appearing at once right after a tray flyout closed', flyout, atOnce(40.02, 46, TOAST_LOW)],
      ['A appearing at once over a download panel', panel, atOnce(35, 41, 12)],
      ['A appearing at once over a download panel right before it closes', panel, atOnce(39.95, 45.95, 12)],
      ['A appearing at once as a download panel closes', panel, atOnce(40, 46, 12)]
    ] as [string, Box, Toast][]) {
      const found = findNotices(withPopup(pop, [toast]), at60)
      expect(uncoveredToasts(found, [toast], 70), name).toEqual([])
    }
  })

  it("A window opening at once over a corner pop-up, reaching above its top, is no toast appearing over it: tried as one only when it starts within the pop-up's rows, it is taken in by the pop-up's going it is read as (found on the corpus: a chat card opening a row higher over a tray flyout kept open 45 s, on a busy page without toasts, was read as a toast appearing at once over fewer of the flyout's rows, a notice over no toast until the flyout closed)", () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const flyout: Box = [1548, 720, 360, 300]
    const card: Box = [1620, 692, 280, 250]
    // The user opens a tray flyout at once at 20 s and keeps it open 50 s (too long for a notice). At 65 s a chat card opens
    // at once over it, its top a row of tiles higher, covering most of the flyout: read as the flyout's going. The flyout
    // closes at 70 s and the card at 104 s (34 s later, too long for a notice), more than 30 s before the recording ends.
    // No toast.
    const look = lookOf(HD, 60, 140, (_i, t) => {
      const at = (s: number): boolean => Math.abs(t - s) < 0.005
      return { changed: [...(at(20) || at(70) ? [flyout] : []), ...(at(65) || at(104) ? [card] : [])] }
    })
    expect(findNotices(look, at60)).toEqual([])
  })

  it("A strip a corner pop-up leaves as it slides down out of view, tried as a toast appearing at once over fewer of its rows, is a reading in doubt and may be no window: a toast appearing at once over the strip, reaching above its top, is tried as a toast appearing at once still (found by a probe: requiring its top row in the box there too, the strip's going took in the toast, uncovered for all its 6 s)", () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const flyout: Box = [1548, 720, 360, 300]
    // The user opens a tray flyout at once at 20 s over a still page. At 40 s it closes, sliding down out of view over 0.3 s
    // (each frame changes from where its top was two frames before to where its bottom is), and the strips it leaves are
    // tried as toasts appearing at once over fewer of its rows. Animations off: a toast appears at once in the bottom slot at
    // 41 s, its top a row of tiles above the last strip's, and vanishes at once at 47 s.
    const toast: Toast = (t) => (t >= 41 - 1e-6 && t < 47 - 1e-6 ? [TOAST_X, TOAST_LOW, TOAST_W, TOAST_H] : null)
    const top = (u: number): number => flyout[1] + ease01(u / 0.3) * (1080 - flyout[1])
    const slide = (t: number): Box[] => {
      if (Math.abs(t - 20) < 0.005) return [flyout]
      if (t < 40 - 1e-6 || t > 40.3 + 2 / 60) return []
      const a = top(t - 40 - 2 / 60)
      const b = Math.min(1080, flyout[1] + flyout[3] + (top(t - 40) - flyout[1]))
      return a < 1080 ? [[flyout[0], a, flyout[2], Math.max(1, b - a)]] : []
    }
    for (const end of [60, 90]) expect(uncoveredToasts(findNotices(toastLook([toast], end, slide), at60), [toast], end), `${end} s`).toEqual([])
  })

  it("A notice's going right after a change with the page across its box is read both ways: it went, or a toast arrived whose start the page hid, an appearance of its own (found on the corpus once toasts arriving as a notice goes were tried as appearances: a toast sliding out as the next slid into its slot, the page hiding both, took the next one's last frames for its going, and the next one went uncovered)", () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const PAGE: Box = [0, 0, 1920, 1032]
    // A shows 10-16 s and slides out at 16 s as B slides into its slot; the page changes 15.9-16.25 s, so only the last
    // frames of B's slide-in (and of A's slide-out, at the edge) show after it. B's frames under the page are not seen;
    // every one after it is covered.
    const toasts = [winToast(10, 16, TOAST_LOW), winToast(16, 22, TOAST_LOW)]
    const found = findNotices(toastLook(toasts, 30, (t) => (t >= 15.9 && t < 16.25 ? [PAGE] : [])), at60)
    expect(uncoveredToasts(found, toasts, 30).filter((s) => Number(s.slice(2)) >= 16.25)).toEqual([])
  })

  it("A going's second reading is covered at most 30 s, as a toast in doubt in a stack is: pushed within 30 s it is covered until the push, later for its first 30 s, and the push's stack from the push (found on the corpus: a toast's going at once, or right after the page changed across it, was read as a toast coming into its slot as well, and that reading, pushed by the next toasts 31-36 s later, was covered until then, more than 30 s over the emptied slot)", () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const atOnce = (from: number, to: number, y: (t: number) => number): Toast => (t) => (t >= from - 1e-6 && t < to - 1e-6 ? [TOAST_X, y(t), TOAST_W, TOAST_H] : null)
    const low = (): number => TOAST_LOW
    // Animations off. A shows 5-10 s and vanishes at once, seen still before: its going is read both ways (it went, or a toast
    // appeared at once in its slot). `gap` s later B appears in the slot and C 0.1 s after it, pushing B up a slot.
    for (const gap of [20, 31]) {
      const t1 = 10 + gap
      const toasts = [atOnce(5, 10, low), atOnce(t1, t1 + 6, (t) => (t < t1 + 0.1 - 1e-6 ? TOAST_LOW : TOAST_HIGH)), atOnce(t1 + 0.1, t1 + 6.1, low)]
      const found = findNotices(toastLook(toasts, t1 + 15), at60)
      expect(uncoveredToasts(found, toasts, t1 + 15), `B ${gap} s after A`).toEqual([])
      // The emptied slot is covered from A's going until B comes, at most 30 s.
      const overSlot = found.filter((n) => n.start < t1 - 0.05 && n.end > 10.5 && n.box[1] <= TOAST_LOW + 1 && n.box[1] + n.box[3] >= TOAST_LOW + TOAST_H - 1)
      expect(overSlot.some((n) => n.start <= 10.02 && n.end >= Math.min(t1, 40) - 0.05), `B ${gap} s after A`).toBe(true)
      expect(overSlot.filter((n) => n.end > 40.5), `B ${gap} s after A`).toEqual([])
    }
  })

  it("A going right after a change with the page across its box is covered at most 30 s too where what went lived too short for a notice: its second reading, a toast that may have arrived under the page, pushed within 30 s is covered until the push, later for its first 30 s", () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const PAGE: Box = [0, 0, 1920, 1032]
    const atOnce = (from: number, to: number, y: (t: number) => number): Toast => (t) => (t >= from - 1e-6 && t < to - 1e-6 ? [TOAST_X, y(t), TOAST_W, TOAST_H] : null)
    const low = (): number => TOAST_LOW
    // Animations off. A shows 8.5-10 s, too short for a notice (it goes uncovered), and vanishes at once right after the page
    // changes across it, 9.5-9.95 s: its going is read both ways (it went, or a toast arrived in its slot whose start the
    // page hid). `gap` s later B appears in the slot and C 0.1 s after it, pushing B up a slot.
    for (const gap of [20, 31]) {
      const t1 = 10 + gap
      const toasts = [atOnce(8.5, 10, low), atOnce(t1, t1 + 6, (t) => (t < t1 + 0.1 - 1e-6 ? TOAST_LOW : TOAST_HIGH)), atOnce(t1 + 0.1, t1 + 6.1, low)]
      const found = findNotices(toastLook(toasts, t1 + 15, (t) => (t >= 9.5 && t < 9.95 ? [PAGE] : [])), at60)
      expect(uncoveredToasts(found, toasts, t1 + 15).filter((s) => s[0] !== 'A'), `B ${gap} s after A`).toEqual([])
      // The emptied slot is covered from A's going until B comes, at most 30 s.
      const overSlot = found.filter((n) => n.start < t1 - 0.05 && n.end > 10.5 && n.box[1] <= TOAST_LOW + 1 && n.box[1] + n.box[3] >= TOAST_LOW + TOAST_H - 1)
      expect(overSlot.some((n) => n.start <= 10.02 && n.end >= Math.min(t1, 40) - 0.05), `B ${gap} s after A`).toBe(true)
      expect(overSlot.filter((n) => n.end > 40.5), `B ${gap} s after A`).toEqual([])
    }
  })

  it('A toast pushed up a slot by the next one, as Windows stacks them, is covered at its new slot and the new one in the old slot, each in every source frame, until the last of them goes; the toasts going are no new notices (found by review: the push was taken for the first toast going, its regions never tried as an appearance, and each going became a cover to the end)', () => {
    // Windows' toasts at 1080p60: 364×104, 12 px from the right edge, the bottom slot 12 px above a 48 px
    // taskbar, the slot above 8 px higher; each slides in from the right over 0.3 s and out the same way.
    const W = 364
    const H = 104
    const X = 1920 - 12 - W
    const LOW = 1080 - 48 - 12 - H
    const HIGH = LOW - 8 - H
    const ease = (u: number): number => Math.max(0, Math.min(1, u))
    /** A toast sliding in at `from`, at `y0` until `push` (then moving to `y1` over `move` s), sliding out at `to`. */
    const toast = (from: number, to: number, y0: number, push: number | null = null, y1 = y0, move = 0.25) => (t: number): Box | null => {
      if (t < from - 1e-6 || t >= to + 0.3 - 1e-6) return null
      const x = Math.max(X + (1 - ease((t - from) / 0.3)) * (W + 12), t >= to ? X + ease((t - to) / 0.3) * (W + 12) : X)
      if (x >= 1920) return null
      const y = push !== null && t >= push - 1e-6 ? y0 + (y1 - y0) * (move > 0 ? ease((t - push) / move) : 1) : y0
      return [x, y, Math.min(W, 1920 - x), H]
    }
    /** Look data at 60 fps: each analysed frame's changed tiles are where a toast was or is when it moved since the last one. */
    const lookFor = (toasts: ((t: number) => Box | null)[], seconds: number) =>
      lookOf(HD, 60, seconds, (_i, t) => {
        const changed: Box[] = []
        for (const at of toasts) {
          const now = at(t)
          const before = at(t - 2 / 60)
          if (now && before && now.every((v, k) => Math.abs(v - before[k]) < 0.5)) continue
          if (now) changed.push(now)
          if (before) changed.push(before)
        }
        return { changed }
      })
    /** Source frames where a toast shows and no notice holds its box; notices over no toast at all. */
    const check = (toasts: ((t: number) => Box | null)[], seconds: number) => {
      const found = findNotices(lookFor(toasts, seconds), { capture: { ...screen.capture, fps: 60 } })
      const holds = (t: number, b: Box): boolean => found.some((n) => t >= n.start - 1e-9 && t < n.end && inside({ x: b[0], y: b[1], w: b[2], h: b[3] }, { x: n.box[0] - 0.5, y: n.box[1] - 0.5, w: n.box[2] + 1, h: n.box[3] + 1 }))
      const bad: string[] = []
      for (let k = 0; k < seconds * 60; k++) {
        const t = Math.round((k / 60) * 1e6) / 1e6
        toasts.forEach((at, i) => {
          const b = at(t)
          if (b && !holds(t, b)) bad.push(`${'ABC'[i]} ${t.toFixed(3)}`)
        })
      }
      const overNothing = found.filter((n) => {
        for (let t = n.start; t < Math.min(n.end, seconds); t += 1 / 60) if (toasts.some((at) => { const b = at(t); return !!b && b[0] < n.box[0] + n.box[2] && n.box[0] < b[0] + b[2] && b[1] < n.box[1] + n.box[3] && n.box[1] < b[1] + b[3] })) return false
        return true
      })
      return { found, bad, overNothing }
    }
    // A from 10 s; B arrives at 12 s into the bottom slot and pushes A up (over 0.25 s, or at once); A goes at 16 s, B at 18 s.
    for (const move of [0.25, 0]) {
      for (const seconds of [25, 60]) {
        const r = check([toast(10, 16, LOW, 12, HIGH, move), toast(12, 18, LOW)], seconds)
        expect(r.bad, `push over ${move} s, ${seconds} s recording`).toEqual([])
        expect(r.overNothing, `push over ${move} s, ${seconds} s recording`).toEqual([])
        // More than 30 s after the last toast went, the stack's cover ends where it went (a toast lives 30 s at most).
        if (seconds === 60) expect(Math.max(...r.found.map((n) => n.end))).toBeLessThan(18.3 + 0.6)
      }
    }
    // Three: C arrives at 13 s and pushes both; B is dismissed at 15 s and A moves down; A goes at 20 s, C at 22 s.
    const three = check([toast(10, 20, LOW, 12, HIGH), toast(12, 15, LOW, 13, HIGH), toast(13, 22, LOW)], 60)
    expect(three.bad).toEqual([])
    // Without a push the toasts are found as before, every source frame of them covered from the first that shows one.
    for (const toasts of [[toast(10, 13, LOW), toast(15, 18, LOW)], [toast(10, 16, LOW), toast(12, 18, HIGH)]]) {
      const r = check(toasts, 25)
      expect(r.bad).toEqual([])
      expect(r.overNothing).toEqual([])
    }
  })

  it('A pushed stack of toasts ends with its last toast however busy the page behind it is: changes of the page, or of a panel behind the corner, keep it neither alive nor growing (found by a check: after a push, a stack stayed covered to the end of a 300 s recording when the page behind the corner changed every 10 s)', () => {
    // The toasts of the push test (Windows' at 1080p60): A from 10 s, pushed up a slot when B arrives at 12 s; A goes at 16 s, B at 18 s.
    const W = 364
    const H = 104
    const X = 1920 - 12 - W
    const LOW = 1080 - 48 - 12 - H
    const HIGH = LOW - 8 - H
    const ease = (u: number): number => Math.max(0, Math.min(1, u))
    const toast = (from: number, to: number, y0: number, push: number | null = null, y1 = y0, move = 0.25) => (t: number): Box | null => {
      if (t < from - 1e-6 || t >= to + 0.3 - 1e-6) return null
      const x = Math.max(X + (1 - ease((t - from) / 0.3)) * (W + 12), t >= to ? X + ease((t - to) / 0.3) * (W + 12) : X)
      if (x >= 1920) return null
      const y = push !== null && t >= push - 1e-6 ? y0 + (y1 - y0) * (move > 0 ? ease((t - push) / move) : 1) : y0
      return [x, y, Math.min(W, 1920 - x), H]
    }
    const toasts = [toast(10, 16, LOW, 12, HIGH), toast(12, 18, LOW)]
    // The page behind: the browser window above the taskbar, its right half, or a panel in the corner as wide as the
    // toasts' column and twice the stack's height, each changing for 0.2 s every 10 s from 20 s (a scroll, a new message).
    const pages: [string, Box][] = [
      ['page above the taskbar', [0, 0, 1920, 1032]],
      ['right half', [960, 80, 960, 900]],
      ['panel in the corner', [1560, 500, 360, 532]]
    ]
    for (const [name, page] of pages) {
      const seconds = 300
      const look = lookOf(HD, 60, seconds, (_i, t) => {
        const changed: Box[] = []
        for (const at of toasts) {
          const now = at(t)
          const before = at(t - 2 / 60)
          if (now && before && now.every((v, k) => Math.abs(v - before[k]) < 0.5)) continue
          if (now) changed.push(now)
          if (before) changed.push(before)
        }
        if (t >= 20 && (t - 20) % 10 < 0.2) changed.push(page)
        return { changed }
      })
      const found = findNotices(look, { capture: { ...screen.capture, fps: 60 } })
      const bad: string[] = []
      for (let k = 0; k < 25 * 60; k++) {
        const t = Math.round((k / 60) * 1e6) / 1e6
        toasts.forEach((at, i) => {
          const b = at(t)
          if (b && !found.some((n) => t >= n.start - 1e-9 && t < n.end && inside({ x: b[0], y: b[1], w: b[2], h: b[3] }, { x: n.box[0] - 0.5, y: n.box[1] - 0.5, w: n.box[2] + 1, h: n.box[3] + 1 }))) bad.push(`${'AB'[i]} ${t.toFixed(3)}`)
        })
      }
      expect(bad, name).toEqual([])
      // The stack ends within B's slide-out (gone by 18.3 s), and covers no more than its two slots.
      expect(Math.max(...found.map((n) => n.end)), name).toBeLessThan(18.3 + 0.6)
      for (const n of found) expect(n.box[1], name).toBeGreaterThanOrEqual(HIGH - 32)
    }
  })

  it('The last toast of a pushed stack going together with a change of the screen behind it (clicked, so its app opens; or sliding out while the page scrolls, at every phase of the scroll) stays covered until it has gone, and, as it may as well have stayed through that change, as long as a held toast, never to the recording\'s end (found by a check: the going was one region with the page, never a change of the stack, so the stack ended at its change before, and the toast went uncovered for up to 11 s)', () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const PAGE: Box = [0, 0, 1920, 1032]
    const pushed = (): Toast[] => [winToast(10, 16, TOAST_LOW, [[12, TOAST_HIGH]]), winToast(12, 18, TOAST_LOW)]
    // Each case: its name, toasts and page; and, where the last going hides in the page, `came`: the last frame of the change
    // that brought B (its slide-in, ending at 12.3 s), or of a later one that could have.
    const cases: [string, Toast[], (t: number) => Box[], number?][] = [
      ['B clicked at 18 s, its app opening over 0.4 s', [winToast(10, 16, TOAST_LOW, [[12, TOAST_HIGH]]), winToast(12, 18, TOAST_LOW, [], true)], (t) => (t >= 18 && t < 18.4 ? [PAGE] : []), 12.3],
      ['B clicked at 18 s, its app opening over 0.2 s', [winToast(10, 16, TOAST_LOW, [[12, TOAST_HIGH]]), winToast(12, 18, TOAST_LOW, [], true)], (t) => (t >= 18 && t < 18.2 ? [PAGE] : []), 12.3],
      ['A gone at 13 s, B clicked at 18 s', [winToast(10, 13, TOAST_LOW, [[12, TOAST_HIGH]]), winToast(12, 18, TOAST_LOW, [], true)], (t) => (t >= 18 && t < 18.4 ? [PAGE] : []), 12.3],
      ['A clicked at 13 s, B clicked at 18 s', [winToast(10, 13, TOAST_LOW, [[12, TOAST_HIGH]], true), winToast(12, 18, TOAST_LOW, [], true)], (t) => ((t >= 13 && t < 13.4) || (t >= 18 && t < 18.4) ? [PAGE] : []), 12.3],
      ['A gone at 14 s, B sliding out at 25 s while the page scrolls 24.9-25.5 s', [winToast(10, 14, TOAST_LOW, [[12, TOAST_HIGH]]), winToast(12, 25, TOAST_LOW)], (t) => (t >= 24.9 && t < 25.5 ? [PAGE] : []), 12.3],
      // B's going starts with the page while A's is still sliding out: the rest of B sliding out, after the page, is B's.
      ['A gone at 16 s, B sliding out at 16.2 s while the page changes 16.2-16.43 s', [winToast(10, 16, TOAST_LOW, [[12, TOAST_HIGH]]), winToast(12, 16.2, TOAST_LOW)], (t) => (t >= 16.2 && t < 16.43 ? [PAGE] : [])]
    ]
    // B sliding out at 18 s while the page scrolls for 0.2, 0.6 or 2 s, the scroll starting at every analysed frame from 17 s
    // to 18.3 s. B's slide-out shows at the analysed frames 18.033-18.3 s. A scroll lasting past its last one and starting by
    // its third (18.1 s) hides B's going but for at most its first two frames: B came at 12.3 s or, where its slide-out's
    // first frames show before the page (the scroll starting after 18 s), the last of them could have brought it (the
    // analysed frame before the scroll's first, to within a frame).
    for (let f = 17 * 30; f <= 18.3 * 30 + 1e-9; f++)
      for (const long of [0.2, 0.6, 2]) {
        const from = f / 30
        const hides = from <= 18.1 + 1e-9 && from + long > 18.3 + 1e-9
        cases.push([`B sliding out at 18 s while the page scrolls ${from.toFixed(3)}-${(from + long).toFixed(3)} s`, pushed(), (t) => (t >= from && t < from + long ? [PAGE] : []), hides ? (from <= 18 + 1e-9 ? 12.3 : from - 1 / 30) : undefined])
      }
    // The page changing for 0.2 s every 10 s, or for 0.6 s every 3 s, at the phases where it changes during A's going
    // (whose start and end each are its own, and counted once) or B's.
    for (const p of [6, 6.1, 6.2, 7.9, 8, 8.1, 8.2]) cases.push([`page for 0.2 s every 10 s from ${p} s`, pushed(), (t) => (t >= p && (t - p) % 10 < 0.2 ? [PAGE] : [])])
    for (const p of [0.15, 0.2, 0.25]) cases.push([`page for 0.6 s every 3 s from ${p} s`, pushed(), (t) => (t >= p && (t - p) % 3 < 0.6 ? [PAGE] : [])])
    for (const [name, toasts, page, came] of cases) {
      const found = findNotices(toastLook(toasts, 60, page), at60)
      expect(uncoveredToasts(found, toasts, 60), name).toEqual([])
      // The stack ends with the last toast's going where it is seen, at most a 2 s scroll after the last one went. Where that
      // going is one region with the page (B clicked as its app opens, or sliding out in a scroll that hides all of it but at
      // most its first two frames), it looks the same as the page changing under B as it stays (the toasts are
      // see-through): B is then covered as a held toast is, 30 s from `came`, never longer, so never to the recording's end
      // (the owner's decision of 2 Dec 2026, privacy first for K11; before it, these cases too ended within 2.1 s of the last
      // toast frame).
      const end = Math.max(...found.map((n) => n.end))
      if (came === undefined) expect(end, name).toBeLessThan(lastToastFrame(toasts, 60) + 2.1)
      else expect(end, name).toBeCloseTo(came + 30, 1)
    }
  }, 60_000)

  it('A pushed stack ends with the going of its last toast however often something in the corner behind it changes afterwards: a chat widget, a panel, a badge or the pointer (found by a check: any change within a slot of the stack kept it covered to the end of the recording)', () => {
    const at60 = { capture: { ...screen.capture, fps: 60 } }
    const toasts = [winToast(10, 16, TOAST_LOW, [[12, TOAST_HIGH]]), winToast(12, 18, TOAST_LOW)]
    const every5 = (box: Box, long = 0.3) => (t: number): Box[] => (t >= 20 && (t - 20) % 5 < long ? [box] : [])
    const things: [string, (t: number) => Box[]][] = [
      ['a chat widget card 280x250 at 1640,760', every5([1640, 760, 280, 250])],
      ['a panel 320x332 at 1600,700', every5([1600, 700, 320, 332])],
      ['a badge 60x60 at 1840,940', every5([1840, 940, 60, 60])],
      ['a panel 440x300 at 1480,732', every5([1480, 732, 440, 300])],
      ['the pointer moving over the corner 1 s in every 5 s', (t) => (t >= 20 && (t - 20) % 5 < 1 ? [[1600 + ((t * 300) % 280), 820 + ((t * 170) % 180), 32, 32]] : [])]
    ]
    for (const [name, extra] of things) {
      const found = findNotices(toastLook(toasts, 120, extra), at60)
      expect(uncoveredToasts(found, toasts, 25), name).toEqual([])
      // The stack ends within B's slide-out (gone by 18.3 s); after it, the corner's changes give the notices they give
      // with no toast at all (a widget changing every 5 s is found as one: §6.13's rule, not the stack).
      const stack = found.filter((n) => n.start < 18.3)
      expect(Math.max(...stack.map((n) => n.end)), name).toBeLessThan(18.3 + 0.6)
      expect(found.filter((n) => n.start >= 18.3), name).toEqual(findNotices(toastLook([], 120, extra), at60))
    }
  })

  it('A pushed stack covers every toast that comes into it: one arriving while the page behind changes, or within the push, keeps the stack until it goes (found by a check: neither was counted, the stack ended at the going of the toast before, and the later toasts went uncovered, up to 6 s)', () => {
    const g = HD_GEO
    // A chat: a toast every 3 s, each shown 5 s (Windows' default) and pushing the one before up a slot; the page scrolls as one arrives.
    const chat: ToastSpec[] = Array.from({ length: 8 }, (_, i) => ({ from: 10 + 3 * i, to: 15 + 3 * i, y0: g.LOW, moves: i < 7 ? ([[13 + 3 * i, g.HIGH]] as [number, number][]) : [] }))
    for (const [a, b] of [[15.9, 16.15], [15.9, 16.3], [15.9, 16.5], [15.9, 16.9], [21.9, 22.3], [21.9, 22.9]]) {
      const r = stackRun(g, chat, 60, (t) => (t >= a && t < b ? [[0, 0, 1920, 1032]] : []))
      expect(r.bad, `chat, the page scrolls ${a}-${b} s`).toEqual([])
      expect(r.end, `chat, the page scrolls ${a}-${b} s`).toBeLessThan(r.last + 0.6)
    }
    // A 10-14 s, pushed by B at 12 s; C arrives at 20 s and pushes B up while the page scrolls from 19.9 s; B goes at 24 s, C at 26 s.
    for (const [size, sc] of [[HD, 1], [{ width: 2560, height: 1440 }, 1.5], [{ width: 3840, height: 2160 }, 2]] as const) {
      const gg = stackGeo(size, sc)
      for (const e of [20.15, 20.25, 20.3, 20.5, 21]) {
        const r = stackRun(gg, [{ from: 10, to: 14, y0: gg.LOW, moves: [[12, gg.HIGH]] }, { from: 12, to: 24, y0: gg.LOW, moves: [[20, gg.HIGH]] }, { from: 20, to: 26, y0: gg.LOW }], 60, (t) => (t >= 19.9 && t < e ? [[0, 0, size.width, size.height - 48 * sc]] : []))
        expect(r.bad, `${sc * 100}%, the page scrolls 19.9-${e} s`).toEqual([])
        expect(r.end, `${sc * 100}%, the page scrolls 19.9-${e} s`).toBeLessThan(r.last + 0.6)
      }
    }
    // Two arriving together: B at 12 s and C 0-0.3 s later, each pushing the toasts showing up a slot; A goes at 16 s, B at 18 s, C at 20 s.
    for (const d of [0, 0.1, 0.2, 0.3]) {
      const r = stackRun(g, [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH], [12 + d, g.TOP3]] }, { from: 12, to: 18, y0: g.LOW, moves: [[12 + d, g.HIGH]] }, { from: 12 + d, to: 20, y0: g.LOW }], 60)
      expect(r.bad, `C ${d} s after B`).toEqual([])
      expect(r.end, `C ${d} s after B`).toBeLessThan(r.last + 0.6)
    }
  })

  it('Changes that are no toast going never end a pushed stack: with animations off a toast dropping at once into the slot of one closed below it, or pushing at once, into a third slot too; a toast sliding into the slot the last one leaves; a scroll bar thumb fading at the right edge after a scroll (found by a check: each was counted as a going and the stack ended with a toast on screen, up to 9 s)', () => {
    const g = HD_GEO
    const off = { slide: 0, move: 0, vanish: true }
    const PAGE: Box = [0, 0, 1920, 1032]
    const cases: [string, ToastSpec[], ((t: number) => Box[])?][] = [
      ['animations off: B closed at 13.5 s, A drops into its slot 0.1 s later', [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH], [13.6, g.LOW]], ...off }, { from: 12, to: 13.5, y0: g.LOW, ...off }]],
      ['animations off: B closed at 13.5 s, A drops into its slot 0.2 s later', [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH], [13.7, g.LOW]], ...off }, { from: 12, to: 13.5, y0: g.LOW, ...off }]],
      ['animations off: A goes at 14 s, C pushes B up at once at 15 s', [{ from: 10, to: 14, y0: g.LOW, moves: [[12, g.HIGH]], ...off }, { from: 12, to: 17, y0: g.LOW, moves: [[15, g.HIGH]], ...off }, { from: 15, to: 19, y0: g.LOW, ...off }]],
      ['animations off: C pushes A and B up at once at 14 s, the stack growing to a third slot', [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH], [14, g.TOP3]], ...off }, { from: 12, to: 18, y0: g.LOW, moves: [[14, g.HIGH]], ...off }, { from: 14, to: 20, y0: g.LOW, ...off }]],
      ["C slides into B's slot at 18.2 s as B slides out", [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 18, y0: g.LOW }, { from: 18.2, to: 24, y0: g.LOW }]],
      ["C slides into B's slot at 18.3 s as B slides out", [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 18, y0: g.LOW }, { from: 18.3, to: 24, y0: g.LOW }]]
    ]
    // One toast left; the page scrolls 16-16.4 s, then its scroll bar thumb at the right edge fades 16.4-16.6 s; B goes at 25 s.
    for (const thumb of [[1903, 860, 17, 100], [1900, 900, 20, 120], [1880, 820, 40, 140]] as Box[])
      cases.push([`a scroll bar thumb ${thumb.join(',')} fading after a scroll`, [{ from: 10, to: 14, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 25, y0: g.LOW }], (t) => (t >= 16 && t < 16.4 ? [PAGE] : t >= 16.4 && t < 16.6 ? [thumb] : [])])
    for (const [name, specs, extra] of cases) {
      const r = stackRun(g, specs, 60, extra)
      expect(r.bad, name).toEqual([])
      expect(r.end, name).toBeLessThan(r.last + 0.6)
    }
  })

  it('Two toasts going 0-0.4 s apart end a pushed stack with them on a quiet page (found by a check: two goings 0.1-0.3 s apart were one run, counted as an arrival, and the stack stayed covered 30 s more)', () => {
    const g = HD_GEO
    for (const d of [0, 0.1, 0.2, 0.3, 0.4]) {
      const r = stackRun(g, [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 16 + d, y0: g.LOW }], 60)
      expect(r.bad, `${d} s apart`).toEqual([])
      expect(r.end, `${d} s apart`).toBeLessThan(r.last + 0.6)
    }
  })

  it('A pushed stack follows its toasts however they differ or hide: taller ones end it when they go; a going the page hides but for its last strip ends it; two goings in one run cut by the page are each covered to their end; a toast arriving unseen with the page and pushed later keeps it; a toast sliding into the empty corner as it ends, with the page changing, is taken in; two toasts that slid in together before the push are both covered; a last toast whose going the page hides wholly is covered as long as a held toast', () => {
    const g = HD_GEO
    const PAGE: Box = [0, 0, 1920, 1032]
    const page = (spans: [number, number][]) => (t: number): Box[] => (spans.some(([a, b]) => t >= a && t < b) ? [PAGE] : [])
    // Each case: every toast frame covered, and the stack ending within 0.6 s of the last toast frame unless `over` allows more;
    // or, where `came` is given, the last toast's going hiding wholly in a change with the page, 30 s after the last frame of
    // the change that brought it: that toast may as well have stayed through the change, so it is covered as long as a held
    // toast (the owner's decision of 2 Dec 2026, privacy first for K11; before it, these stacks ended within 0.6 s of it).
    const cases: [string, ToastSpec[] | Toast[], ((t: number) => Box[])?, number?, number?][] = [
      // Windows' toasts differ in height: a 200 px B pushes A up by its height and 8 px.
      ['A 104 px, B 200 px', [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.LOW - 208]] }, { from: 12, to: 18, y0: g.low(200), h: 200 }]],
      ['A 160 px, B 104 px, C 160 px', [{ from: 10, to: 17, y0: g.low(160), h: 160, moves: [[12, g.low(160) - 112], [14, g.low(160) - 280]] }, { from: 12, to: 18, y0: g.LOW, moves: [[14, g.LOW - 168]] }, { from: 14, to: 19, y0: g.low(160), h: 160 }]],
      // The page changes 0.6 s every 3 s: A's going hides in it but for its last strip at 16.3 s.
      ["A's going hidden by the page but its last strip", [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 18, y0: g.LOW }], page(Array.from({ length: 16 }, (_, k) => [12.7 + 3 * k, 13.29 + 3 * k] as [number, number]))],
      // A and B go 0.3 s apart in one run that a page change ends while B still slides out.
      ['two goings in one run, the page changing as the second slides out', [{ from: 10, to: 18.4, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 18.7, y0: g.LOW }], page([[18.9, 19.35]])],
      // A and B gone by 13.6 s; C arrives at 13.9 s while the page changes 13.4-14.3 s; D pushes it up just before 18.9 s,
      // so its push's first frame shows D's first strip alone.
      ['a toast arriving unseen with the page, pushed later', [{ from: 10, to: 12.8, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 13.3, y0: g.LOW }, { from: 13.9, to: 21.5, y0: g.LOW, moves: [[18.8999, g.HIGH]] }, { from: 18.8999, to: 22, y0: g.LOW }], page([[13.4, 14.3]])],
      // B goes at 16 s; D slides into the empty corner at 16.32 s while the page changes 16.34-16.58 s.
      ['a toast sliding into the empty corner as the stack ends, the page changing', [{ from: 10, to: 14, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 16, y0: g.LOW }, { from: 16.32, to: 24, y0: g.LOW }], page([[16.34, 16.58]])],
      // A at 10 s and B at 10.2 s, pushing A up as it slides in (one appearance); C pushes both at 12 s; C's going hides in the page.
      ['two toasts sliding in together before the push', [{ from: 10, to: 16, y0: g.LOW, moves: [[10.2, g.HIGH], [12, g.TOP3]] }, { from: 10.2, to: 18, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 20, y0: g.LOW }], page([[19.9, 20.4]]), 0.6, 12.3],
      // Each of these hides the evidence a later run would give (a toast's going in a change with the page), so the count alone must hold.
      // B goes first at 17.98 s, A at 18.25 s, in one run the page ends at 18.4 s: each going is covered to its own end.
      ['two goings in one run, the page changing as the second still slides out', [{ from: 10, to: 18.25, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 17.98, y0: g.LOW }], page([[18.4, 19.32]])],
      // A's going starts as its own, the page hides its middle, its end shows again: one going; B's going hides in the page.
      ["the rest of A's going after the page is no second going", [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 18, y0: g.LOW }], page([[16.1, 16.2], [17.9, 18.5]]), 0.6, 12.3],
      // C arrives at 20 s while the page changes to 20.3 s: only the last frame of its slide-in shows, a frame across the column.
      ['the end of a slide-in after the page, its going hidden', [{ from: 10, to: 14, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 24, y0: g.LOW, moves: [[20, g.HIGH]] }, { from: 20, to: 26, y0: g.LOW }], page([[19.9, 20.3], [25.9, 26.5]]), 0.6, 20.3],
      // The page changes to 20.15 s: the rest of the push shows, B moving up, C's slide-in behind it.
      ['the rest of a push after the page, its going hidden', [{ from: 10, to: 14, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 24, y0: g.LOW, moves: [[20, g.HIGH]] }, { from: 20, to: 26, y0: g.LOW }], page([[19.9, 20.15], [25.9, 26.5]]), 0.6, 20.3],
      // C slides into B's slot as B slides out (out and back in), and goes while the page changes.
      ["a toast sliding into the slot the last one leaves, its going hidden", [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 18, y0: g.LOW }, { from: 18.2, to: 24, y0: g.LOW }], page([[23.9, 24.5]]), 0.6, 18.5],
      // B lives 28 s; C arrives unseen with the page at 39 s, 27 s after the stack's last arrival, and goes at 45 s.
      ['a toast arriving unseen with the page long after the last arrival', [{ from: 10, to: 14, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 40, y0: g.LOW, moves: [[39, g.HIGH]] }, { from: 39, to: 45, y0: g.LOW }], page([[38.9, 39.5]])],
      // Animations off: C pushes A and B up at once into a third slot, and vanishes while the page changes.
      ['animations off: a push into a third slot, the last toast vanishing with the page', [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH], [14, g.TOP3]], slide: 0, move: 0, vanish: true }, { from: 12, to: 18, y0: g.LOW, moves: [[14, g.HIGH]], slide: 0, move: 0, vanish: true }, { from: 14, to: 20, y0: g.LOW, slide: 0, move: 0, vanish: true }], page([[19.9, 20.3]]), 0.6, 14],
      // From a randomized comparison. Animations off: B (104 px) pushes A (160 px) up, A vanishes, C pushes B up at once:
      // a change two slots of 104 px high, not higher than A's slot, read as a toast vanishing; B and C vanish later.
      ['animations off: toasts of 160 and 104 px', liftToasts(g, [[7.646, 15.103, 160, true], [12.064, 18.916, 104, true], [15.978, 21.277, 104, true]], true, false), page([[6.728, 7.615]])],
      // Six toasts, two of them 0.24 s apart: a slide-in cut in two by the toasts it pushes is one arrival.
      ['six toasts, a busy page', liftToasts(g, [[6.427, 11.405, 104, false], [9.262, 16.977, 104, false], [10.294, 17.996, 104, false], [13.177, 20.023, 104, false], [13.416, 17.209, 104, true], [17.311, 24.235, 104, false]], false, false), page([[3.937, 4.554], [8.766, 9.227], [14.902, 15.415], [18.039, 18.214], [22.994, 23.426], [25.959, 26.806], [31.828, 32.575], [35.201, 35.976], [40.53, 40.798], [42.912, 43.247], [45.272, 45.824], [50.999, 51.889], [55.831, 56.302]])],
      // Six toasts, one 160 px: a push whose slide-in hides behind the toasts it moves holds one more.
      // (Its last going hides in the page, so the stack lasts to its cap at the page's last change before it.)
      ['six toasts, one 160 px, a busy page', liftToasts(g, [[5.747, 10.841, 104, true], [8.84, 12.249, 104, false], [9.176, 16.159, 160, false], [12.956, 20.571, 104, true], [13.091, 21.566, 104, true], [15.528, 18.833, 104, false]], false, false), page([[3.459, 3.773], [21.438, 21.9], [23.774, 24.68], [29.595, 29.914], [32.779, 33.65], [45.102, 46.011], [48.07, 48.464], [49.661, 50.549]]), 30],
      // A and B slide in 0.18 s apart; C goes as D slides into its slot, A goes then too, and every later arrival and
      // going hides in a change of the page: C's going, in the row it shares with B's counted 0.5 s before, stays B's rest.
      ['five toasts, every later one hidden by the page', liftToasts(g, [[7.864, 15.68, 104, false], [8.037, 15.156, 104, false], [11.578, 15.665, 104, false], [15.663, 20.238, 104, false], [20.012, 26.559, 160, false]], false, false), page([[1.857, 2.197], [6.246, 6.836], [15.748, 15.993], [19.684, 20.571], [25.943, 26.855], [29.678, 30.207], [34.396, 34.669], [39.666, 40.434], [46.576, 47.267], [52.947, 53.447]]), 30],
      // Closing up: B closed at 13.5 s, A moves down into its slot; the page changes every 10 s after A goes.
      ['A closing up after B is closed, a busy page after', [{ from: 10, to: 16, y0: g.LOW, moves: [[12, g.HIGH], [13.6, g.LOW]] }, { from: 12, to: 13.5, y0: g.LOW, vanish: true }], page(Array.from({ length: 4 }, (_, k) => [20 + 10 * k, 20.2 + 10 * k] as [number, number]))],
      // C, 160 px, slides in under B and pushes it up by its height: its slide-in is cut in two by B moving; a busy page after.
      ['a taller toast sliding in under the one it pushes, a busy page after', [{ from: 10, to: 13, y0: g.LOW, moves: [[12, g.HIGH]] }, { from: 12, to: 16, y0: g.LOW, moves: [[14.7, g.LOW - 168]], vanish: true }, { from: 14.7, to: 19.5, y0: g.low(160), h: 160 }], page(Array.from({ length: 4 }, (_, k) => [21 + 10 * k, 21.2 + 10 * k] as [number, number]))]
    ]
    for (const [name, specs, extra, over = 0.6, came] of cases) {
      const r = stackRun(g, specs, 60, extra)
      expect(r.bad, name).toEqual([])
      if (came === undefined) expect(r.end, name).toBeLessThan(r.last + over)
      else expect(r.end, name).toBeCloseTo(came + 30, 1)
    }
  })

  it('150. foundCovers: groups by group key, scores to tiers, colours from rings', () => {
    const a = key(1, 0.1, 0.1, 0.2, 0.05)
    const covers = foundCovers(
      ok([
        fc('g1', 1, 3, [a]),
        fc('g1', 2.5, 4, [key(2.5, 0.15, 0.1, 0.2, 0.05)]),
        fc('g1', 20, 22, [key(20, 0.1, 0.1, 0.2, 0.05)], { score: 0.6 }),
        fc('g2', 1, 3, [key(1, 0.6, 0.6, 0.1, 0.05)], { score: 0.6, color: '#AABBCC' }),
        fc('g3', 1, 3, [key(1, 0.6, 0.1, 0.1, 0.05)], { score: 0.3 }),
        fc('g4', 5, 6, [key(5, 0.3, 0.3, 0.1, 0.05)], { color: 'red', kind: 'key' })
      ]),
      HD,
      rng(150)
    )
    // g1's two touching places are one cover with the union path; its later place is another cover of g1.
    const g1 = covers.filter((c) => c.group === 'g1')
    expect(g1).toHaveLength(2)
    expect(g1[0].start).toBe(1)
    expect(g1[0].end).toBe(4)
    expect(inside({ x: 0.1, y: 0.1, w: 0.25, h: 0.05 }, boxAt(g1[0], 2.6))).toBe(true)
    expect(boxAt(g1[0], 1.5)).toEqual({ x: 0.1, y: 0.1, w: 0.2, h: 0.05 })
    expect(g1[0].found).toBe('auto')
    expect(g1[1].found).toBe('check')
    // Tiers from scores: 0.85 and up Auto, 0.5 up to it Check, under it nothing.
    expect(covers.find((c) => c.group === 'g2')!.found).toBe('check')
    expect(covers.some((c) => c.group === 'g3')).toBe(false)
    // Colours: the ring main read, lower case; anything else Dark.
    expect(covers.find((c) => c.group === 'g2')!.color).toBe('#aabbcc')
    expect(covers.find((c) => c.group === 'g4')!.color).toBe(COVER_DARK)
    expect(covers.find((c) => c.group === 'g4')!.kind).toBe('key')
    expect(new Set(covers.map((c) => c.id)).size).toBe(covers.length)
    // Main's colour from a line's ring: the ring, or Dark for a mixed one (spread over 24).
    expect(foundColour('#334455', 5)).toBe('#334455')
    expect(foundColour('#334455', 40)).toBe(COVER_DARK)
    expect(foundColour('nonsense', 0)).toBe(COVER_DARK)
  })

  it('151. withFoundCovers: containment drops duplicates, overlap does not; missed set and cleared; user covers untouched; Find again never covers less anywhere; with 2,000 existing covers, 5,000 rejected paths and 2,000 new ones it runs in under 400 ms (×6 on CI)', () => {
    const E = coverOf('E', 1, 5, [key(1, 0.1, 0.1, 0.2, 0.05)], { found: 'auto', kind: 'email', group: 'gE' })
    const M = coverOf('M', 10, 12, [key(10, 0.6, 0.6, 0.2, 0.05)], { found: 'auto', kind: 'email', group: 'gM' })
    const M2 = coverOf('M2', 20, 25, [key(20, 0.6, 0.1, 0.2, 0.05)], { found: 'check', kind: 'email', group: 'gM2', missed: true })
    const K = coverOf('K', 30, 35, [key(30, 0.3, 0.8, 0.3, 0.05)], { found: 'auto', kind: 'key', group: 'gK' })
    const late = coverOf('L', 90, 95, [key(90, 0.3, 0.3, 0.2, 0.05)], { found: 'auto', kind: 'email', group: 'gL' })
    const U = coverOf('U', 0, 100, [key(0, 0.4, 0.4, 0.2, 0.1)])
    const project: Project = { ...base('rec-1', 100), covers: [E, M, M2, K, late, U] }
    const result = ok(
      [
        fc('n1', 2, 4, [key(2, 0.12, 0.11, 0.1, 0.03)]),
        fc('n2', 2, 4, [key(2, 0.25, 0.1, 0.2, 0.05)]),
        fc('n3', 21, 24, [key(21, 0.62, 0.11, 0.1, 0.03)])
      ],
      { stopped: true, readTo: 80 }
    )
    const { project: next } = withFoundCovers(project, result, [], record(['email']), rng(151))
    const byId = new Map(next.covers!.map((c) => [c.id, c]))
    // n1 is inside E: dropped. n2 only overlaps E: added.
    expect(next.covers!.filter((c) => c.group === 'n1')).toHaveLength(0)
    expect(next.covers!.filter((c) => c.group === 'n2')).toHaveLength(1)
    // Missed: M was not found again; M2 was, so its mark goes; K's kind was not looked for; L lies past where the stopped run read to.
    expect(byId.get('M')!.missed).toBe(true)
    expect(byId.get('M2')!.missed).toBeUndefined()
    expect(byId.get('E')!.missed).toBeUndefined()
    expect(byId.get('K')!.missed).toBeUndefined()
    expect(byId.get('L')!.missed).toBeUndefined()
    // The user's cover is the same object.
    expect(byId.get('U')).toBe(U)
    // Never less: every cover before is held by the cover of its id after.
    for (const c of project.covers!) expect(containsOver(byId.get(c.id)!, c, coverSlack(60)), c.id).toBe(true)
    expect(next.privacy?.find).toEqual(record(['email']))

    // The budget: 2,000 existing covers, 5,000 removed places, 2,000 new ones.
    const existing = seededCovers(1511, 2000, 3, 3600, { found: 'auto', kind: 'email', group: 'old' })
    const rejected: RejectedPlace[] = seededCovers(1512, 5000, 3, 3600).map((c) => ({ kind: 'email', start: c.start, end: c.end, path: c.path }))
    const fresh = seededCovers(1513, 2000, 3, 3600).map((c, i) => fc(`g${i}`, c.start, c.end, [...pathKeys(c)]))
    const big: Project = { ...base('rec-2', 3600), covers: existing, privacy: { rejected } }
    let best = Infinity
    let out: Project | null = null
    for (let r = 0; r < 5 && best >= 400 * SLOW; r++) best = Math.min(best, cpuMs(() => (out = withFoundCovers(big, ok(fresh), [], record(['email']), rng(r)).project)))
    expect(best).toBeLessThan(400 * SLOW)
    expect(everyBoxKept(existing, out!.covers!)).toBe(true)
  })

  it('152. limitCovers keeps at most 2,000 covers without uncovering anything, and twice the input takes at most 2.3 times as long (finding 7)', () => {
    const small = seededCovers(1521, 20000, 2, 3600, { found: 'auto', kind: 'email' })
    const large = seededCovers(1522, 40000, 2, 7200, { found: 'auto', kind: 'email' })
    let out: Cover[] = []
    let pair: [number, number] = [Infinity, Infinity]
    for (let r = 0; r < 5; r++) {
      out = limitCovers(small)
      limitCovers(large)
      const a = Math.min(cpuMs(() => (out = limitCovers(small))), cpuMs(() => limitCovers(small)))
      const b = Math.min(cpuMs(() => limitCovers(large)), cpuMs(() => limitCovers(large)))
      if (b - 2.3 * a < pair[1] - 2.3 * pair[0] || !Number.isFinite(pair[0])) pair = [a, b]
      if (b <= 2.3 * a + 5) break
    }
    expect(out.length).toBeLessThanOrEqual(MAX_COVERS)
    expect(everyBoxKept(small, out)).toBe(true)
    expect(pair[1]).toBeLessThanOrEqual(2.3 * pair[0] + 5)
    // Under the limits nothing changes.
    const few = seededCovers(1523, 50, 3, 100)
    expect(limitCovers(few)).toEqual(few)
  })

  it('234. Hiding the length: two names of 9 and 11 characters in one font get covers of the same width with the random part fixed at 0; every place of one group gets the same extra', () => {
    const cw = 10
    const padH = 10
    const nine: Box = [100, 50, 9 * cw + 2 * padH, 34]
    const eleven: Box = [100, 50, 11 * cw + 2 * padH, 34]
    const a = hideLength(nine, cw, padH, 0, HD)
    const b = hideLength(eleven, cw, padH, 0, HD)
    expect(a[2]).toBe(b[2])
    expect(a[2]).toBe(12 * cw + 2 * padH)
    // Widened equally on both sides, held in the frame.
    expect(a[0] + a[2] / 2).toBeCloseTo(nine[0] + nine[2] / 2, 6)
    const edge = hideLength([1900, 50, 9 * cw + 2 * padH, 34], cw, padH, 2, HD)
    expect(edge[0] + edge[2]).toBe(1920)
    expect(edge[2]).toBe(14 * cw + 2 * padH)
    // The extra: 0, 1 or 2 character widths, once a group.
    const seq = [0.1, 0.9, 0.5, 0.2]
    let i = 0
    const extra = groupExtras(() => seq[i++ % seq.length])
    expect([extra('g1'), extra('g2'), extra('g1'), extra('g3'), extra('g2')]).toEqual([0, 2, 0, 1, 2])
    expect(hideLength(nine, cw, padH, extra('g1'), HD)).toEqual(hideLength(nine, cw, padH, extra('g1'), HD))
  })

  it('235. Removed paths suppress only what they hold (D21): uncovering one email that scrolled through a list does not stop a different email shown later in the same area from being suggested; a new path inside the removed one at every key is suppressed and counted', () => {
    // The removed email scrolled up through a list from 10 s to 12 s.
    const scrolled: CoverKey[] = []
    for (let k = 0; k <= 20; k++) scrolled.push(key(10 + k * 0.1, 0.3, 0.8 - k * 0.03, 0.25, 0.05))
    const removed: RejectedPlace = { kind: 'email', start: 10, end: 12, path: writePath(scrolled) }
    const project: Project = { ...base('rec-1', 60), privacy: { rejected: [removed] } }
    const inner: CoverKey[] = scrolled.slice(5, 15).map((k) => ({ ...k, x: k.x + 0.02, w: 0.1 }))
    const result = ok([
      // Another email later in the same area: suggested.
      fc('later', 30, 32, [key(30, 0.3, 0.5, 0.25, 0.05)]),
      // The same path inside the removed one at every key: suppressed.
      fc('same', 10.5, 11.4, inner),
      // A phone number there: a removed email never suppresses another kind.
      fc('phone', 10.5, 11.4, inner, { kind: 'phone' }),
      // Leaves the removed path at one key: suggested.
      fc('out', 10.5, 11.4, [...inner.slice(0, 5), { ...inner[5], y: 0.1 }, ...inner.slice(6)])
    ])
    const { project: next, suppressed } = withFoundCovers(project, result, [], record(['email', 'phone']), rng(235))
    expect(suppressed).toBe(1)
    expect(next.privacy?.find?.suppressed).toBe(1)
    expect(next.covers!.map((c) => c.group).sort()).toEqual(['later', 'out', 'phone'])
    expect(next.privacy?.rejected).toEqual([removed])
  })

  it('foundCovers keeps two places of one text apart when their boxes only cross: a list showing one email on two rows, one of them lost over the list for a moment, stays two covers, never one box over every row between them (found end to end: the lists of A16 were covered over their whole column)', () => {
    const upper = [key(0, 0.01, 0.1, 0.15, 0.03)]
    // The lower row's walk was lost over the whole list from 1 s to 1.2 s.
    const lower = [key(0, 0.01, 0.6, 0.15, 0.03), key(1, 0, 0, 0.3, 1), key(1.2, 0.01, 0.6, 0.15, 0.03)]
    const covers = foundCovers(ok([fc('g1', 0, 2, upper), fc('g1', 0, 2, lower)]), HD, rng(7))
    expect(covers).toHaveLength(2)
    expect(covers.some((c) => JSON.stringify(boxAt(c, 0.5)) === JSON.stringify({ x: 0.01, y: 0.1, w: 0.15, h: 0.03 }))).toBe(true)
    expect(covers.some((c) => JSON.stringify(boxAt(c, 0.5)) === JSON.stringify({ x: 0.01, y: 0.6, w: 0.15, h: 0.03 }))).toBe(true)
    // Every input box is still drawn.
    expect(covers.some((c) => JSON.stringify(boxAt(c, 1.1)) === JSON.stringify({ x: 0, y: 0, w: 0.3, h: 1 }))).toBe(true)
  })
})
