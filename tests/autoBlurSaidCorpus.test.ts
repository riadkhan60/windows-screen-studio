import { describe, expect, it } from 'vitest'
import { NO_NAMES } from '../src/shared/privacy/detect/names'
import { detectSaid, saidBleeps, transcriptWords } from '../src/shared/privacy/detect/said'
import { SAID_KINDS } from '../src/shared/privacy/kinds'
import { maskPrivate, spokenForms } from '../src/shared/privacy/spoken'
import { speechTranscript } from './autoBlurRulesFixtures'

/*
 * Auto-blur §7.2-7.3 against the speech corpus (rethink/speech-corpus, 9,206 vectors): a few vectors of each of its
 * families, with the corpus' truth, chosen where the rules get them right and, in every family where 1907446 leaked,
 * vectors it leaked (check-r1, check-r2, check-r3 and final: the cases check rounds 1, 2 and 3, the final check after
 * the rebuild and the regression check after it found, each leaking at the head its round checked, but for a card
 * dictated digit by digit with commas, written to price a bound on card readings that would leave it heard). One letter a caption word: S a word of the
 * secret (bleeped), I a word inside a saying (free), M a neighbouring word the words cannot tell from the secret's
 * (free: the bounded over-cover), N a word that must not be bleeped. Every typed copy is masked (every digit, or for a
 * secret said in words the text it must come out as); every safe text stays as it is, and so do the texts every corpus
 * vector holds.
 */

interface Vector {
  id: string
  said: string
  labels: string
  noHit?: boolean
  typed?: string[]
  /** For a secret said in words (an address), the text each typed copy must come out as; else its digits masked. */
  masked?: Record<string, string>
  safe?: string[]
  regions?: string[]
}

/** Texts whose numbers no secret of these vectors says alone. */
const SAFE = ['Step 2 of 4', 'Page 13', 'Chapter 12', 'We meet at 10:30', 'Released in 2024', 'Four ways to save weight, fourteen tips']

