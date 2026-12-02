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
const TOP3 = HIGH - 8 - 104
const PAGE: Box = [0, 0, 1920, 1032]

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
/** Animations off: toasts appear, move and vanish at once. */
const OFF = { slide: 0, move: 0, vanish: true } as const
/**
 * Toasts stacked as Windows stacks them, each at the bottom when it comes, lifting the ones showing by its height and 8 px
 * (at once with `instant`, as with animations off). Each toast: [from, to, height].
 */
const lifted = (ts: [number, number, number][], instant: boolean): Toast[] =>
  ts.map(([from, to, h], i) => (t: number): Box | null => {
    const slide = instant ? 0 : 0.3
    if (t < from - 1e-6 || (instant ? t >= to - 1e-6 : t >= to + slide - 1e-6)) return null
    const x = slide > 0 ? Math.max(X + (1 - ease01((t - from) / slide)) * (W + 12), t >= to - 1e-6 ? X + ease01((t - to) / slide) * (W + 12) : X) : X
    if (x >= 1920) return null
    let lift = 0
    for (const [oFrom, , oH] of ts.slice(i + 1)) if (oFrom < to) lift += (oH + 8) * (instant ? (t >= oFrom - 1e-6 ? 1 : 0) : ease01((t - oFrom) / 0.25))
    return [x, low(h) - lift, Math.min(W, 1920 - x), h]
  })
/**
 * The same at display scale `sc` on the 1080p frame (toasts 364·sc wide, 12·sc from the edge, the bottom slot 12·sc above a
 * 48·sc taskbar), sliding in, and out or vanishing (clicked), each letting the ones above down again when it goes. Each
 * toast: [from, to, height, vanishes].
 */
