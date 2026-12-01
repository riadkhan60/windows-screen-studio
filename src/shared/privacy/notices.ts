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

  /**
   * Where a cover of a change seen at analysed frame `i` starts: the first source frame it can show in (the one after the
   * analysed frame before), a microsecond before it when that frame was not analysed (its time is worked out, and the look
   * data's times are rounded).
   */
  const startOf = (i: number): number => (i > 0 && frames[i - 1].t + 1 / fps < frames[i].t - 1e-6 ? frames[i - 1].t + 1 / fps - 1e-6 : frames[i].t)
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
   * after the push, `toasts`: the toasts it holds then, two, or three when the one pushed was two that slid in
   * together). It counts the toasts it holds and ends when the last of them goes. Its own changes (regions along its
   * column reaching at most a slot past it) are never appearances. In each run of frames with one, the changed rows of
   * its column are followed by their left and right columns: next rows whose left columns are within two are one strip,
   * and a strip goes on in the next frame's strip that overlaps it most (a track). A track two rows high or more is a
   * toast's when its change reaches the column's right edge in each frame (toasts sit at the edge and slide through
   * it); toasts differ in height (lines of text, an image, buttons), so a slide is one at any height:
   * - its left column moving right is a toast sliding out, one fewer; so is one frame across the column a slot high (a
   *   toast vanishing), and one narrow frame at the edge right after a change with the page (the end of a slide-out in
   *   it); never the rest of a going counted within SLIDE_S before that shares two of its rows;
   * - its left column moving left is a toast sliding in, one more (one a run: a slide-in cut in two by the toast it
   *   pushes is one); out and back in is a going and an arrival; both ways otherwise, one more;
   * - across the column while its rows move by two or more, a toast moving: towards the way the stack grows a push, one
   *   more unless its run shows the slide-in, else closing up, none; sliding in while its rows move is a push;
   * - one frame across the column higher than a slot (a push or a close-up with animations off, or a taller toast
   *   vanishing) is one more, and so is one right after a change with the page (it may end a slide-in).
   * A change across the stack's rows that is one region with the page may be a toast's going or arrival (clicked as its
   * app opens, or sliding while the page scrolls) or the page behind it, so it never ends the stack: it may be its last
   * going. A count can still miss a toast: one that came in such a change, two that slid in together, one appearing at
   * once (animations off: it looks like one vanishing). So when the count reaches zero, and LIFE[1] after the last
   * arrival, the stack goes on when, within LIFE[1] after the last change that could have brought a toast (the push, a
   * run with an arrival, a change with the page), a later run of its own shows a toast still there (sliding out,
   * vanishing or moving between slots) before any slides into the empty corner, or one slides into it within LIFE[0]
   * (taken in: a page change at its arrival would lose it as a notice). Else it ends at its last going, each going
   * covered to its own slide-out's end; LIFE[1] after its last arrival every toast has gone, and it ends at its last
   * change that could be a going, or then when none came since the push. One the recording ends before is covered to
   * the end. Returns when it ends and its box, and marks its own regions used.
   */
  const stackLife = (push: number, box: TileBox, stack: TileBox, toasts: number): { until: number; box: TileBox } => {
    const slot = box.r1 - box.r0 + 1
    const width = box.c1 - box.c0 + 1
    /** A toast's size of change: half a slot's tiles. */
    const toastSize = GONE * slot * width
    const own = (g: TileBox, s: TileBox): boolean => alongStack(g, s) && s.r0 - g.r0 <= slot && g.r1 - s.r1 <= slot
    /** Whether frame `k` changes two or more of the stack's rows across as one region with the page (not all of `over` its own). */
    const withPage = (k: number, over: TileBox[], mine: TileBox[], s: TileBox): boolean => {
      if (mine.length === over.length) return false
      let across = 0
      for (let r = s.r0; r <= s.r1; r++) {
        let c = 0
        for (let col = box.c0; col <= box.c1; col++) if (tileChanged(frames[k], r * cols + col)) c++
        if (c >= ACROSS * width) across++
      }
      return across >= 2
    }
    /** Frame `k`'s changes of its own (of `mine`) in the stack's columns: each changed row's left and right columns, and how many tiles. */
    interface Shot {
      k: number
      left: Map<number, number>
      right: Map<number, number>
      tiles: number
    }
    const shot = (k: number, mine: TileBox[]): Shot => {
      const left = new Map<number, number>()
      const right = new Map<number, number>()
      let tiles = 0
      for (let r = Math.max(0, Math.min(...mine.map((g) => g.r0))); r <= Math.min(rows - 1, Math.max(...mine.map((g) => g.r1))); r++)
        for (let col = box.c0; col <= box.c1; col++)
          if (tileChanged(frames[k], r * cols + col) && mine.some((g) => g.r0 <= r && r <= g.r1 && g.c0 <= col && col <= g.c1)) {
            tiles++
            if (!left.has(r)) left.set(r, col)
            right.set(r, col)
          }
      return { k, left, right, tiles }
    }
    /** A track: from its first shot of the run, its rows and left and right columns in each shot. */
    interface Track {
      from: number
      r0: number[]
      r1: number[]
      left: number[]
      right: number[]
    }
    const tracksOf = (list: readonly Shot[]): Track[] => {
      const all: Track[] = []
      let live: Track[] = []
      list.forEach((s, i) => {
        const groups: { r0: number; r1: number; left: number; right: number }[] = []
        for (const r of [...s.left.keys()].sort((a, b) => a - b)) {
          const l = s.left.get(r)!
          const g = groups[groups.length - 1]
          if (g && r === g.r1 + 1 && Math.abs(l - s.left.get(g.r1)!) <= 2) {
            g.r1 = r
            g.left = Math.min(g.left, l)
            g.right = Math.max(g.right, s.right.get(r)!)
          } else groups.push({ r0: r, r1: r, left: l, right: s.right.get(r)! })
        }
        const pairs: { g: number; t: Track; o: number }[] = []
        groups.forEach((g, gi) => {
          for (const t of live) {
            const o = Math.min(g.r1, t.r1[t.r1.length - 1]) - Math.max(g.r0, t.r0[t.r0.length - 1]) + 1
            if (o > 0) pairs.push({ g: gi, t, o })
          }
        })
        pairs.sort((a, b) => b.o - a.o)
        const took = new Set<number>()
        const next: Track[] = []
        for (const p of pairs) {
          if (took.has(p.g) || next.includes(p.t)) continue
          took.add(p.g)
          p.t.r0.push(groups[p.g].r0)
          p.t.r1.push(groups[p.g].r1)
          p.t.left.push(groups[p.g].left)
          p.t.right.push(groups[p.g].right)
          next.push(p.t)
        }
        groups.forEach((g, gi) => {
          if (took.has(gi)) return
          const t: Track = { from: i, r0: [g.r0], r1: [g.r1], left: [g.left], right: [g.right] }
          all.push(t)
          next.push(t)
        })
        live = next
      })
      return all
    }
    type Kind = 'small' | 'other' | 'out' | 'in' | 'v' | 'mixed' | 'still' | 'push' | 'close' | 'jump' | 'flash'
    /** The stack grows up (Windows' toasts above the taskbar, the newest at the bottom) or down (the newest at the top). */
    const upward = stack.r0 < box.r0 || stack.r1 <= box.r1
    /**
     * What a track is. A toast's: two rows high or more, and its change reaches the column's right edge in each frame
     * (toasts sit at the edge and slide through it), or spans the column in each frame (a toast moving or vanishing).
     * Toasts differ in height (lines of text, an image, buttons), so a slide is a slide at any height.
     */
    const kindOf = (t: Track): Kind => {
      const high = Math.max(...t.r1.map((r, i) => r - t.r0[i] + 1))
      if (high < 2) return 'small'
      const edge = t.right.every((c) => c >= box.c1 - 1)
      const across = edge && t.left.every((c) => c <= box.c0 + 2)
      if (t.left.length === 1) return across ? (high > slot + 1 ? 'jump' : 'flash') : edge ? 'still' : 'other'
      const drifts = Math.max(...t.r0) - Math.min(...t.r0) >= 2 || Math.max(...t.r1) - Math.min(...t.r1) >= 2
      if (across && drifts) {
        // A toast moving: towards the way the stack grows a push (the far edge goes on), else closing up.
        const on = upward ? t.r0[0] - Math.min(...t.r0) : Math.max(...t.r1) - t.r1[0]
        return on >= 2 ? 'push' : 'close'
      }
      if (!edge) return 'other'
      let turns = ''
      for (let i = 1; i < t.left.length; i++) {
        const d = t.left[i] - t.left[i - 1]
        const ch = d > 0 ? '+' : d < 0 ? '-' : ''
        if (ch && !turns.endsWith(ch)) turns += ch
      }
      // Sliding in while its rows move: the toast arriving and the one it pushes (its first strip shows before the push).
      if (turns === '-' && drifts) return 'push'
      return turns === '+' ? 'out' : turns === '-' ? 'in' : turns === '+-' ? 'v' : turns === '' ? 'still' : 'mixed'
    }
    /** The goings counted: the frame each started sliding out or vanished, and its rows. */
    const counted: { k: number; r0: number; r1: number }[] = []
    /**
     * Whether a toast sliding out from frame `k` in rows r0..r1 is the rest of a going counted within SLIDE_S before: two
     * or more of its rows (two toasts in slots next to each other share a row of tiles; sharing more, a second going so
     * close is counted as the first's rest, which errs on the side of covering).
     */
    const rest = (k: number, r0: number, r1: number): boolean => counted.some((g) => g.k <= k && frames[k].t - frames[g.k].t <= SLIDE_S && Math.min(r1, g.r1) - Math.max(r0, g.r0) + 1 >= 2)
    let box2 = stack
    let held = toasts
    /** The first frame of the last arrival (the cap's clock), and the last frame of the last change that could be a going. */
    let arrival = push
    let lastGoing = push
    /** The last frame of a change with the page across the stack's rows: a toast may have gone or come unseen in it. */
    let maybe = -1
    /**
     * The last frame a toast may have come in that the count missed: the push or a run with an arrival (two may have come
     * in it), or a change with the page.
     */
    let unseen = push
    let list: Shot[] = []
    const at = (k: number): number => (k + 1 < n ? frames[k + 1].t : end)
    /**
     * Ends a run of own changes (its shots `list`, from frame `start` to `stop`): counts its toasts going and arriving.
     * Returns the goings it counted (each one's first frame and rows) when it was the last toast's going, else null.
     */
    const close = (start: number, stop: number, isPush: boolean): { k: number; r0: number; r1: number }[] | null => {
      if (isPush) {
        // The toasts pushed (one, or two that slid in together) and the one that pushed them.
        held = toasts
        return null
      }
      const afterPage = maybe >= 0 && maybe < start && frames[start].t - frames[maybe].t <= SLIDE_S
      let goings = 0
      let arrivals = 0
      let slides = 0
      let moves = 0
      let toastly = false
      const went: { k: number; r0: number; r1: number }[] = []
      const going = (k: number, r0: number, r1: number): void => {
        goings++
        went.push({ k, r0, r1 })
        counted.push({ k, r0, r1 })
      }
      for (const t of tracksOf(list)) {
        const kind = kindOf(t)
        if (kind === 'small' || kind === 'other') continue
        toastly = true
        const k = list[t.from].k
        const r0 = Math.min(...t.r0)
        const r1 = Math.max(...t.r1)
        if (kind === 'out' || kind === 'v' || (kind === 'still' && afterPage && t.from === 0 && t.left.length === 1)) {
          // Sliding out; or, right after a change with the page, the last strip of a toast that slid out in it.
          if (!rest(k, r0, r1)) going(k, r0, r1)
          if (kind === 'v') slides++
        } else if (kind === 'in') slides++
        else if (kind === 'flash') {
          if (afterPage) arrivals++
          else going(k, r0, r1)
        } else if (kind === 'mixed') arrivals++
        else if (kind === 'push') moves++
        // Two slots at once: a push or a close-up with animations off (a taller toast vanishing looks the same).
        else if (kind === 'jump') arrivals++
      }
      // One toast slides in at a time: a slide-in cut in two by the toast it pushes is one; a second one in the same run
      // (two arriving together) may be missed, so it marks the run.
      arrivals += Math.min(1, slides) + (moves && !slides ? 1 : 0)
      if (toastly || list.some((s) => s.tiles >= toastSize)) lastGoing = Math.max(lastGoing, stop)
      if (arrivals) {
        arrival = start
        unseen = Math.max(unseen, start)
      }
      held += arrivals - goings
      return went.length && held <= 0 ? went : null
    }
    /**
     * Whether the stack goes on after frame `k`, where its count reached zero or its cap: a run of its own within LIFE[1]
     * after `unseen` shows a toast there (held one), or one sliding into the empty corner within LIFE[0] (held none: its
     * run counts it), before any toast slides into the corner later. Returns the toasts held and the arrival's frame, or
     * null. Marks nothing.
     */
    const goesOn = (k: number): { from: number; held: number } | null => {
      const now = k < n ? frames[k].t : end
      if (frames[unseen].t + LIFE[1] <= now) return null
      const until = frames[unseen].t + LIFE[1]
      let found: Shot[] = []
      /** A toast still there (one), or one sliding into the empty corner within LIFE[0] (none yet: its run counts it); else whether to stop. */
      const verdict = (): number | 'none' | null => {
        let slid = false
        for (const t of tracksOf(found)) {
          const kind = kindOf(t)
          if (kind === 'push' || kind === 'close' || kind === 'jump' || kind === 'v' || kind === 'flash' || (kind === 'out' && !rest(found[t.from].k, Math.min(...t.r0), Math.max(...t.r1)))) return 1
          if (kind === 'in') slid = true
        }
        if (!slid) return null
        return frames[found[0].k].t - now <= LIFE[0] ? 0 : 'none'
      }
      for (let j = k; j < n && frames[j].t <= until; j++) {
        const over = touching(j, box2)
        const mine = over.filter((g) => own(g, box2))
        if (mine.length) {
          found.push(shot(j, mine))
          continue
        }
        if (!found.length) continue
        const v = verdict()
        if (v === 'none') return null
        if (v !== null) return { from: unseen, held: v }
        found = []
      }
      if (found.length) {
        const v = verdict()
        if (v === 'none') return null
        if (v !== null) return { from: unseen, held: v }
      }
      return null
    }
    /** When the last toasts' goings end: each one's slide-out, the frames of SLIDE_S from its start while its rows still change, whatever region. */
    const goingEnd = (stop: number, went: { k: number; r0: number; r1: number }[]): number => {
      let last = stop
      for (const g of went) {
        const rowsOf: TileBox = { c0: box.c0, r0: g.r0, c1: box.c1, r1: g.r1 }
        for (let k = g.k; k < n && frames[k].t - frames[g.k].t <= SLIDE_S; k++) if (count(k, rowsOf) > 0) last = Math.max(last, k)
      }
      return at(last)
    }
    let start = -1
    for (let k = push; k < n; k++) {
      if (!list.length && frames[k].t - frames[arrival].t > LIFE[1]) {
        const on = goesOn(k)
        if (!on) return { until: lastGoing > push ? at(lastGoing) : frames[k].t, box: box2 }
        held = Math.max(held, on.held)
        arrival = on.from
      }
      const over = touching(k, box2)
      const mine = over.filter((g) => own(g, box2))
      if (withPage(k, over, mine, box2)) lastGoing = maybe = unseen = k
      if (!mine.length) {
        if (list.length) {
          const stop = list[list.length - 1].k
          const went = close(start, stop, start === push)
          list = []
          if (went) {
            const on = goesOn(k)
            if (!on) return { until: goingEnd(stop, went), box: box2 }
            held = on.held
            arrival = on.from
          }
        }
        continue
      }
      if (!list.length) start = k
      for (const g of mine) {
        used.add(`${k}:${g.c0}:${g.r0}`)
        box2 = joined(box2, g)
      }
      list.push(shot(k, mine))
    }
    if (list.length) {
      const stop = list[list.length - 1].k
      const went = close(start, stop, start === push)
      if (went && !goesOn(n)) return { until: goingEnd(stop, went), box: box2 }
    }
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
        // Two slid in together when one pushed the other while they slid in: the appearance grew by half a toast's height.
        const life = stackLife(gone, box, stack, 2 * (tb.r0 - box.r0 + box.r1 - tb.r1) >= tb.r1 - tb.r0 + 1 ? 3 : 2)
        if (life.until - frames[i].t < LIFE[0]) continue
        for (let k2 = i; k2 < j; k2++) used.add(`${k2}:${box.c0}:${box.r0}`)
        for (const s of slid) used.add(s)
        found.push({ start: startOf(i), end: startOf(gone), box: px, stacked: false })
        found.push({ start: startOf(gone), end: life.until, box: boxOf(life.box), stacked: false })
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
      found.push({ start: startOf(i), end: until, box: px, stacked: false })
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