const FAMILIES: Record<string, Vector[]> = {
  'review-2nd': [
    {"id": "review-2nd/001", "said": "my card number is 4917 6123 4567 8904. One more thing to check", "labels": "NNNNSSSSMNNNN", "typed": ["Code 4917612345678904", "Code 4917 6123 4567 8904", "Code 4917-6123-4567-8904", "Billing 4917 6123 4567 8904", "Card 4917-6123-4567-8904"]},
    {"id": "review-2nd/012", "said": "the verification code is twenty five forty eight ninety one", "labels": "NNNNSSSSSS", "typed": ["Code 254891", "Code 25 48 91", "Code 254-891"]},
    {"id": "review-2nd/023", "said": "the code shipped in 20 24", "labels": "NNNNNN", "noHit": true},
  ],
  'finding10': [
    {"id": "finding10/001", "said": "it's 4917 6123 4567 eight nine zero four", "labels": "NSSSSSSS", "typed": ["Code 4917612345678904", "Code 4917 6123 4567 8 9 0 4", "Code 4917-6123-4567-8904", "Billing 4917-6123-4567-8904", "Billing 4917 6123 4567 8904"]},
    {"id": "finding10/003", "said": "the card is 4917 6123. || 4567 8904. thanks", "labels": "NNNSSSSN", "typed": ["Code 4917612345678904", "Code 4917 6123 4567 8904", "Code 4917-6123-4567-8904"]},
    {"id": "finding10/005", "said": "pay with 4917 6123 4567 || eight nine zero four thanks", "labels": "NNSSSSSSSN", "typed": ["Code 4917612345678904", "Code 4917 6123 4567 8 9 0 4", "Code 4917-6123-4567-8904"]},
  ],
  'check1': [
    {"id": "check1/001", "said": "pay with 4917 6123 4567 eight nine zero || four", "labels": "NNSSSSSSS", "typed": ["Code 4917612345678904", "Code 4917 6123 4567 8 9 0 4", "Code 4917-6123-4567-8904"]},
    {"id": "check1/004", "said": "the code is four || eight two nine", "labels": "NNNSSSS", "typed": ["Code 4829", "Code 4 8 2 9"]},
    {"id": "check1/007", "said": "the code is four. eight. two. nine.", "labels": "NNNSSSS", "typed": ["Code 4829", "Code 4 8 2 9"]},
  ],
  'check2': [
    {"id": "check2/068", "said": "the code would be 48 29", "labels": "NNNNSS", "typed": ["Code 4829", "Code 48 29"]},
    {"id": "check2/107", "said": "my PIN is four eight two nine, then two more steps", "labels": "NNNSSSSMMNN", "typed": ["Code 4829", "Code 4 8 2 9"]},
    {"id": "check2/001", "said": "I have four. Eight people came.", "labels": "NNNNNN", "noHit": true},
  ],
  'check3': [
    {"id": "check3/020", "said": "my PIN is forty eight... twenty nine", "labels": "NNNSSSS", "typed": ["Code 4829", "Code 48 29"]},
    {"id": "check3/023", "said": "the code is 48… 29 then press enter", "labels": "NNNSSNNN", "typed": ["Code 4829", "Code 48 29"]},
    {"id": "check3/001", "said": "my PIN is four eight two nine one... three and then I press enter", "labels": "NNNSSSSSSNNNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913", "PIN 482913", "My PIN is 4 8 2 9 1 3"]},
  ],
  'check4': [
    {"id": "check4/042", "said": "my PIN is four eight two nine... One three and then I press enter", "labels": "NNNSSSSSSNNNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913", "PIN 482913"]},
    {"id": "check4/001", "said": "the code is 4... 8... 2... 9... 1. 3 and then press enter", "labels": "NNNSSSSSSNNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
    {"id": "check4/021", "said": "my PIN is forty eight twenty nine, 4829", "labels": "NNNSSSSS", "typed": ["Code 4829", "Code 48 29", "PIN 4829"]},
  ],
  'fixers': [
    {"id": "fixers/008", "said": "the code is four eight two nine, one more thing", "labels": "NNNSSSSMNN", "typed": ["Code 4829", "Code 4 8 2 9"]},
    {"id": "fixers/016", "said": "the code is four, eight, two, nine, one more thing", "labels": "NNNSSSSMNN", "typed": ["Code 4829", "Code 4 8 2 9"]},
    {"id": "fixers/001", "said": "the code is four eight two nine <pause 5> okay and again the code is four eight two nine", "labels": "NNNSSSSNNNNNNSSSS", "typed": ["Code 4829", "Code 4 8 2 9"]},
  ],
  'tests': [
    {"id": "tests/001", "said": "four eight two <pause 2.1> nine one three", "labels": "NNNNNN", "noHit": true},
    {"id": "tests/031", "said": "the code is 4, 8, 2, 9", "labels": "NNNSSSS", "typed": ["Code 4829", "Code 4 8 2 9"]},
    {"id": "tests/065", "said": "The code deploys at ten fifteen, then again at noon.", "labels": "NNNNNNNNNN", "noHit": true},
  ],
  'judge': [
    {"id": "judge/001", "said": "Look at the code on line twelve. Fifteen. Twenty.", "labels": "NNNNNNNNN", "noHit": true},
    {"id": "judge/004", "said": "my PIN is 4829 4829 4829 two more steps", "labels": "NNNSSSMNN", "typed": ["Code 4829", "PIN 4829"]},
    {"id": "judge/007", "said": "the code is sixty eight thirty… two more steps", "labels": "NNNSSSMNN", "typed": ["Code 6830", "Code 68 30"]},
  ],
  'gen-breaks': [
    {"id": "gen-breaks/4+2/w1-w1/stop/goes-on", "said": "my PIN is four eight two nine. one three and then I press enter", "labels": "NNNSSSSSSNNNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
    {"id": "gen-breaks/4+2/d1-w2/excl-cap/goes-on", "said": "my PIN is 4 8 2 9! Thirteen and then I press enter", "labels": "NNNSSSSSNNNNN", "typed": ["Code 482913", "Code 4 8 2 9 13", "Code 482-913"]},
    {"id": "gen-breaks/4+2/w1-w1/stop/end", "said": "my PIN is four eight two nine. one three", "labels": "NNNSSSSSS", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
  ],
  'gen-breaks-bn': [
    {"id": "gen-breaks-bn/w1-w1/danda/goes-on", "said": "আমার পিন চার আট দুই নয়। এক তিন তারপর এন্টার চাপুন", "labels": "NNSSSSSSNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913", "পিন ৪৮২৯১৩"]},
    {"id": "gen-breaks-bn/w1-d1/ell-one/goes-on", "said": "আমার পিন চার আট দুই নয়… ১ ৩ তারপর এন্টার চাপুন", "labels": "NNSSSSSSNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913", "পিন ৪৮২৯১৩"]},
    {"id": "gen-breaks-bn/w1-w1/danda/end", "said": "আমার পিন চার আট দুই নয়। এক তিন", "labels": "NNSSSSSS", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913", "পিন ৪৮২৯১৩"]},
  ],
  'gen-breaks-hi': [
    {"id": "gen-breaks-hi/w1-w1/danda/goes-on", "said": "मेरा पिन चार आठ दो नौ। एक तीन फिर एंटर दबाएं", "labels": "NNSSSSSSNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913", "पिन ४८२९१३"]},
    {"id": "gen-breaks-hi/w1-d1/ell-one/goes-on", "said": "मेरा पिन चार आठ दो नौ… 1 3 फिर एंटर दबाएं", "labels": "NNSSSSSSNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913", "पिन ४८२९१३"]},
    {"id": "gen-breaks-hi/w1-w1/danda/end", "said": "मेरा पिन चार आठ दो नौ। एक तीन", "labels": "NNSSSSSS", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913", "पिन ४८२९१३"]},
  ],
  'gen-breaks-es': [
    {"id": "gen-breaks-es/w1-w1/stop/goes-on", "said": "mi PIN es cuatro ocho dos nueve. uno tres y luego presiono enter", "labels": "NNNSSSSSSNNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
    {"id": "gen-breaks-es/w1-d1/caption/goes-on", "said": "mi PIN es cuatro ocho dos nueve || 1 3 y luego presiono enter", "labels": "NNNSSSSSSNNNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
    {"id": "gen-breaks-es/w1-w1/stop/end", "said": "mi PIN es cuatro ocho dos nueve. uno tres", "labels": "NNNSSSSSS", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
  ],
  'gen-neighbours': [
    {"id": "gen-neighbours/next/w1/comma/two", "said": "my PIN is four eight two nine one three, two more steps", "labels": "NNNSSSSSSMNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
    {"id": "gen-neighbours/prev/d2/excl-cap/two/end", "said": "the code for step two! 48 29 13", "labels": "NNNNMSSS", "typed": ["Code 482913", "Code 48 29 13", "Code 482-913"]},
    {"id": "gen-neighbours/next/w1/stop/two", "said": "my PIN is four eight two nine one three. two more steps", "labels": "NNNSSSSSSMNN", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
  ],
  'gen-repeats': [
    {"id": "gen-repeats/4829/w1/space/x3", "said": "my PIN is four eight two nine four eight two nine four eight two nine", "labels": "NNNSSSSSSSSSSSS", "typed": ["Code 4829", "Code 4 8 2 9"]},
    {"id": "gen-repeats/482913/w2/space/x2", "said": "my PIN is forty eight twenty nine thirteen forty eight twenty nine thirteen", "labels": "NNNSSSSSSSSSS", "typed": ["Code 482913", "Code 48 29 13", "Code 482-913"]},
    {"id": "gen-repeats/4829/w1/space/x2", "said": "my PIN is four eight two nine four eight two nine", "labels": "NNNSSSSSSSS", "typed": ["Code 4829", "Code 4 8 2 9"]},
  ],
  'gen-fillers': [
    {"id": "gen-fillers/en/inside/w1/like/not-in-tables", "said": "the code is four eight two nine like one three", "labels": "NNNSSSSISS", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
    {"id": "gen-fillers/en/before/w2/hmm/not-in-tables", "said": "the code is hmm forty eight twenty nine", "labels": "NNNNSSSS", "typed": ["Code 4829", "Code 48 29"]},
    {"id": "gen-fillers/en/inside/w1/um/table", "said": "the code is four eight two nine um one three", "labels": "NNNSSSSISS", "typed": ["Code 482913", "Code 4 8 2 9 1 3", "Code 482-913"]},
  ],
  'gen-split-ids': [
    {"id": "gen-split-ids/ssn/groups/3/stop", "said": "my social security number is 123. 45 6789 and that is all", "labels": "NNNNNSSSNNNN", "typed": ["Code 123456789", "Code 123 45 6789", "Code 123-45-6789"]},
    {"id": "gen-split-ids/ssn/w1/3/stop-cap", "said": "my social security number is one two three. Four five six seven eight nine and that is all", "labels": "NNNNNSSSSSSSSSNNNN", "typed": ["Code 123456789", "Code 1 2 3 4 5 6 7 8 9", "Code 123-45-6789"]},
    {"id": "gen-split-ids/card/my/groups/8/stop/end", "said": "my card number is 4917 6123. 4567 8904", "labels": "NNNNSSSS", "typed": ["Code 4917612345678904", "Code 4917 6123 4567 8904", "Code 4917-6123-4567-8904"]},
  ],
  'gen-must-not-hit': [
    {"id": "gen-must-not-hit/named/i-have-four-eight/stop", "said": "I have four. eight people came.", "labels": "NNNNNN", "noHit": true},
    {"id": "gen-must-not-hit/named/chapter-three-four/quest-cap", "said": "Chapter three? Four ways to save.", "labels": "NNNNNN", "noHit": true},
    {"id": "gen-must-not-hit/named/the-code-has-four-eight/semicolon", "said": "The code has four; eight people reviewed it.", "labels": "NNNNNNNN", "noHit": true},
  ],
  'check-r1': [
    {"id": "check-r1/tens-mark/pin4/pair0/ell-one/goes-on", "said": "my PIN is forty… eight twenty nine and then press enter", "labels": "NNNSSSSNNNN", "typed": ["Code 4829", "Code 48 29", "PIN 48 29", "Code 48-29"]},
    {"id": "check-r1/tens-mark/card/pair6/comma/end", "said": "my card number is forty nine seventeen sixty one twenty three forty five sixty seven eighty, nine zero four", "labels": "NNNNSSSSSSSSSSSSSSS", "typed": ["Code 4917612345678904", "Code 4917-6123-4567-8904", "Card 4917 6123 4567 8904"]},
    {"id": "check-r1/long-lists/bingo-stops/0", "said": "Next ball. Forty one. Nineteen. Fifty. Eighty three. Six. Nine. Sixty eight. Twelve. Forty six. Seventy four. Seven. Sixty four. Twenty seven. Four. Eleven. Fifty five. Fifty three. Eight. Thirty. Eleven. Seventy. Fifty four. Seven. Seventy two. Fifteen. Twenty eight. Eighty. Eighty. Seventy four. Seven. Bingo!", "labels": "NNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNN", "noHit": true},
    {"id": "check-r1/said-again-later/digits/28-words", "said": "my PIN is 4829. let me show you how to use it at the machine you put the card in and wait for the screen to ask you for it and when then type 4829 and press OK", "labels": "NNNSNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNSNNN", "typed": ["Code 4829", "PIN 4829"]},
    {"id": "check-r1/unpinned/before/words", "said": "Type four eight two nine when it asks. My PIN is four eight two nine.", "labels": "NSSSSNNNNNNSSSS", "typed": ["Code 4829", "Code 4 8 2 9"]},
    {"id": "check-r1/leading-oh/pin", "said": "my PIN is oh four eight two and then press enter", "labels": "NNNSSSSNNNN", "typed": ["Code 0482", "PIN 0482"]},
    {"id": "check-r1/double-triple/code-triple", "said": "the code is triple seven one and then press enter", "labels": "NNNSSSNNNN", "typed": ["Code 7771"]},
    {"id": "check-r1/modals/could-be-digits", "said": "the code could be 48 29 and then you press enter", "labels": "NNNNSSNNNNN", "typed": ["Code 4829", "Code 48 29"]},
    {"id": "check-r1/typed-phone-formats/us-digits", "said": "call me on 213 373 4253 tomorrow", "labels": "NNNSSSN", "typed": ["Tel (213) 373-4253", "Tel 213.373.4253", "Tel +1 213 373 4253", "Tel 1-213-373-4253"]},
    {"id": "check-r1/decimal-price-score/2", "said": "The code costs $15.99 a month", "labels": "NNNNNN", "noHit": true},
  ],
  'check-r2': [
    {"id": "check-r2/pairs/card-words-commas", "said": "pay with forty nine, seventeen, sixty one, twenty three, forty five, sixty seven, eighty nine, oh four", "labels": "NNSSSSSSSSSSSSSSS", "typed": ["Code 4917612345678904", "Code 49 17 61 23 45 67 89 0 4", "Code 4917-6123-4567-8904", "Card 4917 6123 4567 8904", "Card 4917612345678904", "Card 4917-6123-4567-8904"]},
    {"id": "check-r2/pairs/bd-words-commas", "said": "you can reach me on zero one seven one two, thirty four, fifty six, seventy eight", "labels": "NNNNNSSSSSSSSSSS", "typed": ["Code 01712345678", "Code 0 1 7 1 2 34 56 78", "Code 01712-345678", "Call 01712345678", "Call 01712 345678", "Call 01712-345678", "Call +880 1712-345678"]},
    {"id": "check-r2/tf/pin-um", "said": "my PIN is forty um eight twenty nine", "labels": "NNNSISSS", "typed": ["Code 4829", "Code 40 8 29", "PIN 4829", "PIN 48 29"]},
  ],
  'check-r3': [
    {"id": "check-r3/colon-is/pin-account-colon", "said": "the PIN for this account: 48 29", "labels": "NNNNNSS", "typed": ["Code 4829", "Code 48 29", "PIN 4829"]},
    {"id": "check-r3/hindi-english-digits/pin", "said": "मेरा पिन फोर एट टू नाइन है", "labels": "NNSSSSN", "typed": ["Code 4829", "Code 4 8 2 9", "पिन ४८२९", "PIN 4829"]},
    {"id": "check-r3/password-numbers/otp-is-digits", "said": "your one-time password is 482913 and it expires in ten minutes", "labels": "NNNNSMMMMMN", "typed": ["Code 482913", "Code 482-913", "OTP 482913", "Code 482 913", "Password: 482913"]},
    {"id": "check-r3/cvv/security-code", "said": "the security code on the back is four five six", "labels": "NNNNNNNSSS", "typed": ["Code 456", "Code 4 5 6", "CVV 456"]},
    {"id": "check-r3/card-then-digits/comma-00", "said": "pay with three, seven, four, two, three, two, three, two, two, one, eight, three, four, zero, eight, two, nine, zero, four, two. Thanks.", "labels": "NNSSSSSSSSSSSSSSSMMMMMN", "typed": ["Code 374232322183408", "Code 3 7 4 2 3 2 3 2 2 1 8 3 4 0 8", "Code 3742-323221-83408", "Card 374232322183408"]},
  ],
  'check4-gen': [
    {"id": "check4-gen/0003", "said": "Now enter the code. Step two. 33... 90 One more thing.", "labels": "NNNNNMSSMNN", "typed": ["Code 3390", "Code 33 90"]},
    {"id": "check4-gen/1985", "said": "use backup code number two six zero two seven... Two more steps.", "labels": "NNNNMSSSSMNN", "typed": ["Code 6027", "Code 6 0 2 7"]},
    {"id": "check4-gen/0001", "said": "the code is, um, eight seven seven eight nine three. Two more steps.", "labels": "NNNNSSSSSSMNN", "typed": ["Code 877893", "Code 8 7 7 8 9 3", "Code 877-893"]},
  ],
  'final': [
    {"id": "final/email-domain-word/my-email-is", "said": "My email is jsmith at gmail.com, so write that down.", "labels": "NNNSSSNNNN", "typed": ["jsmith@gmail.com"], "masked": {"jsmith@gmail.com": "••••••@•••••.•••"}},
    {"id": "final/email-forms/reach-me-on", "said": "you can reach me on jsmith at gmail dot com", "labels": "NNNNMSSSSS", "typed": ["Contact: jsmith@gmail.com", "jsmith@gmail.com"], "masked": {"Contact: jsmith@gmail.com": "Contact: ••••••@•••••.•••", "jsmith@gmail.com": "••••••@•••••.•••"}},
    {"id": "final/email-forms/two-dots", "said": "my email is john dot smith dot junior at gmail dot com", "labels": "NNNSSSSSSSSS", "typed": ["john.smith.junior@gmail.com"], "masked": {"john.smith.junior@gmail.com": "••••.•••••.••••••@•••••.•••"}},
    {"id": "final/number-before-domain/card-is", "said": "and my card number is 4917 6123 4567 8904 at amazon.com", "labels": "NNNNNSSSSMM", "typed": ["Code 4917612345678904", "Code 4917 6123 4567 8904", "Code 4917-6123-4567-8904", "Card 4917 6123 4567 8904", "4917612345678904", "4917-6123-4567-8904"]},
    {"id": "final/number-before-domain/pin-words-is", "said": "My PIN is four eight two nine at mybank.com", "labels": "NNNSSSSMM", "typed": ["Code 4829", "Code 4 8 2 9", "PIN 4829", "4829"]},
    {"id": "final/number-before-domain/password-digits", "said": "my password is hunter 4829 at github.com", "labels": "NNNSSMM", "typed": ["Code 4829", "hunter4829", "Password: hunter 4829"], "masked": {"hunter4829": "hunter••••", "Password: hunter 4829": "Password: hunter ••••"}},
  ],
}

const hidden = (text: string): string => text.replace(/[0-9০-৯०-९]/gu, '•')

function check(v: Vector): void {
  const transcript = speechTranscript(v.said)
  const words = transcriptWords(transcript)
  expect(words.length, v.id).toBe(v.labels.length)
  const hits = detectSaid(transcript, { kinds: SAID_KINDS, regions: v.regions ?? ['US', 'BD'], names: NO_NAMES })
  if (v.noHit) {
    expect(hits, v.id).toEqual([])
    return
  }
  let x = 3
  const { bleeps } = saidBleeps(hits, [], () => (x = (x * 7 + 1) % 97) / 97)
  const forms = spokenForms({ transcript: { ...transcript, language: 'en' }, bleeps })
  const bleeped = words.map((w) => bleeps.some((b) => b.start <= w.start + 1e-6 && b.end >= w.end - 1e-6))
  words.forEach((w, i) => {
    if (v.labels[i] === 'S') expect(bleeped[i], `${v.id}: "${w.text}" is heard`).toBe(true)
    if (v.labels[i] === 'N') expect(bleeped[i], `${v.id}: "${w.text}" is bleeped`).toBe(false)
  })
  for (const t of v.typed ?? []) expect(maskPrivate(t, forms), `${v.id}: ${t}`).toBe(v.masked?.[t] ?? hidden(t))
  for (const t of [...SAFE, ...(v.safe ?? [])]) expect(maskPrivate(t, forms), `${v.id}: ${t}`).toBe(t)
}

describe('auto-blur §7.2-7.3: the speech corpus, a few vectors of each family', () => {
  for (const [family, vectors] of Object.entries(FAMILIES)) it(`${family}: every secret word bleeped, every typed copy masked, nothing past the item`, () => vectors.forEach(check))
})
