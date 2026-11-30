/**
 * Pop-up notifications (docs/design/auto-blur.md §6.13), found from the look data alone: boxes that
 * slide in at a corner of a whole-screen recording, stay still and go 2-30 s later. Imported videos,
 * area and window recordings never run it. Stacked notices are covered each, and their union while two
 * or more show (finding 5). Pure.
 */
import type { Project } from '../types'
import { clip, regionsAt, tileChanged, tileGrid, type LookData } from './look'
import type { Box } from './protocol'

export interface Notice {
  start: number
  end: number
  box: Box
  /** The union of a stack of notices, for the time two or more show. */
  stacked: boolean
}

/** A notice's changed tiles fill this much of its box. */
const FILL = 0.8
/** Width and height as shares of the frame. */
const WIDTH = [0.12, 0.3]
const HEIGHT = [0.05, 0.35]
/** Its right edge this near the frame's right edge; its top or bottom this near the frame's. */
const RIGHT_EDGE = 0.03
const TOP_BOTTOM = 0.15
/** Its life. */
const LIFE = [2, 30]
/** While it shows, fewer than this share of its tiles change in any second. */
const STILL = 0.1
/** Sliding in or out: the frames of this long after the first change are one appearance. */
const SLIDE_S = 0.5
/** Most of its tiles change when it goes. */
const GONE = 0.5
/** A push starts with the toast's going: the next toast and the toast moving to the slot beside start together. */
const PUSH_S = 0.17
/** A stack of toasts is at most this share of the frame's height (Windows shows three). */
const STACK_HEIGHT = 0.6
/** A row of a stack's column changes across when this share of its tiles changes (a toast is as wide as the column). */
const ACROSS = 0.8

/** Whether Find looks for notifications in this project: whole-screen recordings, never an imported video. */
export function noticesApply(project: Pick<Project, 'capture' | 'source'>): boolean {
  if (project.source) return false
  const target = project.capture?.target ?? (project.capture?.region ? 'area' : 'screen')
  return target === 'screen'
}

interface TileBox {
  c0: number
  r0: number
  c1: number
  r1: number
}

/**
 * The notifications of a recording (§6.13): each changed region that appears in one analysed frame
 * from still surroundings (its tiles filling 80% or more of its box), is 12-30% of the frame's width
 * and 5-35% of its height, sits within 3% of the right edge and 15% of the top or bottom, stays still
 * (no moves, under 10% of its tiles changing a second) and goes 2-30 s later or at the recording's
 * end. Each is covered for its whole life from the frame it starts sliding in; the union of a stack
 * is covered while two or more show. Nothing for an imported video or an area or window recording.
 */
