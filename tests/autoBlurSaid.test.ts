import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { maskedSegments } from '../src/shared/captions/cleanup'
import { MAX_BLEEPS } from '../src/shared/captions/studioData'
import { isPrivateBleep, privateBleepWord, privateGroupOf, privateKindOf } from '../src/shared/privacy/coverData'
import { compileNames, NO_NAMES } from '../src/shared/privacy/detect/names'
import { detectSaid, digitRuns, saidBleeps, saidWord, transcriptWords, type SaidHit } from '../src/shared/privacy/detect/said'
import { runReadingsOf, sayingsOf } from '../src/shared/privacy/detect/saidDigits'
import { SAID_KINDS } from '../src/shared/privacy/kinds'
import { maskRequest } from '../src/shared/privacy/aiRequest'
import { maskPrivate, privateView, spokenForms, trackText, type SpokenForms } from '../src/shared/privacy/spoken'
import type { Bleep, Project, Transcript } from '../src/shared/types'
import { base } from './autoBlurFixtures'
import { ROOT, speechTranscript } from './autoBlurRulesFixtures'

/* Auto-blur P3: secrets said aloud (docs/design/auto-blur.md §7.2, §4.4, tests 129-133, 225 and 226). */

/** The hits of captions written as a speech vector, each with its own words. */
function said(words: string, opts: { names?: string[]; regions?: string[]; transcript?: Transcript } = {}): { kind: string; words: string; score: number; hit: SaidHit }[] {
  const tr = opts.transcript ?? speechTranscript(words)
  const flat = transcriptWords(tr)
  return detectSaid(tr, { kinds: SAID_KINDS, regions: opts.regions ?? ['US', 'BD'], names: opts.names ? compileNames(opts.names, []) : NO_NAMES }).map((h) => ({
    kind: h.kind,
    words: flat.slice(h.words[0], h.words[1] + 1).map((w) => w.text).join(' '),
    score: h.score,
    hit: h
  }))
}
const kinds = (words: string, opts?: Parameters<typeof said>[1]): string[] => said(words, opts).map((h) => `${h.kind}: ${h.words}`)
const sequence = (seed: number) => {
  let x = seed
  return () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32
}

