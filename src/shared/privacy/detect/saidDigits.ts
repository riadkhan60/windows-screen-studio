/**
 * Numbers said aloud as runs of digits (docs/design/auto-blur.md §7.2), read one way wherever a said
 * number is read: by the spoken rules (said.ts) and by the spoken forms of a private bleep
 * (spoken.ts, §7.3), so every reading the rules may take of a run has its digit form. Every word of
 * every caption in time order is one stream; a run ends at a pause over 2.0 s or a word that is neither
 * a number word nor a filler (`and` ends one). Pure: the word tables and the captions' word times only.
 */
import { asciiDigits } from '../../captions/numbers'
import { captionWordTimes } from '../../editor/transcript'
import type { CaptionSegment, CaptionWord, Transcript } from '../../types'
import { DIGIT_TOKEN, SAID_DATE, SAID_DIGITS, SAID_FILLERS, SAID_REPEAT, SAID_TENS, SAID_TENS_HYPHEN, VERSION_TOKEN, WORD_EDGES, ZERO_INSIDE_ONLY } from './tables'

export interface DigitRun {
  /** The digits said. */
  digits: string
  /** The first and last word of the run (indices into the words). */
  first: number
  last: number
  /** The digits each number word or token gave, in order ("4917", "6", "1", …). */
  tokens: string[]
  /** Each token's first and last word ("double" goes with the digit after it, "twenty five" is one token). */
  spans: [number, number][]
  /** Whether each token was said in words ("four", "twenty five", "double five", চার) rather than written in digits ("4829", ৪৮২৯). */
  spelled: boolean[]
  /** Whether each token is one digit said with "double" or "triple" ("double four": 44), so its digits are said one by one. */
  repeated: boolean[]
  /**
   * Whether each token is written as an amount or a date, which no code is: a decimal ("48.29", "72.4"), with a currency
   * sign ("$15.99", "€20"), or a date written year, month and day ("2021-05-05").
   */
  notCode: boolean[]
  /**
   * The tokens a sentence or a clause ends before (a word with `.`, `!`, `?`, `।`, `…`, `,`, `;` or `:`
   * at its end, the token's own or a filler's) or a new caption starts at, in order: where the run may
   * hold more than one number (§7.2: "4917 6123 4567 8904. One second" is a card and a word).
   */
  breaks: number[]
  /** Those of the breaks where a sentence ended or a new caption started (not only a clause). */
  stops: number[]
  /**
   * The tokens k that, with token k + 1, also read as one number: a tens number and the ones word said right after it
   * that a mark written on the tens word or a new caption parts, a tens number written in digits, or a ones word of
   * another script ("thirty… two", "thirty || two", "30 two", "forty এক": 30 and 2, or 32). The run is read both ways
   * (variantsOf).
   */
  pairs: number[]
}

