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
/** Width and height as shares of the frame (a toast's box is up to 35% of it at the display scales laptops ship at, 300% at 3840x2400). */
const WIDTH = [0.12, 0.35]
const HEIGHT = [0.05, 0.35]
/** Or as wide as a Windows toast (364 px at 100% display scale) from 100% to 200%, its box rounded out to tiles. */
const TOAST_PX = [352, 840]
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
 * from still surroundings (its tiles filling 80% or more of its box), is 12-35% of the frame's width
 * or as wide as a Windows toast at 100-200% display scale (352-840 px) and 5-35% of its height, sits
 * within 3% of the right edge and 15% of the top or bottom, stays still (no move of its own, under 10%
 * of its tiles changing a second) and goes 2-30 s later or at the recording's end. Each is covered for its
 * whole life from the frame it starts sliding in; the union of a stack is covered while two or more
 * show. Nothing for an imported video or an area or window recording.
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
    const wide = (w >= WIDTH[0] || b[2] >= TOAST_PX[0]) && (w <= WIDTH[1] || b[2] <= TOAST_PX[1])
    return wide && h >= HEIGHT[0] && h <= HEIGHT[1] && nearRight && (nearTop || nearBottom)
  }
  /**
   * Whether a region of its own moved at frame `i`: a move lying half or more inside the box `b`, as `ownCount` takes its
   * changed tiles. A move's box is its whole region's, so the page scrolling around and under a toast is no move of the toast.
   */
  const moved = (i: number, b: Box): boolean =>
    frames[i].moves.some((m) => {
      if (!(m.dx || m.dy)) return false
      const ox = Math.max(0, Math.min(m.box[0] + m.box[2], b[0] + b[2]) - Math.max(m.box[0], b[0]))
      const oy = Math.max(0, Math.min(m.box[1] + m.box[3], b[1] + b[3]) - Math.max(m.box[1], b[1]))
      return 2 * ox * oy >= m.box[2] * m.box[3]
    })

  /**
   * Where a cover of a change seen at analysed frame `i` starts: the first source frame it can show in (the one after the
   * analysed frame before), a microsecond before it when that frame was not analysed (its time is worked out, and the look
   * data's times are rounded).
   */
  const startOf = (i: number): number => (i > 0 && frames[i - 1].t + 1 / fps < frames[i].t - 1e-6 ? frames[i - 1].t + 1 / fps - 1e-6 : frames[i].t)
  /** The regions of frame `k` overlapping `b`, as tile boxes. */
  const touching = (k: number, b: TileBox): TileBox[] => regionsAt(look, k).map(toTiles).filter((g) => g.c0 <= b.c1 && b.c0 <= g.c1 && g.r0 <= b.r1 && b.r0 <= g.r1)
  const joined = (a: TileBox, b: TileBox): TileBox => ({ c0: Math.min(a.c0, b.c0), r0: Math.min(a.r0, b.r0), c1: Math.max(a.c1, b.c1), r1: Math.max(a.r1, b.r1) })
  /**
   * A region along the column of the toast `toast` (its columns within two tiles of the toast's, not of what has grown
   * around it), the stack `stack` staying within STACK_HEIGHT of the frame with it.
   */
  const alongStack = (g: TileBox, toast: TileBox, stack: TileBox): boolean => g.c0 >= toast.c0 - 2 && g.c1 <= toast.c1 + 2 && (Math.max(stack.r1, g.r1) - Math.min(stack.r0, g.r0) + 1) * tile <= STACK_HEIGHT * H
  /**
   * Whether a notice's going at frame `gone` is a push: the next toast arriving in its slot and moving it to
   * the slot beside (how Windows stacks them, the newest at the bottom), or the stack closing a gap. Its own
   * change reaches beyond its box, along its column, within PUSH_S of its going, by half a toast's height or more
   * within SLIDE_S (`slot`: its box's height, or its first strip's when two toasts slid in together). A taller toast is
   * lifted by the newer one's height, less than half its own: its going is a push too when its box shows the next toast
   * sliding in and it was seen still before (`j`: the frame its appearance ended). The stack's box then, or null.
   */
  const pushOf = (gone: number, box: TileBox, slot: number, j: number): TileBox | null => {
    let stack = box
    let early = false
    for (let k = gone; k < n && frames[k].t - frames[gone].t <= SLIDE_S; k++)
      for (const g of touching(k, box)) {
        if (!alongStack(g, box, stack)) continue
        if ((g.r0 < box.r0 || g.r1 > box.r1) && frames[k].t - frames[gone].t <= PUSH_S) early = true
        stack = joined(stack, g)
      }
    if (!early) return null
    return 2 * (box.r0 - stack.r0 + stack.r1 - box.r1) >= slot || (slidesIn(gone, box) && seenStill(j, gone, box)) ? stack : null
  }
  /**
   * Whether a push settles: within LIFE[0] of the push at frame `gone`, the notice's box (where the next toast now shows) has
   * two analysed frames in a row with no change along its column touching it, or the recording ends first. A video playing in
   * its place never settles; nor does a real push while something behind the see-through toasts keeps changing, which the
   * next toast seen sliding in shows instead (slidesIn).
   */
  const settles = (gone: number, box: TileBox): boolean => {
    let still = 0
    for (let k = gone + 1; k < n; k++) {
      if (frames[k].t - frames[gone].t > LIFE[0]) return false
      still = touching(k, box).some((g) => alongStack(g, box, box)) ? 0 : still + 1
      if (still >= 2) return true
    }
    return true
  }
  /**
   * Whether the next toast is seen sliding into the notice's box at its going at frame `gone`: within SLIDE_S of it, a row of
   * the box changes as a strip at the right edge (narrower than the column, reaching its last tile), as a toast sliding in
   * from there does; a video playing in its place does not, unless its motion reaches the frame's right edge (§6.13).
   */
  const slidesIn = (gone: number, box: TileBox): boolean => {
    let k = gone
    while (k > 0 && frames[gone].t - frames[k - 1].t <= SLIDE_S) k--
    for (; k < n && frames[k].t - frames[gone].t <= SLIDE_S; k++)
      for (let r = box.r0; r <= box.r1; r++) {
        let left = -1
        let right = -1
        for (let c = box.c0; c <= box.c1; c++)
          if (tileChanged(frames[k], r * cols + c)) {
            if (left < 0) left = c
            right = c
          }
        if (left > box.c0 + 2 && right >= box.c1) return true
      }
    return false
  }
  /**
   * Whether the notice was seen still before its going at frame `gone`: from `j`, the frame its appearance ended, two analysed
   * frames in a row with no change along its column touching its box.
   */
  const seenStill = (j: number, gone: number, box: TileBox): boolean => {
    let still = 0
    for (let k = j; k < gone; k++) {
      still = touching(k, box).some((g) => alongStack(g, box, box)) ? 0 : still + 1
      if (still >= 2) return true
    }
    return false
  }

  /**
   * A pushed stack's life (§6.13), from the push at frame `push` (`box`: the pushed toast's slot, `stack`: the slots
   * after the push, `slot`: one toast's height in rows, `slid`: whether the first toast slid in). Its column is followed
   * row of tiles by row: each row is empty, held (a toast is there) or in doubt (a toast there may have gone in a change
   * the look data cannot read). A row changes only on evidence that means one thing; a change that can mean two keeps the
   * cover. A row is held from the push or when a toast is seen coming into it, and emptied only when its toast is seen
   * going; any other change across a held row puts it in doubt. A change with the page across an empty row may have
   * brought a toast unseen: when the row is later seen holding or losing a toast nobody saw come, its cover starts at the
   * first such change within LIFE[1] before. A row held or in doubt is covered until it is emptied, at most LIFE[1] from
   * the last frame of the change that brought its toast (a toast in doubt may as well have stayed through the change that
   * put it in doubt). The stack is covered while a row is held or in doubt, over every row that was; it is
   * followed while one is, while a change with the page may still have brought a toast, and until LIFE[1] after the last
   * change that could have brought one; a row held or in doubt at the recording's end is covered to it. Returns the spans
   * in which some row may hold a toast, each covered over the stack's box, and the regions of its own changes in them.
   */
  const stackLife = (push: number, box: TileBox, stack: TileBox, slot: number, slid: boolean): { spans: [number, number][]; box: TileBox; keys: string[] } => {
    const width = box.c1 - box.c0 + 1
    /** Frame `k`'s changes of its own (of `mine`) in the stack's columns: each changed row's left and right columns. */
    interface Shot {
      k: number
      left: Map<number, number>
      right: Map<number, number>
    }
    const shot = (k: number, mine: TileBox[]): Shot => {
      const left = new Map<number, number>()
      const right = new Map<number, number>()
      for (let r = Math.max(0, Math.min(...mine.map((g) => g.r0))); r <= Math.min(rows - 1, Math.max(...mine.map((g) => g.r1))); r++)
        for (let col = box.c0; col <= box.c1; col++)
          if (tileChanged(frames[k], r * cols + col) && mine.some((g) => g.r0 <= r && r <= g.r1 && g.c0 <= col && col <= g.c1)) {
            if (!left.has(r)) left.set(r, col)
            right.set(r, col)
          }
      return { k, left, right }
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
    /**
     * The stack grows up (Windows' toasts above the taskbar, the newest at the bottom) or down (the newest at the top): a push's
     * change always reaches beyond the box, above it where the stack grows up.
     */
    const upward = stack.r0 < box.r0
    /**
     * Whether a track may be a toast sliding or moving: one frame alone (a toast appearing, vanishing or moving at once),
     * its left column changing (sliding), or its rows drifting by two or more (moving). A change in place (the same left
     * column and rows in every frame, a video) is no toast's.
     */
    const toastLike = (t: Track): boolean => {
      if (t.left.length === 1) return true
      const drifts = Math.max(...t.r0) - Math.min(...t.r0) >= 2 || Math.max(...t.r1) - Math.min(...t.r1) >= 2
      return drifts || t.left.some((c, i) => i > 0 && c !== t.left[i - 1])
    }

    const EMPTY = 0
    const HELD = 1
    const DOUBT = 2
    /**
     * Each row's toast: none, held (seen coming or moving there, and nothing since that could have taken it unseen) or in
     * doubt (it may have gone in a change the look data cannot read). For a held row or one in doubt: since when a toast
     * may be there (`from`) and when the last one may have come (`came`, the cap's clock).
     */
    const state = new Uint8Array(rows)
    const from = new Float64Array(rows)
    const came = new Float64Array(rows)
    /** Each row's changes with the page that may have brought a toast unseen (their first source times), and the last frame of them. */
    const pages: number[][] = Array.from({ length: rows }, () => [])
    const lastPage = new Int32Array(rows).fill(-2)
    /** The rows each frame changed with the page. */
    const pageRows = new Map<number, Set<number>>()
    const paged = (k: number, r0: number, r1: number): boolean => {
      const set = pageRows.get(k)
      if (set) for (let r = r0; r <= r1; r++) if (set.has(r)) return true
      return false
    }
    /** The spans in which some row may hold a toast, and the rows they were in. */
    const spans: [number, number][] = []
    let spanR0 = stack.r0
    let spanR1 = stack.r1
    const span = (a: number, b: number, r: number): void => {
      spans.push([a, b])
      spanR0 = Math.min(spanR0, r)
      spanR1 = Math.max(spanR1, r)
    }
    const here = (r: number): boolean => state[r] !== EMPTY
    const shown = startOf
    const at = (k: number): number => (k + 1 < n ? frames[k + 1].t : end)
    /** The first change with the page that may have brought to row `r` a toast showing at `t` (it shows LIFE[1] at most), or null. */
    const cameUnseen = (r: number, t: number): number | null => pages[r].find((p) => p >= t - LIFE[1]) ?? null
    /** The rows left in the run being closed, and when. */
    let leftNow = new Map<number, number>()
    /** When each row was last emptied by a going (-Infinity: never), and whether that going was taller than a toast. */
    const goneAt = new Float64Array(rows).fill(-Infinity)
    const tallGone = new Uint8Array(rows)
    /**
     * For a toast held since it appeared at once in rows a going emptied within LIFE[1] before (animations off), where it
     * appeared: its cover reaches back to that going, and where it is seen vanishing, outside the slot toasts come to, its
     * cover starts there.
     */
    const appeared = new Float64Array(rows).fill(NaN)
    /**
     * A toast row `r` may hold went by `t` (or moved away): its span ends. In a row holding none, one that came unseen is
     * covered from the first change with the page that may have brought it; with `back`, or from the going that emptied the
     * row within LIFE[1] before, the earlier (`back`: a toast seen going from rows none of which held one may have stayed
     * after that going).
     */
    const leave = (r: number, t: number, back = false): void => {
      leftNow.set(r, Math.max(leftNow.get(r) ?? t, t))
      if (here(r)) span(from[r], Math.max(from[r], t), r)
      else {
        const p = cameUnseen(r, t)
        const g = back && goneAt[r] >= t - LIFE[1] && goneAt[r] < t ? goneAt[r] : null
        const a = p !== null && g !== null ? Math.min(p, g) : (p ?? g)
        if (a !== null) span(a, t, r)
      }
      goneAt[r] = t
      tallGone[r] = 0
      appeared[r] = NaN
      state[r] = EMPTY
      pages[r] = []
    }
    /**
     * A toast went from rows lo..hi, each by its time in `when`. Two rows or more of which none held a toast: the toast seen
     * going was there since the going that emptied them (a change behind the see-through toasts, or a toast replaced or
     * redrawn in place in one frame, read as a going), so they are covered back to it.
     */
    const goes = (lo: number, hi: number, when: (r: number) => number): void => {
      let back = hi > lo
      for (let r = lo; r <= hi; r++) if (here(r)) back = false
      for (let r = lo; r <= hi; r++) leave(r, when(r), back)
      if (hi - lo + 1 > slot + 1) for (let r = lo; r <= hi; r++) tallGone[r] = 1
    }
    /**
     * A toast held in row `r` from `t` (its start unseen in a change with the page just before when `unseen`, or since
     * `gone`, a going that emptied the rows it moved in from, the earlier), come by `last` (its change's last frame: the
     * cap counts from it).
     */
    const hold = (r: number, t: number, unseen: boolean, last = t, gone: number | null = null): void => {
      if (!here(r)) {
        const p = unseen ? cameUnseen(r, t) : null
        from[r] = Math.min(p ?? t, gone ?? t)
      }
      state[r] = HELD
      came[r] = last
      pages[r] = []
    }
    /**
     * Row `r` in doubt: a toast there may have gone in a change ending at `t`, or (`newcomer`, that change's frame) one may
     * have come in it, covered from the first source frame the change can show in.
     */
    const doubt = (r: number, t: number, newcomer: number | null): void => {
      if (!here(r)) {
        from[r] = newcomer !== null ? (cameUnseen(r, frames[newcomer].t) ?? shown(newcomer)) : (cameUnseen(r, t) ?? t)
        came[r] = newcomer !== null ? frames[newcomer].t : t
      } else if (newcomer !== null) came[r] = frames[newcomer].t
      state[r] = DOUBT
      pages[r] = []
    }
    let box2 = stack
    /** The rows the stack may reach: STACK_HEIGHT of the frame from the slot new toasts come to. */
    const reach = Math.floor((STACK_HEIGHT * H) / tile)
    const colR0 = upward ? Math.max(0, stack.r1 - reach + 1) : stack.r0
    const colR1 = upward ? stack.r1 : Math.min(rows - 1, stack.r0 + reach - 1)
    /** Whether this PC slides its toasts in: the first one, or one in the push, showed as a strip at the edge narrower than the column. */
    let slides = slid
    /** The last frame of a change seen that could have brought a toast: changes with the page may bring one unseen up to LIFE[1] after it. */
    let lastCame = push
    /** The own regions of each frame (marked used, and covered by the stack's box, when in a span). */
    const mineAt = new Map<number, TileBox[]>()
    /** The first frame within SLIDE_S before frame `k` at which rows r0..r1 changed with the page, or -1. */
    const pageBefore = (k: number, r0: number, r1: number): number => {
      let first = -1
      for (let j = k - 1; j >= push && frames[k].t - frames[j].t <= SLIDE_S; j--) if (paged(j, r0, r1)) first = j
      return first
    }
    /** Whether rows r0..r1 changed with the page within SLIDE_S before frame `k`. */
    const afterPage = (k: number, r0: number, r1: number): boolean => pageBefore(k, r0, r1) >= 0
    /**
     * Reads a run of own changes (`list`, frames in a row with a change of the stack's own) row by row, from the rows its
     * toasts' tracks slide or move through (not a change in place). A row whose last change spans the column holds a
     * toast (one that moved in from rows holding none may have come unseen), unless the toast moving along the column
     * passed through it; a row whose change narrows from across the column to the right edge was left (a toast slid out);
     * a row changed across in one frame alone saw a toast appear, vanish or move at once (`oneFrame`); a strip at the edge
     * of an empty row that a change with the page cuts may be a toast starting to slide in. The push's run holds every row
     * it changes.
     */
    const closeRun = (list: Shot[], isPush: boolean): void => {
      if (isPush) {
        // The push: the toast moved to the slot beside and the next one took its slot; every row it changes is held.
        // A strip at the right edge narrower than the column: this PC slides its toasts, none ever appears at once.
        lastCame = list[list.length - 1].k
        for (const r of new Set(list.flatMap((s) => [...s.left.keys()]))) hold(r, shown(push), false, frames[lastCame].t)
        if (list.some((s) => [...s.left].some(([r, left]) => left > box.c0 + 2 && s.right.get(r)! >= box.c1 - 1))) slides = true
        return
      }
      leftNow = new Map()
      const across = (s: Shot, r: number): boolean => s.left.has(r) && s.left.get(r)! <= box.c0 + 1 && s.right.get(r)! >= box.c1 - 1
      const edge = (s: Shot, r: number): boolean => s.right.get(r)! >= box.c1
      const at$ = new Map(list.map((s) => [s.k, s]))
      /** The rows changed across the column around row `r` in shot `s` (one strip), or null. */
      const strip = (s: Shot | undefined, r: number): [number, number] | null => {
        if (!s || !across(s, r)) return null
        let a = r
        let b = r
        while (across(s, a - 1)) a--
        while (across(s, b + 1)) b++
        return [a, b]
      }
      /**
       * Whether a toast moved along the column passed through row `r`, its last change at frame `k`: in the next frame its
       * strip across the column is there a row or less up or down, without row `r` (a toast moves a row a frame at most).
       */
      const passed = (r: number, k: number): boolean => {
        const [a, b] = strip(at$.get(k), r)!
        const next = at$.get(k + 1)
        if (!next) return false
        for (const q of [a - 1, a, a + 1, b - 1, b, b + 1]) {
          const t = q === r ? null : strip(next, q)
          if (t && Math.abs(t[0] - a) <= 1 && Math.abs(t[1] - b) <= 1 && (r < t[0] || r > t[1])) return true
        }
        return false
      }
      const before = Uint8Array.from(state)
      /** Whether the toast across the column at shot `s` around row `r` was already in the stack: a row of its strip held one or was in doubt before the run. */
      const fromHere = (s: Shot, r: number): boolean => {
        const st = strip(s, r)
        if (st) for (let q = st[0]; q <= st[1]; q++) if (before[q] !== EMPTY) return true
        return false
      }
      /**
       * The earliest going within LIFE[1] before `t` that emptied a row of that toast's strip at shot `s` around row `r`, the
       * row changing across from the run's first shot (the toast was there before the run, not slid in within it), or null.
       */
      const goneUnder = (s: Shot, r: number, t: number): number | null => {
        const st = strip(s, r)
        let g: number | null = null
        if (st) for (let q = st[0]; q <= st[1]; q++) if (across(list[0], q) && goneAt[q] >= t - LIFE[1] && goneAt[q] < t) g = Math.min(g ?? goneAt[q], goneAt[q])
        return g
      }
      const moving = new Set<number>()
      for (const t of tracksOf(list)) if (toastLike(t)) for (let r = Math.min(...t.r0); r <= Math.max(...t.r1); r++) moving.add(r)
      /** Rows changed across in one frame alone, by frame; rows a toast slid out of, and when. */
      const once = new Map<number, number[]>()
      const slidOut = new Map<number, number>()
      for (const r of [...new Set(list.flatMap((s) => [...s.left.keys()]))]) {
        const cs = list.filter((s) => s.left.has(r))
        const last = cs[cs.length - 1]
        const k = last.k
        if (moving.has(r) && cs.length === 1 && across(last, r)) once.set(k, [...(once.get(k) ?? []), r])
        else if (moving.has(r) && across(last, r)) {
          if (passed(r, k)) leave(r, at(k))
          else {
            // A toast there at the end (slid in, moved in, or out and back in). It may have come unseen in a change with the
            // page before: when it was there across the column from its first change (it moved), or its slide-in shows late.
            // A toast that moved in from rows holding none may have come there unseen, or stayed there after a going that
            // emptied them (a misread going: covered back to it); one whose slide-in starts right after a change with the page
            // started in it.
            if (!here(r)) lastCame = Math.max(lastCame, k)
            const p = pageBefore(cs[0].k, r, r)
            const unseen = across(cs[0], r) && !fromHere(cs[0], r)
            hold(r, p >= 0 ? shown(p) : shown(cs[0].k), unseen, frames[k].t, unseen ? goneUnder(cs[0], r, shown(cs[0].k)) : null)
          }
        } else if (edge(last, r) && !across(last, r) && cs.some((s) => across(s, r))) {
          // Narrowing to the edge from its last change across: a toast slid out, gone (by the end of its slide when a change
          // with the page right after hides the rest).
          const from = cs.find((s) => across(s, r))!.k
          slidOut.set(r, paged(k + 1, r, r) ? Math.max(at(k), Math.min(end, frames[from].t + SLIDE_S)) : at(k))
        } else if (!here(r) && edge(last, r) && paged(k + 1, r, r) && frames[k].t <= frames[lastCame].t + LIFE[1]) {
          // A strip at the edge cut by a change with the page: maybe a toast starting to slide in, the rest hidden in it.
          pages[r].push(shown(cs[0].k))
        }
      }
      const outRows = [...slidOut.keys()].sort((a, b) => a - b)
      for (let a = 0; a < outRows.length; ) {
        let b = a
        while (b + 1 < outRows.length && outRows[b + 1] === outRows[b] + 1) b++
        goes(outRows[a], outRows[b], (r) => slidOut.get(r)!)
        a = b + 1
      }
      // Over the column's rows only, and two rows or more (a toast spans at least two rows of tiles); a lone row is the edge
      // of a toast going or moving (its shadow): a toast held there has left it.
      for (const [k, all] of once) {
        const rs = all.filter((r) => r >= colR0 && r <= colR1).sort((a, b) => a - b)
        for (let a = 0; a < rs.length; ) {
          let b = a
          while (b + 1 < rs.length && rs[b + 1] === rs[b] + 1) b++
          if (b > a) oneFrame(k, rs[a], rs[b])
          else if (here(rs[a])) leave(rs[a], at(k))
          else leftNow.set(rs[a], at(k))
          a = b + 1
        }
      }
      // A strip at the edge a toast high right after a change with the page, in one frame or moving right: the end of a
      // slide-out hidden in it, so the toast in doubt there, or one that came unseen, went. A smaller one (a control), or
      // one staying put (a scroll bar thumb), is only one more change that may be the going.
      for (const s of list) {
        const rs = [...s.left.keys()].filter((r) => !across(s, r) && edge(s, r)).sort((a, b) => a - b)
        for (let a = 0; a < rs.length; ) {
          let b = a
          while (b + 1 < rs.length && rs[b + 1] === rs[b] + 1) b++
          if (b - a + 1 >= slot && afterPage(s.k, rs[a], rs[b]))
            for (let r = rs[a]; r <= rs[b]; r++) {
              const cs = list.filter((x) => x.left.has(r))
              const last = cs[cs.length - 1]
              if ((state[r] === DOUBT || pages[r].length) && (cs.length === 1 || last.left.get(r)! > cs[0].left.get(r)!)) leave(r, at(last.k))
            }
          a = b + 1
        }
      }
      // A single row left right after the rows a toast left in this run, on the side new toasts come from, is the row
      // that toast swept when it last moved along the column (its box before the move's last frame), and leaves with it.
      for (let r = 0; r < rows; ) {
        if (!here(r)) {
          r++
          continue
        }
        let b = r
        while (b + 1 < rows && here(b + 1)) b++
        const t = leftNow.get(upward ? r - 1 : b + 1)
        if (b === r && t !== undefined && !here(upward ? r + 1 : r - 1)) leave(r, t)
        r = b + 1
      }
    }
    /** Rows lo..hi changed across the column in frame `k` alone. */
    const oneFrame = (k: number, lo: number, hi: number): void => {
      // Rows none of which holds a toast, that a going taller than a toast emptied within LIFE[1] before: a toast that stayed
      // after that going may be what vanishes now (animations off), so they are covered back to it.
      let any = false
      for (let r = lo; r <= hi; r++) if (here(r)) any = true
      if (!any) for (let r = lo; r <= hi; r++) if (tallGone[r] && goneAt[r] >= at(k) - LIFE[1] && goneAt[r] < at(k)) span(goneAt[r], at(k), r)
      // Next to a change with the page that may hide the rest of it (the end or the start of a slide), a toast may have
      // gone or come. Elsewhere, where toasts slide, it is toasts going (clicked or closed).
      if (afterPage(k, lo, hi) || paged(k + 1, lo, hi)) {
        for (let r = lo; r <= hi; r++) doubt(r, at(k), k)
        lastCame = Math.max(lastCame, k)
        return
      }
      if (slides) {
        goes(lo, hi, () => at(k))
        return
      }
      // Its inner rows say what was there (an end row may be shared with the toast beside).
      const i0 = hi - lo >= 2 ? lo + 1 : lo
      const i1 = hi - lo >= 2 ? hi - 1 : hi
      let held = 0
      let none = 0
      let unsure = 0
      let heldAt = 0
      let noneAt = 0
      for (let r = i0; r <= i1; r++) {
        if (state[r] === HELD) {
          held++
          heldAt += r
        } else if (state[r] === EMPTY && !pages[r].length) {
          none++
          noneAt += r
        } else unsure++
      }
      if (!unsure && !none) {
        // Held rows: a toast vanishing (a slot high), or two slots at once (a close-up with animations off, or a taller
        // toast vanishing: in doubt).
        if (hi - lo + 1 <= slot + 1) {
          // A toast vanishing. In the slot toasts come to, one read as appearing into rows a going emptied may as well have
          // been the newer toast of one replaced in its slot at once going, and its vanishing a newer toast appearing at once
          // (§6.13): in doubt both ways, its cover kept back to that going. Elsewhere no toast appears at once: it is taken to
          // have appeared where it was read appearing, and its cover starts there.
          let replaced = false
          for (let r = lo; r <= hi; r++) if (state[r] === HELD && !Number.isNaN(appeared[r])) replaced = true
          if (replaced && (upward ? hi >= box.r1 - 1 : lo <= box.r0 + 1)) {
            for (let r = lo; r <= hi; r++) doubt(r, at(k), k)
            lastCame = Math.max(lastCame, k)
          } else {
            for (let r = lo; r <= hi; r++) if (state[r] === HELD && !Number.isNaN(appeared[r])) from[r] = appeared[r]
            goes(lo, hi, () => at(k))
          }
        } else for (let r = lo; r <= hi; r++) doubt(r, at(k), null)
      } else if (!unsure && held && (upward ? noneAt / none > heldAt / held : noneAt / none < heldAt / held)) {
        // Held rows and empty ones where new toasts come: a toast dropping into the slot one closed below it left
        // (closing up with animations off): the empty rows are held, the held ones left.
        for (let r = lo; r <= hi; r++) {
          if (state[r] === HELD) leave(r, at(k))
          else hold(r, shown(k), false, frames[k].t)
        }
      } else if (!unsure) {
        // Into empty rows, or held and empty ones beyond them: a toast appearing (and the toasts there moving up a slot:
        // a push with animations off). In rows a going emptied within LIFE[1] before, it may be a toast going instead, one
        // that stayed after that going (replaced or redrawn in its slot at once, read as vanishing): covered back to that
        // going.
        for (let r = lo; r <= hi; r++) {
          const g = state[r] === EMPTY && goneAt[r] >= at(k) - LIFE[1] && goneAt[r] < at(k) ? goneAt[r] : null
          hold(r, shown(k), false, frames[k].t, g)
          if (g !== null) appeared[r] = shown(k)
        }
        lastCame = Math.max(lastCame, k)
      } else if (upward ? hi >= box.r1 - 1 : lo <= box.r0 + 1) {
        // Rows in doubt, or a change with the page may have brought a toast to, in the slot new toasts come to: a toast
        // may have gone, or come.
        for (let r = lo; r <= hi; r++) doubt(r, at(k), k)
        lastCame = Math.max(lastCame, k)
      } else goes(lo, hi, () => at(k))
    }
    let list: Shot[] = []
    let start = -1
    let stop = n
    /**
     * Own changes in analysed frames at most two apart (a video repeats a frame now and then) are a stretch. One going on for
     * more than LIFE[0] is no toast sliding or moving (each takes SLIDE_S at most): its runs are dropped unread, the push's
     * excepted, and its changes count as changes with the page until it ends.
     */
    let long = false
    /** The last frame with an own change, and the first of its stretch. */
    let lastOwn = -1
    let stretch = -1
    /** The stretch's runs, read in order when it ends or a change with the page comes, dropped when it goes long. */
    let waiting: Shot[][] = []
    const flush = (): void => {
      for (const w of waiting) closeRun(w, false)
      waiting = []
    }
    for (let k = push; k < n; k++) {
      const now = frames[k].t
      // Caps: a toast held or in doubt shows LIFE[1] after it came at most (one in doubt may as well have stayed through the
      // change that put it in doubt: a toast clicked open with the page and one staying through it look the same).
      let held = false
      let pending = false
      for (let r = 0; r < rows; r++) {
        if (here(r) && came[r] + LIFE[1] <= now) {
          span(from[r], came[r] + LIFE[1], r)
          state[r] = EMPTY
        }
        while (pages[r].length && pages[r][0] + LIFE[1] <= now) pages[r].shift()
        if (here(r)) held = true
        if (pages[r].length) pending = true
      }
      if (!held && !pending && !list.length && !waiting.length && now > frames[lastCame].t + LIFE[1]) {
        stop = k
        break
      }
      const column = { c0: box.c0, r0: Math.min(colR0, box2.r0), c1: box.c1, r1: Math.max(colR1, box2.r1) }
      const over = touching(k, column)
      const own0 = over.filter((g) => alongStack(g, box, box2))
      if (own0.length) {
        if (lastOwn < 0 || k - lastOwn > 2) stretch = k
        lastOwn = k
      }
      const recur = lastOwn >= 0 && k - lastOwn <= 2
      if (!recur) long = false
      else if (!long && now - frames[stretch].t > LIFE[0]) {
        long = true
        waiting = []
        if (start !== push) list = []
      }
      const mine = long ? [] : own0
      const others = over.filter((g) => !mine.includes(g))
      // The rows of the column this frame changes across with the page (regions not its own).
      const withPage: number[] = []
      if (others.length)
        for (let r = column.r0; r <= column.r1; r++) {
          let c = 0
          for (let col = box.c0; col <= box.c1; col++) if (tileChanged(frames[k], r * cols + col) && others.some((g) => g.r0 <= r && r <= g.r1 && g.c0 <= col && col <= g.c1)) c++
          if (c >= ACROSS * width) withPage.push(r)
        }
      if (withPage.length) pageRows.set(k, new Set(withPage))
      // A run of own changes ends at a frame without one. It waits until its stretch ends, or is read before a change with
      // the page counts; the push's is read at once.
      if (!mine.length && list.length) {
        if (start === push) closeRun(list, true)
        else waiting.push(list)
        list = []
      }
      if (waiting.length && (withPage.length > 0 || !recur)) flush()
      for (const r of withPage) {
        // A change with the page across a row: a toast there may have gone, one may have come.
        if (state[r] === HELD) state[r] = DOUBT
        if (lastPage[r] !== k - 1 && now <= frames[lastCame].t + LIFE[1]) pages[r].push(shown(k))
        lastPage[r] = k
      }
      if (!mine.length) continue
      if (!list.length) start = k
      mineAt.set(k, mine)
      for (const g of mine) box2 = joined(box2, g)
      list.push(shot(k, mine))
    }
    if (list.length && stop === n) {
      if (start === push) closeRun(list, true)
      else waiting.push(list)
    }
    if (stop === n) flush()
    // At the recording's end a toast held or in doubt may still be there.
    if (stop === n) for (let r = 0; r < rows; r++) if (here(r)) span(from[r], end, r)
    spans.sort((a, b) => a[0] - b[0])
    const merged: [number, number][] = []
    for (const s of spans) {
      const last = merged[merged.length - 1]
      if (last && s[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], s[1])
      else merged.push([s[0], s[1]])
    }
    // Its box: the rows that may have held a toast, and its own changes while it may hold one (not the corner's after it).
    const keys: string[] = []
    let covered: TileBox = { c0: stack.c0, r0: spanR0, c1: stack.c1, r1: spanR1 }
    for (const [k, gs] of mineAt)
      if (merged.some(([a, b]) => frames[k].t >= a - 1e-9 && frames[k].t < b))
        for (const g of gs) {
          keys.push(`${k}:${g.c0}:${g.r0}`)
          covered = joined(covered, g)
        }
    return { spans: merged, box: covered, keys }
  }

  /**
   * An appearance's slide-in from analysed frame `i`, its first region `tb`: the next frames' regions that touch its box (by a
   * tile), within SLIDE_S and until a frame has none. Its box, the frame after it, and the keys of the regions it took.
   */
  const slideIn = (i: number, tb: TileBox): { box: TileBox; j: number; slid: string[] } => {
    let box = tb
    let j = i + 1
    const slid: string[] = []
    for (; j < n && frames[j].t - frames[i].t <= SLIDE_S; j++) {
      const grow = regionsAt(look, j)
        .map(toTiles)
        .filter((g) => g.c0 <= box.c1 + 1 && box.c0 <= g.c1 + 1 && g.r0 <= box.r1 + 1 && box.r0 <= g.r1 + 1)
      if (!grow.length) break
      for (const g of grow) {
        slid.push(`${j}:${g.c0}:${g.r0}`)
        box = joined(box, g)
      }
    }
    return { box, j, slid }
  }

  const found: Notice[] = []
  const used = new Set<string>()
  // The regions of a notice's going in one frame: read both ways (it went, or something appeared in its place at once).
  const twice = new Set<string>()
  // The regions of a going right after a change across its box by regions not its own (the page, a toast sliding in): read
  // both ways (it went, or a toast arrived whose start that change hid).
  const hid = new Set<string>()
  // The regions of a going that may be a toast appearing at once over fewer of its box's rows (tried as appearances).
  const sudden = new Set<string>()
  for (let i = 1; i < n; i++) {
    for (const region of regionsAt(look, i)) {
      const tb = toTiles(region)
      const key = `${i}:${tb.c0}:${tb.r0}`
      if (used.has(key)) continue
      // A second reading of such a going: it takes its own going only if it is a notice.
      const again = twice.has(key)
      const after = hid.has(key)
      // A reading in doubt: such a second reading, or a toast appearing at once as a notice goes.
      const doubt = again || after || sudden.has(key)
      // Appears from still surroundings, rectangular.
      if (count(i, tb) < FILL * tilesOf(tb)) continue
      const around = ring(tb)
      if (count(i, around) - count(i, tb) > 0) continue
      // Sliding in: the next frames' regions that touch it, within half a second, are the same appearance; the regions of its
      // sliding in are never an appearance of their own once it is found.
      const { box, j, slid } = slideIn(i, tb)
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
      // Two toasts slid in together when the appearance grew from a first strip at the frame's right edge by half its height.
      const two = tb.c1 >= cols - 2 && 2 * (tb.r0 - box.r0 + box.r1 - tb.r1) >= tb.r1 - tb.r0 + 1
      const slot = two ? tb.r1 - tb.r0 + 1 : box.r1 - box.r0 + 1
      let stack = gone >= 0 ? pushOf(gone, box, slot, j) : null
      if (stack && !settles(gone, box) && !slidesIn(gone, box)) stack = null
      if (stack) {
        // Pushed: the toast moved to the slot beside and the next one took its slot; neither went. The stack is covered
        // over every slot it reaches, from the push while its column may hold a toast.
        const life = stackLife(gone, box, stack, slot, tb.c0 > box.c0 + 2 && tb.c1 >= cols - 2)
        const last = life.spans.length ? life.spans[life.spans.length - 1][1] : startOf(gone)
        if (last - frames[i].t < LIFE[0]) continue
        for (let k2 = i; k2 < j; k2++) used.add(`${k2}:${box.c0}:${box.r0}`)
        for (const s of slid) used.add(s)
        for (const key of life.keys) used.add(key)
        // The changes in the notice's box within SLIDE_S before the push shows are the push's (the next toast's first strip,
        // seen that early when a change with the page hides the move, or a toast that came into the slot less than a slide
        // before the next one pushed it): never a notice of their own, and the stack is covered from them.
        let first = gone
        for (let k2 = gone - 1; k2 > i && frames[gone].t - frames[k2].t <= SLIDE_S; k2--)
          for (const g of touching(k2, box)) {
            used.add(`${k2}:${g.c0}:${g.r0}`)
            first = k2
          }
        if (life.spans.length) life.spans[0][0] = Math.min(life.spans[0][0], startOf(first))
        // The first toast's notice ends where the stack's cover starts, so the two never overlap (no union of them). A reading in
        // doubt (the change it was read from may be a going and nothing more) ends at most LIFE[1] after it starts, as a toast
        // in doubt in a stack does; the stack is covered from the push all the same.
        const to = life.spans.length ? life.spans[0][0] : startOf(gone)
        found.push({ start: startOf(i), end: doubt ? Math.min(to, frames[i].t + LIFE[1]) : to, box: px, stacked: false })
        for (const [a, b] of life.spans) found.push({ start: a, end: b, box: boxOf(life.box), stacked: false })
        continue
      }
      // Sliding out: the frames of half a second after it starts going. Its going is never an appearance, but a toast
      // arriving in its box then is no part of it, and is tried as an appearance of its own: one sliding in (a strip at the
      // frame's right edge that the next frames widen leftward by more than two tiles), or one appearing at once over fewer
      // of its rows (more than a tile fewer: a toast over a taller pop-up), the next frames changing it further or not, with
      // its top row in the box unless the box is a reading in doubt (a window reaching above a pop-up is one opening over
      // it; a reading in doubt may be no window, as a strip left by a pop-up sliding down out of view).
      const spans = (g: TileBox): boolean => g.r0 <= box.r0 + 1 && g.r1 >= box.r1 - 1
      const slides = (k: number, g: TileBox): boolean => g.c1 >= cols - 2 && slideIn(k, g).box.c0 < g.c0 - 2
      let last = gone
      if (gone >= 0) for (let k = gone + 1; k < n && frames[k].t - frames[gone].t <= SLIDE_S && ownCount(k, box) > 0; k++) last = k
      const seen = gone >= 0 && seenStill(j, gone, box)
      // A going right after a change across the box by regions not its own (80% of its tiles within half a second before:
      // the page, or the next toast sliding in) may be a toast arriving whose start that change hid: it is read both ways,
      // whether what went was a notice or not and whether the box is quiet after it or not.
      let hidden = false
      for (let k = gone - 1; gone >= 0 && k > j && frames[gone].t - frames[k].t <= SLIDE_S; k--)
        if (count(k, box) - ownCount(k, box) >= ACROSS * total) hidden = true
      // An arrival is tried only when the box is quiet again within half a second: one that goes on changing after it is
      // tried there as an appearance, as it always was.
      const quiet = gone >= 0 && (last + 1 >= n || ownCount(last + 1, box) === 0)
      const life = (gone < 0 ? end : frames[gone].t) - frames[i].t
      const notice = life >= LIFE[0] && life <= LIFE[1] && (!again || (gone >= 0 && touching(gone, box).every((g) => !spans(g))))
      if (gone >= 0 && (!(again || after) || notice))
        for (let k = gone; k <= last; k++)
          for (const g of touching(k, box)) {
            const kg = `${k}:${g.c0}:${g.r0}`
            if (seen && quiet && slides(k, g)) continue
            if (seen && quiet && !spans(g) && (g.r0 >= box.r0 || doubt)) {
              sudden.add(kg)
              continue
            }
            if (seen && notice && !again && last === gone) {
              twice.add(kg)
              continue
            }
            if (seen && !again && hidden) {
              hid.add(kg)
              continue
            }
            used.add(kg)
          }
      const until = gone < 0 ? end : last + 1 < n ? frames[last + 1].t : end
      if (!notice) continue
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
