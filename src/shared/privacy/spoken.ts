/**
 * Secrets said aloud in every text made from captions (docs/design/auto-blur.md §7.3-7.5): the
 * spoken forms of the private bleeps, taken from each hit's own words (never from the padded span),
 * the masking of those forms, and privateView, the project as it is drawn and as it leaves Flown.
 * Pure; memoised per transcript and bleeps arrays and per project object.
 */
import type { Bleep, CaptionSegment, CaptionWord, Project } from '../types'
import { isPrivateBleep, privateGroupOf, privateKindOf } from './coverData'
import { digitRuns, edgesOf, MAX_RULE_DIGITS, runForms, runsNear, variantsOf, wordsInTime, type DigitRun } from './detect/saidDigits'
import { SAID_ADDRESS_SEPARATORS, SAID_AT, SAID_DOT } from './detect/tables'

export interface SpokenForms {
  /** Word and phrase forms, matched on word boundaries and case-insensitively. */
  readonly phrases: readonly string[]
  /** Digit forms with their usual written groupings, matched on the digit view. */
  readonly digits: readonly string[]
}

/** The widening a bleep got around its words: 0.05 s, or 0.15 s for estimated times (§7.2). */
const WIDEN = 0.05
const WIDEN_ESTIMATED = 0.15

/** A digit in any of five scripts (Latin, Bangla, Devanagari, Arabic-Indic, Extended Arabic-Indic) as 0-9, or -1. */
function digitOf(ch: string): number {
  const c = ch.codePointAt(0) ?? 0
  if (c >= 0x30 && c <= 0x39) return c - 0x30
  for (const zero of [0x09e6, 0x0966, 0x0660, 0x06f0]) if (c >= zero && c <= zero + 9) return c - zero
  return -1
}

/** A word without the punctuation and symbols around it, NFC (vowel signs and the nukta kept). */
const bare = (w: string): string => w.normalize('NFC').replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '')

/**
 * A digit string with its grouping in fours (and the string alone), spaced and dashed. maskPrivate compares the digits
 * only, so a typed copy in any grouping is masked; the fours are the form a card is written in.
 */
function groupings(digits: string): string[] {
  if (digits.length % 4) return [digits]
  const fours = Array.from({ length: digits.length / 4 }, (_v, k) => digits.slice(4 * k, 4 * k + 4))
  return [...new Set([digits, fours.join(' '), fours.join('-')])]
}

/**
 * How a word said in an address is written, in its name as in its domain: the separator words ("dot" ".",
 * "underscore" "_", "dash" or "hyphen" "-"), and a top-level domain said in Bangla script in Latin letters (কম "com").
 */
const ADDRESS_WRITTEN: ReadonlyMap<string, string> = new Map([
  ...SAID_ADDRESS_SEPARATORS,
  ...[['কম', 'com'], ['নেট', 'net'], ['অর্গ', 'org']].map(([w, x]): [string, string] => [w.normalize('NFC'), x])
])
const writtenInAddress = (w: string): string => ADDRESS_WRITTEN.get(w.toLowerCase()) ?? w

/**
 * The words of an address's name as written, each number said in words written in digits as the spoken rules read it
 * ("john eighty five": "john85", "double seven": "77").
 */
function nameInDigits(name: readonly string[]): string {
  const numbers = digitRuns(name.map((text, i) => ({ text, start: i, end: i + 0.5 }))).flatMap((r) => r.spans.map((span, k) => ({ span, digits: r.tokens[k] })))
  let out = ''
  for (let i = 0; i < name.length; i++) {
    const n = numbers.find(({ span: [a, b] }) => a <= i && i <= b)
    if (!n) out += writtenInAddress(name[i])
    else if (n.span[0] === i) out += n.digits
  }
  return out
}

/**
 * An address said aloud ("jane dot doe at example dot com") as it may be written ("jane.doe@example.com"), or none. The
 * words cannot tell where its name starts ("you can reach me on jsmith at …": "onjsmith" is a name too), so it is given
 * from each of its name words (the hit holds 4 at most; a separator word starts none), each with its number words as
 * said and in digits ("john85@gmail.com"): 8 forms at most.
 */
