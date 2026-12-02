/**
 * Secrets said aloud (docs/design/auto-blur.md §7.2, §4.4), run in the renderer on the captions the
 * project holds when Find starts or Polish has just made. Every word of every caption in time order is
 * one stream: caption boundaries and full stops do not end a run of digits, a pause over 2.0 s or any
 * other word does, and `and` ends a run (finding 10, "400, 300 and 1500, 800"). A run is read every way
 * the words allow: the whole run and each stretch of it between its edges (a break, a filler, digits
 * meeting number words, a number said again) that passes a rule is a reading, and a hit is its readings
 * joined, so a number word that may be the number's own digit or the next sentence's is bleeped with it
 * and never hides it. Each hit keeps its own word span; spoken forms and masks are built from it, never
 * from the bleep's padded time (finding 11). Each hit becomes a private bleep whose word holds its kind
 * and its said text's group, never the text (§4.4). Pure.
 */
import { MAX_BLEEPS } from '../../captions/studioData'
import type { Bleep, CaptionWord, PrivateKind, Transcript } from '../../types'
import { isPrivateBleep, privateBleepWord, privateGroupOf } from '../coverData'
import { AUTO_SCORE } from '../kinds'
import { cardNetwork, luhn } from './cards'
import { foldText } from './clean'
import { detectFrame } from './detect'
import { saidNames, type NameMatcher, NO_NAMES } from './names'
import { validPhone } from './phones'
import { digitRuns, edgesOf, MAX_RULE_DIGITS, saidWord, SENTENCE_STOP, variantsOf, wordsInTime, type DigitRun } from './saidDigits'
import { BD_MOBILE, SAID_ADDRESS_SEPARATORS, SAID_ADDRESS_STOP, SAID_ADDRESS_WORD, SAID_AT, SAID_BEFORE_VALUE, SAID_CODE_PHRASE, SAID_CVV, SAID_DOMAIN, SAID_DOT, SAID_FILLERS, SAID_IS, SAID_LABELS, SAID_NUMBER, SAID_TLDS, SENTENCE_END, WORD_EDGES, YEAR } from './tables'

export { digitRuns, saidWord, type DigitRun }

export interface SaidHit {
  kind: PrivateKind
  score: number
  /** The own words' times (not widened). */
  start: number
  end: number
  /** One of the own words has guessed times. */
  estimated: boolean
  /** The said text's group key (its digit string, or its words folded; an email said aloud's apart): hits of the same said text share a group. Kept in the renderer's memory only. */
  group: string
  /** The own word span: the first and last word, indices into the caption words in time order. */
  words: [number, number]
}