/** A pause that ends a run of digits (seconds). */
export const RUN_PAUSE = 2.0
/** A pause inside a tens number and the ones word after it ("thirty <1.2 s> two"): a hesitation, as a mark written on it is (seconds). */
export const PAIR_PAUSE = 0.5
/** The longest number any rule reads (an ID, 20 digits): no longer stretch of a run is a reading. */
export const MAX_RULE_DIGITS = 20
/** A number written with one decimal point and one or two digits after it ("48.29", "72.4"): an amount, a score or a time, never a code. */
const AMOUNT = /^\d+\.\d{1,2}$/
/** A word that ends a sentence, and one that ends a clause, before closing quotes or brackets. */
export const SENTENCE_STOP = /[.!?।…]["'”’»)\]]*$/u
const CLAUSE_END = /[,;:]["'”’»)\]]*$/u

/** A word as compared: NFC, lower case, punctuation and symbols off its ends, digits of every script as ASCII. */
export const saidWord = (w: string): string => asciiDigits(w.normalize('NFC').toLowerCase().replace(WORD_EDGES, ''))

/** The digits a bare word says ('' for none). */
function wordDigits(w: string): string {
  if (/^\d+$/.test(w)) return w
  if (VERSION_TOKEN.test(w)) return ''
  if (DIGIT_TOKEN.test(w)) return w.replace(/\D/g, '')
  if (Object.hasOwn(SAID_DIGITS, w)) return SAID_DIGITS[w]
  const hy = SAID_TENS_HYPHEN.exec(w)
  if (hy) return SAID_TENS[hy[1]] + SAID_DIGITS[hy[2]]
  if (Object.hasOwn(SAID_TENS, w)) return SAID_TENS[w] + '0'
  // Number words a transcriber joined with hyphens ("four-eight-two-nine", "two-one-three", "forty-eight-twenty-nine"):
  // the digits of each part in order, a tens word with the ones word after it one number; any other part, none.
  if (w.includes('-')) {
    const parts = w.split('-')
    let out = ''
    for (let k = 0; k < parts.length; k++) {
      const part = parts[k]
      const ones = k + 1 < parts.length && Object.hasOwn(SAID_DIGITS, parts[k + 1]) ? SAID_DIGITS[parts[k + 1]] : ''
      if (Object.hasOwn(SAID_TENS, part) && ones.length === 1 && ones !== '0') {
        out += SAID_TENS[part] + ones
        k++
      } else if (Object.hasOwn(SAID_TENS, part)) out += SAID_TENS[part] + '0'
      else if (Object.hasOwn(SAID_DIGITS, part)) out += SAID_DIGITS[part]
      else return ''
    }
    return out
  }
  return ''
}

/**
 * Runs of digits said over the caption words in time order (§7.2): across captions and full stops,
 * ended by a pause over 2.0 s or a word that is neither a number word nor a filler (`and` ends one).
 * `captionStarts`: the indices of the words that start a caption, which mark a run's breaks.
 */
export function digitRuns(words: readonly CaptionWord[], captionStarts: ReadonlySet<number> = new Set()): DigitRun[] {
  const runs: DigitRun[] = []
  let cur: DigitRun | null = null
  let repeat = 0
  /** The word a token starts at ("double" before its digit). */
  let from = -1
  const close = (): void => {
    if (cur && cur.digits.length) runs.push(cur)
    cur = null
    repeat = 0
    from = -1
  }
  const open = (i: number): DigitRun => (cur ??= { digits: '', first: i, last: i, tokens: [], spans: [], spelled: [], repeated: [], notCode: [], breaks: [], stops: [], pairs: [] })
  /**
   * Adds a token said by words a..b to the open run (`spelled`: said in words, not written in digits),
   * with a break before it when a sentence, a clause or a caption ended since the last one.
   */
  const push = (run: DigitRun, d: string, a: number, b: number, spelled: boolean, repeated = false, notCode = false): void => {
    const prev = run.spans[run.spans.length - 1]
    if (prev) {
      let clause = false
      let stop = false
      for (let k = prev[1]; k < a; k++) {
        const text = words[k].text.trim()
        if (SENTENCE_STOP.test(text) || captionStarts.has(k + 1)) stop = true
        else if (CLAUSE_END.test(text)) clause = true
      }
      if (stop || clause) run.breaks.push(run.tokens.length)
      if (stop) run.stops.push(run.tokens.length)
    }
    run.digits += d
    run.tokens.push(d)
    run.spans.push([a, b])
    run.spelled.push(spelled)
    run.repeated.push(repeated)
    run.notCode.push(notCode)
    run.last = b
  }
  for (let i = 0; i < words.length; i++) {
    const w = saidWord(words[i].text)
    if (cur && i > 0 && words[i].start - words[i - 1].end > RUN_PAUSE) close()
    if (Object.hasOwn(SAID_REPEAT, w)) {
      open(i).last = i
      if (from < 0) from = i
      repeat = SAID_REPEAT[w]
      continue
    }
    let d = wordDigits(w)
    // "oh" is zero inside a run, and starts one ("oh seven seven nine one …", a PIN "oh four eight two") when it is
    // English "oh" with no mark written on it and the next word, said within the 2.0 s that end a run, says digits
    // ("double" too): "Oh, four people came", "oh well" and Spanish "o" ("or") stay out.
    if (ZERO_INSIDE_ONLY.has(w) && !cur) {
      const next = i + 1 < words.length ? saidWord(words[i + 1].text) : ''
      const text = words[i].text.trim()
      const starts = w === 'oh' && !SENTENCE_STOP.test(text) && !CLAUSE_END.test(text) && (!!wordDigits(next) || Object.hasOwn(SAID_REPEAT, next)) && words[i + 1].start - words[i].end <= RUN_PAUSE
      if (!starts) d = ''
    }
    // "twenty five": a tens number and the ones word said right after it. Said in English words with nothing between them
    // they are one number. A speaker hesitating inside the pair may part them: a mark written on the tens word, a new
    // caption, a filler said between them or a pause of over 0.5 s ("thirty… two", "thirty || two", "forty, um, eight",
    // "thirty <1.2 s> two"); and a tens number written in digits or a ones word of another script may be one of its own
    // ("30 two", "forty এক"). The words cannot tell 30 and 2 from 32, so such a pair is read both ways (pairs, variantsOf).
    // The ones word is said within the 2.0 s that end a run, past the fillers. "ten five" is never fifteen.
    let pair = false
    if ((Object.hasOwn(SAID_TENS, w) || /^[2-9]0$/.test(w)) && i + 1 < words.length) {
      let k = i + 1
      while (k + 1 < words.length && SAID_FILLERS.has(saidWord(words[k].text)) && words[k + 1].start - words[k].end <= RUN_PAUSE) k++
      const next = saidWord(words[k].text)
      const ones = Object.hasOwn(SAID_DIGITS, next) ? SAID_DIGITS[next] : ''
      const gap = words[i + 1].start - words[i].end
      if (ones.length === 1 && ones !== '0' && !ZERO_INSIDE_ONLY.has(next) && gap <= RUN_PAUSE) {
        const text = words[i].text.trim()
        const parted = k > i + 1 || gap > PAIR_PAUSE || !Object.hasOwn(SAID_TENS, w) || !/^[a-z]+$/.test(next) || SENTENCE_STOP.test(text) || CLAUSE_END.test(text) || captionStarts.has(i + 1)
        if (!parted) {
          push(open(i), d[0] + ones, from < 0 ? i : from, i + 1, true)
          repeat = 0
          from = -1
          i++
          continue
        }
        pair = true
      }
    }
    if (d) {
      const run = open(i)
      // Said in words: a number word, or digits after "double" or "triple"; written: a digit token in any script.
      const spelled = from >= 0 || !/^\d/.test(w)
      const repeated = repeat > 0 && d.length === 1
      if (repeated) d = d.repeat(repeat)
      push(run, d, from < 0 ? i : from, i, spelled, repeated, AMOUNT.test(w) || SAID_DATE.test(w) || /\p{Sc}/u.test(words[i].text))
      if (pair) run.pairs.push(run.tokens.length - 1)
      repeat = 0
      from = -1
    } else if (cur && SAID_FILLERS.has(w)) {
      continue
    } else close()
  }
  close()
  return runs
}

/** Each caption's words with their times (captionWordTimes), once per caption object: an edit makes a new object for the caption it changes only. */
const captionWords = new WeakMap<CaptionSegment, CaptionWord[]>()

/**
 * A caption's words with their times, as captionWordTimes gives them. When its stored words are its text word for word,
 * none guessed or cut, inside the caption's time and each ending after it starts (most captions), they are those words'
 * texts and times as stored: captionWordTimes matches them one to one and gives exactly these, without its alignment.
 */
export function timedWords(seg: CaptionSegment): CaptionWord[] {
  const ws = seg.words
  const plain =
    !!ws?.length &&
    ws.every((w) => w.text && !/\s/.test(w.text) && !w.estimated && !w.deleted && !w.fromSound && w.start >= seg.start && w.end >= w.start && w.end <= seg.end) &&
    ws.map((w) => w.text).join(' ') === seg.text
  return plain ? ws!.map(({ text, start, end }) => ({ text, start, end })) : captionWordTimes(seg)
}

/**
 * Every caption word in time order (guessed times where the caption has none, as the rules read them), and the indices
 * of the words that start a caption. A caption's words are read once per caption object, so after an edit only the
 * caption it changed is read again.
 */
export function wordsInTime(transcript: Pick<Transcript, 'segments'> | null | undefined): { words: CaptionWord[]; starts: Set<number> } {
  const out: CaptionWord[] = []
  const firsts = new Set<CaptionWord>()
  for (const seg of transcript?.segments ?? []) {
    let ws = captionWords.get(seg)
    if (!ws) captionWords.set(seg, (ws = timedWords(seg)))
    if (ws.length) firsts.add(ws[0])
    for (const w of ws) out.push(w)
  }
  // Captions are kept in time order, so their words usually are: sorted only when they are not (the same order).
  let inOrder = true
  for (let i = 1; i < out.length && inOrder; i++) inOrder = out[i].start >= out[i - 1].start
  const words = inOrder ? out : out.map((w, i) => ({ w, i })).sort((a, b) => a.w.start - b.w.start || a.i - b.i).map(({ w }) => w)
  const starts = new Set<number>()
  words.forEach((w, i) => void (firsts.has(w) && starts.add(i)))
  return { words, starts }
}

/** Whether a word as compared (saidWord) can be inside a run of digits: a number word or token ("oh" and "o" too), a filler, "double" or "triple". */
const inRun = (w: string): boolean => !!wordDigits(w) || Object.hasOwn(SAID_REPEAT, w) || SAID_FILLERS.has(w)

/**
 * The runs of digits said around word `i` (§7.3), as digitRuns reads them over every word: from the word after the
 * nearest one before `i` that ends every run (a word that is none of a number word, a filler, "double", "triple" or
 * "oh", or a pause over 2.0 s) to the word before the nearest one after it. The spoken forms of a private bleep are read
 * from these, so their cost follows the bleeps, not the length of the captions. `starts`: the indices of the words that
 * start a caption.
 */
export function runsNear(words: readonly CaptionWord[], starts: ReadonlySet<number>, i: number): DigitRun[] {
  if (i < 0 || i >= words.length || !inRun(saidWord(words[i].text))) return []
  let a = i
  while (a > 0 && words[a].start - words[a - 1].end <= RUN_PAUSE && inRun(saidWord(words[a - 1].text))) a--
  let b = i
  while (b + 1 < words.length && words[b + 1].start - words[b].end <= RUN_PAUSE && inRun(saidWord(words[b + 1].text))) b++
  const local = new Set<number>()
  for (let k = a + 1; k <= b; k++) if (starts.has(k)) local.add(k - a)
  return digitRuns(words.slice(a, b + 1), local).map((r) => ({ ...r, first: r.first + a, last: r.last + a, spans: r.spans.map(([x, y]): [number, number] => [x + a, y + a]) }))
}

/**
 * Where a number of 4 to 20 digits said two or more times in a row starts and ends in run `r` (§7.2): from each place
 * in `from` where a number may start, the first saying that whole copies of it follow, compared by digits and cut at
 * token boundaries, and every copy that follows ("48 29 48 29": [0, 2, 4]; "4829 4829 4829 two": [0, 1, 2, 3]). A place
 * inside sayings found starts none.
 */
export function sayingsOf(r: Pick<DigitRun, 'tokens'>, from: readonly number[] = [0]): number[] {
  const t = r.tokens
  const out = new Set<number>()
  let past = 0
  for (const s of [...new Set(from)].sort((a, b) => a - b)) {
    if (s < past || s >= t.length) continue
    for (let k = s + 1; k < t.length; k++) {
      const saying = t.slice(s, k).join('')
      if (saying.length > MAX_RULE_DIGITS) break
      if (saying.length < 4) continue
      const at = [s]
      let i = k
      for (;;) {
        let copy = ''
        let j = i
        while (j < t.length && copy.length < saying.length && saying.startsWith(copy + t[j])) copy += t[j++]
        if (copy !== saying) break
        at.push(i)
        i = j
      }
      if (at.length < 2) continue
      for (const x of [...at, i]) out.add(x)
      past = i
      break
    }
  }
  return [...out].sort((a, b) => a - b)
}

/**
 * The edges of a run's readings (§7.2): its ends, its breaks, every place where a filler is said between two of its
 * numbers ("4829 um 13"), a number written in digits meets one said in words ("2947 ten minutes later") or a number of
 * one or two digits meets one of three or more ("4829 2 more steps", "step 2 4829", "four-eight-two-nine two more
 * steps": a number's groups are of three or four digits, so the short one may be the next or the last phrase's), and
 * where a number said again starts and ends (sayingsOf, from any of those places or one token in, as the run's first
 * number may be the last phrase's: "step two four eight two nine four eight two nine"). The words cannot tell whether
 * the run says one number across such a place or more than one, so every stretch between two edges is a reading the
 * rules try.
 */
export function edgesOf(r: Pick<DigitRun, 'tokens' | 'spans' | 'spelled' | 'breaks'>): number[] {
  const n = r.tokens.length
  /** Two numbers, one of one or two digits and the other of three or more. */
  const shortBesideLong = (k: number): boolean => Math.min(r.tokens[k - 1].length, r.tokens[k].length) <= 2 && Math.max(r.tokens[k - 1].length, r.tokens[k].length) >= 3
  const places = r.tokens.flatMap((_t, k) => (k > 0 && (r.spelled[k - 1] !== r.spelled[k] || r.spans[k][0] > r.spans[k - 1][1] + 1 || shortBesideLong(k)) ? [k] : []))
  const edges = [0, ...r.breaks, ...places, n]
  return [...new Set([...edges, ...sayingsOf(r, [...edges, 1])])].sort((a, b) => a - b)
}

/** A run read with some of its pairs as one number each, and the first token of the run (as digitRuns reads it) that each of its tokens starts at. */
export type Variant = DigitRun & { from: number[] }

/** The most pairs of one run read in every combination; a run with more is read with all of them joined and with none. */
export const MAX_PAIRS = 3

/**
 * The ways run `r` reads (§7.2): itself, and with its pairs (a tens number and a ones word a mark, a new caption or
 * digits part) read as one number each, in every combination of them, or with more than MAX_PAIRS pairs all of them
 * at once. Each way is a run of its own, read with the same rules; `from` maps its tokens back to `r`'s.
 */
export function variantsOf(r: DigitRun): Variant[] {
  const self: Variant = { ...r, from: r.tokens.map((_t, k) => k) }
  const p = r.pairs
  if (!p.length) return [self]
  const sets = p.length <= MAX_PAIRS ? Array.from({ length: 2 ** p.length - 1 }, (_v, m) => p.filter((_k, i) => ((m + 1) >> i) & 1)) : [p]
  return [self, ...sets.map((set) => joined(r, set))]
}

/** Run `r` with the pairs `set` read as one number each: the tens digit and the ones digit, with no break between them. */
function joined(r: DigitRun, set: readonly number[]): Variant {
  const join = new Set(set)
  const out: Variant = { digits: '', first: r.first, last: r.last, tokens: [], spans: [], spelled: [], repeated: [], notCode: [], breaks: [], stops: [], pairs: [], from: [] }
  for (let k = 0; k < r.tokens.length; k++) {
    if (r.breaks.includes(k)) out.breaks.push(out.tokens.length)
    if (r.stops.includes(k)) out.stops.push(out.tokens.length)
    out.from.push(k)
    out.spelled.push(r.spelled[k])
    out.repeated.push(r.repeated[k] && !join.has(k))
    out.notCode.push(r.notCode[k])
    if (join.has(k)) {
      out.tokens.push(r.tokens[k][0] + r.tokens[k + 1])
      out.spans.push([r.spans[k][0], r.spans[k + 1][1]])
      k++
    } else {
      out.tokens.push(r.tokens[k])
      out.spans.push(r.spans[k])
    }
  }
  out.digits = out.tokens.join('')
  return out
}

/**
 * The digit forms of a number said in run `r` (§7.3), its tokens `from`..`to` (the whole run by default): the run's
 * digits, and every stretch of the run between two of its edges (edgesOf) that holds one of those tokens, of 4 to 20
 * digits. A number at either end of the run may be the next or the last phrase's even with no mark ("… nine two more
 * steps", "step two four eight two nine"), so a stretch may also start one token in from the run's start and end one
 * token in from its end, but that token is never a form alone. So every reading the rules may take is a form, and a
 * typed copy is masked however the number reads; a stretch that holds none of the number's tokens says nothing of it
 * ("…8904. Twenty twenty-four was the year" gives no 2024).
 */
export function runForms(r: Pick<DigitRun, 'digits' | 'tokens' | 'spans' | 'spelled' | 'breaks'>, from = 0, to = r.tokens.length - 1): string[] {
  const n = r.tokens.length
  const edges = edgesOf(r)
  const starts = [...new Set([...edges, Math.min(1, n)])].filter((k) => k < n).sort((a, b) => a - b)
  const ends = [...new Set([...edges, Math.max(n - 1, 0)])].filter((k) => k > 0).sort((a, b) => a - b)
  const out = new Set([r.digits])
  for (const a of starts) {
    if (a > to) break
    for (const b of ends) {
      if (b <= a || b <= from) continue
      const d = r.tokens.slice(a, b).join('')
      if (d.length > MAX_RULE_DIGITS) break
      if (d.length >= 4) out.add(d)
    }
  }
  return [...out]
}

/**
 * The digit forms (runForms) of `texts` when they are one run from the first word to the last, as digitRuns reads them
 * (fillers inside it skipped, "oh" read as zero inside it, "double" and "triple", the number words of every language
 * the rules read), its digits first; null when they are not (§7.3). `starts`: the indices of the words that start a
 * caption.
 */
export function runReadingsOf(texts: readonly string[], starts: ReadonlySet<number> = new Set()): string[] | null {
  if (!texts.length) return null
  const runs = digitRuns(texts.map((text, i) => ({ text, start: i, end: i + 0.5 })), starts)
  if (runs.length !== 1 || runs[0].first !== 0 || runs[0].last !== texts.length - 1) return null
  return [...new Set(variantsOf(runs[0]).flatMap((v) => runForms(v)))]
}