function saidAddresses(words: readonly string[]): string[] {
  const ws = words.map((w) => bare(w))
  if (ws.length === 1 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ws[0])) return [ws[0]]
  const at = ws.findIndex((w) => SAID_AT.has(w.toLowerCase()))
  if (at <= 0) return []
  // "at the rate"
  const skip = ws[at + 1]?.toLowerCase() === 'the' && ws[at + 2]?.toLowerCase() === 'rate' ? 3 : 1
  const domain = ws.slice(at + skip)
  // Its domain said with "dot", or written as one word ("john at gmail.com").
  if (!domain.length || !domain.some((w) => SAID_DOT.has(w.toLowerCase()) || w.includes('.'))) return []
  const host = domain.map(writtenInAddress).join('')
  const dot = host.indexOf('.')
  if (dot <= 0 || host.endsWith('.')) return []
  const out = new Set<string>()
  for (let s = 0; s < at; s++) {
    if (SAID_ADDRESS_SEPARATORS.has(ws[s].toLowerCase())) continue
    const name = ws.slice(s, at)
    out.add(`${name.map(writtenInAddress).join('')}@${host}`)
    out.add(`${nameInDigits(name)}@${host}`)
  }
  return [...out]
}

/** A caption word is one of a private bleep's own words when its middle lies inside the bleep shrunk back by its widening. */
const ownWord = (bleep: Bleep, w: CaptionWord): boolean => {
  const shrink = w.estimated ? WIDEN_ESTIMATED : WIDEN
  const mid = (w.start + w.end) / 2
  return mid >= bleep.start + shrink - 1e-9 && mid <= bleep.end - shrink + 1e-9
}

const NO_FORMS: SpokenForms = Object.freeze({ phrases: Object.freeze([]), digits: Object.freeze([]) })
const formsCache = new WeakMap<readonly Bleep[], { segments: readonly CaptionSegment[]; forms: SpokenForms | null }>()

interface Words {
  /** The caption words in time order, as the rules read them. */
  words: CaptionWord[]
  /** The indices of the words that start a caption. */
  starts: Set<number>
  /** The indices of the words by their middles, or null when the words are in that order already (as they usually are). */
  byMid: number[] | null
}
const middle = (w: CaptionWord): number => (w.start + w.end) / 2
/** The caption words, once per segments array. */
const wordsCache = new WeakMap<readonly CaptionSegment[], Words>()
function wordsOf(transcript: Project['transcript']): Words {
  const segments = transcript?.segments ?? []
  const hit = wordsCache.get(segments)
  if (hit) return hit
  const { words, starts } = wordsInTime(transcript)
  let inOrder = true
  for (let i = 1; i < words.length && inOrder; i++) inOrder = middle(words[i]) >= middle(words[i - 1])
  const byMid = inOrder ? null : words.map((w, i) => ({ mid: middle(w), i })).sort((a, b) => a.mid - b.mid).map(({ i }) => i)
  const out = { words, starts, byMid }
  wordsCache.set(segments, out)
  return out
}

/**
 * The spoken forms of the project's private bleeps (§7.3), once per transcript and bleeps arrays, or
 * null without private bleeps. The caption words are read in time order as the rules read them (guessed
 * times where a caption has none). Each saying of a group gives its forms: its own words that follow one
 * another in the captions, across its bleeps (a number said across two captions is one saying), and
 * parted by any word between them ("my PIN is 48 29. Again, 48 29." is two). A saying of a number gives
 * the digit forms of the run it was said in, as the rules read it (runForms: its digits and every reading
 * of it), with their usual written groupings, never its number words; an address said aloud gives it as
 * it may be written (saidAddresses), any other hit the whole phrase as written and folded, and a password
 * also the digit forms of its runs of four digits or more.
 */