describe('auto-blur P3: secrets said aloud', () => {
  it('129. the digit stream across captions and full stops; a 2.0 s pause ends a run; and ends a run (the "400, 300 and 1500, 800" vector); finding 10’s card across sentences', () => {
    const runs = (w: string) => digitRuns(transcriptWords(speechTranscript(w))).map((r) => r.digits)
    // Captions and full stops do not end a run.
    expect(runs('the card is 4917 6123. || 4567 8904. thanks')).toEqual(['4917612345678904'])
    // A pause over 2.0 s ends one; a shorter one does not.
    expect(runs('four eight two <pause 2.1> nine one three')).toEqual(['482', '913'])
    expect(runs('four eight two <pause 1.5> nine one three')).toEqual(['482913'])
    // `and` ends a run: as a filler it made a Luhn-valid card of four quantities.
    expect(runs('content clicks at 400, 300 and 1500, 800')).toEqual(['400300', '1500800'])
    expect(kinds('content clicks at 400, 300 and 1500, 800')).toEqual([])
    // Fillers stay inside a run; any other word ends it.
    expect(runs('zero one seven um one two dash three four')).toEqual(['0171234'])
    expect(runs('seven two cats nine')).toEqual(['72', '9'])
    // Finding 10: digits, then number words, across sentences and captions, are one card.
    expect(kinds("it's 4917 6123 4567 eight nine zero four")).toEqual(['card: 4917 6123 4567 eight nine zero four'])
    expect(kinds('my card number is 4917 6123. || 4567 8904. Thanks')).toEqual(['card: 4917 6123. 4567 8904.'])
    // The hit's own words: the number only, never "is" or "thanks".
    const [h] = said('my card number is 4917 6123 || 4567 8904 thanks')
    expect(h.words).toBe('4917 6123 4567 8904')
  })

  it('130. spoken rules: cards with no label, codes, phones (the libphonenumber check), IDs, passwords, emails said aloud and as one token, names by double metaphone', () => {
    expect(kinds('four nine one seven six one two three four five six seven eight nine zero four')).toEqual(['card: four nine one seven six one two three four five six seven eight nine zero four'])
    expect(said('four nine one seven six one two three four five six seven eight nine zero four')[0].score).toBe(0.96)
    // A card with a card word but no network: still a card.
    expect(kinds('the card is 9999 1234 5678 9012')).toEqual(['card: 9999 1234 5678 9012'])
    // Codes need a code word, and are never a year.
    expect(kinds('your verification code || is 4 8 2 9 1 3')).toEqual(['code: 4 8 2 9 1 3'])
    expect(kinds('the code shipped in 2023 and 2024')).toEqual([])
    expect(kinds('four eight two nine one three')).toEqual([])
    // Phones: a phone word; valid for a region by libphonenumber is 0.92, otherwise 0.85; a Bangladeshi mobile needs no label.
    expect(said('call me on 213 373 4253', { regions: ['US'] })[0]).toMatchObject({ kind: 'phone', score: 0.92 })
    expect(said('my number is double five triple one two three four five')[0]).toMatchObject({ kind: 'phone', score: 0.85, words: 'double five triple one two three four five' })
    expect(said('zero one seven one two three four five six seven eight')[0]).toMatchObject({ kind: 'phone', score: 0.92 })
    expect(kinds('213 373 4253', { regions: ['US'] })).toEqual([])
    // IDs with an ID word.
    expect(kinds('my social security number is 123 45 6789')).toEqual(['id: 123 45 6789'])
    // Passwords: a password word then `is`, up to 6 words to a pause over 1 s or a sentence's end.
    expect(kinds('the password is hunter two exclamation. Then click save')).toEqual(['password: hunter two exclamation.'])
    expect(kinds('the password is blue <pause 1.5> sky and more')).toEqual(['password: blue'])
    expect(kinds('it skips password boxes in the form')).toEqual([])
    // Emails said aloud, and written as one token.
    expect(kinds('email me at jane dot doe at gmail dot com')).toEqual(['email: jane dot doe at gmail dot com'])
    expect(kinds('write to riad at the rate gmail dot com')).toEqual(['email: riad at the rate gmail dot com'])
    expect(kinds('send it to jsmith@gmail.com today')).toEqual(['email: jsmith@gmail.com'])
    expect(kinds('send it to billing@example.com today')).toEqual([])
    // Names by double metaphone: a misspelt name that sounds the same, each listed word in order.
    expect(kinds('thanks Steven Clark for joining', { names: ['Stephen Clarke'] })).toEqual(['name: Steven Clark'])
    expect(said('thanks Steven Clark', { names: ['Stephen Clarke'] })[0].score).toBe(0.8)
    expect(kinds('thanks Stephen for joining', { names: ['Stephen Clarke'] })).toEqual([])
    expect(kinds('thanks Simon Clarke for joining', { names: ['Stephen Clarke'] })).toEqual([])
    expect(said('ask Priya Raman', { names: ['Priya Raman'] })[0]).toMatchObject({ kind: 'name', score: 0.97 })
  })

  it('131. Bangla: NFC with য়, ড় and ঢ়; punctuation stripped without vowel signs; the Bangla digit words and English digits said in Bangla script', () => {
    // The caption writes য় as one code point (U+09DF); the word lists hold its NFC form, two code points.
    const precomposed = 'পাসও\u09dfার্ড হলো amar gopon nine'
    expect(precomposed.includes('য়')).toBe(true)
    expect(kinds(precomposed)).toEqual(['password: amar gopon nine'])
    // Punctuation is stripped, vowel signs and the nukta are kept: নয়, is nine, কোড: is the code word.
    expect(kinds('কোড: চার আট দুই নয়, এক তিন')).toEqual(['code: চার আট দুই নয়, এক তিন'])
    expect(digitRuns(transcriptWords(speechTranscript('চার আট দুই নয়, এক তিন'))).map((r) => r.digits)).toEqual(['482913'])
    // ড় and ঢ় written as one code point read as their NFC forms, as the word lists hold them.
    expect(saidWord('\u09dc\u09dd\u09df')).toBe('\u09a1\u09bc\u09a2\u09bc\u09af\u09bc')
    expect(saidWord('নয\u09bc,')).toBe(saidWord('ন\u09df'))
    // Bangla digits, and English digits said in Bangla script.
    expect(kinds('ওটিপি ৪৮২৯১৩')).toEqual(['code: ৪৮২৯১৩'])
    expect(kinds('আমার নম্বর জিরো ওয়ান সেভেন ওয়ান টু থ্রি ফোর ফাইভ সিক্স সেভেন এইট')).toEqual(['phone: জিরো ওয়ান সেভেন ওয়ান টু থ্রি ফোর ফাইভ সিক্স সেভেন এইট'])
    expect(kinds('আমার ইমেইল riad অ্যাট gmail ডট কম')).toEqual(['email: riad অ্যাট gmail ডট কম'])
  })

  it('132. saidBleeps: widening of 0.05 s and 0.15 s for estimated times, kind and group markers, no bleep inside an existing private one', () => {
    const hit = (start: number, end: number, group: string, estimated = false, kind: SaidHit['kind'] = 'card'): SaidHit => ({ kind, score: 0.96, start, end, estimated, group, words: [0, 1] })
    const { bleeps, unplaced } = saidBleeps([hit(10, 12, 'd:4917'), hit(20, 21, 'w:jane', true, 'email')], [], sequence(5))
    expect(unplaced).toBe(0)
    expect(bleeps).toHaveLength(2)
    expect(bleeps[0]).toMatchObject({ start: 9.95, end: 12.05, sound: 'tone', auto: true })
    expect(bleeps[1]).toMatchObject({ start: 19.85, end: 21.15 })
    for (const b of bleeps) {
      expect(isPrivateBleep(b)).toBe(true)
      expect(b.word).toMatch(/^:(card|email):[a-z0-9]{10}$/)
      // The word holds the kind and the group, never the text.
      expect(b.word).not.toMatch(/4917|jane/)
    }
    expect(privateKindOf(bleeps[0])).toBe('card')
    expect(privateKindOf(bleeps[1])).toBe('email')
    // Inside an existing private bleep (Find run again): nothing added; overlapping one only partly: added.
    const existing: Bleep[] = [{ id: 'b-1', start: 9, end: 13, word: privateBleepWord('card', 'k3v9q2m8xa'), sound: 'tone', auto: true }]
    expect(saidBleeps([hit(10, 12, 'd:4917')], existing, sequence(6)).bleeps).toEqual([])
    expect(saidBleeps([hit(12, 14, 'd:4917')], existing, sequence(6)).bleeps).toHaveLength(1)
    // Inside an ordinary bleep the user made before Find: a private bleep over it too (check round 3 after the rebuild).
    const ordinary: Bleep[] = [{ id: 'b-2', start: 9, end: 13, word: 'damn', sound: 'tone' }]
    const over = saidBleeps([hit(10, 12, 'd:4917')], ordinary, sequence(6)).bleeps
    expect(over).toHaveLength(1)
    expect(over[0]).toMatchObject({ start: 9.95, end: 12.05 })
    expect(isPrivateBleep(over[0])).toBe(true)
    // Times never start before 0; ids are unique beside the existing ones.
    const early = saidBleeps([hit(0.01, 0.5, 'd:1'), hit(3, 4, 'd:2')], existing, sequence(7)).bleeps
    expect(early[0].start).toBe(0)
    expect(new Set([...early, ...existing].map((b) => b.id)).size).toBe(3)
  })

  it('a secret Find hears inside an ordinary bleep made before Find gets a private bleep over it, so its typed copies, its translation and the AI requests are masked as under any private bleep, and the sound stays muted (found by check round 3 after the rebuild: no private bleep was added, so none of them was masked)', () => {
    const transcript = speechTranscript('my PIN is 4829 and then press enter')
    const word = transcriptWords(transcript)[3]
    // The user bleeped "4829" with the Bleep tool before running Find.
    const ordinary: Bleep = { id: 'b-user', start: word.start - 0.05, end: word.end + 0.05, word: '4829', sound: 'tone' }
    const hits = detectSaid(transcript, { kinds: SAID_KINDS, regions: ['US'], names: NO_NAMES })
    expect(hits.map((h) => h.kind)).toEqual(['code'])
    const added = saidBleeps(hits, [ordinary], sequence(12)).bleeps
    expect(added).toHaveLength(1)
    expect(added[0].start).toBeLessThanOrEqual(word.start)
    expect(added[0].end).toBeGreaterThanOrEqual(word.end)
    const project: Project = { ...base('ordinary-bleep', 30), transcript: { ...transcript, language: 'en' }, bleeps: [ordinary, ...added], chapters: [{ id: 'ch1', t: 0, title: 'Type 4829' }] }
    expect(maskPrivate('PIN 4829', spokenForms(project))).toBe('PIN ••••')
    expect(privateView(project).chapters![0].title).toBe('Type ••••')
    expect(trackText(project, { id: transcript.segments[0].id, text: 'mi PIN es 4829 y luego pulsa intro' })).toBe('•• ••• •• •••• • ••••• ••••• •••••')
    expect(JSON.stringify(maskRequest({ task: 'chapters', segments: transcript.segments }, project))).not.toContain('4829')
    // The caption shows the word masked, and both bleeps mute it.
    expect(maskedSegments(transcript.segments, project.bleeps)[0].text).not.toMatch(/4829/)
  })

  it('133. speech false hits: Flown’s docs read as speech give at most 10 hits', () => {
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) walk(p, out)
        else if (e.name.endsWith('.md')) out.push(p)
      }
      return out
    }
    // The docs as the rules measured them (§7.2): docs/design/auto-blur.md is left out, as it quotes the spoken vectors.
    const paragraphs = walk(path.join(ROOT, 'docs'))
      .filter((f) => !f.endsWith(path.join('design', 'auto-blur.md')))
      .flatMap((f) => fs.readFileSync(f, 'utf8').split(/\n\s*\n/))
      .map((p) => p.replace(/[`*|#>_[\]()]/g, ' '))
    let words = 0
    let hits = 0
    for (const p of paragraphs) {
      const ws = p
        .split(/\s+/)
        .filter(Boolean)
        .map((w, i) => ({ text: w, start: i * 0.4, end: i * 0.4 + 0.35 }))
      if (!ws.length) continue
      words += ws.length
      hits += detectSaid({ segments: [{ id: 's', start: 0, end: ws[ws.length - 1].end, text: ws.map((w) => w.text).join(' '), words: ws }] }, { kinds: SAID_KINDS, regions: ['US', 'BD'], names: NO_NAMES }).length
    }
    expect(words).toBeGreaterThan(400_000)
    expect(hits).toBeLessThanOrEqual(10)
  }, 120_000)

  it('225. the bleep limit: with 1,999 ordinary bleeps and 5 said hits, saidBleeps keeps the total at 2,000 by merging private bleeps (across groups when needed, only growing them) and reports the hits it could not place', () => {
    const ordinary: Bleep[] = Array.from({ length: MAX_BLEEPS - 1 }, (_v, i) => ({ id: `b-${i}`, start: 100 + i, end: 100.3 + i, word: 'damn', sound: 'tone' }))
    const hit = (start: number, end: number, group: string): SaidHit => ({ kind: 'code', score: 0.9, start, end, estimated: false, group, words: [0, 0] })
    // Three hits close together (two of one said text, one of another) and two far apart.
    const hits = [hit(10, 10.5, 'd:111'), hit(10.9, 11.2, 'd:111'), hit(11.8, 12, 'd:222'), hit(40, 41, 'd:333'), hit(70, 71, 'd:444')]
    const { bleeps, unplaced } = saidBleeps(hits, ordinary, sequence(8))
    expect(ordinary.length + bleeps.length).toBe(MAX_BLEEPS)
    expect(bleeps).toHaveLength(1)
    // The merged bleep only grew: it holds the three close hits, and takes the earlier group.
    expect(bleeps[0].start).toBeLessThanOrEqual(9.95)
    expect(bleeps[0].end).toBeGreaterThanOrEqual(12.05)
    const groups = saidBleeps([hit(10, 10.5, 'd:111')], [], sequence(8)).bleeps
    expect(privateGroupOf(bleeps[0])).toBe(privateGroupOf(groups[0]))
    // The two it could not place are reported.
    expect(unplaced).toBe(2)
    // With room for all, nothing is merged.
    const roomy = saidBleeps(hits, ordinary.slice(0, 100), sequence(8))
    expect(roomy.bleeps).toHaveLength(5)
    expect(roomy.unplaced).toBe(0)
    // Merging stays within 1 s: neighbours further apart are never joined.
    const apart = saidBleeps([hit(10, 10.5, 'd:1'), hit(12, 12.5, 'd:1')], ordinary, sequence(9))
    expect(apart).toMatchObject({ unplaced: 1 })
    expect(apart.bleeps).toHaveLength(1)
  })

  it('226. said groups: two hits of the same said digit string share a group, a different one gets another; the group is in each bleep’s word', () => {
    const tr = speechTranscript('my card is 4917 6123 4567 8904 <pause 5> again 4917 6123 4567 8904 <pause 5> and the code is 4 8 2 9 1 3')
    const hits = detectSaid(tr, { kinds: SAID_KINDS, regions: ['US'], names: NO_NAMES })
    expect(hits.map((h) => h.kind)).toEqual(['card', 'card', 'code'])
    expect(hits[0].group).toBe(hits[1].group)
    expect(hits[2].group).not.toBe(hits[0].group)
    const { bleeps } = saidBleeps(hits, [], sequence(10))
    expect(bleeps).toHaveLength(3)
    const g = bleeps.map((b) => privateGroupOf(b))
    expect(g[0]).toBe(g[1])
    expect(g[2]).not.toBe(g[0])
    for (const b of bleeps) expect(b.word).toBe(`:${privateKindOf(b)}:${privateGroupOf(b)}`)
    // The same said words as one email give one group, written another way another.
    const em = detectSaid(speechTranscript('mail jane at gmail dot com <pause 5> or jane at gmail dot com'), { kinds: SAID_KINDS, regions: [], names: NO_NAMES })
    expect(em).toHaveLength(2)
    expect(em[0].group).toBe(em[1].group)
  })
})

/** The spoken forms of the private bleeps Find makes for `words` said (§7.3). */
function formsOf(words: string, regions = ['US', 'BD']): { project: Project; forms: SpokenForms | null } {
  const transcript = speechTranscript(words)
  const hits = detectSaid(transcript, { kinds: SAID_KINDS, regions, names: NO_NAMES })
  const project: Project = { ...base('said-forms', 120), transcript: { ...transcript, language: 'en' }, bleeps: saidBleeps(hits, [], sequence(11)).bleeps }
  return { project, forms: spokenForms(project) }
}

describe('auto-blur §7.2-7.3: runs across sentence ends, codes in pairs, and the digit forms of every run the rules find', () => {
  it('a number said before or after a number word across a sentence or clause end or a new caption is found with its own words and digits; finding 10 still holds (second review, finding [4])', () => {
    // A number word starting the next sentence, or the caption after, never hides the number; it joins it only where a
    // reading that holds it passes a rule, as the words cannot tell it from the number's last digit (the card word
    // makes 17 digits a card, the phone word 11 digits a phone; six digits said one by one and "Ten" are a code of eight).
    expect(kinds('Pay with 4917 6123 4567 8904. || One second, let me check.')).toEqual(['card: 4917 6123 4567 8904.'])
    expect(kinds('Pay with 4917 6123 4567 8904. One second, let me check.')).toEqual(['card: 4917 6123 4567 8904.'])
    expect(kinds('Pay with 4917 6123 4567 8904 || one more thing')).toEqual(['card: 4917 6123 4567 8904'])
    expect(kinds('My card number is 4917 6123 4567 8904. || One second.')).toEqual(['card: 4917 6123 4567 8904. One'])
    expect(kinds('My card number is 4917 6123 4567 8904. || Twenty twenty-four was the year.')).toEqual(['card: 4917 6123 4567 8904.'])
    expect(kinds('My verification code is 482913. || Two more steps.')).toEqual(['code: 482913.'])
    expect(kinds('My verification code is 482913. || Oh wait, it expired.')).toEqual(['code: 482913.'])
    expect(kinds('The PIN is 4829. || One more thing.')).toEqual(['code: 4829.'])
    expect(kinds('the code is 4829, then two factor is on')).toEqual(['code: 4829,'])
    expect(kinds('your OTP is 4 8 2 9 1 3. || Ten seconds later')).toEqual(['code: 4 8 2 9 1 3. Ten'])
    expect(kinds('Call me at 213 373 4253. || Two things after that.', { regions: ['US'] })).toEqual(['phone: 213 373 4253. Two'])
    // … or ending the sentence before it.
    expect(kinds('That was step two. || 4917 6123 4567 8904 is the card')).toEqual(['card: 4917 6123 4567 8904'])
    // Finding 10: a number a full stop or a new caption splits is found whole; one said in groups with commas too.
    expect(kinds('the card is 4917 6123. || 4567 8904.')).toEqual(['card: 4917 6123. 4567 8904.'])
    expect(kinds('the code is 4, 8, 2, 9')).toEqual(['code: 4, 8, 2, 9'])
    expect(kinds('the code is 4829, 1234')).toEqual(['code: 4829, 1234'])
    // One said in two groups with a full stop between them is one too (a check found it split in two codes, so its
    // typed copies, "4829 1234", were never masked); with speech going on after it, it may be two codes as well, so
    // both groups are bleeped as one hit and every reading is a form.
    expect(kinds('the code is 4829. 1234.')).toEqual(['code: 4829. 1234.'])
    expect(kinds('the code is 4829. 1234 is the backup one')).toEqual(['code: 4829. 1234'])
    expect(formsOf('the code is 4829. 1234 is the backup one').forms!.digits).toEqual(expect.arrayContaining(['48291234', '4829', '1234']))
    // The spoken form is the number's own digits: its typed copies are masked.
    const card = formsOf('My card number is 4917 6123 4567 8904. || One second.').forms!
    expect(card.digits).toEqual(expect.arrayContaining(['4917612345678904', '49176123456789041']))
    expect(maskPrivate('Billing 4917 6123 4567 8904', card)).toBe('Billing •••• •••• •••• ••••')
    expect(maskPrivate('Card 4917-6123-4567-8904', card)).toBe('Card ••••-••••-••••-••••')
    expect(maskPrivate('OTP 482913', formsOf('your OTP is 4 8 2 9 1 3. || Ten seconds later').forms)).toBe('OTP ••••••')
    // Nothing new is found in numbers that sentence ends part.
    for (const none of ['In step one. Two more steps.', 'Call me at five. Six thirty works too.', 'The code is in chapter twelve. Thirty four tests cover it.', 'I have two cats. Three dogs, four birds.']) expect(kinds(none), none).toEqual([])
  })

  it('codes and PINs said in two or three pairs are found; pairs that say a year away from the code word\'s value, or that a sentence end parts, are not (second review, finding [16])', () => {
    expect(kinds('my PIN is forty eight twenty nine')).toEqual(['code: forty eight twenty nine'])
    expect(kinds('my PIN is forty-eight twenty-nine')).toEqual(['code: forty-eight twenty-nine'])
    expect(kinds('my PIN is 48 29')).toEqual(['code: 48 29'])
    expect(kinds('the verification code is twenty five forty eight ninety one')).toEqual(['code: twenty five forty eight ninety one'])
    expect(kinds('the verification code is 25 48 91')).toEqual(['code: 25 48 91'])
    expect(formsOf('my PIN is forty eight twenty nine').forms!.digits).toContain('4829')
    // A year said in pairs away from the code word's value is no code, nor are pairs without a code word.
    for (const none of ['the code shipped in twenty twenty-four', 'the code shipped in twenty twenty four and more', 'the code from nineteen ninety nine', 'we had forty eight twenty nine times', 'The code is in chapter twelve. Thirty four tests cover it.']) expect(kinds(none), none).toEqual([])
  })

  it('a clause end parts a run only beside a number said in words; a stretch is never cut out of a list of numbers said in digits, and pairs a break parts are no code (second review, findings [4] and [16])', () => {
    // Speech vectors as rule-vectors.json writes them: the words said, and every hit with its own words.
    const vectors: { words: string; expect: string[] }[] = [
      // A number word after a comma joins a number written in digits only where a reading that holds it passes a rule:
      // single digits and "two" are a code of seven, "482913" and "two" no code shape, so "two" stays the next clause's.
      { words: 'the code is 4 8 2 9 1 3, two more steps', expect: ['code: 4 8 2 9 1 3, two'] },
      { words: 'the code is 482913, two more steps', expect: ['code: 482913,'] },
      { words: 'Your code for step two: 482913', expect: ['code: 482913'] },
      // Commas between numbers said in words are pauses inside one number (test 131's code); the number is still found before a word.
      { words: 'four nine one seven, six one two three, four five six seven, eight nine zero four, one more thing', expect: ['card: four nine one seven, six one two three, four five six seven, eight nine zero four,'] },
      // One number before a comma and a number said in digits after it.
      { words: 'the code is 4829, 13 tries left', expect: ['code: 4829,'] },
      { words: 'the PIN is 48 29, 13 more tries left', expect: ['code: 48 29,'] },
      // A number said in groups with commas between them is one number.
      { words: 'the code is 4829, 1234', expect: ['code: 4829, 1234'] },
      { words: 'call me on zero one seven one two, three four five six seven eight', expect: ['phone: zero one seven one two, three four five six seven eight'] },
      // Negative vectors: a list of numbers said in digits after a code word is no code, whole or in part.
      { words: 'the code style is rgb 100, 200, 15', expect: [] },
      { words: 'the colour code is 255, 128, 0', expect: [] },
      { words: 'the error code was 404, then 500, then 503', expect: [] },
      // Pairs with a comma between them are no code, whole or in part, nor made one by a number word beyond a sentence or clause end; nor a year in pairs.
      { words: 'the code is 48, 29, 13', expect: [] },
      { words: 'the code is 48, 29, 13. Two more tries.', expect: [] },
      { words: 'Your code, step two: 25, 48, 91', expect: [] },
      { words: 'the code is in lines 12, 34', expect: [] },
      { words: 'the code was written in twenty twenty-four. Twenty five pages', expect: [] }
    ]
    for (const v of vectors) expect(kinds(v.words), v.words).toEqual(v.expect)
  })

  it('a run the rules find has its digit form, read as they read it: fillers, "oh", "double" and every language\'s number words (second review, finding [18])', () => {
    const support = 'for support call us on two one three um three seven three four two five three'
    expect(kinds(support)).toEqual(['phone: two one three um three seven three four two five three'])
    const { project, forms } = formsOf(support)
    expect(forms!.digits).toContain('2133734253')
    // Its typed copies leave Flown masked: the name, a chapter and the saved description.
    const typed: Project = { ...project, name: 'Support 213-373-4253', chapters: [{ id: 'c', t: 0, title: 'Call 213 373 4253' }], publish: { description: 'Call 213-373-4253 any time.' } as Project['publish'] }
    const view = privateView(typed)
    expect(view.name).toBe('Support •••-•••-••••')
    expect(view.chapters![0].title).toBe('Call ••• ••• ••••')
    expect(view.publish!.description).toBe('Call •••-•••-•••• any time.')
    // Spanish "doble", Hindi पांच (without the chandrabindu), "o" inside a run, and a dash said.
    expect(formsOf('mi número es seis uno dos doble tres cuatro cinco seis siete').forms!.digits).toContain('612334567')
    expect(formsOf('मेरा नंबर है नौ आठ सात छह पांच चार तीन दो एक शून्य').forms!.digits).toContain('9876543210')
    expect(formsOf('my number is five five five o one three four five six seven').forms!.digits).toContain('5550134567')
    expect(formsOf('my number is two one three dash three seven three dash four two five three').forms!.digits).toContain('2133734253')
  })

  it('a number said in words that a new caption, a full stop or an ellipsis splits is found whole, its first or last word too, and a number word that starts the next sentence is bleeped with it, its digits staying a form (found by a check: a number word alone beyond a break was never a digit of the number, so these were missed whole or lost a digit)', () => {
    const vectors: { words: string; expect: string[] }[] = [
      // Split by a new caption at either end (captions end after 12 words, or before a 0.7 s pause).
      { words: 'pay with 4917 6123 4567 eight nine zero || four', expect: ['card: 4917 6123 4567 eight nine zero four'] },
      { words: 'pay with four nine one seven six one two three four five six seven eight nine zero || four', expect: ['card: four nine one seven six one two three four five six seven eight nine zero four'] },
      { words: 'the code is four eight two || nine', expect: ['code: four eight two nine'] },
      { words: 'the code is four || eight two nine', expect: ['code: four eight two nine'] },
      { words: 'my PIN is four eight two nine one || three', expect: ['code: four eight two nine one three'] },
      { words: 'call me on two one three three seven three four two five || three', expect: ['phone: two one three three seven three four two five three'] },
      { words: 'Okay so to log in you need the one time code four eight two || nine and then press enter', expect: ['code: four eight two nine'] },
      { words: 'So for this order I will just pay with it now four || nine one seven six one two three four five six seven eight || nine zero four', expect: ['card: four nine one seven six one two three four five six seven eight nine zero four'] },
      { words: 'So for this order I will just pay with my card four || nine one seven six one two three four five six seven eight || nine zero four', expect: ['card: four nine one seven six one two three four five six seven eight nine zero four'] },
      // Its digits parted by full stops or ellipses, or its last digits by a full stop with nothing said after them.
      { words: 'the code is four. eight. two. nine.', expect: ['code: four. eight. two. nine.'] },
      { words: 'my PIN is four... eight... two... nine', expect: ['code: four... eight... two... nine'] },
      { words: 'my PIN is four… eight… two… nine…', expect: ['code: four… eight… two… nine…'] },
      { words: 'The PIN is four. Eight two nine.', expect: ['code: four. Eight two nine.'] },
      { words: 'the code is four eight two nine. || One three.', expect: ['code: four eight two nine. One three.'] },
      // Bangla.
      { words: 'আমার পিন চার আট দুই || নয়', expect: ['code: চার আট দুই নয়'] },
      { words: 'আমার পিন চার। আট। দুই। নয়।', expect: ['code: চার। আট। দুই। নয়।'] },
      // A number word that starts the next sentence the words cannot tell from the number's last digit ("…nine. One three
      // and then I press enter"): it is bleeped with the number, whose own digits stay a form (below).
      { words: 'my PIN is four eight two nine. Two more steps.', expect: ['code: four eight two nine. Two'] },
      { words: 'the code is four eight two nine. || One more thing.', expect: ['code: four eight two nine. One'] }
    ]
    for (const v of vectors) expect(kinds(v.words), v.words).toEqual(v.expect)
    expect(formsOf('my PIN is four eight two nine. Two more steps.').forms!.digits).toEqual(expect.arrayContaining(['4829', '48292']))
    expect(formsOf('the code is four eight two nine. || One more thing.').forms!.digits).toEqual(expect.arrayContaining(['4829', '48291']))
    // The whole number's digits are its spoken form.
    expect(formsOf('my PIN is four eight two nine one || three').forms!.digits).toContain('482913')
    expect(formsOf('pay with 4917 6123 4567 eight nine zero || four').forms!.digits).toContain('4917612345678904')
  })

  it('a number a new caption, full stops between its digits said one by one, or ellipses split is found whole, its last digits too, whatever is said after it, and its typed copies are masked; a number word after a sentence end written in the captions is bleeped with it too, as the words cannot tell it from a last digit (found by a check: a new caption, or the last of those stops, then parted it, and its last digits were neither bleeped nor masked)', () => {
    const vectors: { words: string; expect: string[] }[] = [
      // A new caption cut the number (its 12 words, or a 0.7 s pause) and the speech goes on after it.
      { words: 'my PIN is four eight two nine one || three and then I press enter', expect: ['code: four eight two nine one three'] },
      { words: "my PIN is four eight two nine one || three OK let's continue", expect: ['code: four eight two nine one three'] },
      { words: 'my PIN is four eight two nine one || three so type it in', expect: ['code: four eight two nine one three'] },
      { words: 'Okay so to log in you need the one time code four eight two nine one || three and then press enter', expect: ['code: four eight two nine one three'] },
      { words: 'So to log in enter the code that came by text four eight two nine || one three and press enter', expect: ['code: four eight two nine one three'] },
      { words: 'the verification code is four eight two nine one || three then click verify', expect: ['code: four eight two nine one three'] },
      { words: 'your OTP is four eight two nine one || three which expires soon', expect: ['code: four eight two nine one three'] },
      { words: 'my PIN is four eight two nine || one three and then I press enter', expect: ['code: four eight two nine one three'] },
      { words: 'আমার পিন চার আট দুই নয় এক || তিন তারপর এন্টার চাপুন', expect: ['code: চার আট দুই নয় এক তিন'] },
      { words: 'mi código es cuatro ocho dos nueve uno || tres y luego presiono enter', expect: ['code: cuatro ocho dos nueve uno tres'] },
      { words: 'मेरा पिन चार आठ दो नौ एक || तीन फिर एंटर दबाएं', expect: ['code: चार आठ दो नौ एक तीन'] },
      { words: 'my PIN is 4 8 2 9 1 || 3 and then I press enter', expect: ['code: 4 8 2 9 1 3'] },
      { words: 'Okay so to log in you need the one time code 4 8 2 9 1 || 3 and then press enter', expect: ['code: 4 8 2 9 1 3'] },
      { words: 'your verification code is 4 8 2 9 || 1 3 then tap verify', expect: ['code: 4 8 2 9 1 3'] },
      { words: 'the code is four eight two nine || one two three four and press enter', expect: ['code: four eight two nine one two three four'] },
      { words: 'the code is 4829 || 1234 and press enter', expect: ['code: 4829 1234'] },
      // With no sentence end written, a number word after the caption is a digit of the number too.
      { words: 'the code is four eight two nine || one more thing', expect: ['code: four eight two nine one'] },
      // Full stops or ellipses between digits said one by one, as Whisper writes a slow dictation.
      { words: 'the code is four. eight. two. nine. one. three and then press enter', expect: ['code: four. eight. two. nine. one. three'] },
      { words: 'my PIN is four... eight... two... nine... one... three and then I press enter', expect: ['code: four... eight... two... nine... one... three'] },
      { words: 'the code is 4... 8... 2... 9... 1... 3 and then press enter', expect: ['code: 4... 8... 2... 9... 1... 3'] },
      { words: 'my PIN is four… eight… two… nine… one… three, okay?', expect: ['code: four… eight… two… nine… one… three,'] },
      // A number word after a sentence end written in the captions is bleeped with the number whatever is said after it
      // (the words cannot tell "…nine. Two more steps" from "…nine. One three and then I press enter"), past fillers, a
      // new caption or a 2 s pause, and after pairs ("four eight. two nine. Twenty" is a code of six).
      { words: 'my PIN is four eight two nine. Two more steps.', expect: ['code: four eight two nine. Two'] },
      { words: 'my PIN is four eight two nine. Two um more steps.', expect: ['code: four eight two nine. Two'] },
      { words: 'my PIN is four eight two nine. Two || more steps.', expect: ['code: four eight two nine. Two'] },
      { words: 'my PIN is four eight two nine. Two <pause 2.5> more steps.', expect: ['code: four eight two nine. Two'] },
      { words: 'my PIN is four eight two nine. Two um. Right.', expect: ['code: four eight two nine. Two'] },
      { words: 'the code is four eight. two nine. Twenty more steps.', expect: ['code: four eight. two nine. Twenty'] },
      { words: 'my PIN is four eight two nine um. Two more steps.', expect: ['code: four eight two nine um. Two'] },
      { words: 'my PIN is four eight two nine, um. Two more steps.', expect: ['code: four eight two nine, um. Two'] },
      { words: 'the code is 4 8 2 9 uh. 2 more steps.', expect: ['code: 4 8 2 9 uh. 2'] }
    ]
    for (const v of vectors) expect(kinds(v.words), v.words).toEqual(v.expect)
    // The whole number's digits are its spoken form, so every typed copy of it is masked where it leaves Flown.
    const pin = formsOf('my PIN is four eight two nine one || three and then I press enter')
    expect(pin.forms!.digits).toContain('482913')
    for (const [typed, masked] of [
      ['PIN 482913', 'PIN ••••••'],
      ['My PIN is 4 8 2 9 1 3', 'My PIN is • • • • • •'],
      ['Code 482-913', 'Code •••-•••']
    ])
      expect(maskPrivate(typed, pin.forms), typed).toBe(masked)
    const groups = formsOf('the code is 4829 || 1234 and press enter').forms
    for (const [typed, masked] of [
      ['Code 4829 1234', 'Code •••• ••••'],
      ['Code 4829-1234', 'Code ••••-••••'],
      ['Code 48291234', 'Code ••••••••']
    ])
      expect(maskPrivate(typed, groups), typed).toBe(masked)
    // A chapter named from the speech before Find leaves Flown masked.
    const said = formsOf('your verification code is 4 8 2 9 || 1 3 then tap verify')
    const named: Project = { ...said.project, chapters: [{ id: 'c', t: 0, title: 'your verification code is 4 8 2 9 1 3 then tap verify' }] }
    expect(privateView(named).chapters![0].title).toBe('your verification code is • • • • • • then tap verify')
  })

  it('pairs are a code only right after its word ("my PIN is forty eight twenty nine"): a time, a price, a score or a ratio said as two pairs near a code word is none (found by a check: each of these was bleeped as a code)', () => {
    for (const none of [
      "Let's look at the code. We meet at ten thirty.",
      'The code review starts at eleven fifteen tomorrow.',
      'Enter the verification code before twelve thirty.',
      'Your PIN expires at twelve fifteen.',
      'Pin the meeting for ten thirty.',
      'Pin it to the taskbar, then at eleven fifteen it opens.',
      'This code runs the backup at twelve fifteen every night.',
      'This code editor costs fifteen ninety nine a month.',
      'We split the code review sixty forty.',
      'The code ran at 10 30 this morning.',
      'This code runs every day at ten thirty and at eleven forty five.',
      'The code deploys at ten fifteen, then again at noon.',
      'I wrote this code between ten thirty and eleven.',
      'The code change landed at twelve forty.',
      'The code passed with a score of twenty one fourteen.',
      'The code has twelve fifteen lines.',
      'Here is the code. The standup is at nine forty five and the demo at ten thirty.',
      'The verification step takes ten twenty seconds.',
      'Pin the code. Ten thirty works for me.'
    ])
      expect(kinds(none), none).toEqual([])
    // Right after the code word, with "is", "was" or a colon between, pairs are a code.
    for (const [words, want] of [
      ['my PIN is forty eight twenty nine', 'code: forty eight twenty nine'],
      ['the verification code is 25 48 91', 'code: 25 48 91'],
      ['your code: 48 29', 'code: 48 29'],
      ['the PIN was twelve fifteen', 'code: twelve fifteen'],
      ['আমার পিন হলো 48 29', 'code: 48 29']
    ])
      expect(kinds(words), words).toEqual([want])
  })

  it('a code said in two groups with a full stop between them, nothing said after it, is one code, and its typed copies are masked (found by a check: it was two codes, and "Code 4829 1234" was never masked)', () => {
    const { forms } = formsOf('the code is 4829. 1234.')
    expect(forms!.digits).toContain('48291234')
    for (const [typed, masked] of [
      ['Code 4829 1234', 'Code •••• ••••'],
      ['Code 4829-1234', 'Code ••••-••••'],
      ['Code 48291234', 'Code ••••••••']
    ])
      expect(maskPrivate(typed, forms)).toBe(masked)
  })

  it('pairs said as the value of a code\'s word are a code past a filler, an ellipsis, the word for "number" in each language, a pronoun or a preposition before its "is", or an adverb after it, and so is every saying of a code found (found by a check: the pairs rule took none of these, and a code said again was heard in every export)', () => {
    for (const [words, want] of [
      // Fillers and an ellipsis: a hesitation after the code's word.
      ['the code is, um, forty eight twenty nine', 'code: forty eight twenty nine'],
      ['the code is um forty eight twenty nine', 'code: forty eight twenty nine'],
      ['the code is, uh, 48 29', 'code: 48 29'],
      ['the code is... forty eight twenty nine', 'code: forty eight twenty nine'],
      ['the code is… 48 29', 'code: 48 29'],
      // The word for "number" in each language the rules read, and Spanish's label after "código".
      ['my PIN number is forty eight twenty nine', 'code: forty eight twenty nine'],
      ['my PIN number is 48 29', 'code: 48 29'],
      ['code number 48 29', 'code: 48 29'],
      ['আমার পিন নম্বর হলো ৪৮ ২৯', 'code: ৪৮ ২৯'],
      ['আমার পিন নম্বর ৪৮ ২৯', 'code: ৪৮ ২৯'],
      ['আমার পিন নাম্বার হলো ৪৮ ২৯', 'code: ৪৮ ২৯'],
      ['मेरा पिन नंबर 48 29 है', 'code: 48 29'],
      ['mi número de PIN es 48 29', 'code: 48 29'],
      ['el código de verificación es 48 29', 'code: 48 29'],
      ['el código es el 48 29', 'code: 48 29'],
      // A pronoun or a preposition after the code's word: it still heads what the value is of.
      ['the code you need is 48 29', 'code: 48 29'],
      ["the code you'll get is forty eight twenty nine", 'code: forty eight twenty nine'],
      ['the PIN for this account is 48 29', 'code: 48 29'],
      // An adverb between the "is" and the value.
      ['the code is now 48 29', 'code: 48 29'],
      ['the code is just 48 29', 'code: 48 29'],
      ['my PIN is still forty eight twenty nine', 'code: forty eight twenty nine']
    ])
      expect(kinds(words), words).toEqual([want])
    // Every saying of a code found is a code, its group the same: the second is bleeped and masked in the captions too.
    for (const [words, want] of [
      ['my PIN is 48 29. Again, 48 29.', ['code: 48 29.', 'code: 48 29.']],
      ['my PIN is forty eight twenty nine. I repeat, forty eight twenty nine.', ['code: forty eight twenty nine.', 'code: forty eight twenty nine.']],
      ['Type 48 29 when it asks. My PIN is 48 29.', ['code: 48 29', 'code: 48 29.']]
    ] as [string, string[]][]) {
      const hits = said(words)
      expect(hits.map((h) => `${h.kind}: ${h.words}`), words).toEqual(want)
      expect(new Set(hits.map((h) => h.hit.group)).size, words).toBe(1)
      // Each saying is the code's digit form, never the two read as one doubled number, so its typed copies are masked.
      const { project, forms } = formsOf(words)
      expect(project.bleeps!.filter(isPrivateBleep), words).toHaveLength(2)
      expect(forms!.digits, words).toContain('4829')
      expect(forms!.digits, words).not.toContain('48294829')
      expect(maskPrivate('PIN 48 29, typed 4829', forms), words).toBe('PIN •• ••, typed ••••')
      const named: Project = { ...project, chapters: [{ id: 'c', t: 0, title: words }] }
      expect(privateView(named).chapters![0].title, words).not.toMatch(/\d|[০-৯]/)
    }
    // Still none: a time, a price, a score or a ratio, a noun the code's word qualifies before the "is", a preposition
    // after it, more than three words between the code's word and the "is" (its subject is another noun), and pairs a
    // sentence end parts from the code's word.
    for (const none of [
      'The code review is at ten thirty.',
      'The code review is ten thirty tomorrow.',
      'The code freeze is twelve fifteen.',
      'The code review starts at eleven fifteen tomorrow.',
      'This code editor costs fifteen ninety nine a month.',
      'We split the code review sixty forty.',
      'The code passed with a score of twenty one fourteen.',
      'Here is the code. The standup is at nine forty five and the demo at ten thirty.',
      'Enter the code. Forty eight twenty nine people did.',
      'The PIN you set expires at twelve fifteen.',
      'Here is the code for the session that is twelve fifteen.'
    ])
      expect(kinds(none), none).toEqual([])
  })

  it('a number one ellipsis splits is one number when the speech goes on after it, and its typed copies are masked; a number word after an ellipsis is bleeped with it whatever its case (found by a check: one ellipsis was read as a sentence end written in the captions, so the number lost its last digits, which were neither bleeped nor masked)', () => {
    const vectors: { words: string; expect: string[] }[] = [
      // Whisper writes an ellipsis for a hesitation: a pause inside the number, said in words or written in digits.
      { words: 'my PIN is four eight two nine one... three and then I press enter', expect: ['code: four eight two nine one... three'] },
      { words: 'my PIN is four eight two nine one… three and then I press enter', expect: ['code: four eight two nine one… three'] },
      { words: 'my PIN is four eight two nine... one three and then I press enter', expect: ['code: four eight two nine... one three'] },
      { words: 'my PIN is four eight two nine… one three and then I press enter', expect: ['code: four eight two nine… one three'] },
      { words: 'the code is 4 8 2 9 1... 3 and then press enter', expect: ['code: 4 8 2 9 1... 3'] },
      { words: 'the code is 4 8 2 9… 1 3 then tap verify', expect: ['code: 4 8 2 9… 1 3'] },
      { words: 'the code is 4829... 1234 and press enter', expect: ['code: 4829... 1234'] },
      { words: 'the code is 4829… 1234 then press enter', expect: ['code: 4829… 1234'] },
      { words: 'আমার পিন চার আট দুই নয়… এক তিন তারপর এন্টার চাপুন', expect: ['code: চার আট দুই নয়… এক তিন'] },
      { words: 'mi código es cuatro ocho dos nueve… uno tres y luego presiono enter', expect: ['code: cuatro ocho dos nueve… uno tres'] },
      // A word after an ellipsis starting a sentence with a capital letter the words cannot tell from the number's last
      // digit either, in a dictation or not, so it is bleeped with the number and both readings are its forms, as with
      // full stops ("four. eight. two. nine. Two more steps.", below).
      { words: 'my PIN is four eight two nine… Two more steps.', expect: ['code: four eight two nine… Two'] },
      { words: 'the code is four... eight... two... nine... Two more steps.', expect: ['code: four... eight... two... nine... Two'] }
    ]
    for (const v of vectors) expect(kinds(v.words), v.words).toEqual(v.expect)
    for (const [words, typed] of [
      ['my PIN is four eight two nine one... three and then I press enter', ['PIN 482913', 'My PIN is 4 8 2 9 1 3', 'Code 482-913']],
      ['the code is 4 8 2 9… 1 3 then tap verify', ['Code 482913']],
      ['the code is 4829... 1234 and press enter', ['Code 4829 1234', 'Code 4829-1234', 'Code 48291234']]
    ] as const) {
      const forms = formsOf(words).forms
      for (const t of typed) expect(maskPrivate(t, forms), `${t} after "${words}"`).toBe(t.replace(/\d/g, '•'))
    }
  })

  it('a code dictated digit by digit with ellipses stays whole whatever its last stop is (a full stop, or an ellipsis before a capital) and whatever is said after it: every digit is bleeped and masked in the captions, and its typed copies are masked (found by a check: only stops written as a sentence end counted toward the series, so an ellipsis dictation lost its last digits, heard in every export)', () => {
    for (const [words, hit, last, typed] of [
      ['the code is four... eight... two... nine... one... Three and then press enter', 'code: four... eight... two... nine... one... Three', 'Three', 'Code 482913'],
      ['the code is four… eight… two… nine… one… Three, then tap verify', 'code: four… eight… two… nine… one… Three,', 'Three,', 'Code 482913'],
      ['the code is four... eight... two... nine... one. Three and then press enter', 'code: four... eight... two... nine... one. Three', 'Three', 'Code 482913'],
      ['the code is 4... 8... 2... 9... 1. 3 and then press enter', 'code: 4... 8... 2... 9... 1. 3', '3', 'Code 482913'],
      ['my PIN is one... nine... one... zero... nine. Three then tap verify', 'code: one... nine... one... zero... nine. Three', 'Three', 'PIN 191093'],
      ['the code is four... three... two... one... Five and then press enter', 'code: four... three... two... one... Five', 'Five', 'Code 43215'],
      ['mi PIN es cuatro… ocho… dos… nueve… uno… Tres y luego presiono enter', 'code: cuatro… ocho… dos… nueve… uno… Tres', 'Tres', 'PIN 482913']
    ] as const) {
      expect(kinds(words), words).toEqual([hit])
      const { project, forms } = formsOf(words)
      const word = project.transcript!.segments[0].words!.find((w) => w.text === last)!
      expect(project.bleeps!.some((b) => b.start <= word.start && b.end >= word.end), `${last} bleeped in "${words}"`).toBe(true)
      expect(maskedSegments(project.transcript!.segments, project.bleeps)[0].text, words).not.toContain(last.replace(/[,.]$/, ''))
      expect(maskPrivate(typed, forms), `${typed} after "${words}"`).toBe(typed.replace(/\d/g, '•'))
    }
  })

  it('a number said that reads two ways has the digit forms of both, so its typed copies are masked either way: a dictation that the next sentence\'s number word joins, a number a caption with no full stop runs on into the next sentence, a code said twice in a row (found by a check: only the digits of the whole run were its form, so "Code 4829" typed stayed unmasked)', () => {
    // Whole runs, bleeped whole (one more word muted costs little): the digits of the run and of the stretch before its last sentence end or new caption.
    for (const [words, hit, whole, before, typed] of [
      ['the code is four. eight. two. nine. Two more steps.', 'code: four. eight. two. nine. Two', '48292', '4829', ['Code 4829', 'PIN 4 8 2 9', 'Code 48292']],
      ['the code is four... eight... two... nine... Two more steps.', 'code: four... eight... two... nine... Two', '48292', '4829', ['Code 4829', 'PIN 4 8 2 9', 'Code 48292']],
      ['my PIN is four. eight. two. nine. One more thing.', 'code: four. eight. two. nine. One', '48291', '4829', ['PIN 4829']],
      ['the code is 4. 8. 2. 9. 2 more steps.', 'code: 4. 8. 2. 9. 2', '48292', '4829', ['Code 4829']],
      ['আমার পিন চার। আট। দুই। নয়। দুই ধাপ বাকি।', 'code: চার। আট। দুই। নয়। দুই', '48292', '4829', ['PIN 4829', 'পিন ৪৮২৯']],
      ['your code is four eight two nine one three || ten minutes later it expired', 'code: four eight two nine one three ten', '48291310', '482913', ['Code 482913']]
    ] as const) {
      expect(kinds(words), words).toEqual([hit])
      const forms = formsOf(words).forms!
      expect(forms.digits, words).toEqual(expect.arrayContaining([whole, before]))
      for (const t of typed) expect(maskPrivate(t, forms), `${t} after "${words}"`).toBe(t.replace(/[0-9০-৯]/g, '•'))
    }
    // A code said twice in a row, which the rules read as one number: each saying's digits too.
    for (const words of ['my PIN is 48 29, 48 29', 'my PIN is forty eight twenty nine, forty eight twenty nine', 'the code is 4829, 4829 and press enter', 'my PIN is 48 29. 48 29.', "my PIN is 48 29 || 48 29 and that's it"]) {
      const forms = formsOf(words).forms!
      expect(forms.digits, words).toEqual(expect.arrayContaining(['48294829', '4829']))
      for (const t of ['PIN 4829', 'PIN 48 29', 'Code 4829-4829']) expect(maskPrivate(t, forms), `${t} after "${words}"`).toBe(t.replace(/\d/g, '•'))
    }
    // A chapter named from the speech before Find leaves Flown masked.
    const dictated = formsOf('the code is four. eight. two. nine. Two more steps.')
    expect(privateView({ ...dictated.project, chapters: [{ id: 'c', t: 0, title: 'Code 4829' }] }).chapters![0].title).toBe('Code ••••')
    // A reading of fewer than 4 digits is no form of its own (it would mask a page number), before the stop or after it.
    expect(formsOf('my PIN is four eight two || nine one three').forms!.digits).not.toContain('482')
    expect(formsOf('my PIN is four eight two || nine one three').forms!.digits).not.toContain('913')
  })

  it('a number word said just before a code, past a sentence end, an ellipsis or a new caption, joins it at its start, and the code alone is a digit form too, so its typed copies are masked (found by a check: only the stretch before the last stop was a reading, so "the code for step two... four eight two nine" had only 24829 and "Code 4829" typed went unmasked)', () => {
    for (const [words, whole, code, typed] of [
      ['Here is the code for step two... four eight two nine and press enter', '24829', '4829', ['Code 4829', 'Code 48 29']],
      ['Here is the code for step two… four eight two nine one three, then tap verify', '2482913', '482913', ['Code 482913', 'Code 482-913']],
      ['use backup code number two... four eight two nine one three and keep it safe', '2482913', '482913', ['Backup code 482913']],
      ['the PIN for card one... four eight two nine and then enter', '14829', '4829', ['PIN 4829']],
      ['আমার পিন নম্বর দুই… চার আট দুই নয় তারপর এন্টার চাপুন', '24829', '4829', ['PIN 4829', 'পিন ৪৮২৯']],
      ['use backup code number two || four eight two nine one three and keep it safe', '2482913', '482913', ['Backup code 482913']],
      ['Now enter the code. Step two. Four eight two nine.', '24829', '4829', ['Code 4829']],
      ['Okay so the code, at step three. Four eight two nine one three.', '3482913', '482913', ['Code 482913']]
    ] as const) {
      const { project, forms } = formsOf(words)
      // The whole run is bleeped, the word before the code with it (the words cannot tell it from the code's first digit).
      const hits = said(words)
      expect(hits.map((h) => h.hit.group), words).toEqual([`d:${whole}`])
      expect(forms!.digits, words).toEqual(expect.arrayContaining([whole, code]))
      for (const t of typed) expect(maskPrivate(t, forms), `${t} after "${words}"`).toBe(t.replace(/[0-9০-৯]/g, '•'))
      expect(privateView({ ...project, chapters: [{ id: 'c', t: 0, title: typed[0] }] }).chapters![0].title, words).toBe(typed[0].replace(/[0-9০-৯]/g, '•'))
    }
    // A word before the code and one after it: the code between them is a form too.
    const both = formsOf('Here is the code for step two... four eight two nine... Two more steps.').forms!
    expect(both.digits).toEqual(expect.arrayContaining(['248292', '24829', '48292', '4829']))
    expect(maskPrivate('Code 4829', both)).toBe('Code ••••')
  })

  it('a code said three or four times in a row is bleeped and masked in the captions at every saying, and the digits of each saying are a form, so its typed copies are masked (found by a check: only a number said twice split into two equal halves, so three sayings gave one 12-digit form and "PIN 4829" typed stayed unmasked; and said in words, two sayings were one code whose digits no single saying matched, so the third was neither bleeped nor masked)', () => {
    for (const [words, digits, typed] of [
      ['my PIN is 48 29, 48 29, 48 29', ['482948294829', '4829'], ['PIN 4829', 'PIN 48 29']],
      ['my PIN is 48 29. 48 29. 48 29.', ['482948294829', '4829'], ['PIN 4829', 'PIN 48 29']],
      ['the code is 4829, 4829, 4829 and press enter', ['482948294829', '4829'], ['Code 4829']],
      ['my PIN is 4-8-2-9, 4-8-2-9, 4-8-2-9.', ['482948294829', '4829'], ['PIN 4829']],
      ['my PIN is 48 29, 48 29, 48 29, 48 29', ['4829482948294829', '4829'], ['PIN 4829', 'PIN 48 29']],
      ['my number is 01712 345678, 01712 345678, 01712 345678', ['017123456780171234567801712345678', '01712345678'], ['Call 01712 345678', 'Call 01712345678']],
      ['my PIN is forty eight twenty nine, forty eight twenty nine, forty eight twenty nine', ['48294829', '4829'], ['PIN 4829']],
      ['my PIN is forty eight twenty nine. Forty eight twenty nine. Forty eight twenty nine.', ['48294829', '4829'], ['PIN 4829']]
    ] as const) {
      const { project, forms } = formsOf(words)
      expect(project.bleeps!.filter(isPrivateBleep).length, words).toBeGreaterThan(0)
      // Every saying is bleeped: no number of it is shown in the captions.
      expect(maskedSegments(project.transcript!.segments, project.bleeps).map((s) => s.text).join(' '), words).not.toMatch(/\d|forty|eight|twenty|nine/i)
      expect(forms!.digits, words).toEqual(expect.arrayContaining([...digits]))
      for (const t of typed) expect(maskPrivate(t, forms), `${t} after "${words}"`).toBe(t.replace(/\d/g, '•'))
      expect(privateView({ ...project, chapters: [{ id: 'c', t: 0, title: typed[0] }] }).chapters![0].title, words).toBe(typed[0].replace(/\d/g, '•'))
    }
    // Only whole copies of the first saying are sayings: "48 29, 48 29, 48" read as one run is two sayings and a "48" after
    // them, never three (the places where its sayings start and end: 0, 2 and 4); its forms are its stretches between
    // breaks (each comma-parted saying is one), never a third saying it does not hold whole.
    expect(sayingsOf({ tokens: ['48', '29', '48', '29', '48'] })).toEqual([0, 2, 4])
    expect(sayingsOf({ tokens: ['48', '29', '48', '29', '48', '29'] })).toEqual([0, 2, 4, 6])
    expect([...runReadingsOf(['48', '29,', '48', '29,', '48'])!].sort()).toEqual(['294829', '29482948', '4829', '482948', '48294829', '4829482948'])
    expect(runReadingsOf(['48', '29,', '48', '29,', '48', '29'])).toEqual(expect.arrayContaining(['482948294829', '4829']))
  })
})