const liftedAt = (sc: number, ts: [number, number, number, boolean?][]): Toast[] => {
  const w = 364 * sc
  const x0 = 1920 - 12 * sc - w
  const gone = ([, to, , vanish]: [number, number, number, boolean?]): number => (vanish ? to : to + 0.3)
  return ts.map(([from, to, h, vanish], i) => (t: number): Box | null => {
    if (t < from - 1e-6 || t >= gone([from, to, h, vanish]) - 1e-6) return null
    const x = Math.max(x0 + (1 - ease01((t - from) / 0.3)) * (w + 12 * sc), !vanish && t >= to - 1e-6 ? x0 + ease01((t - to) / 0.3) * (w + 12 * sc) : x0)
    if (x >= 1920) return null
    let lift = 0
    for (const o of ts.slice(i + 1)) if (o[0] < to) lift += (o[2] + 8 * sc) * ease01((t - o[0]) / 0.25) * (gone(o) < to ? 1 - ease01((t - gone(o)) / 0.25) : 1)
    return [x, 1080 - 60 * sc - h - lift, Math.min(w, 1920 - x), h]
  })
}
/** Whether a notice covers some of [a, b] (by more than a frame or two at either end): the corner is not left empty then. */
const coversIn = (found: readonly { start: number; end: number }[], a: number, b: number): boolean => found.some((n) => n.start < b - 0.5 && n.end > a + 0.6)
/** Changes with the page over `spans` (by default the whole screen above the taskbar). */
const page = (spans: [number, number][], box: Box = PAGE) => (t: number): Box[] => (spans.some(([a, b]) => t >= a && t < b) ? [box] : [])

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

  it('A toast read in doubt both ways, its change right before a change with the page, is covered from the first source frame that change can show in too, not from the analysed frame that saw it', () => {
    // Animations off: A pushed by B at 12 s, gone at 14 and 16 s; C appears at once at 20.0167 s, a source frame between
    // analysed ones (seen at 20.033 s), and the page changes from the next analysed frame, 20.067 s, to 20.35 s.
    const r = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 16, y0: LOW, ...OFF }, { from: 20.016, to: 30, y0: LOW, ...OFF }], 40, page([[20.05, 20.35]]))
    expect(r.bad).toEqual([])
  })

  it("The first toast's notice ends where its stack's cover starts: the two never overlap, so no union of them lasting a microsecond becomes a cover item of its own", () => {
    // A pushed by B at 12 s (every second frame analysed at 60 fps, so the push's first source frame is worked out).
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 30)
    expect(r.bad).toEqual([])
    expect(r.found.filter((n) => n.stacked)).toEqual([])
    expect(r.found.every((n) => n.end - n.start >= 1 / 60)).toBe(true)
  })

  it("The newer toast's first strip, seen in its slot an analysed frame before the push shows, is the push's: it makes no notice of its own, so no union of it with the stack becomes a cover item, and the stack is covered from it", () => {
    // A pushed by B from 11.9999 s: B's first strip, a tile wide at the frame's edge, shows at 12.0 s, before A's move
    // (still under half a pixel then) shows at 12.033 s. B as tall as A, then taller (its strip reaching above A's box).
    for (const h of [104, 150]) {
      const r = run([{ from: 10, to: 16, y0: LOW, moves: [[11.9999, low(h) - 8 - 104]] }, { from: 11.9999, to: 18, y0: low(h), h }], 30)
      expect(r.bad).toEqual([])
      expect(r.found.filter((n) => n.stacked)).toEqual([])
      expect(r.found.length).toBe(2)
    }
  })

  it('A toast the page hid moving into a row beyond the stack is covered when it is later seen going from there (the column holds every row the stack may reach, not only those it reached)', () => {
    // A and B stacked by 12 s; C arrives at 15 s while the page changes 14.9-15.4 s and pushes A to a third slot,
    // above every row the stack had reached. B goes at 20 s, C at 20.2 s, A last at 21 s.
    const r = run([{ from: 10, to: 21, y0: LOW, moves: [[12, HIGH], [15, TOP3]] }, { from: 12, to: 20, y0: LOW, moves: [[15, HIGH]] }, { from: 15, to: 20.2, y0: LOW }], 40, page([[14.9, 15.4]]))
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it('A strip at the edge right before a change with the page, in rows the last toast left, may be a toast starting to slide in: one seen there after the page is covered from that strip', () => {
    // B gone by 16.0 s; C slides in at 16.32 s and the page changes 16.34-16.58 s, hiding the rest of its slide-in.
    const r = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 15.7, y0: LOW }, { from: 16.32, to: 24, y0: LOW }], 40, page([[16.34, 16.58]]))
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it('A stack whose toasts still show when the recording ends is covered to its end', () => {
    const r = run([{ from: 10, to: 40, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 40, y0: LOW }], 20)
    expect(r.bad).toEqual([])
    expect(r.end).toBeCloseTo(20, 3)
  })

  it('Changes going on in the column for longer than a toast slides or moves (a video playing above the stack) are no toast: the stack still ends at most 32 s after the push, and every toast frame is covered', () => {
    // A video above the stack's slots, within its column, changing every frame from before the push to the end.
    const video: Box = [1500, 560, 400, 225]
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 120, () => [video])
    expect(r.bad).toEqual([])
    // The push's own run is read after 2 s at most, and every row it changed holds a toast for 30 s from then.
    expect(r.end).toBeLessThan(12 + 2 + 30 + 0.6)
  })

  it('A toast moved into rows of the column from rows that held one is the same toast, not one that may have come unseen: its cover does not reach back to the changes of the page before it came', () => {
    // A pushed by B at 12, both gone by 18.3; the page changes at 25 and 30; C slides in at 35 and D pushes it at 37.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 35, to: 41, y0: LOW, moves: [[37, HIGH]] }, { from: 37, to: 43, y0: LOW }], 70, page([[25, 25.3], [30, 30.3]]))
    expect(r.bad).toEqual([])
    expect(r.found.some((n) => n.start < 34.9 && n.end > 18.9)).toBe(false)
  })

  it("A toast whose first strip shows right after a change with the page started sliding in during it: its cover starts there, not at an earlier change", () => {
    // A pushed by B at 12, both gone by 18.3; the page changes at 22 and 30.8-31.0; C slides in from 30.9, its first strip
    // seen at 31.0 s right after the page.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 30.9, to: 37, y0: LOW }], 60, page([[22, 22.3], [30.8, 31.0]]))
    expect(r.bad).toEqual([])
    expect(r.found.some((n) => n.start < 30.7 && n.end > 18.9)).toBe(false)
  })

  it("The stack's box takes in its own changes while it may hold a toast: two toasts arriving together into the emptied slot push the one showing into a third slot, covered there", () => {
    // B gone at 16.3 s; C and D slide in 0.05 s apart at 18 s, pushing A up to a third slot; C and D are clicked at 22-23 s.
    const r = run([{ from: 10, to: 26, y0: LOW, moves: [[12, HIGH], [18.05, TOP3]] }, { from: 12, to: 16, y0: LOW }, { from: 18, to: 22, y0: LOW, moves: [[18.05, HIGH]], vanish: true }, { from: 18.05, to: 23, y0: LOW, vanish: true }, { from: 42, to: 47, y0: LOW }], 70)
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 26.3, 42)).toBe(false)
  })

  it('A toast that may have come unseen with the page and is then seen vanishing (animations off) is covered from that change of the page', () => {
    // A pushed by B at 12, gone at 14 and 16; X appears at 17.25 s while the page changes 17-17.5 s, and vanishes at 26 s.
    const r = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 16, y0: LOW, ...OFF }, { from: 17.25, to: 26, y0: LOW, ...OFF }], 60, page([[17, 17.5]]))
    expect(r.bad).toEqual([])
  })

  it('Animations off: a change across empty rows in one frame alone is a toast appearing, which then holds them; a toast vanishing from held rows a slot high empties them, but where it was read appearing into rows a going emptied, in the slot toasts come to, it is read both ways', () => {
    // A pushed by B at 12, B vanishes at 14 (no close-up), C appears in its slot at 15 and vanishes at 18, A at 20; E at 35.
    const r = run([{ from: 10, to: 20, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 14, y0: LOW, ...OFF }, { from: 15, to: 18, y0: LOW, ...OFF }, { from: 35, to: 40, y0: LOW, ...OFF }], 70)
    expect(r.bad).toEqual([])
    // C appeared at once in rows B's vanishing emptied, so its vanishing at 18 s may as well be a newer toast appearing (one
    // replaced in its slot at once reads so, the phantom twin): the slot stays covered from it through E (each of E's
    // changes read both ways too), to 30 s after E's vanishing at 40 s or the recording's end at 70 s, the earlier (the
    // owner's decision of 2 Dec 2026, privacy first for K10; before it, the corner was uncovered from A's going at 20 s).
    expect(coversIn(r.found, 20, 35)).toBe(true)
    expect(r.end).toBeCloseTo(Math.min(40 + 30, 70), 3)
    // A pushed by B at 12, gone at 14 and 16; C appears in the emptied corner at 38 s and D at 55 s, each for 5 s.
    const late = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 16, y0: LOW, ...OFF }, { from: 38, to: 43, y0: LOW, ...OFF }, { from: 55, to: 60, y0: LOW, ...OFF }], 90)
    expect(late.bad).toEqual([])
    // C, read appearing into rows B's going emptied 22 s before, is covered back to that going; its vanishing at 43 s may be a
    // newer toast appearing, so the slot stays covered to D, and to 30 s after D's vanishing at 60 s or the recording's
    // end, the earlier (before the decision, the corner was uncovered between C and D).
    expect(coversIn(late.found, 16.3, 38)).toBe(true)
    expect(coversIn(late.found, 43.03, 55)).toBe(true)
    expect(late.end).toBeCloseTo(Math.min(60 + 30, 90), 3)
  })

  it('Animations off: a toast of the stack replaced in its slot at once by a newer one of its app, or redrawn at once, reads as a vanish; the newer one vanishing later reads as a toast appearing in the rows that vanish emptied, and, never seen vanishing itself, is covered back to it', () => {
    const redraw = (at: number, y: number) => (t: number): Box[] => (Math.abs(t - at) < 0.01 ? [[X, y, W, 104]] : [])
    // A pushed by B at 12 s and gone at 14 s; B replaced at once in its slot at 15 s by B2, which vanishes at 20 s.
    const r = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 15, y0: LOW, ...OFF }, { from: 15, to: 20, y0: LOW, ...OFF }], 60, redraw(15, LOW))
    expect(r.bad).toEqual([])
    // A replaced at once in its slot at 14 s by A2, which vanishes at 22 s; B vanishes at 18 s.
    const up = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 18, y0: LOW, ...OFF }, { from: 14, to: 22, y0: HIGH, ...OFF }], 60, redraw(14, HIGH))
    expect(up.bad).toEqual([])
    // B's whole box redrawn at once at 14 s (a hover's highlight); A vanishes at 16 s and B at 20 s.
    const lit = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 20, y0: LOW, ...OFF }], 60, redraw(14, LOW))
    expect(lit.bad).toEqual([])
  })

  it('Animations off: an appearance read into rows a going emptied is covered back to that going up to 30 s before (a toast replaced in its slot shows that long), and a toast seen appearing there keeps its own start when the stack moves up over it', () => {
    const redraw = (at: number, y: number) => (t: number): Box[] => (Math.abs(t - at) < 0.01 ? [[X, y, W, 104]] : [])
    // A pushed by B at 12 s and gone at 14 s; B replaced at once in its slot at 15 s by B2, which shows 25 s, to 40 s.
    const long = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 15, y0: LOW, ...OFF }, { from: 15, to: 40, y0: LOW, ...OFF }], 60, redraw(15, LOW))
    expect(long.bad).toEqual([])
    // A pushed by B at 12 s, gone at 13 and 14 s; E appears at 30 s and vanishes at 31 s; C appears at 45 s, a taskbar icon
    // under it lighting in that frame (so it is no notice of its own), and is pushed up a slot at once by D at 50 s; D
    // vanishes at 55 s and C at 57 s.
    const C: Spec = { from: 45, to: 57, y0: LOW, moves: [[50, HIGH]], ...OFF }
    const icon = (t: number): Box[] => (Math.abs(t - 45) < 0.01 ? [[1690, 1060, 30, 20]] : [])
    const pushed = run([{ from: 10, to: 13, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 14, y0: LOW, ...OFF }, { from: 30, to: 31, y0: LOW, ...OFF }, C, { from: 50, to: 55, y0: LOW, ...OFF }], 70, icon)
    expect(pushed.bad).toEqual([])
  })

  it("Animations off: a toast read as appearing at once into rows a going emptied, then seen vanishing in the slot toasts come to, may as well have been the newer toast of one replaced in its slot at once going, and its vanishing a newer toast appearing (the phantom twin: the same look data): both readings are covered, back to that going and on from the vanishing", () => {
    const shown = (from: number, to: number) => (t: number): Box | null => (t < from - 1e-6 || t >= to - 1e-6 ? null : [X, LOW, W, 104])
    const redraw = (t: number): Box[] => (Math.abs(t - 15) < 0.01 ? [[X, LOW, W, 104]] : [])
    const AB: Spec[] = [{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 15, y0: LOW, ...OFF }]
    // The bottom slot changes at once at 15, 20 and 25 s. Phantom: B replaced at once by B2 at 15 s, B2 going at 20 s, C
    // appearing at 25 s and still showing when the recording ends at 50 s. Late: B vanishing at 15 s, C' appearing at 20 s
    // and vanishing at 25 s. The same look data give the same cover, holding every toast of both.
    const phantom = run([...AB, shown(15, 20), shown(25, 99)], 50, redraw)
    const late = run([...AB, shown(20, 25)], 50, redraw)
    expect(phantom.bad).toEqual([])
    expect(late.bad).toEqual([])
    expect(late.found).toEqual(phantom.found)
    // Phantom, C appearing at 44 s and going in a page scroll 47-47.6 s: covered to that change.
    const hidden = run([...AB, shown(15, 20), shown(44, 47.2)], 60, (t) => [...redraw(t), ...page([[47, 47.6]])(t)])
    expect(hidden.bad).toEqual([])
    // The tray's badge lighting under A as it appears (at 10.033 s): A's box takes in a row of the taskbar, so the slot
    // toasts come to ends a row below the toasts' boxes. A vanishing within a row of that slot's last row is in it: the
    // twins are covered alike (read in that slot's last row only, the replaced toast's newer one and C went uncovered).
    const badge = (t: number): Box[] => [...redraw(t), ...(Math.abs(t - 10 - 1 / 30) < 0.01 ? ([[1856, 1036, 40, 16]] as Box[]) : [])]
    const phantomBadge = run([...AB, shown(15, 20), shown(25, 99)], 50, badge)
    const lateBadge = run([...AB, shown(20, 25)], 50, badge)
    expect(phantomBadge.bad).toEqual([])
    expect(lateBadge.bad).toEqual([])
    expect(lateBadge.found).toEqual(phantomBadge.found)
  })

  it('Animations off: a vanishing read both ways may have brought a toast, so changes with the page up to 30 s after it may bring one unseen too, and the stack is followed that long', () => {
    // A pushed by B at 12, gone at 14 and 16; C appears in the emptied corner at 38 s and vanishes at 60 s (in doubt both
    // ways: its vanishing may be a newer toast appearing); D comes unseen in a page scroll 75-75.6 s, more than 30 s after
    // C appeared but less than 30 s after its vanishing, and vanishes at 100 s.
    const r = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 16, y0: LOW, ...OFF }, { from: 38, to: 60, y0: LOW, ...OFF }, { from: 75.2, to: 100, y0: LOW, ...OFF }], 140, page([[75, 75.6]]))
    expect(r.bad).toEqual([])
  })

  it('Animations off: a change across held rows higher than a slot in one frame alone is in doubt (two slots closing up at once), never a toast going', () => {
    // A pushed by B at 12; B closed at 13.5 s and A dropping into its slot in the same frame; A vanishes at 16 s.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH], [13.5, LOW]], ...OFF }, { from: 12, to: 13.5, y0: LOW, ...OFF }], 60)
    expect(r.bad).toEqual([])
  })

  it("The stack's own changes reach two slots past the rows it reached: a toast taller than a slot pushing two with animations off is the stack's", () => {
    // A and B 104 px, C 160 px, each pushing the ones showing up at once.
    const r = run(lifted([[10, 20, 104], [12, 21, 104], [14, 22, 160]], true), 40)
    expect(r.bad).toEqual([])
  })

  it('Animations off: a change in one frame alone across rows in doubt in the slot toasts come to may be a toast going or one coming, and keeps the cover', () => {
    // A chat with animations off: a toast every 3 s, shown 5 s, each pushing the one before up at once; the page scrolls
    // 0.6 s every 7 s, crossing the toasts showing.
    const chat: Toast[] = Array.from({ length: 15 }, (_, i) => (t: number): Box | null => (t < 10 + 3 * i - 1e-6 || t >= 15 + 3 * i - 1e-6 ? null : [X, t >= 13 + 3 * i - 1e-6 ? HIGH : LOW, W, 104]))
    const r = run(chat, 60, (t) => (t % 7 < 0.6 ? [PAGE] : []))
    expect(r.bad).toEqual([])
  })

  it('Where toasts slide in, a change across a slot in one frame alone is a toast going (clicked or closed), even in rows a change with the page put in doubt: none ever appears at once', () => {
    // A pushed by B at 12; the page changes 14-14.3 s across both; B is clicked at 16 s (it vanishes), A slides out at 17 s;
    // the page changes again at 25 s.
    const r = run([{ from: 10, to: 17, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 16, y0: LOW, vanish: true }], 60, page([[14, 14.3], [25, 25.3]]))
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it("A toast's 30 s count from the last frame of its coming: one sliding into the emptied corner and shown a minute is covered until 30 s after its slide-in ends", () => {
    // A pushed by B at 12, gone at 16 and 18; C slides in at 20 s (its slide-in ending at 20.3 s) and shows for a minute.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 20, to: 80, y0: LOW }], 100)
    const firstBad = Math.min(...r.bad.map((x) => Number(x.slice(2))))
    expect(firstBad).toBeGreaterThanOrEqual(20.3 + 30 - 1e-6)
  })

  it('Two toasts sliding in together (the second pushing the first as it slides in) make a slot of the first strip: the next one pushing both is a push, at 150% too', () => {
    // 1080p at 150%: A at 7.56 s and B 0.31 s later, C pushing both at 9.46 s; they go at 13, 12 and 17 s.
    const r = run(liftedAt(1.5, [[7.56, 13, 156], [7.87, 12, 156], [9.46, 17, 156]]), 40)
    // (A's first strips, before its appearance is told from a strip at the edge, are no notice's yet.)
    const from = Math.min(...r.found.map((n) => n.start))
    expect(from).toBeLessThan(7.7)
    expect(r.bad.filter((x) => Number(x.slice(2)) >= from)).toEqual([])
  })

  it('A toast taller than the one pushing it (a reply box, Snooze and Dismiss, a picture) is lifted by less than half its height: its going is a push when its box shows the next toast sliding in and it was seen still before, and both are covered', () => {
    // A 200, 260 or 340 px high from 10 s, pushed at 12 s by B (104 px), lifted by 112 px; with a third, C, pushing both at 14 s.
    for (const h of [200, 260, 340])
      for (const third of [false, true]) {
        const r = run(lifted([[10, 17, h], [12, 18, 104], ...(third ? ([[14, 19, 104]] as [number, number, number][]) : [])], false), 30)
        expect(r.bad, `A ${h} px${third ? ' and a third toast' : ''}`).toEqual([])
      }
  })

  it('A toast seen coming into the column is a change that could bring one: the stack is followed 30 s after it, and a toast whose slide-in a change with the page then hides is covered from that change', () => {
    // A pushed by B at 12, gone by 18.3 s; C slides in at 30 s and goes at 35 s; D slides in at 44 s while the page
    // changes 43.9-44.33 s, hiding all but its last frame, and goes at 49 s.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 30, to: 35, y0: LOW }, { from: 44, to: 49, y0: LOW }], 70, page([[43.9, 44.33]]))
    expect(r.bad).toEqual([])
  })

  it('Every row the push changes holds a toast, also when its run is too short to tell the toasts apart (from a randomized comparison: four toasts, one 160 px, each pushing the ones showing)', () => {
    // fxE's scenario 658: 100%, toasts sliding in and out, each letting the ones above down again when it goes.
    const toasts = liftedAt(1, [[5.0739, 11.7673, 160], [7.6055, 12.6947, 104], [9.5883, 13.8208, 104], [11.1739, 15.7345, 160], [13.2144, 22.0772, 104], [15.5145, 24.4327, 104]])
    const pages: [number, number][] = [[0.9409, 1.1304], [7.7806, 8.0996], [13.5929, 13.7732], [18.0606, 18.462], [20.8033, 21.3591], [27.353, 27.5748], [32.3324, 32.6012], [50.3687, 50.5651], [54.075, 54.7817], [58.1969, 58.9406]]
    const r = run(toasts, 60, page(pages))
    // (Before the push at 11.47 s, the toasts that came while the page changed are no notice's: no stack is followed yet.)
    expect(r.bad.filter((x) => Number(x.slice(2)) >= 11.45)).toEqual([])
  })

  it('Animations off: after a change with the page, a change across the slot toasts come to in one frame alone may be one toast going or another coming, and the newcomer is covered until its own last change that could be its going', () => {
    // A pushed by B at 12 s, shown to 40 s; B goes unseen while the page changes 35-35.3 s; C appears at 35.33 s right
    // after, and goes unseen while the page changes again 50-50.3 s.
    const r = run([{ from: 10, to: 40, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 35.15, y0: LOW, ...OFF }, { from: 35.33, to: 50.15, y0: LOW, ...OFF }], 70, page([[35, 35.3], [50, 50.3]]))
    expect(r.bad).toEqual([])
  })

  it('A strip at the edge smaller than a toast right after a change with the page (a back-to-top button appearing at once as a scroll ends) never ends a toast in doubt', () => {
    // A pushed by B at 12 s; the page scrolls 18-18.4 s; a 40, 48 or 56 px button appears at 18.43 s; B is clicked at
    // 22 s, its app changing the page 22-22.4 s.
    for (const button of [[1864, 972, 40, 40], [1852, 964, 48, 48], [1840, 940, 56, 56]] as Box[]) {
      const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 22, y0: LOW, vanish: true }], 60, (t) => [...page([[18, 18.4], [22, 22.4]])(t), ...(Math.abs(t - 18.4333) < 0.01 ? [button] : [])])
      expect(r.bad, button.join(',')).toEqual([])
    }
  })

  it('A strip at the edge a toast high right after a change with the page, moving right, ends a slide-out hidden in it also in rows a toast may have come to unseen: a toast whose slide-in and the start of its slide-out the page hid is covered from the change that may have brought it', () => {
    // A pushed by B at 12 s, both gone by 18.3 s; C slides into the emptied corner at 20.1 s while the page scrolls 19.9-20.6 s,
    // and slides out at 27 s while the page scrolls again from 26.9 s to 27.08, 27.12 or 27.16 s.
    for (const end of [27.08, 27.12, 27.16]) {
      const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 20.1, to: 27, y0: LOW }], 40, page([[19.9, 20.6], [26.9, end]]))
      expect(r.bad, `the second scroll to ${end} s`).toEqual([])
    }
  })

  it('A stack is followed no longer than 30 s after its last change that could have brought a toast, and a change with the page brings one unseen only in that time: a panel opening at once in the corner long after it, the page busy, is no toast of it', () => {
    // Animations off: A pushed by B at 12 s, gone at 16 and 18 s; the page changes every 10 s from 20 s, crossing the
    // corner; a panel as wide as a toast opens at once over the slot toasts come to at 75 s and closes at once at 76 s
    // (too short a life for a notice of its own).
    const panel = (t: number): Box[] => (Math.abs(t - 75) < 0.01 || Math.abs(t - 76) < 0.01 ? [[X, LOW, W, 104]] : [])
    const busy = page(Array.from({ length: 8 }, (_, i) => [20 + 10 * i, 20.3 + 10 * i] as [number, number]))
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 18, y0: LOW, ...OFF }], 100, (t) => [...busy(t), ...panel(t)])
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 19, 100)).toBe(false)
    // One change with the page at 40 s, within 30 s of the push, and the panel at 80 s, 40 s after it.
    const late = (t: number): Box[] => (Math.abs(t - 80) < 0.01 || Math.abs(t - 81) < 0.01 ? [[X, LOW, W, 104]] : [])
    const once = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 18, y0: LOW, ...OFF }], 100, (t) => [...page([[40, 40.3]])(t), ...late(t)])
    expect(once.bad).toEqual([])
    expect(once.found.some((n) => n.end > 75)).toBe(false)
    // The same with a strip at the edge at 50 s that a change of the page cuts (it may be a toast starting to slide in):
    // 37.5 s after the push it brings none, and the panel at 75 s is no toast either.
    const strip = (t: number): Box[] => (Math.abs(t - 50) < 0.01 ? [[1880, LOW, 40, 104]] : [])
    const cut = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 18, y0: LOW, ...OFF }], 100, (t) => [...page([[40, 40.3], [50.03, 50.3]])(t), ...strip(t), ...panel(t)])
    expect(cut.bad).toEqual([])
    expect(cut.found.some((n) => n.end > 45)).toBe(false)
  })

  it('Toasts that slide in on this PC (one in the push showed as a strip at the edge narrower than the column, though the first was not seen sliding) never appear at once: a change across a slot in one frame alone is one going (from a randomized comparison)', () => {
    // fxE's scenario 553: 100%, toasts sliding in and out or clicked, each letting the ones above down again; a busy page.
    const toasts = liftedAt(1, [[5.4138, 9.0493, 104], [7.817, 15.0591, 104], [9.9026, 14.4951, 104], [11.0403, 18.216, 160, true], [15.7737, 22.2955, 104], [18.8027, 23.5306, 160, true]])
    const pages: [number, number][] = [[1.1799, 1.9212], [5.7137, 6.1025], [6.9876, 7.6162], [12.0169, 12.6711], [13.1036, 13.5161], [17.9628, 18.7478], [21.5146, 22.4472], [26.5364, 27.4746], [36.4179, 37.3477], [39.8222, 40.6899], [41.7804, 42.1097], [48.5855, 48.92], [51.2685, 52.0535], [53.3689, 54.3074], [57.786, 58.0272]]
    const r = run(toasts, 60, page(pages))
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it("Toasts that slide in on this PC (the first was seen sliding in, though the push hid in a change of the page) never appear at once: a toast clicked is one going (from a randomized comparison)", () => {
    // fxE's scenario 11: 100%, two toasts 0.11 s apart, a third arriving while the page changes, two more 0.14 s apart, the
    // last clicked; each lets the ones above down again when it goes.
    const toasts = liftedAt(1, [[5.2251, 13.3049, 104], [5.3393, 13.0655, 104], [8.4126, 15.2634, 104], [11.0097, 14.7706, 104], [11.1508, 14.903, 104, true]])
    const pages: [number, number][] = [[2.914, 3.8378], [6.0879, 6.8584], [8.3741, 9.2117], [11.0705, 11.9175], [17.6983, 18.4287], [21.4709, 22.0956], [24.9471, 25.3002], [28.6799, 28.8676], [30.504, 30.6824], [33.9075, 34.5237], [40.8764, 41.1408], [42.1182, 42.6809], [45.0619, 45.7977], [47.2768, 47.8604], [51.9877, 52.4457], [54.5571, 54.9128]]
    const r = run(toasts, 60, page(pages))
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it("Toasts that slide in on this PC (the first was seen sliding in, though the strip of the toast pushing the stack hid in a change of the page) never appear at once: a window opening at once over the emptied slot toasts come to is no toast arriving, not covered 30 s (from a randomized comparison)", () => {
    // fxE's scenario 11 as above: the fourth toast pushes the stack at 11.01 s and the page changes from 11.07 s, before
    // its slide-in shows as a strip narrower than the column. A window the size of a toast opens at once over the bottom
    // slot at 20 s, the toasts gone, and stays open.
    const toasts = liftedAt(1, [[5.2251, 13.3049, 104], [5.3393, 13.0655, 104], [8.4126, 15.2634, 104], [11.0097, 14.7706, 104], [11.1508, 14.903, 104, true]])
    const pages: [number, number][] = [[2.914, 3.8378], [6.0879, 6.8584], [8.3741, 9.2117], [11.0705, 11.9175], [17.6983, 18.4287], [21.4709, 22.0956], [24.9471, 25.3002], [28.6799, 28.8676], [30.504, 30.6824], [33.9075, 34.5237], [40.8764, 41.1408], [42.1182, 42.6809], [45.0619, 45.7977], [47.2768, 47.8604], [51.9877, 52.4457], [54.5571, 54.9128]]
    const opens = (t: number): Box[] => (t >= 20 && t < 20.02 ? [[X, LOW, W, 104]] : [])
    const r = run(toasts, 60, (t) => [...page(pages)(t), ...opens(t)])
    expect(r.end).toBeLessThan(21)
  })

  it('A row in doubt is covered to its last change that could have been its going up to 30 s after its toast came, no less: a toast shown 28 s, its rows put in doubt by a change with the page, is covered to its going hidden in another', () => {
    // A pushed by B at 12 s (the push over by 12.3 s), A gone at 16 s; the page changes 14-14.3 s across both, and again
    // 40.2-40.6 s as B is clicked open, 28 s after it came.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 40.2, y0: LOW, vanish: true }], 70, page([[14, 14.3], [40.2, 40.6]]))
    expect(r.bad).toEqual([])
  })

  it('Animations off: rows a going taller than a toast emptied are covered back to it up to 30 s later, no less: toasts that stayed 25 s after a panel behind them closed toward the right edge, then vanishing at once, the first right after a change with the page, are covered', () => {
    // A pushed by B at 12 s; the chat panel behind them closes toward the right edge 15-15.3 s (read as toasts sliding out);
    // the page changes 39.7-39.9 s, A vanishes at 40 s and B at 41 s.
    const right = (t: number): Box[] => {
      if (t < 15 || t > 15.3 + 1 / 30) return []
      const x = (u: number): number => 1536 + ease01(u / 0.3) * 384
      const left = Math.min(x(t - 15), x(t - 15 - 1 / 30))
      return left < 1920 ? [[left, 488, 1920 - left, 520]] : []
    }
    const r = run([{ from: 10, to: 40, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 41, y0: LOW, ...OFF }], 60, (t) => [...right(t), ...page([[39.7, 39.9]])(t)])
    expect(r.bad).toEqual([])
  })

  it('A change with the page counts as right before a change of the stack within 0.5 s of it, no less: a change across held rows in one frame 0.4 s after the page scrolled is read in doubt both ways, so toasts still showing when the recording ends stay covered', () => {
    // A pushed by B at 12 s, both still showing when the recording ends at 25 s; the page scrolls 20-20.2 s, and something
    // behind the see-through toasts is redrawn across both slots in one frame at 20.6 s.
    const behind: Box = [1536, HIGH, 384, LOW + 104 - HIGH]
    const r = run([{ from: 10, to: 40, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 40, y0: LOW }], 25, (t) => [...page([[20, 20.2]])(t), ...(Math.abs(t - 20.6) < 0.01 ? [behind] : [])])
    expect(r.bad).toEqual([])
  })

  it('A toast held past its life is covered 30 s from the last frame of its coming, no longer (toasts shown for a minute, a Windows setting, go uncovered after that)', () => {
    // A from 10 s, pushed by B at 12 s (its slide-in and the push end by 12.3 s); both show for 60 s.
    const r = run([{ from: 10, to: 70, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 72, y0: LOW }], 100)
    const firstBad = Math.min(...r.bad.map((x) => Number(x.slice(2))))
    expect(firstBad).toBeGreaterThanOrEqual(12.3 + 30 - 1e-6)
    expect(r.found.filter((n) => n.start < 40).every((n) => n.end <= 12.35 + 30)).toBe(true)
  })

  it("A row in doubt is covered up to 30 s from its toast's coming, as a held row is: a toast whose rows a scroll crossed 3 s after it came, or one appearing at once right after a scroll (in doubt both ways), and shown 35-45 s, is covered for its first 30 s, though the change may have been its going (it may as well have stayed through it)", () => {
    // A pushed by B at 12 s, both gone by 18.3 s; C slides into the emptied corner at 22 s (its slide-in ending at 22.3 s) and
    // shows 45 s; the page scrolls 25-25.5 s across its rows. (The recording runs on more than 30 s past C, so its going is
    // no box appearing that lasts to the end.)
    const scrolled = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 22, to: 67, y0: LOW }], 100, page([[25, 25.5]]))
    expect(Math.min(...scrolled.bad.map((x) => Number(x.slice(2))))).toBeGreaterThanOrEqual(22.3 + 30 - 1e-6)
    expect(scrolled.end).toBeCloseTo(22.3 + 30, 3)
    // Animations off: A pushed by B at 12 s, gone at 16 and 18 s; the page scrolls 21.6-21.95 s and C appears at once at 22 s,
    // right after it, and shows 35 s.
    const off = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 18, y0: LOW, ...OFF }, { from: 22, to: 57, y0: LOW, ...OFF }], 90, page([[21.6, 21.95]]))
    expect(Math.min(...off.bad.map((x) => Number(x.slice(2))))).toBeGreaterThanOrEqual(22 + 30 - 1e-6)
    expect(off.end).toBeCloseTo(22 + 30, 3)
  })

  it("Toasts coming and going a few frames apart are no video: own changes are one stretch only while they come at most a frame apart, and a busy stack's goings are read (from a randomized comparison)", () => {
    // fxE's scenario 541: 100%, toasts sliding in and out or clicked, each letting the ones above down again when it goes;
    // from 16.4 s to 22.8 s a toast comes, moves or goes every few frames, the page changing between.
    const toasts = liftedAt(1, [[7.0812, 10.8815, 104], [10.7269, 15.3007, 104, true], [13.8528, 20.8864, 104], [16.425, 21.8425, 104], [16.6324, 21.3438, 104], [18.0304, 22.4508, 160]])
    const pages: [number, number][] = [[0.0643, 0.9144], [6.0489, 6.6056], [9.0327, 9.9182], [14.1261, 14.9693], [17.7665, 17.9797], [20.7182, 21.019], [27.1926, 27.3781], [33.5678, 33.9731], [39.6806, 39.8943], [43.2457, 44.0878], [44.465, 45.2555], [55.2141, 56.0505], [57.6269, 58.1577]]
    const r = run(toasts, 60, page(pages))
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it("A change across the column in one frame alone is read over the column's rows only, and only when it spans two rows or more: a strip of a page transition mostly below the slot toasts come to, right after a change with the page, is no toast that came or went", () => {
    // A pushed by B at 12 s, both gone by 18.3 s; the page changes 34-34.5 s and at 34.6 s a strip across the column, from
    // the bottom slot's last row of tiles into the taskbar, changes in one frame (the end of a page transition).
    // (The recording goes on 35 s more: a box appearing and staying still to its end within 30 s would be a notice.)
    const strip: Box = [1536, 992, 384, 88]
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 70, (t) => [...page([[34, 34.5]])(t), ...(Math.abs(t - 34.6) < 0.01 ? [strip] : [])])
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 19, 70)).toBe(false)
  })

  it('A lone row changed across in one frame alone is the edge of a toast going or moving (the row a toast closing up swept): a toast held there has left it (from a randomized comparison)', () => {
    // fxE's scenario 950: 100%, toasts sliding in and out or clicked, each letting the ones above down again when it goes;
    // a busy page.
    const toasts = liftedAt(1, [[7.5002, 16.183, 160], [9.1317, 17.1483, 104], [9.4568, 14.2881, 104], [9.5327, 12.8777, 104, true]])
    const pages: [number, number][] = [[1.3768, 1.7937], [5.8579, 6.4612], [9.9637, 10.4735], [12.3851, 12.819], [16.3914, 17.1465], [18.7849, 19.0955], [24.691, 25.0952], [27.3805, 27.7445], [33.4358, 34.3812], [34.4636, 34.7288], [37.4514, 38.2341], [40.727, 41.5279], [46.1176, 46.2914], [50.7834, 51.4506], [51.946, 52.4114], [54.0977, 54.2765], [57.1671, 57.8798]]
    const r = run(toasts, 60, page(pages))
    expect(r.end).toBeLessThan(r.last + 0.6)
  })

  it("A change behind the see-through toasts across their rows (a web page's chat panel closing at once, or toward the right edge) is read as a going; the toasts seen going later from the rows it emptied, none seen coming, stayed: their rows are covered back to it", () => {
    // A pushed by B at 12 s; behind them a chat panel docked at the bottom right (360x520, 24 px in) closes at 15 s; A goes
    // at 20 s and B at 22 s.
    const panel: Box = [1536, 488, 360, 520]
    const r = run([{ from: 10, to: 20, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 22, y0: LOW }], 60, (t) => (Math.abs(t - 15) < 0.01 ? [panel] : []))
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
    // Animations off, the panel closing toward the right edge over 0.3 s (read as toasts sliding out), A and B vanishing at
    // 20 and 22 s: each vanishing, across rows a going taller than a toast emptied, is covered back to that going.
    const right = (t: number): Box[] => {
      if (t < 15 || t > 15.3 + 1 / 30) return []
      const x = (u: number): number => 1536 + ease01(u / 0.3) * 384
      const left = Math.min(x(t - 15), x(t - 15 - 1 / 30))
      return left < 1920 ? [[left, 488, 1920 - left, 520]] : []
    }
    const off = run([{ from: 10, to: 20, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 22, y0: LOW, ...OFF }], 60, right)
    expect(off.bad).toEqual([])
  })

  it("A toast seen moving in from rows a misread going emptied, there across the column from the run's first frame, stayed after that going: its rows are covered back to it", () => {
    // A pushed by B at 12 s; the chat panel behind them closes at once at 15 s; C slides in at 17 s, pushing A and B up a
    // slot each, before either goes; all three go at 25 s. With animations off too.
    const panel: Box = [1536, 488, 360, 520]
    for (const instant of [false, true]) {
      const r = run(lifted([[10, 25, 104], [12, 25, 104], [17, 25, 104]], instant), 60, (t) => (Math.abs(t - 15) < 0.01 ? [panel] : []))
      expect(r.bad, instant ? 'animations off' : 'animations on').toEqual([])
    }
    // C pushing them 23 s after the panel closed, all three going at 40 s: covered back up to 30 s.
    const late = run(lifted([[10, 40, 104], [12, 40, 104], [38, 40, 104]], false), 60, (t) => (Math.abs(t - 15) < 0.01 ? [panel] : []))
    expect(late.bad).toEqual([])
    // The page changing 16-16.3 s after the panel closed: covered from the earlier, the going.
    const paged = run(lifted([[10, 25, 104], [12, 25, 104], [17, 25, 104]], false), 60, (t) => [...(Math.abs(t - 15) < 0.01 ? [panel] : []), ...page([[16, 16.3]])(t)])
    expect(paged.bad).toEqual([])
  })

  it('A lone row of tiles narrowing to the right edge is no toast going: nothing is covered back to the going that emptied it before', () => {
    // A pushed by B at 12 s, gone at 16 and 18 s; at 22 s a bar 32 px high and as wide as a toast, there from the start,
    // slides out to the right edge over the slot toasts come to.
    const bar = (t: number): Box[] => {
      if (t < 22 || t > 22.3 + 1 / 30) return []
      const x = (u: number): number => X + ease01(u / 0.3) * (W + 12)
      const left = Math.min(x(t - 22), x(t - 22 - 1 / 30))
      return left < 1920 ? [[left, 960, 1920 - left, 32]] : []
    }
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 60, bar)
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 19, 60)).toBe(false)
  })

  it('A toast seen going from rows a misread going emptied is covered back to that going up to 30 s before, and from it when a change with the page that may have brought one came later', () => {
    // A pushed by B at 12 s; the chat panel behind them closes at once at 15 s; A goes at 36 s and B at 38 s, 21 and 23 s
    // after it.
    const panel: Box = [1536, 488, 360, 520]
    const r = run([{ from: 10, to: 36, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 38, y0: LOW }], 60, (t) => (Math.abs(t - 15) < 0.01 ? [panel] : []))
    expect(r.bad).toEqual([])
    // The panel closes at 15 s and the page changes 20-20.3 s; A goes at 25 s and B at 27 s.
    const paged = run([{ from: 10, to: 25, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 27, y0: LOW }], 60, (t) => [...(Math.abs(t - 15) < 0.01 ? [panel] : []), ...page([[20, 20.3]])(t)])
    expect(paged.bad).toEqual([])
  })

  it('A toast of the stack replaced in its slot at once by a newer one of its app, or redrawn at once, is read as a going; the toast seen going later from the rows that change emptied, none seen coming, stayed: they are covered back to it', () => {
    // A pushed by B at 12 s and gone at 14 s; B replaced at once in its slot at 15 s by B2, which slides out at 20 s.
    const B2: Toast = (t) => (t < 15 - 1e-6 || t >= 20.3 - 1e-6 ? null : t < 20 - 1e-6 ? [X, LOW, W, 104] : [X + ((t - 20) / 0.3) * (W + 12), LOW, Math.min(W, 1920 - X - ((t - 20) / 0.3) * (W + 12)), 104])
    const r = run([{ from: 10, to: 14, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 15, y0: LOW, vanish: true }, B2], 40)
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
    // A pushed by B at 12 s, its box redrawn at once at 14 and 16 s (a hover's highlight); B goes at 18 s, A at 20 s.
    const redraw = (t: number): Box[] => (Math.abs(t - 14) < 0.01 || Math.abs(t - 16) < 0.01 ? [[X, HIGH, W, 104]] : [])
    const r2 = run([{ from: 10, to: 20, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 40, redraw)
    expect(r2.bad).toEqual([])
    expect(r2.end).toBeLessThan(r2.last + 0.6)
  })

  it("The stack's own changes lie along the toast's columns, within two tiles of them, not of what grew around them: the pointer moving left out of the column while the stack shows (in the video with Chromium capture) does not spread its cover across the frame", () => {
    // A pushed by B at 12 s; the pointer (32 px) moves left from the column at the slots' height at 600 and 900 px/s.
    for (const speed of [600, 900]) {
      const ptr = (t: number): Box[] => {
        if (t < 12.6 || t >= 15.5) return []
        const x = X + 20 - (t - 12.6) * speed
        return x < 0 ? [] : [[x, LOW + 30, 32, 32]]
      }
      const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 40, ptr)
      expect(r.bad, `${speed} px/s`).toEqual([])
      // The toast's tiles start at x = 1536: its column and two tiles of 32 px on its left are the most the cover reaches.
      expect(Math.min(...r.found.map((n) => n.box[0])), `${speed} px/s`).toBeGreaterThanOrEqual(1536 - 64)
    }
    // A panel 500 px high sliding open from the right edge under the stack at 14 s, over 0.6 s to 700 px wide: its change
    // reaches a tile or so further left in every frame, its frames beyond two tiles of the toast's columns no change of
    // the stack's own.
    const panel = (t: number): Box[] => {
      if (t < 14 || t > 14.6 + 1 / 30) return []
      const left = 1920 - ease01((t - 14) / 0.6) * 700
      return left < 1920 ? [[left, 532, 1920 - left, 500]] : []
    }
    const opened = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 40, panel)
    expect(opened.bad).toEqual([])
    expect(Math.min(...opened.found.map((n) => n.box[0]))).toBeGreaterThanOrEqual(1536 - 64)
  })

  it("The stack's column is the toast's columns, never what has grown around them: the pointer moving on just left of the toasts (within two tiles, over none of their columns) is no change of the stack's, though it crossed into the column before", () => {
    // A pushed by B at 12 s; the pointer moves left out of the column over B from 12.5 s and from 13 s moves to and fro
    // within the two tiles left of the toasts; C slides in at 15 s, pushing A and B up; the recording ends at 21 s with all
    // three showing.
    const ptr = (t: number): Box[] => {
      if (t < 12.5 || t >= 21) return []
      if (t < 13) return [[X + 60 - (t - 12.5) * 200, LOW + 30, 40, 32]]
      return [[1475 + (Math.round(t * 30) % 2) * 15, LOW + 30, 40, 32]]
    }
    const r = run(lifted([[10, 30, 104], [12, 30, 104], [15, 30, 104]], false), 21, ptr)
    expect(r.bad).toEqual([])
  })

  it("A stack's cover ending within 2 s of its first toast's appearance is too short a life for a notice: a box appearing in the corner, pushed up a slot by another half a second later and both seen going half a second after that, is none; both vanishing in one frame are in doubt, covered as long as a held toast", () => {
    // No toast: a box as large as a toast appears at once over the slot toasts come to at 20 s; at 20.5 s it moves up a
    // slot at once and another appears in its place; the upper one vanishes at once at 21 s and the lower at 21.1 s: each
    // a slot high, each seen going.
    const apart = (t: number): Box[] => (Math.abs(t - 20) < 0.01 ? [[X, LOW, W, 104]] : Math.abs(t - 20.5) < 0.01 ? [[X, HIGH, W, 104], [X, LOW, W, 104]] : Math.abs(t - 21) < 0.01 ? [[X, HIGH, W, 104]] : Math.abs(t - 21.1) < 0.01 ? [[X, LOW, W, 104]] : [])
    expect(run([], 60, apart).found).toEqual([])
    // Both vanishing in one frame at 21 s, two slots at once: two toasts closing up at once or a taller one vanishing, in
    // doubt, so covered as a held toast is, to 30 s after the change that brought them (the move at 20.5 s), and no longer
    // (the owner's decision of 2 Dec 2026, privacy first for K11; before it, the cover ended at that change and was none).
    const flash = (t: number): Box[] => (Math.abs(t - 20) < 0.01 ? [[X, LOW, W, 104]] : Math.abs(t - 20.5) < 0.01 || Math.abs(t - 21) < 0.01 ? [[X, HIGH, W, 104], [X, LOW, W, 104]] : [])
    expect(run([], 60, flash).found.map((n) => [n.start, n.end])).toEqual([
      [expect.closeTo(20 - 1 / 60, 3), expect.closeTo(20.5 - 1 / 60, 3)],
      [expect.closeTo(20.5 - 1 / 60, 3), expect.closeTo(20.5 + 30, 3)]
    ])
  })

  it('A first toast whose appearance grows from a part of its box away from the frame\'s right edge did not slide in: with animations off, a toast appearing at once later is an arrival, held, never a going', () => {
    // Animations off: A appears at 10 s drawn from its middle (a part away from the edge one frame, all of it the next),
    // pushed by B at 12 s; C appears at 15 s pushing both up a slot; all three vanish at 20 s while the page changes
    // 19.9-20.3 s.
    const A: Toast = (t) => (t < 10 - 1e-6 || t >= 20 - 1e-6 ? null : t < 10 + 1 / 30 - 1e-6 ? [X + 120, LOW, 150, 104] : [X, t >= 15 - 1e-6 ? TOP3 : t >= 12 - 1e-6 ? HIGH : LOW, W, 104])
    const B: Toast = (t) => (t < 12 - 1e-6 || t >= 20 - 1e-6 ? null : [X, t >= 15 - 1e-6 ? HIGH : LOW, W, 104])
    const C: Toast = (t) => (t < 15 - 1e-6 || t >= 20 - 1e-6 ? null : [X, LOW, W, 104])
    const r = run([A, B, C], 60, page([[19.9, 20.3]]))
    expect(r.bad).toEqual([])
  })

  it("A stack's own changes keep it within 60% of the frame's height, and so does its cover: a panel taller than that sliding in from the right edge under the stack is a change with the page", () => {
    // A pushed by B at 12 s; at 14 s a panel 700 px high (65% of the frame) slides in from the right edge under them over
    // 0.3 s and stays; A goes at 16 s and B at 18 s.
    const panel = (t: number): Box[] => {
      if (t < 14 || t > 14.3 + 1 / 30) return []
      const left = 1920 - ease01((t - 14) / 0.3) * 400
      return left < 1920 ? [[left, 332, 1920 - left, 700]] : []
    }
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 40, panel)
    expect(r.bad).toEqual([])
    expect(Math.max(...r.found.map((n) => n.box[3]))).toBeLessThanOrEqual(0.6 * 1080)
  })

  it("A slide-out a change with the page cuts ends by the slide's end, 0.5 s after its first change across: a toast sliding out over 0.45 s is covered to its last frame", () => {
    // A pushed by B at 12 s, A gone at 16 s; B, sliding in and out over 0.45 s, starts sliding out at 18 s and the page
    // changes 18.2-18.6 s, hiding the rest of its slide.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW, slide: 0.45 }], 40, page([[18.2, 18.6]]))
    expect(r.bad).toEqual([])
  })

  it('Animations off: a change in one frame alone across rows in doubt is read as maybe a toast coming only in the slot toasts come to, within a row of its last: above it, a toast vanishing from rows in doubt is a going', () => {
    // A pushed by B at 12 s; the page changes 14-14.3 s across A's rows only; A vanishes at 16 s and B at 18 s; a panel as
    // large as a toast opens at once over the slot toasts come to at 44.5 s and closes at once at 45.5 s, 32.5 s after the
    // push (too short a life for a notice of its own).
    const panel = (t: number): Box[] => (Math.abs(t - 44.5) < 0.01 || Math.abs(t - 45.5) < 0.01 ? [[X, LOW, W, 104]] : [])
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 18, y0: LOW, ...OFF }], 60, (t) => [...page([[14, 14.3]], [0, HIGH, 1920, 80])(t), ...panel(t)])
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 19, 60)).toBe(false)
    // A first toast whose box took in a row of the taskbar below it as it appeared (the tray's badge lighting): the slot
    // toasts come to still ends a row above its box. A pushed by B at 12 s, the page changing 14-14.3 s across both; C
    // appears at 16 s pushing both up a slot; all three vanish at 20 s.
    const badge = (t: number): Box[] => (Math.abs(t - 10 - 1 / 30) < 0.01 ? [[1856, 1036, 40, 16]] : [])
    const C: Spec = { from: 16, to: 20, y0: LOW, ...OFF }
    const tray = run([{ from: 10, to: 20, y0: LOW, moves: [[12, HIGH], [16, TOP3]], ...OFF }, { from: 12, to: 20, y0: LOW, moves: [[16, HIGH]], ...OFF }, C], 60, (t) => [...page([[14, 14.3]])(t), ...badge(t)])
    expect(tray.bad).toEqual([])
    // All three vanishing at once at 20 s across rows in doubt, in the slot toasts come to: maybe toasts going, maybe one
    // coming, covered as a held toast is, 30 s from that change and no longer (the owner's decision of 2 Dec 2026, privacy
    // first for K11; before it, the cover ended with that change).
    expect(tray.end).toBeCloseTo(20 + 30, 1)
  })

  it("A change with the page counts in a row of the column when it changes 80% of the row's tiles: one changing three quarters of them in the slot toasts come to brings no toast unseen", () => {
    // A pushed by B at 12 s, both gone by 18.3 s; at 40 s the page changes from the frame's left edge to 96 px short of
    // its right edge over the slot toasts come to (9 of the column's 12 tiles); at 52 s a panel as large as a toast, there
    // from the start, slides out to the right edge over that slot. (The recording goes on 38 s more: a box going and the
    // corner still to its end within 30 s would be a notice.)
    const panel = (t: number): Box[] => {
      if (t < 52 || t > 52.3 + 1 / 30) return []
      const x = (u: number): number => X + ease01(u / 0.3) * (W + 12)
      const left = Math.min(x(t - 52), x(t - 52 - 1 / 30))
      return left < 1920 ? [[left, LOW, 1920 - left, 104]] : []
    }
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 90, (t) => [...page([[40, 40.3]], [0, LOW, 1824, 104])(t), ...panel(t)])
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 19, 90)).toBe(false)
  })

  it('Runs waiting for their stretch to end are read before a change with the page counts: a toast that slid in and vanished in a change with the page two frames later is in doubt there, covered as long as a held toast; one whose slide-out that change hides but for its end is in doubt there, and seen going', () => {
    // A pushed by B at 12 s, gone at 16 and 18 s; C slides into the emptied corner at 20 s and is clicked away at 20.36 s,
    // as the page changes in that one frame. C may as well have stayed through that change: it is covered 30 s from the last
    // frame of its slide-in, and no longer (the owner's decision of 2 Dec 2026, privacy first for K11; before it, the cover
    // ended with that change).
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 20, to: 20.36, y0: LOW, vanish: true }], 60, page([[20.35, 20.38]]))
    expect(r.bad).toEqual([])
    expect(r.end).toBeCloseTo(20.3 + 30, 1)
    // C slides out from 20.31 s and the page changes 20.35-20.38 s: read before that change, C's rows are in doubt there, so
    // the end of its slide-out right after the page (a strip at the edge a toast high, moving right) ends them. Read after
    // it, C would be held 30 s.
    const out = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 20, to: 20.31, y0: LOW }], 60, page([[20.35, 20.38]]))
    expect(out.bad).toEqual([])
    expect(out.end).toBeLessThan(out.last + 0.6)
  })

  it("A toast that may have come unseen with the page is covered from that change, whether it is later seen going, moving or still there: a strip at the edge the page cut, a toast pushed up out of rows it came to unseen, a toast in doubt when the recording ends", () => {
    // A pushed by B at 12 s, both shown until 37 s; C starts sliding in at 41.9 s, two frames of its strip showing before
    // a change with the page 41.96-42.6 s hides the rest; it slides out at 68 s, more than 30 s after the corner emptied.
    const strip = run([{ from: 10, to: 37, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 37, y0: LOW }, { from: 41.9, to: 68, y0: LOW }], 90, page([[41.96, 42.6]]))
    expect(strip.bad).toEqual([])
    // A pushed by B at 12 s, gone at 16 and 18 s; C slides in at 41 s hidden in a change with the page 40.9-41.5 s; D slides
    // in at 50 s pushing C up; both go at 60 s.
    const pushed = run(lifted([[10, 16, 104], [12, 18, 104], [41, 60, 104], [50, 60, 104]], false), 90, page([[40.9, 41.5]]))
    expect(pushed.bad).toEqual([])
    // A pushed by B at 12 s, A gone at 16 s; the page changes 18-18.4 s across B; a scroll bar thumb a toast high at the
    // right edge changes in place for three frames right after; the recording ends at 24 s with B showing.
    const thumb = (t: number): Box[] => (t > 18.42 && t < 18.52 ? [[1888, LOW, 24, 104]] : [])
    const end = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 30, y0: LOW }], 24, (t) => [...page([[18, 18.4]])(t), ...thumb(t)])
    expect(end.bad).toEqual([])
  })

  it('A toast closing up into rows that held one is no change that could bring a toast: the stack is followed 30 s after the push, not after the close-up', () => {
    // A pushed by B at 12 s; B slides out at 25 s and A drops into its slot, then slides out at 28 s; the page changes at
    // 50 s, 37.7 s after the push; at 52 s a panel as large as a toast, there from the start, slides out to the right
    // edge over the slot toasts come to. (The recording goes on 38 s more: a box going and the corner still to its end
    // within 30 s would be a notice.)
    const panel = (t: number): Box[] => {
      if (t < 52 || t > 52.3 + 1 / 30) return []
      const x = (u: number): number => X + ease01(u / 0.3) * (W + 12)
      const left = Math.min(x(t - 52), x(t - 52 - 1 / 30))
      return left < 1920 ? [[left, LOW, 1920 - left, 104]] : []
    }
    const r = run([{ from: 10, to: 28, y0: LOW, moves: [[12, HIGH], [25.3, LOW]] }, { from: 12, to: 25, y0: LOW }], 90, (t) => [...page([[50, 50.3]])(t), ...panel(t)])
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 29, 90)).toBe(false)
  })

  it('A toast pushed up into rows holding none by a newer one is a toast seen arriving: a stack pushed again is followed 30 s after that push, so a toast whose slide-in the page hides there is covered when it is seen going', () => {
    // A pushed by B at 12 s; C pushes both up at 30 s; A goes at 35 s, B at 38 s, C at 50 s. D slides in at 55 s while the
    // page changes (54.9-55.4 s) and slides out at 59 s.
    const r = run(
      [
        { from: 10, to: 35, y0: LOW, moves: [[12, HIGH], [30, TOP3]] },
        { from: 12, to: 38, y0: LOW, moves: [[30, HIGH]] },
        { from: 30, to: 50, y0: LOW },
        { from: 55, to: 59, y0: LOW },
      ],
      70,
      page([[54.9, 55.4]]),
    )
    expect(r.bad).toEqual([])
  })

  it('A stack is followed 30 s after its last change that could have brought a toast, no longer: with nothing else changing, a panel opening at once over the slot toasts come to 33 s after the push is no toast of it', () => {
    // Animations off: A pushed by B at 12 s (the push's change is over by the next analysed frame), gone at 16 and 18 s; a
    // panel as wide as a toast opens at once at 45 s and closes at once at 46 s (too short a life for a notice of its own).
    const panel = (t: number): Box[] => (Math.abs(t - 45) < 0.01 || Math.abs(t - 46) < 0.01 ? [[X, LOW, W, 104]] : [])
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 18, y0: LOW, ...OFF }], 60, panel)
    expect(r.bad).toEqual([])
    expect(coversIn(r.found, 19, 60)).toBe(false)
  })

  it('Animations off: held rows a slot and a row high changed in one frame alone lost their toast, and a change with the page after it does not keep them covered; higher ones are in doubt, covered to the change with the page that may hide their going', () => {
    // At 125% (toasts 455x130, the bottom slot five rows of tiles, the one above six): A pushed by B at 12 s, A vanishing
    // from the upper slot at 15 s and B at 18 s; the page changes 20-20.3 s.
    const w = 455
    const x0 = 1920 - 15 - w
    const lo = 1080 - 75 - 130
    const hi = lo - 130 - 10
    const A: Toast = (t) => (t < 10 - 1e-6 || t >= 15 - 1e-6 ? null : [x0, t >= 12 - 1e-6 ? hi : lo, w, 130])
    const B: Toast = (t) => (t < 12 - 1e-6 || t >= 18 - 1e-6 ? null : [x0, lo, w, 130])
    const r = run([A, B], 40, page([[20, 20.3]]))
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
    // No taller than a slot and a row, A's going covers nothing back when a panel opens at once over its rows at 20 s (it
    // closes at once at 21 s): the corner is not covered between B's going and the panel.
    const P: Toast = (t) => (t < 20 - 1e-6 || t >= 21 - 1e-6 ? null : [x0, hi, w, 130])
    const panel = run([A, B, P], 40)
    expect(panel.bad).toEqual([])
    expect(coversIn(panel.found, 18.1, 20.4)).toBe(false)
    // 100%: A pushed by B at 12 s; B closed at 13.5 s and A dropping into its slot in the same frame (seven rows: in
    // doubt); A vanishes at 16.15 s while the page changes 16-16.3 s, hiding its going.
    const hidden = run([{ from: 10, to: 16.15, y0: LOW, moves: [[12, HIGH], [13.5, LOW]], ...OFF }, { from: 12, to: 13.5, y0: LOW, ...OFF }], 60, page([[16, 16.3]]))
    expect(hidden.bad).toEqual([])
  })

  it('A stretch of own changes going on past 2 s is no toast: none of its runs is read, neither those waiting for it to end nor the one going on (an animation or a video in the slot toasts come to after the last toast, animations off)', () => {
    // Animations off: A pushed by B at 12 s, gone at 16 and 18 s. From 20 s to 40 s the slot toasts come to plays an
    // animation changing in every other analysed frame (each change a run of one frame, all of them one stretch), or a video
    // changing in every analysed frame, its changed rows moving by up to two rows of tiles.
    const stack: Spec[] = [{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]], ...OFF }, { from: 12, to: 18, y0: LOW, ...OFF }]
    const anim = run(stack, 60, (t) => (t >= 20 && t < 40 && Math.round(t * 60) % 4 === 0 ? [[X, LOW, W, 104]] : []))
    expect(anim.bad).toEqual([])
    expect(anim.end).toBeLessThan(anim.last + 0.6)
    const video = run(stack, 60, (t) => (t >= 20 && t < 40 ? [[X, LOW - 64 + 32 * (Math.round(t * 30) % 3), W, 104]] : []))
    expect(video.bad).toEqual([])
    expect(video.end).toBeLessThan(video.last + 0.6)
  })

  it('Toasts coming back to back, each sliding in as the last one ends, are one stretch of own changes shorter than 2 s, read as toasts: the newest going and the recording ending while the others show, they are covered to its end', () => {
    // A pushed by B at 12 s, A gone at 16 s; C, D, E and F slide in 0.35 s apart from 20 s, each pushing the ones showing up
    // a slot; F slides out at 25 s; the recording ends at 27 s with B-E showing.
    const r = run(lifted([[10, 16, 104], [12, 40, 104], [20, 40, 104], [20.35, 40, 104], [20.7, 40, 104], [21.05, 25, 104]], false), 27)
    expect(r.bad).toEqual([])
  })

  it("A push's box settles within 2 s: toasts arriving one after another, each sliding into the bottom slot as the last ends, are a push when the slot is still two analysed frames in a row, or when the recording ends first", () => {
    // A from 10 s pushed by B at 15 s; C, D and E slide in 0.35 s apart after B (one still frame between): the slot is
    // still two frames in a row 1.43 s after the push.
    const quick = run(liftedAt(1, [[10, 15.6, 104, true], [15, 25, 104], [15.35, 25, 104], [15.7, 25, 104], [16.05, 25, 104]]), 30)
    expect(quick.bad.filter((x) => Number(x.slice(2)) >= 10)).toEqual([])
    // Toasts arriving 11/30 s apart for 2.2 s, each clicked 1.1 s after it came: the slot is still exactly two frames
    // between them.
    const gap = 11 / 30
    const burst = liftedAt(
      1,
      [[10, 15.4, 104, true] as [number, number, number, boolean]].concat(Array.from({ length: 7 }, (_, i) => [15 + i * gap, i < 6 ? 15 + i * gap + 1.1 : 25, 104, i < 6] as [number, number, number, boolean]))
    )
    const steady = run(burst, 30)
    expect(steady.bad.filter((x) => Number(x.slice(2)) >= 10)).toEqual([])
    // A pushed by B 0.25 s before the recording ends: no frame left to settle in, it is a push.
    const late = run([{ from: 10, to: 30, y0: LOW, moves: [[19.75, HIGH]] }, { from: 19.75, to: 30, y0: LOW }], 20)
    expect(late.bad).toEqual([])
  })

  it("A push whose slot keeps changing behind the see-through toasts for seconds after it (a web chat widget's messages scrolling, a spinner turning) is a push when the next toast is seen sliding in from the frame's right edge, though the slot does not settle", () => {
    // A pushed by B at 12 s; behind them a chat widget's message list (360x420 at the bottom right) scrolls 12.2-15.2 s, or
    // a spinner (40x40) in the bottom slot turns 12.3-17 s.
    const list: Box = [1530, 512, 360, 420]
    const spinner: Box = [X + 150, LOW + 30, 40, 40]
    for (const [what, box, a, b] of [['the list', list, 12.2, 15.2], ['a spinner', spinner, 12.3, 17]] as const) {
      const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 40, (t) => (t >= a && t < b ? [box] : []))
      expect(r.bad, what).toEqual([])
    }
    // The list scrolled by the mouse wheel from before the push, 11-14.5 s (a notch every 0.25 s, scrolling 0.2 s each): A's
    // going shows only when the list pauses, at 12.2 s, after the next toast's strip slid in at the edge.
    const wheel = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 40, (t) => (t >= 11 && t < 14.5 && (t - 11) % 0.25 < 0.2 ? [list] : []))
    expect(wheel.bad.filter((x) => Number(x.slice(2)) >= 12.25)).toEqual([])
  })

  it("A toast arriving as the stack's follow ends is the stack's: its slide-in, waiting for its stretch to end, keeps the stack followed until it is read (a toast dismissed within 2 s, too short a life for a notice of its own)", () => {
    // A pushed by B at 12 s (the push's change over by 12.33 s), gone at 16 and 18 s; C slides in at 42.1 s, across the
    // 30 s after the push, and out at 43.5 s.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }, { from: 42.1, to: 43.5, y0: LOW }], 60)
    expect(r.bad).toEqual([])
  })

  it('A change in place is no toast though its rows of tiles change by one (an animation whose box reaches a row lower every other frame): only rows drifting by two or more are a toast moving', () => {
    // A pushed by B at 12 s, gone at 16 and 18 s; from 20 s to 21.5 s an animation in the slot toasts come to changes in
    // every analysed frame, its box 104 and 136 px high by turns.
    const r = run([{ from: 10, to: 16, y0: LOW, moves: [[12, HIGH]] }, { from: 12, to: 18, y0: LOW }], 60, (t) => (t >= 20 && t < 21.5 ? [[X, LOW, W, Math.round(t * 30) % 2 ? 136 : 104]] : []))
    expect(r.bad).toEqual([])
    expect(r.end).toBeLessThan(r.last + 0.6)
  })
})