export function spokenForms(project: Pick<Project, 'transcript' | 'bleeps'>): SpokenForms | null {
  const bleeps = project.bleeps
  if (!bleeps?.length || !bleeps.some(isPrivateBleep)) return null
  const segments = project.transcript?.segments ?? []
  const hit = formsCache.get(bleeps)
  if (hit && hit.segments === segments) return hit.forms
  const groups = new Map<string, Bleep[]>()
  let lone = 0
  for (const b of bleeps) {
    if (!isPrivateBleep(b)) continue
    const key = privateGroupOf(b) ?? `#${lone++}`
    groups.set(key, [...(groups.get(key) ?? []), b])
  }
  // The words in time order as the rules read them, and the words by their middles.
  const { words, starts, byMid } = wordsOf(project.transcript)
  /** The runs of digits that hold the words `said` (runsNear: read from the words around them only). */
  const runsOf = (said: readonly number[]): DigitRun[] => {
    const runs: DigitRun[] = []
    for (const i of said) if (!runs.some((r) => i >= r.first && i <= r.last)) runs.push(...runsNear(words, starts, i).filter((r) => i >= r.first && i <= r.last))
    return runs
  }
  /** The k-th word by its middle. */
  const nth = (k: number): number => (byMid ? byMid[k] : k)
  const ownOf = (b: Bleep): number[] => {
    let lo = 0
    let hi = words.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (middle(words[nth(m)]) < b.start) lo = m + 1
      else hi = m
    }
    const out: number[] = []
    for (let k = lo; k < words.length && middle(words[nth(k)]) <= b.end; k++) if (ownWord(b, words[nth(k)])) out.push(nth(k))
    return out
  }
  const phrases = new Set<string>()
  const digits = new Set<string>()
  for (const list of groups.values()) {
    const own = [...new Set(list.flatMap(ownOf))].sort((a, b) => a - b)
    // A code said again is its digits each time, never one number of both sayings: read as one, "my PIN is 48 29.
    // Again, 48 29." gave 48294829, and "4829" typed went unmasked once both sayings were bleeped.
    const sayings: number[][] = []
    for (const i of own) {
      const last = sayings[sayings.length - 1]
      if (last && i - last[last.length - 1] <= 1) last.push(i)
      else sayings.push([i])
    }
    const kind = privateKindOf(list[0])
    for (const saying of sayings) {
      const said = saying.filter((i) => bare(words[i].text))
      const texts = said.map((i) => words[i].text)
      if (!texts.length) continue
      // A number is read in the run it was said in, as the spoken rules read it (fillers, "oh", "double", every
      // language's number words), so every number they find has its digits; and every other reading of the run, so a
      // typed copy is masked however the number reads ("Four. Eight. Two. Nine. Two more steps" gives 48292 and 4829).
      // A password's runs of four digits or more give their digit forms beside its phrase ("the password is 4829 1357"),
      // a short number in it none ("hunter two").
      const password = kind === 'password'
      const runs = kind === 'email' || kind === 'name' ? [] : runsOf(said)
      if (runs.length) {
        // Every way the run reads (variantsOf: its pairs as one number or as two).
        for (const r of runs.flatMap(variantsOf)) {
          // The tokens of the run the saying holds a word of.
          const held = r.spans.flatMap(([a, b], k) => (said.some((i) => i >= a && i <= b) ? [k] : []))
          if (!held.length) continue
          for (const d of runForms(r, held[0], held[held.length - 1])) if (!password || d.length >= 4) for (const g of groupings(d)) digits.add(g)
        }
        if (!password) continue
      }
      const addresses = kind === 'email' || texts.length === 1 ? saidAddresses(texts) : []
      for (const a of addresses) phrases.add(a)
      if (addresses.length && kind === 'email' && texts.length > 1) {
        phrases.add(texts.join(' '))
        continue
      }
      phrases.add(texts.join(' '))
      const folded = texts.map((w) => bare(w)).join(' ')
      if (folded) phrases.add(folded)
    }
  }
  const forms: SpokenForms = phrases.size || digits.size ? Object.freeze({ phrases: Object.freeze([...phrases]), digits: Object.freeze([...digits]) }) : NO_FORMS
  formsCache.set(bleeps, { segments, forms })
  return forms
}