export function findNotices(look: LookData, project: Pick<Project, 'capture' | 'source'>): Notice[] {
  if (!noticesApply(project) || !look.frames.length) return []
  const frames = look.frames
  const n = frames.length
  const { cols, rows, tile } = tileGrid(look)
  const W = look.size.width
  const H = look.size.height
  const fps = look.fps > 0 ? look.fps : 60
  const end = frames[n - 1].t + look.step / fps
  const toTiles = (b: Box): TileBox => ({ c0: Math.max(0, Math.floor(b[0] / tile)), r0: Math.max(0, Math.floor(b[1] / tile)), c1: Math.min(cols - 1, Math.ceil((b[0] + b[2]) / tile) - 1), r1: Math.min(rows - 1, Math.ceil((b[1] + b[3]) / tile) - 1) })
  const count = (i: number, b: TileBox): number => {
    let k = 0
    for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) if (tileChanged(frames[i], r * cols + c)) k++
    return k
  }
  const tilesOf = (b: TileBox): number => (b.c1 - b.c0 + 1) * (b.r1 - b.r0 + 1)
  const overlapOf = (a: TileBox, b: TileBox): number => Math.max(0, Math.min(a.c1, b.c1) - Math.max(a.c0, b.c0) + 1) * Math.max(0, Math.min(a.r1, b.r1) - Math.max(a.r0, b.r0) + 1)
  /**
   * The changed tiles of frame `i` in `b` that are its own: those of regions lying half or more inside
   * it. A region mostly outside it is a neighbour's, a toast stacking next to it sliding in or out over
   * the row of tiles they share (each toast's shadow reaches into the other's tiles).
   */
  const ownCount = (i: number, b: TileBox): number => {
    let k = 0
    for (const g of regionsAt(look, i).map(toTiles)) {
      const o = overlapOf(g, b)
      if (o && 2 * o >= tilesOf(g)) k += count(i, { c0: Math.max(g.c0, b.c0), r0: Math.max(g.r0, b.r0), c1: Math.min(g.c1, b.c1), r1: Math.min(g.r1, b.r1) })
    }
    return k
  }
  const ring = (b: TileBox): TileBox => ({ c0: Math.max(0, b.c0 - 2), r0: Math.max(0, b.r0 - 2), c1: Math.min(cols - 1, b.c1 + 2), r1: Math.min(rows - 1, b.r1 + 2) })
  const boxOf = (b: TileBox): Box => clip([b.c0 * tile, b.r0 * tile, (b.c1 - b.c0 + 1) * tile, (b.r1 - b.r0 + 1) * tile], look.size)
  const shaped = (b: Box): boolean => {
    const w = b[2] / W
    const h = b[3] / H
    const nearRight = W - (b[0] + b[2]) <= RIGHT_EDGE * W
    const nearTop = b[1] <= TOP_BOTTOM * H
    const nearBottom = H - (b[1] + b[3]) <= TOP_BOTTOM * H
    return w >= WIDTH[0] && w <= WIDTH[1] && h >= HEIGHT[0] && h <= HEIGHT[1] && nearRight && (nearTop || nearBottom)
  }
  const moved = (i: number, b: Box): boolean => frames[i].moves.some((m) => (m.dx || m.dy) && m.box[0] < b[0] + b[2] && b[0] < m.box[0] + m.box[2] && m.box[1] < b[1] + b[3] && b[1] < m.box[1] + m.box[3])

  /** The first source frame a change seen at analysed frame `i` can show in: the one after the analysed frame before. */
  const firstShown = (i: number): number => (i > 0 ? Math.min(frames[i].t, frames[i - 1].t + 1 / fps) : frames[i].t)
  /** The regions of frame `k` overlapping `b`, as tile boxes. */
  const touching = (k: number, b: TileBox): TileBox[] => regionsAt(look, k).map(toTiles).filter((g) => g.c0 <= b.c1 && b.c0 <= g.c1 && g.r0 <= b.r1 && b.r0 <= g.r1)
  const joined = (a: TileBox, b: TileBox): TileBox => ({ c0: Math.min(a.c0, b.c0), r0: Math.min(a.r0, b.r0), c1: Math.max(a.c1, b.c1), r1: Math.max(a.r1, b.r1) })
  /** A region along the stack's column (its columns within two tiles of the stack's), the stack staying within STACK_HEIGHT of the frame. */
  const alongStack = (g: TileBox, stack: TileBox): boolean => g.c0 >= stack.c0 - 2 && g.c1 <= stack.c1 + 2 && (Math.max(stack.r1, g.r1) - Math.min(stack.r0, g.r0) + 1) * tile <= STACK_HEIGHT * H
  /**
   * Whether a notice's going at frame `gone` is a push: the next toast arriving in its slot and moving it to
   * the slot beside (how Windows stacks them, the newest at the bottom), or the stack closing a gap. Its own
   * change reaches beyond its box, along its column, within PUSH_S of its going, by half its height or more
   * within SLIDE_S. The stack's box then, or null.
   */
  const pushOf = (gone: number, box: TileBox): TileBox | null => {
    let stack = box
    let early = false
    for (let k = gone; k < n && frames[k].t - frames[gone].t <= SLIDE_S; k++)
      for (const g of touching(k, box)) {
        if (!alongStack(g, stack)) continue
        if ((g.r0 < box.r0 || g.r1 > box.r1) && frames[k].t - frames[gone].t <= PUSH_S) early = true
        stack = joined(stack, g)
      }
    return early && 2 * (box.r0 - stack.r0 + stack.r1 - box.r1) >= box.r1 - box.r0 + 1 ? stack : null
  }

  /**
   * A pushed stack's life (§6.13), from the push at frame `push` (`box`: the pushed toast's slot, `stack`: the slots
   * after the push). It holds the toasts pushed into it, two at the push, and ends when the last of them goes. Its own
   * changes (regions along its column reaching at most a slot past it) are never appearances; each run of frames with
   * one is an event:
   * - a going, one toast fewer: its first frame of a toast's size changes rows across the column, and no other rows
   *   change across in the run (a toast sliding out to the right, or vanishing);
   * - an arrival, one toast more: any other run that changes rows across (a toast sliding in, a push, the stack growing
   *   a slot or closing up, the last erring on the side of covering);
   * - a run of a toast's size that changes no row across (a widget behind the corner) only lasts the stack to it; a
   *   smaller one (a badge, the pointer) is nothing.
   * A change across the stack's rows that is one region with the page may be a toast's going (clicked as its app opens,
   * or sliding out while the page scrolls) or the page behind it, so it never ends the stack: the stack lasts to it and
   * the SLIDE_S after while its tiles change, and the rest of a toast sliding out right after it (at the right edge,
   * narrowing, one toast high) is that going, unless a going counted just before started its own. A toast lives LIFE[1]
   * at most, so LIFE[1] after the last arrival every toast has gone: the stack ends at its last change that could be a
   * going (then, when none came since). One the recording ends before is covered to the end. Returns when it ends and
   * its box, and marks its own regions used.
   */
  const stackLife = (push: number, box: TileBox, stack: TileBox): { until: number; box: TileBox } => {
    const slot = box.r1 - box.r0 + 1
    const width = box.c1 - box.c0 + 1
    /** A toast's size of change: half a slot's tiles. */
    const toastSize = GONE * slot * width
    const own = (g: TileBox, s: TileBox): boolean => alongStack(g, s) && s.r0 - g.r0 <= slot && g.r1 - s.r1 <= slot
    /**
     * Frame `k`'s changed tiles in the stack's columns over rows r0..r1 (of `regs` only, or of any region): how many,
     * the rows changed across, and the box of them (its left column, whether it reaches the column's right edge).
     */
    const across = (k: number, r0: number, r1: number, regs: TileBox[] | null) => {
      let tiles = 0
      const changedRows: number[] = []
      const b = { c0: cols, r0: rows, c1: -1, r1: -1 }
      for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++) {
        let c = 0
        for (let col = box.c0; col <= box.c1; col++)
          if (tileChanged(frames[k], r * cols + col) && (!regs || regs.some((g) => g.r0 <= r && r <= g.r1 && g.c0 <= col && col <= g.c1))) {
            c++
            b.c0 = Math.min(b.c0, col)
            b.c1 = Math.max(b.c1, col)
            b.r0 = Math.min(b.r0, r)
            b.r1 = Math.max(b.r1, r)
          }
        tiles += c
        if (c >= ACROSS * width) changedRows.push(r)
      }
      return { tiles, rows: changedRows, box: b }
    }
    interface Run {
      start: number
      end: number
      /** It changed a toast's size of the stack in a frame; the rows changed across in the first such frame. */
      sized: boolean
      first: number[]
      /** The rows changed across in any of its frames. */
      lo: number
      hi: number
      grew: boolean
      push: boolean
      /** Every frame's change reaches the column's right edge; the left column of the first and of the last; the rows of all. */
      edge: boolean
      left0: number
      left1: number
      r0: number
      r1: number
      /** The rows of the toast that went, when it was a going. */
      went: [number, number]
    }
    let box2 = stack
    let held = 2
    let arrival = push
    let lastGoing = push
    /** A going, or a change that could be one, since the last arrival. */
    let goneSince = false
    /** The last frame of a change with the page that could be a going: its toast slides out for SLIDE_S after. */
    let maybe = -1
    /** The first frame of the last going counted. */
    let counted = -1
    let run: Run | null = null
    const at = (k: number): number => (k + 1 < n ? frames[k + 1].t : end)
    /** Ends a run of own changes: true when it was the last toast's going. */
    const close = (e: Run): boolean => {
      if (e.push) return false
      // A going: a toast's size changed across in its first frame and nowhere else across; or, within SLIDE_S of a change
      // with the page that could be a going, the rest of that toast sliding out (at the right edge, narrowing, one toast
      // high), unless it is the rest of a going already counted, which started its own within SLIDE_S before.
      const across1 = e.sized && !e.grew && e.first.length >= 2 && e.lo >= e.first[0] - 1 && e.hi <= e.first[e.first.length - 1] + 1
      const within = (a: number, b: number): boolean => a >= 0 && frames[b].t - frames[a].t <= SLIDE_S
      const tail = within(maybe, e.start) && !within(counted, e.start) && e.edge && e.left1 >= e.left0 && e.r1 - e.r0 <= slot
      if (across1 || tail) {
        e.went = across1 ? [e.first[0], e.first[e.first.length - 1]] : [e.r0, e.r1]
        lastGoing = Math.max(lastGoing, e.end)
        goneSince = true
        counted = e.start
        return --held <= 0
      }
      if (!e.sized) return false
      lastGoing = Math.max(lastGoing, e.end)
      if (e.lo > e.hi) return false
      held++
      arrival = e.start
      goneSince = false
      return false
    }
    /** When the last toast's going ends: its slide-out, the frames of SLIDE_S while its rows still change, whatever region. */
    const goingEnd = (e: Run): number => {
      const rowsOf: TileBox = { c0: box.c0, r0: e.went[0], c1: box.c1, r1: e.went[1] }
      let last = e.end
      for (let k = e.start; k < n && frames[k].t - frames[e.start].t <= SLIDE_S; k++) if (count(k, rowsOf) > 0) last = Math.max(last, k)
      return at(last)
    }
    for (let k = push; k < n; k++) {
      if (!run && frames[k].t - frames[arrival].t > LIFE[1]) return { until: goneSince ? at(lastGoing) : frames[k].t, box: box2 }
      const over = touching(k, box2)
      const mine = over.filter((g) => own(g, box2))
      if (mine.length < over.length && across(k, box2.r0, box2.r1, null).rows.length >= 2) {
        lastGoing = maybe = k
        goneSince = true
      } else if (maybe >= 0 && frames[k].t - frames[maybe].t <= SLIDE_S && count(k, box2) > 0) lastGoing = k
      if (!mine.length) {
        if (run) {
          const e: Run = run
          run = null
          if (close(e)) return { until: goingEnd(e), box: box2 }
        }
        continue
      }
      const before = box2
      for (const g of mine) {
        used.add(`${k}:${g.c0}:${g.r0}`)
        box2 = joined(box2, g)
      }
      const a = across(k, Math.min(...mine.map((g) => g.r0)), Math.max(...mine.map((g) => g.r1)), mine)
      if (!run) run = { start: k, end: k, sized: false, first: [], lo: rows, hi: -1, grew: false, push: k === push, edge: true, left0: a.box.c0, left1: a.box.c0, r0: rows, r1: -1, went: [0, -1] }
      run.end = k
      run.grew ||= 2 * (before.r0 - box2.r0) >= slot || 2 * (box2.r1 - before.r1) >= slot
      if (!run.sized && a.tiles >= toastSize) {
        run.sized = true
        run.first = a.rows
      }
      for (const r of a.rows) {
        run.lo = Math.min(run.lo, r)
        run.hi = Math.max(run.hi, r)
      }
      run.edge &&= a.box.c1 === box.c1
      run.left1 = a.box.c0
      if (a.box.r1 >= 0) {
        run.r0 = Math.min(run.r0, a.box.r0)
        run.r1 = Math.max(run.r1, a.box.r1)
      }
    }
    if (run && close(run)) return { until: goingEnd(run), box: box2 }
    return { until: end, box: box2 }
  }

  const found: Notice[] = []
  const used = new Set<string>()
  for (let i = 1; i < n; i++) {
    for (const region of regionsAt(look, i)) {
      const tb = toTiles(region)
      const key = `${i}:${tb.c0}:${tb.r0}`
      if (used.has(key)) continue
      // Appears from still surroundings, rectangular.
      if (count(i, tb) < FILL * tilesOf(tb)) continue
      const around = ring(tb)
      if (count(i, around) - count(i, tb) > 0) continue
      // Sliding in: the next frames' regions that touch it, within half a second, are the same appearance.
      let box = tb
      let j = i + 1
      // The regions of its sliding in: never an appearance of their own once it is found.
      const slid: string[] = []
      for (; j < n && frames[j].t - frames[i].t <= SLIDE_S; j++) {
        const grow = regionsAt(look, j)
          .map(toTiles)
          .filter((g) => g.c0 <= box.c1 + 1 && box.c0 <= g.c1 + 1 && g.r0 <= box.r1 + 1 && box.r0 <= g.r1 + 1)
        if (!grow.length) break
        for (const g of grow) {
          slid.push(`${j}:${g.c0}:${g.r0}`)
          box = { c0: Math.min(box.c0, g.c0), r0: Math.min(box.r0, g.r0), c1: Math.max(box.c1, g.c1), r1: Math.max(box.r1, g.r1) }
        }
      }
      const px = boxOf(box)
      if (!shaped(px)) continue
      // Still while it shows, until most of it changes (it goes).
      const total = tilesOf(box)
      let gone = -1
      let still = true
      let windowStart = j < n ? frames[j].t : end
      let windowCount = 0
      for (let k = j; k < n; k++) {
        const c = ownCount(k, box)
        if (c >= GONE * total) {
          gone = k
          break
        }
        if (moved(k, px)) {
          still = false
          break
        }
        if (frames[k].t - windowStart >= 1) {
          windowStart = frames[k].t
          windowCount = 0
        }
        windowCount += c
        if (windowCount >= STILL * total) {
          still = false
          break
        }
      }
      if (!still) continue
      const stack = gone >= 0 ? pushOf(gone, box) : null
      if (stack) {
        // Pushed: the toast moved to the slot beside and the next one took its slot; neither went. The stack
        // is covered over every slot it reaches, from the push until the last toast it holds goes.
        const life = stackLife(gone, box, stack)
        if (life.until - frames[i].t < LIFE[0]) continue
        for (let k2 = i; k2 < j; k2++) used.add(`${k2}:${box.c0}:${box.r0}`)
        for (const s of slid) used.add(s)
        found.push({ start: firstShown(i), end: firstShown(gone), box: px, stacked: false })
        found.push({ start: firstShown(gone), end: life.until, box: boxOf(life.box), stacked: false })
        continue
      }
      // Sliding out: the frames of half a second after it starts going. Its going is never an appearance.
      let last = gone
      if (gone >= 0) for (let k = gone + 1; k < n && frames[k].t - frames[gone].t <= SLIDE_S && ownCount(k, box) > 0; k++) last = k
      if (gone >= 0) for (let k = gone; k <= last; k++) for (const g of touching(k, box)) used.add(`${k}:${g.c0}:${g.r0}`)
      const until = gone < 0 ? end : last + 1 < n ? frames[last + 1].t : end
      const life = (gone < 0 ? end : frames[gone].t) - frames[i].t
      if (life < LIFE[0] || life > LIFE[1]) continue
      for (let k = i; k < j; k++) used.add(`${k}:${box.c0}:${box.r0}`)
      for (const s of slid) used.add(s)
      found.push({ start: firstShown(i), end: until, box: px, stacked: false })
    }
  }
  found.sort((a, b) => a.start - b.start)
  // Stacks: notices whose boxes touch or overlap and whose lives overlap; their union while two or more show.
  const stacks: Notice[] = []
  for (let a = 0; a < found.length; a++)
    for (let b = a + 1; b < found.length; b++) {
      const A = found[a]
      const B = found[b]
      const from = Math.max(A.start, B.start)
      const to = Math.min(A.end, B.end)
      if (!(to > from)) continue
      const touch = A.box[0] <= B.box[0] + B.box[2] && B.box[0] <= A.box[0] + A.box[2] && A.box[1] <= B.box[1] + B.box[3] && B.box[1] <= A.box[1] + A.box[3]
      if (!touch) continue
      const x = Math.min(A.box[0], B.box[0])
      const y = Math.min(A.box[1], B.box[1])
      const u: Box = [x, y, Math.max(A.box[0] + A.box[2], B.box[0] + B.box[2]) - x, Math.max(A.box[1] + A.box[3], B.box[1] + B.box[3]) - y]
      const same = stacks.find((s) => s.start < to && from < s.end && s.box[0] <= u[0] + u[2] && u[0] <= s.box[0] + s.box[2] && s.box[1] <= u[1] + u[3] && u[1] <= s.box[1] + s.box[3])
      if (same) {
        const sx = Math.min(same.box[0], u[0])
        const sy = Math.min(same.box[1], u[1])
        same.box = [sx, sy, Math.max(same.box[0] + same.box[2], u[0] + u[2]) - sx, Math.max(same.box[1] + same.box[3], u[1] + u[3]) - sy]
        same.start = Math.min(same.start, from)
        same.end = Math.max(same.end, to)
      } else stacks.push({ start: from, end: to, box: u, stacked: true })
    }
  return [...found, ...stacks].sort((a, b) => a.start - b.start || Number(a.stacked) - Number(b.stacked))
}