/** A pause that ends a password said aloud (seconds). */
const PASSWORD_PAUSE = 1.0
/** The label context of a run: the 12 words or 10 s before it. */
const CONTEXT_WORDS = 12
const CONTEXT_SECONDS = 10
/** The widening of a private bleep around its words (as Bleep), and for guessed times. */
const WIDEN = 0.05
const WIDEN_ESTIMATED = 0.15
/** Private bleeps of one said text closer than this are merged first when the bleeps are full. */
const MERGE_GAP = 1.0
/** A word that ends in an ellipsis: a pause (Whisper writes one for a hesitation), never a sentence's end. */
const ELLIPSIS = /(?:\.\.\.|…)["'”’»)\]]*$/u
/** A colon or an equals sign written at a word's end ("account:", "password="), which says a value follows as "is" does. */
const IS_MARK = /[:=]["'”’»)\]]*$/u
/** A word that is only a colon or an equals sign ("the code : 48 29", "my password = 4829"): "is" too. */
const IS_SIGN = /^[:=]+$/u

/**
 * Two pairs or more ("forty eight twenty nine", "25 48 91"; four are also four numbers of one or two digits, a code's
 * shape of their own). Nothing parts them, or, said as the code's value (`asValue`), a sentence end, an ellipsis or a
 * new caption does ("my PIN is forty eight. twenty nine thirteen", a hesitation Whisper writes as a stop); a clause end
 * never does ("the code is 48, 29, 13": a list). Two that say a year ("twenty twenty-four") are a code only as the
 * code's value.
 */
function saidInPairs(r: Pick<DigitRun, 'tokens' | 'breaks' | 'stops'>, asValue = false): boolean {
  const t = r.tokens
  const parted = asValue ? r.breaks.some((k) => !r.stops.includes(k)) : r.breaks.length > 0
  return t.length >= 2 && !parted && t.every((x) => x.length === 2) && (asValue || !t.some((x, i) => i > 0 && YEAR.test(t[i - 1] + x)))
}

/**
 * A run said as a code: one 4-8 digit number; four or more numbers of one or two digits each, across any break (digits
 * said one at a time, four pairs, or both, so two times, two years or a short list said near a code word are one too);
 * groups of 3-4; or two pairs or more. A year, or pairs that say a year ("twenty twenty-four"), only as the code's value,
 * where the words cannot tell a PIN from a birth year ("my PIN is 1985", "my PIN is nineteen eighty five"). Pairs are a
 * code said as the code's value (`asValue`: "my PIN is forty eight twenty nine", or a code found said again), or three
 * said in one go anywhere in the label context ("the code for step two. 48 29 13"): a time, a price, a score or a ratio
 * is said as two pairs too ("we meet at ten thirty", "fifteen ninety nine a month", "sixty forty"), and within the 12
 * words of a code word ("the code review starts at eleven fifteen") each was taken for a code; and pairs a stop parts
 * away from the code word are a list as often ("Look at the code on line twelve. Fifteen. Twenty.").
 */
function codeShaped(r: Pick<DigitRun, 'tokens' | 'breaks' | 'stops' | 'repeated'>, asValue: boolean): boolean {
  const t = r.tokens
  if (!asValue && t.some((x) => YEAR.test(x))) return false
  // A digit said with "double" or "triple" is that digit said two or three times ("double four eight two": 4, 4, 8, 2).
  const ones = t.flatMap((x, k) => (r.repeated[k] ? [...x] : [x]))
  return (t.length === 1 && t[0].length >= 4) || (ones.length >= 4 && ones.every((x) => x.length <= 2)) || (t.length >= 2 && t.every((x) => x.length === 3 || x.length === 4)) || (asValue && saidInPairs(r, true)) || (t.length === 3 && saidInPairs(r))
}

/** Every caption word in time order (guessed times where the caption has none). */
export function transcriptWords(transcript: Pick<Transcript, 'segments'> | null | undefined): CaptionWord[] {
  return wordsInTime(transcript).words
}

/** Tokens a..b of run `r` as a run of their own, with the breaks inside it (so pairs a comma parts stay no code). */
function partOf(r: DigitRun, a: number, b: number): DigitRun {
  const tokens = r.tokens.slice(a, b + 1)
  const inside = (k: number): boolean => k > a && k <= b
  return {
    digits: tokens.join(''),
    first: r.spans[a][0],
    last: r.spans[b][1],
    tokens,
    spans: r.spans.slice(a, b + 1),
    spelled: r.spelled.slice(a, b + 1),
    repeated: r.repeated.slice(a, b + 1),
    notCode: r.notCode.slice(a, b + 1),
    breaks: r.breaks.filter(inside).map((k) => k - a),
    stops: r.stops.filter(inside).map((k) => k - a),
    pairs: []
  }
}


const hitOf = (words: readonly CaptionWord[], kind: PrivateKind, score: number, first: number, last: number, group: string): SaidHit => ({
  kind,
  score,
  start: words[first].start,
  end: words[last].end,
  estimated: words.slice(first, last + 1).some((w) => !!w.estimated),
  group,
  words: [first, last]
})

/** The group key of words said: their digit string for a number, else the words folded. */
const wordsKey = (words: readonly CaptionWord[], first: number, last: number): string =>
  'w:' + foldText(words.slice(first, last + 1).map((w) => saidWord(w.text)).join(' '))

/** Secrets said aloud in the captions (§7.2): cards, codes, phones, IDs, passwords, emails and listed names. */
export function detectSaid(transcript: Pick<Transcript, 'segments'> | null | undefined, options: { kinds: readonly PrivateKind[]; regions: readonly string[]; names: NameMatcher }): SaidHit[] {
  const kinds = new Set(options.kinds)
  const { words, starts } = wordsInTime(transcript)
  if (!words.length) return []
  const found: SaidHit[] = []
  const runsSaid = digitRuns(words, starts)
  const contextOf = (i: number): string => {
    const t0 = words[i].start - CONTEXT_SECONDS
    const out: string[] = []
    for (let k = i - 1; k >= 0 && k >= i - CONTEXT_WORDS && words[k].start >= t0; k--) out.unshift(words[k].text.normalize('NFC'))
    return out.join(' ')
  }
  /**
   * Whether what is said from word `first` is said as a code's value: right after a code's word, in one sentence (an
   * ellipsis is a pause, not its end), past fillers, adverbs and articles and the word for "number" ("my PIN is …",
   * "code: …", "the code is, um, …", "the code is now …", "el código es el …", "আমার পিন নম্বর হলো …"); with an `is`
   * between, a phrase of at most three words may come before it that starts with a pronoun, a preposition or a modal
   * ("the code you need is …", "the PIN for this account is …", "el código de verificación es …"). A colon or an equals
   * sign says "is" too, written as a word of its own or on the phrase's last word ("the PIN for this account: …"). How
   * far back the code word is said is bounded by the label context, which the code rule needs it in. `labelAt`: whether
   * word k is the code's word (or a CVV's).
   */
  const valueOf = (first: number, labelAt: (k: number, text: string) => boolean): boolean => {
    let afterIs = false
    let phrase = 0
    let lead = ''
    for (let k = first - 1; k >= 0; k--) {
      const text = words[k].text.normalize('NFC').trim()
      if (SENTENCE_STOP.test(text) && !ELLIPSIS.test(text)) return false
      if (labelAt(k, text)) return !phrase || SAID_CODE_PHRASE.has(lead)
      const w = saidWord(text)
      if (SAID_IS.has(w) || IS_SIGN.test(text)) afterIs = true
      else if (!w || SAID_FILLERS.has(w) || SAID_NUMBER.has(w) || SAID_BEFORE_VALUE.has(w)) continue
      else if ((afterIs || IS_MARK.test(text)) && phrase < 3) {
        afterIs = true
        phrase++
        lead = w
      } else return false
    }
    return false
  }
  const codeRightBefore = (first: number): boolean => valueOf(first, (_k, text) => SAID_LABELS.code.test(text))
  /** Whether what is said from word `first` is said as the value of a card's CVV word, as a code's value is (valueOf). */
  const cvvRightBefore = (first: number): boolean => valueOf(first, (k, text) => SAID_CVV.test(saidWord(text)) || (k > 0 && SAID_CVV.test(`${saidWord(words[k - 1].text)} ${saidWord(text)}`)))
  /**
   * The digit strings of the codes read in the captions (the first reading of the numbers): every other saying of one,
   * before or after it, however far from it and from a code's word, is a code in each shape a code is said in.
   */
  let known: ReadonlySet<string> = new Set()
  /**
   * The rule a run said passes (§7.2's table, the first that holds), or null. `inList`: the run, cut out of a longer
   * one, holds a list read aloud (two-digit numbers each parted from the next by a break), where the two rules that need
   * no label, a card and a Bangladeshi mobile, need their word: a list of scores or bingo calls has stretches of 13 to 19
   * digits that pass Luhn with an issuer prefix ("fifty four, seven, seventy two, fifteen, twenty eight, …"), and ones of
   * 11 that start 01[3-9].
   */
  const ruleOf = (r: DigitRun, inList = false): { kind: PrivateKind; score: number } | null => {
    const d = r.digits
    const context = contextOf(r.first)
    const said = (k: keyof typeof SAID_LABELS): boolean => SAID_LABELS[k].test(context)
    if (d.length >= 13 && d.length <= 19 && luhn(d) && cardNetwork(d) && (!inList || said('card'))) return { kind: 'card', score: 0.96 }
    if (d.length >= 13 && d.length <= 19 && said('card')) return { kind: 'card', score: 0.85 }
    const again = known.has(d)
    // An amount written with a decimal point or a currency sign ("The code coverage is 48.29 percent", "$15.99"), or a
    // date written year, month and day ("2021-05-05"), is no code.
    if (d.length >= 4 && d.length <= 8 && (again || said('code')) && !r.notCode.includes(true) && codeShaped(r, again || codeRightBefore(r.first))) return { kind: 'code', score: 0.9 }
    // A card's CVV said as the value of its word ("the CVV is one two three", "the security code on the back is 456").
    if ((d.length === 3 || d.length === 4) && cvvRightBefore(r.first)) return { kind: 'card', score: 0.9 }
    // An ID word is more particular than a phone word ("social security number"): IDs first.
    if (d.length >= 6 && d.length <= 20 && said('id')) return { kind: 'id', score: 0.85 }
    if (d.length >= 7 && d.length <= 15 && (said('phone') || (BD_MOBILE.test(d) && !inList))) {
      // The same check as on screen (§6.8): valid for one of the regions, or a Bangladeshi mobile.
      const valid = validPhone(d, options.regions) || (BD_MOBILE.test(d) && validPhone(d.startsWith('880') ? d : '880' + d.replace(/^0/, ''), [], true))
      return { kind: 'phone', score: valid ? 0.92 : 0.85 }
    }
    return null
  }
  /**
   * The numbers said (§7.2). A run's readings are its stretches between two of its edges (edgesOf: its ends, breaks,
   * fillers, places where digits meet number words, and the sayings of a number said again), of up to 20 digits, that
   * pass a rule. Which reading the speaker meant the words cannot tell ("…nine. Two more steps" and "…one. Three and
   * then press enter" are written alike), so readings that overlap or meet are one hit, from the first word of the first
   * to the last word of the last: its kind and score are its best reading's, its group its digits. Three conditions
   * keep a reading from being a false hit, and only they tell one kind of break from another:
   * - a stretch is never cut out of a list of numbers written in digits at a break between two of them ("the colour
   *   code is 255, 128, 0": no part of it is a code), as no part of a list is a number of its own;
   * - a number word alone at a reading's end, beyond a break beside digits, never joins pairs that a comma parts ("the
   *   code is 48, 29, 13. Two more tries" and "your code, step two: 25, 48, 91" are no code);
   * - a stretch cut out of a longer run holding a list read aloud is no card or Bangladeshi mobile without its word
   *   (listItem, ruleOf); a whole run, a card or a mobile said pair by pair, is.
   * A code read labels every other saying of the same number, as a code word does (`known`, the second reading), so
   * every saying of a code said again and again is a code ("4829, 4829, 4829", "4829. I repeat, 4829. I repeat, 4829"),
   * also one said long after it or before its word ("Type 4829 when it asks. My PIN is 4829.").
   */
  const numbers = (): { hits: SaidHit[]; codes: Set<string> } => {
    const out: SaidHit[] = []
    const codes = new Set<string>()
    for (const run of runsSaid) {
      /** Every reading of the run, in its own tokens (a and b), whichever way of its pairs it was read in (variantsOf). */
      const readings: { a: number; b: number; kind: PrivateKind; score: number; digits: string }[] = []
      for (const r of variantsOf(run)) {
        const edges = edgesOf(r)
        /** Breaks between two numbers written in digits: a grouping pause ("4829, 1234") or the commas of a list ("rgb 100, 200, 15"). */
        const listed = r.breaks.filter((k) => !r.spelled[k - 1] && !r.spelled[k])
        const cutFromList = (a: number, b: number): boolean => listed.some((k) => k > a && k <= b) && (listed.includes(a) || listed.includes(b + 1))
        /**
         * Whether tokens a..b, cut out of a longer run, hold a list read aloud: a number of two digits with a break on
         * either side of it and a number of two digits or more beyond each break ("…, fifty three, twenty one, …", "…
         * Fifty three. Twenty one. …"). A whole run is never in a list: a card or a mobile said pair by pair is such a run.
         */
        const listItem = (a: number, b: number): boolean =>
          (a > 0 || b < r.tokens.length - 1) &&
          r.tokens.some((t, k) => k > a && k < b && t.length === 2 && r.breaks.includes(k) && r.breaks.includes(k + 1) && r.tokens[k - 1].length >= 2 && r.tokens[k + 1].length >= 2)
        /** A number word alone at either end of tokens a..b beyond a break beside digits, the rest holding pairs a comma parts. */
        const loneOnPairs = (a: number, b: number): boolean => {
          const alone = (k: number, side: number): boolean => r.breaks.includes(Math.max(k, k + side)) && r.spelled[k] && !r.spelled[k + side]
          const from = alone(a, 1) ? a + 1 : a
          const to = alone(b, -1) ? b - 1 : b
          return (from > a || to < b) && r.breaks.some((k) => k > from && k <= to && !r.stops.includes(k) && r.tokens[k - 1].length === 2 && r.tokens[k].length === 2)
        }
        /** The last token of the run that token b of this way of it ends at. */
        const lastOf = (b: number): number => (b + 1 < r.tokens.length ? r.from[b + 1] - 1 : run.tokens.length - 1)
        for (let i = 0; i + 1 < edges.length; i++) {
          for (let j = i + 1; j < edges.length; j++) {
            const a = edges[i]
            const b = edges[j] - 1
            const part = partOf(r, a, b)
            if (part.digits.length > MAX_RULE_DIGITS) break
            if (cutFromList(a, b) || loneOnPairs(a, b)) continue
            const rule = ruleOf(part, listItem(a, b))
            if (!rule || !kinds.has(rule.kind)) continue
            readings.push({ a: r.from[a], b: lastOf(b), ...rule, digits: part.digits })
            if (rule.kind !== 'code') continue
            codes.add(part.digits)
          }
        }
      }
      readings.sort((x, y) => x.a - y.a || y.b - x.b)
      for (let i = 0; i < readings.length; ) {
        let b = readings[i].b
        let best = readings[i]
        let j = i + 1
        for (; j < readings.length && readings[j].a <= b + 1; j++) {
          b = Math.max(b, readings[j].b)
          if (readings[j].score > best.score || (readings[j].score === best.score && readings[j].digits.length > best.digits.length)) best = readings[j]
        }
        const a = readings[i].a
        out.push(hitOf(words, best.kind, best.score, run.spans[a][0], run.spans[b][1], 'd:' + run.tokens.slice(a, b + 1).join('')))
        i = j
      }
    }
    return { hits: out, codes }
  }
  // A code said again is a code wherever it is said, before its word too ("Type 4829 when it asks. My PIN is 4829."): the
  // numbers are read once more knowing the codes found, so every saying of one is bleeped and masked in the captions (§7.4).
  let numbersSaid = numbers()
  if (numbersSaid.codes.size) {
    known = numbersSaid.codes
    numbersSaid = numbers()
  }
  found.push(...numbersSaid.hits)
  // Emails said aloud: <a name of 1-4 name words> at | at the rate <domain word> dot <tld word> [dot <tld word>], or the
  // domain written as one word, its last label a top-level domain ("john at gmail.com", as Whisper often writes it).
  const bare = words.map((w) => saidWord(w.text))
  for (let i = 0; i < bare.length; i++) {
    let atLen = 0
    if (SAID_AT.has(bare[i])) atLen = 1
    if (bare[i] === 'at' && bare[i + 1] === 'the' && bare[i + 2] === 'rate') atLen = 3
    if (!atLen) continue
    let j = i + atLen
    if (j >= bare.length) continue
    j++ // the domain word
    let dots = 0
    while (j + 1 < bare.length && SAID_DOT.has(bare[j]) && SAID_TLDS.has(bare[j + 1])) {
      dots++
      j += 2
    }
    const oneWord = !dots && SAID_DOMAIN.test(bare[j - 1]) && SAID_TLDS.has(bare[j - 1].slice(bare[j - 1].lastIndexOf('.') + 1))
    if (!dots && !oneWord) continue
    // The name: up to 4 name words before `at`, said without a pause (an address is said in one go), and the separator
    // words said between them in any script ("dot", "underscore", "dash", ড্যাশ, guión), which are no name words.
    let first = i - 1
    if (first < 0) continue
    let named = 1
    while (first > 0 && named < 4 && words[first].start - words[first - 1].end <= PASSWORD_PAUSE) {
      const w = bare[first - 1]
      const separator = SAID_ADDRESS_SEPARATORS.has(w)
      if (!separator && (!SAID_ADDRESS_WORD.test(w) || SAID_ADDRESS_STOP.test(w))) break
      first--
      if (!separator) named++
    }
    // A domain written as one word is how a site is named too ("The notice today points only at ffmpeg.org"): with one,
    // the name follows a word that says an address comes ("my email is", "write to", "it's": a stop word).
    if (oneWord && !SAID_ADDRESS_STOP.test(bare[first - 1] ?? '')) continue
    // Its group is its own ('e', then its words): a password said in the same words keeps its own private bleep, and so
    // its own forms, as one bleep gives the forms of one kind.
    found.push(hitOf(words, 'email', 0.9, first, j - 1, 'e' + wordsKey(words, first, j - 1)))
  }
  // An address, key or token written as one word (Whisper writes `jsmith@gmail.com` as one token): the screen's rules, on
  // the word itself (punctuation off its ends), at the Auto tier only: a role or reserved address is a box on screen, but
  // muting speech for a stand-in costs more than it hides.
  const screenKinds = (['email', 'key', 'link'] as const).filter((k) => kinds.has(k))
  if (screenKinds.length) {
    words.forEach((w, i) => {
      const text = w.text.normalize('NFC').trim().replace(WORD_EDGES, '')
      if (!text.includes('@') && !/[A-Za-z0-9_-]{16,}/.test(text)) return
      const n = text.length
      const line = { box: [0, 0, n * 10, 20] as [number, number, number, number], quad: [], variants: [{ model: 'tiny' as const, text, conf: 1, spans: Array.from({ length: n }, (_v, k) => [k * 10, k * 10 + 10] as [number, number]) }], ring: '#000000', spread: 0 }
      const hits = detectFrame([line], [], { kinds: screenKinds, regions: [], names: NO_NAMES, frame: { width: n * 10 + 40, height: 40 } }).filter((h) => h.score >= AUTO_SCORE && h.spans.some((sp) => sp.start === 0 && sp.end === n))
      if (!hits.length) return
      const best = hits.sort((a, b) => b.score - a.score)[0]
      found.push(hitOf(words, best.kind, best.score, i, i, 'w:' + foldText(text)))
    })
  }
  // A password said after its word: "the password is hunter two", then up to 6 words, to a pause over 1 s or the sentence's end.
  // A colon or an equals sign on the password word, or as a word of its own after it, is its "is" ("the password: …"). A
  // password that ends inside a run of digits ends where the run ends, when the run is a number a rule reads (20 digits at
  // most): "my password is one two three four five six seven eight" keeps no digit heard.
  const saysIs = (k: number): boolean => k < words.length && (SAID_IS.has(bare[k]) || IS_SIGN.test(words[k].text.trim()))
  for (let i = 0; i < words.length; i++) {
    const text = words[i].text.normalize('NFC').trim()
    if (!SAID_LABELS.password.test(text)) continue
    let j = i + 1
    if (j >= words.length || !(saysIs(j) || IS_MARK.test(text))) continue
    while (saysIs(j)) j++
    if (j >= words.length) continue
    let k = j
    while (k + 1 < words.length && k - j < 5 && words[k + 1].start - words[k].end <= PASSWORD_PAUSE && !SENTENCE_END.test(words[k].text)) k++
    const inRun = runsSaid.find((r) => r.first <= k && k < r.last)
    if (inRun && inRun.digits.length <= MAX_RULE_DIGITS) k = inRun.last
    found.push(hitOf(words, 'password', 0.9, j, k, wordsKey(words, j, k)))
  }
  if (kinds.has('name')) for (const h of saidNames(words, options.names)) found.push({ ...h, group: wordsKey(words, h.words[0], h.words[1]) })
  // Kinds on; a hit inside a larger one is dropped, but not when either is an email: an email's forms are its whole
  // address, as written and as said, and nothing of it alone, so a number, a name or a password said as an address's
  // name ("my PIN is 4829 at mybank.com", "john smith at gmail.com" with John Smith listed), or an address said inside a
  // password, keeps its own hit and forms (§7.2).
  const live = found.filter((h) => kinds.has(h.kind)).sort((a, b) => b.words[1] - b.words[0] - (a.words[1] - a.words[0]) || b.score - a.score)
  const kept: SaidHit[] = []
  for (const h of live) if (!kept.some((k) => k.kind !== 'email' && h.kind !== 'email' && k.words[0] <= h.words[0] && k.words[1] >= h.words[1])) kept.push(h)
  return kept.sort((a, b) => a.start - b.start || a.words[0] - b.words[0])
}

/** A group id: 10 characters of [a-z0-9] (§4.4). */
function groupId(random: () => number, taken: Set<string>): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789'
  for (;;) {
    let s = ''
    for (let i = 0; i < 10; i++) s += abc[Math.floor(Math.min(0.999999, Math.max(0, random())) * abc.length)]
    if (!taken.has(s)) {
      taken.add(s)
      return s
    }
  }
}

interface Pending {
  start: number
  end: number
  kind: PrivateKind
  group: string
  hits: number
}

/**
 * The private bleeps of said hits (§7.2, §4.4): each from its first word's start − 0.05 s to its last
 * word's end + 0.05 s (0.15 s for guessed times), `auto`, its kind and group in its word; hits of one
 * said text share a group; a hit inside an existing private bleep adds nothing. One inside an ordinary
 * bleep the user made before Find gets its private bleep over it: only a private bleep gives the hit its
 * spoken forms, its masked translation and its masked AI requests (§7.3-7.6), and both mute the word.
 * The total with `existing` stays at or under MAX_BLEEPS: private bleeps of one group within 1 s are
 * merged first, then across groups, each merge only growing a bleep (it keeps the earlier group); the
 * hits that still cannot be placed are counted in `unplaced`, never dropped silently. Returns the new
 * bleeps only.
 */
export function saidBleeps(hits: readonly SaidHit[], existing: readonly Bleep[] | undefined, random: () => number): { bleeps: Bleep[]; unplaced: number } {
  const have = existing ?? []
  const privately = have.filter(isPrivateBleep)
  const groups = new Map<string, string>()
  const used = new Set<string>()
  for (const b of have) {
    const g = privateGroupOf(b)
    if (g) used.add(g)
  }
  // One bleep a hit, those of one group that overlap joined.
  let list: Pending[] = []
  for (const h of [...hits].sort((a, b) => a.start - b.start)) {
    const pad = h.estimated ? WIDEN_ESTIMATED : WIDEN
    const start = Math.max(0, h.start - pad)
    const end = h.end + pad
    if (!(end > start)) continue
    if (privately.some((b) => b.start <= start + 1e-9 && b.end >= end - 1e-9)) continue
    let g = groups.get(h.group)
    if (!g) groups.set(h.group, (g = groupId(random, used)))
    const prev = list.find((p) => p.group === g && p.start <= end && start <= p.end)
    if (prev) {
      prev.start = Math.min(prev.start, start)
      prev.end = Math.max(prev.end, end)
      prev.hits++
    } else list.push({ start, end, kind: h.kind, group: g, hits: 1 })
  }
  list.sort((a, b) => a.start - b.start)
  const room = Math.max(0, MAX_BLEEPS - have.length)
  // Over the limit: merge neighbours within 1 s, those of one group first, the smallest gap first.
  for (const sameGroup of [true, false]) {
    while (list.length > room) {
      let best = -1
      let gap = Infinity
      for (let i = 0; i + 1 < list.length; i++) {
        const g = list[i + 1].start - list[i].end
        if ((sameGroup && list[i].group !== list[i + 1].group) || g > MERGE_GAP || g >= gap) continue
        best = i
        gap = g
      }
      if (best < 0) break
      const a = list[best]
      const b = list[best + 1]
      list.splice(best, 2, { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end), kind: a.kind, group: a.group, hits: a.hits + b.hits })
    }
  }
  let unplaced = 0
  if (list.length > room) {
    // Keep the bleeps that place the most hits, the earliest first among equals.
    const keep = new Set([...list].sort((a, b) => b.hits - a.hits || a.start - b.start).slice(0, room))
    for (const p of list) if (!keep.has(p)) unplaced += p.hits
    list = list.filter((p) => keep.has(p))
  }
  const ids = new Set(have.map((b) => b.id))
  const bleeps = list.map((p): Bleep => {
    let id = `pb-${p.group}-${Math.round(p.start * 1000).toString(36)}`
    for (let n = 2; ids.has(id); n++) id = `pb-${p.group}-${Math.round(p.start * 1000).toString(36)}-${n}`
    ids.add(id)
    return { id, start: Math.floor(p.start * 1000) / 1000, end: Math.ceil(p.end * 1000) / 1000, word: privateBleepWord(p.kind, p.group), sound: 'tone', auto: true }
  })
  return { bleeps, unplaced }
}

/** Whether a bleep is one this module makes (a private bleep). */
export const isSaidBleep = (b: Pick<Bleep, 'word'>): boolean => isPrivateBleep(b)