/** `text` with '•' for each letter and digit (marks dropped with their letter), spaces and punctuation kept. */
export function maskChars(text: string): string {
  return text.replace(/[\p{L}\p{N}][\p{M}]*/gu, '•').replace(/\p{M}/gu, '')
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
interface Matcher {
  phrase: RegExp | null
  digits: ReadonlySet<string>
  short: ReadonlySet<string>
  /**
   * Each digit form with a country code of one to three digits replaced by a trunk 0, of 8 digits or more: a phone said
   * with its country code as it is written at home ("8801712345678" said, "01712345678" typed).
   */
  national: ReadonlySet<string>
}
const compiled = new WeakMap<SpokenForms, Matcher>()

/** The shortest national number a trunk 0 is read for (§7.3): a trunk 0 and seven digits. */
const NATIONAL_DIGITS = 8

function matcherOf(forms: SpokenForms): Matcher {
  const hit = compiled.get(forms)
  if (hit) return hit
  const alternatives = [...forms.phrases]
    .filter((p) => p.trim())
    .sort((a, b) => b.length - a.length)
    .map((p) =>
      p
        .trim()
        .split(/\s+/)
        .map((w) => escape(w.normalize('NFC')))
        .join('\\s+')
    )
  // Word and phrase forms on word boundaries only: never inside a longer word ("weight", "fourteen").
  const phrase = alternatives.length ? new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}\\p{M}])`, 'giu') : null
  const digits = new Set<string>()
  const short = new Set<string>()
  const national = new Set<string>()
  for (const d of forms.digits) {
    let only = ''
    for (const ch of d) if (digitOf(ch) >= 0) only += String(digitOf(ch))
    if (!only) continue
    if (only.length < 4) short.add(only)
    else digits.add(only)
    for (let cc = 1; cc <= 3; cc++) if (only.length - cc + 1 >= NATIONAL_DIGITS) national.add(`0${only.slice(cc)}`)
  }
  const m = { phrase, digits, short, national }
  compiled.set(forms, m)
  return m
}

/** A space, a dash or a no-break space between the digits of one number. */
const SEP = /^[\s \-‐‑‒–—]$/u
/** Those, brackets or a dot between the digits of a number written as a phone number is ("(213) 373-4253", "213.373.4253"). */
const SEP_WRITTEN = /^[\s \-‐‑‒–—().]$/u

/**
 * The end of the run of digits from `i` and its digits (§7.3): digits joined by at most `gap` separators (`sep`)
 * between each, and how many of the joins hold a dot.
 */
function runFrom(chars: readonly string[], i: number, sep: RegExp, gap: number, dots: boolean): { end: number; digits: string; dotJoins: number } {
  let end = i + 1
  let digits = String(digitOf(chars[i]))
  let dotJoins = 0
  for (;;) {
    let k = end
    let dot = false
    while (k < chars.length && k - end < gap && sep.test(chars[k]) && (dots || chars[k] !== '.')) dot = chars[k++] === '.' || dot
    if (k >= chars.length || digitOf(chars[k]) < 0) break
    digits += String(digitOf(chars[k]))
    end = k + 1
    if (dot) dotJoins++
  }
  return { end, digits, dotJoins }
}

/**
 * The words of `text` (split at white space, with their places) that say a digit form in number words (§7.3): its
 * runs of digits read as the spoken rules read a run (digitRuns: number words in every language they read, digits,
 * fillers, "oh", "double" and "triple", hyphen words; variantsOf: each way of its tens pairs), and of each run that
 * holds a number word, the run or a stretch of it between two of its edges (edgesOf) whose digits, 4 to 20, are a digit
 * form or a home form ("Type four eight two one" when 4821 was said). A single number word, or a run whose digits are
 * no form, is never one.
 */
function formWords(text: string, m: Matcher): { at: number; length: number }[] {
  const tokens: { at: number; length: number; text: string }[] = []
  for (const t of text.matchAll(/\S+/gu)) tokens.push({ at: t.index, length: t[0].length, text: t[0] })
  const hide = new Set<number>()
  for (const run of digitRuns(tokens.map((t, i) => ({ text: t.text, start: i, end: i + 0.5 })))) {
    if (!run.spelled.some(Boolean)) continue
    for (const v of variantsOf(run)) {
      const edges = edgesOf(v)
      for (let x = 0; x < edges.length; x++) {
        for (let y = x + 1; y < edges.length; y++) {
          const d = v.tokens.slice(edges[x], edges[y]).join('')
          if (d.length > MAX_RULE_DIGITS) break
          if (!m.digits.has(d) && !m.national.has(d)) continue
          for (let k = v.spans[edges[x]][0]; k <= v.spans[edges[y] - 1][1]; k++) hide.add(k)
        }
      }
    }
  }
  return [...hide].sort((a, b) => a - b).map((k) => tokens[k])
}

/**
 * `text` with every occurrence of a spoken form masked (§7.3): '•' for each letter and digit, spaces
 * and punctuation kept. Phrase forms match on word boundaries, case-insensitively; digit forms on the
 * digit view and only as a whole digit run, never part of a longer one. A run is digits joined by spaces
 * or dashes, or also by brackets and dots as a phone number is written ("(213) 373-4253", "213.373.4253";
 * one dot alone is a decimal point, "$48.29"), and after "+" its digits without a country code of one to
 * three digits, with or without a trunk 0 ("+1 213 373 4253", "+880 1712-345678"), eleven digits
 * starting with 1 without it ("1-213-373-4253"), and a run of 8 digits or more starting with a trunk 0 with a
 * country code of one to three digits in its place ("01712-345678" for "+880 1712 345678" said), are compared
 * too. A form of fewer than 4 digits matches only as a whole word. A digit form written in the number words it
 * was said in is masked word by word (formWords: "Type four eight two one"). `text` itself when nothing matched.
 */
export function maskPrivate(text: string, forms: SpokenForms | null): string {
  if (!text || !forms || (!forms.phrases.length && !forms.digits.length)) return text
  const m = matcherOf(forms)
  let out = text.normalize('NFC')
  let changed = false
  if (m.phrase) {
    out = out.replace(m.phrase, (hit) => {
      changed = true
      return maskChars(hit)
    })
  }
  if (m.digits.size) {
    const said = formWords(out, m)
    if (said.length) {
      let next = ''
      let at = 0
      for (const w of said) {
        next += out.slice(at, w.at) + maskChars(out.slice(w.at, w.at + w.length))
        at = w.at + w.length
      }
      out = next + out.slice(at)
      changed = true
    }
  }
  if (m.digits.size || m.short.size) {
    const chars = [...out]
    /**
     * Whether the digits of a run starting at `start` are a form: as they are, as a phone number with its country code
     * (after "+", or eleven digits starting with 1), or, starting with a trunk 0, as a phone said with its country code
     * and written at home.
     */
    const isForm = (digits: string, start: number): boolean => {
      if (m.digits.has(digits)) return true
      if (start > 0 && chars[start - 1] === '+') for (let cc = 1; cc <= 3; cc++) if (m.digits.has(digits.slice(cc)) || m.digits.has(`0${digits.slice(cc)}`)) return true
      if (m.national.has(digits)) return true
      return digits.length === 11 && digits[0] === '1' && m.digits.has(digits.slice(1))
    }
    const mask = (start: number, end: number): void => {
      for (let k = start; k < end; k++) if (digitOf(chars[k]) >= 0) chars[k] = '•'
      changed = true
    }
    let i = 0
    while (i < chars.length) {
      if (digitOf(chars[i]) < 0) {
        i++
        continue
      }
      // The run as a phone number is written (brackets and dots too, but not one dot alone), else the runs inside it
      // joined by spaces and dashes only.
      let written = runFrom(chars, i, SEP_WRITTEN, 3, true)
      if (written.dotJoins === 1) written = runFrom(chars, i, SEP_WRITTEN, 3, false)
      if (isForm(written.digits, i)) {
        mask(i, written.end)
        i = written.end
        continue
      }
      for (let j = i; j < written.end; ) {
        if (digitOf(chars[j]) < 0) {
          j++
          continue
        }
        const { end, digits } = runFrom(chars, j, SEP, 2, false)
        const before = j > 0 ? chars[j - 1] : ''
        const after = end < chars.length ? chars[end] : ''
        const wordEdge = !/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)
        if (isForm(digits, j) || (m.short.has(digits) && wordEdge)) mask(j, end)
        j = end
      }
      i = written.end
    }
    if (changed) out = chars.join('')
  }
  return changed ? out : text
}

/** The sorted ids of the private bleeps over caption `segmentId`, joined by ',' (a translated segment's maskedFor, §7.4); '' for none. */
export function maskedForOf(project: Pick<Project, 'transcript' | 'bleeps'>, segmentId: string): string {
  const seg = project.transcript?.segments.find((s) => s.id === segmentId)
  if (!seg || !project.bleeps?.length) return ''
  return project.bleeps
    .filter((b) => isPrivateBleep(b) && b.end > seg.start && b.start < seg.end)
    .map((b) => b.id)
    .sort()
    .join(',')
}

/**
 * A translated segment's text as it is shown and exported (§7.4): masked whole ('•' for each letter
 * and digit, spaces kept) when its spoken caption lies under a private bleep, unless it was
 * translated from the masked text (its maskedFor equals the bleeps over the caption now).
 */
export function trackText(project: Pick<Project, 'transcript' | 'bleeps'>, segment: { id: string; text: string; maskedFor?: string }): string {
  if (!project.bleeps?.some(isPrivateBleep)) return segment.text
  const over = maskedForOf(project, segment.id)
  if (!over || segment.maskedFor === over) return segment.text
  return maskChars(segment.text)
}

/**
 * `text`, made from the project's stored texts, as it leaves Flown (§7.5): the spoken forms masked,
 * as privateView masks its fields. `text` itself without private bleeps.
 */
export function privateText(project: Pick<Project, 'transcript' | 'bleeps'>, text: string): string {
  return maskPrivate(text, spokenForms(project))
}

/** The stored texts made from, or typed beside, captions that the private view masks (§7.5). */
export const PRIVATE_TEXT_FIELDS: readonly string[] = Object.freeze([
  'name',
  'chapters[].title',
  'titles[].title',
  'titles[].subtitle',
  'publish.description',
  'guide.title',
  'guide.intro',
  'guide.expected',
  'guide.actual',
  'guide.details[].text',
  'guide.steps[]',
  'guide.added[]'
])

/** Fields of a guide step that are identifiers, not words: never masked. */
const STEP_IDS = new Set(['key', 'ai', 'textAi'])

const views = new WeakMap<object, Project>()

/**
 * The project as it is drawn and as it leaves Flown (§7.5, question 19 (a)): a copy whose texts of
 * PRIVATE_TEXT_FIELDS have the spoken forms masked. `project` itself without private bleeps or when no
 * field holds a form; the same object for the same project. The stored project never changes.
 */
export function privateView<P extends Project>(project: P): P {
  const hit = views.get(project)
  if (hit) return hit as P
  const forms = spokenForms(project)
  let out: P = project
  if (forms && (forms.phrases.length || forms.digits.length)) {
    const mask = (s: string | undefined): string | undefined => (typeof s === 'string' ? maskPrivate(s, forms) : s)
    const patch: Partial<Project> = {}
    // The name: the pack's title becomes it (Use as the recording's name), and the description file, the share post and a browser frame carry it.
    if (typeof project.name === 'string' && mask(project.name) !== project.name) patch.name = mask(project.name)!
    if (project.chapters?.some((c) => mask(c.title) !== c.title)) patch.chapters = project.chapters.map((c) => (mask(c.title) === c.title ? c : { ...c, title: mask(c.title)! }))
    if (project.titles?.some((c) => mask(c.title) !== c.title || mask(c.subtitle) !== c.subtitle))
      patch.titles = project.titles.map((c) => {
        const title = mask(c.title)!
        const subtitle = mask(c.subtitle)
        return title === c.title && subtitle === c.subtitle ? c : { ...c, title, ...(subtitle !== undefined ? { subtitle } : {}) }
      })
    if (project.publish && typeof project.publish.description === 'string' && mask(project.publish.description) !== project.publish.description) patch.publish = { ...project.publish, description: mask(project.publish.description)! }
    const g = project.guide
    if (g) {
      const maskStrings = <T extends object>(o: T): T => {
        let changed = false
        const copy = { ...o } as Record<string, unknown>
        for (const [k, v] of Object.entries(o)) {
          if (typeof v !== 'string' || STEP_IDS.has(k)) continue
          const m = maskPrivate(v, forms)
          if (m !== v) {
            copy[k] = m
            changed = true
          }
        }
        return changed ? (copy as T) : o
      }
      const next = {
        ...g,
        ...(g.title !== undefined ? { title: mask(g.title) } : {}),
        ...(g.intro !== undefined ? { intro: mask(g.intro) } : {}),
        ...(g.expected !== undefined ? { expected: mask(g.expected) } : {}),
        ...(g.actual !== undefined ? { actual: mask(g.actual) } : {}),
        ...(g.details ? { details: g.details.map((d) => (mask(d.text) === d.text ? d : { ...d, text: mask(d.text)! })) } : {}),
        ...(g.steps ? { steps: g.steps.map(maskStrings) } : {}),
        ...(g.added ? { added: g.added.map(maskStrings) } : {})
      }
      const same =
        next.title === g.title &&
        next.intro === g.intro &&
        next.expected === g.expected &&
        next.actual === g.actual &&
        (!g.details || next.details!.every((d, i) => d === g.details![i])) &&
        (!g.steps || next.steps!.every((d, i) => d === g.steps![i])) &&
        (!g.added || next.added!.every((d, i) => d === g.added![i]))
      if (!same) patch.guide = next
    }
    if (Object.keys(patch).length) out = { ...project, ...patch }
  }
  views.set(project, out)
  return out
}
