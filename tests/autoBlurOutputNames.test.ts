import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { chapterNames } from '../src/shared/chapters/names'
import { planOf, videoDuration } from '../src/shared/engine/freeze'
import { exportBaseName } from '../src/shared/import/imported'
import { NO_NAMES } from '../src/shared/privacy/detect/names'
import { detectSaid, saidBleeps } from '../src/shared/privacy/detect/said'
import { SAID_KINDS } from '../src/shared/privacy/kinds'
import { outputChapters, youtubeChapters } from '../src/shared/render/chapters'
import { chapterParts, partFileNames } from '../src/shared/render/exportBundle'
import { exportNames } from '../src/shared/render/exportNames'
import { batchFileNames, safeFileName } from '../src/shared/render/exportPresets'
import type { Project } from '../src/shared/types'
import { base, words } from './autoBlurFixtures'

/*
 * Auto-blur §7.5: what leaves Flown is named from the private view, as it is written from it. Review
 * findings [1], [9] and [19] of the second review: the export dialog's Copy chapters, the names of
 * one file per chapter (and so their thumbnails' and sidecars'), the batch's file names, the name
 * the save dialog suggests and the guide's file name came from the stored project, so a chapter
 * named before Find (Polish names chapters before its privacy step) or a name holding a code said
 * aloud left Flown as said.
 */

const saved: Record<string, unknown>[] = []
vi.stubGlobal('window', {
  api: {
    saveGuide: async (payload: Record<string, unknown>) => (saved.push(payload), { path: `/out/${String(payload.name)}.md`, bytes: 100 }),
    getBrandKit: async () => ({ colors: [], fonts: [], autoApply: false }),
    brandFile: async () => null
  }
})
// Renderer code: imported at run time so the Node typecheck of tests/ does not follow it.
const GUIDE_RUN = '../src/renderer/src/guide/guideRun'
const { saveGuide } = (await import(/* @vite-ignore */ GUIDE_RUN)) as {
  saveGuide: (format: 'markdown', deps: { project: Project; steps: readonly unknown[]; images: ReadonlyMap<string, unknown>; scale: number; page: 'A4'; signal: AbortSignal }) => Promise<{ path: string } | null>
}

const CODE = /629153|629|153/

/** Captions where a login code is said, and the chapters Find chapters names from them before Find private info. */
function project(): Project {
  const s0 = words('s0', 0.5, 'Welcome to the setup of the new account.')
  const s1 = words('s1', 20.5, 'Your login code is 629153 so type it in now.')
  const p: Project = { ...base('codes', 40), transcript: { language: 'en', provider: 'local', model: 'm', createdAt: '2026-11-20T10:00:00.000Z', segments: [s0, s1] } }
  const names = chapterNames(p, [{ t: 0 }, { t: 20 }])
  return { ...p, chapters: names.map((n, i) => ({ id: `ch${i}`, t: i === 0 ? 0 : 20, title: n.title })) }
}

/** The project after Find private info listened: the code said aloud under a private bleep. */
function found(p: Project): Project {
  const hits = detectSaid(p.transcript, { kinds: SAID_KINDS, regions: ['US'], names: NO_NAMES })
  return { ...p, bleeps: saidBleeps(hits, p.bleeps, () => 0.42).bleeps }
}

describe('auto-blur §7.5: output names and Copy chapters from the private view', () => {
  it('Copy chapters, the files of one file per chapter, the batch files and the save dialog name hold no digit of a code said aloud; the parts keep their ranges (exportNames, which the export dialog takes them from; found by a check: the test built the names itself from the private view, so it held without the dialog\'s fix)', () => {
    const before = project()
    expect(before.chapters!.map((c) => c.title).join(' ')).toMatch(/629153/)
    const after = { ...found(before), name: 'Login code 629153 setup' }
    expect(after.bleeps!.length).toBeGreaterThan(0)
    const names = exportNames(after, 'mp4')
    // Copy chapters: the YouTube timestamps the dialog copies.
    const plan = planOf(after)
    const copied = youtubeChapters(names.chapters, videoDuration(after.clips, plan)).text
    expect(copied).toContain('0:20 Your login code is •••••• so type it in')
    expect(copied).not.toMatch(CODE)
    // One file per chapter: the parts' names, and the same ranges as the stored chapters give.
    expect(names.parts.map((p) => [p.start, p.end, p.editStart])).toEqual(chapterParts(after).map((p) => [p.start, p.end, p.editStart]))
    expect(names.partNames).toHaveLength(2)
    expect(names.partNames[0]).toMatch(/^01 .+\.mp4$/)
    for (const n of names.partNames) expect(n).not.toMatch(CODE)
    // The batch's file names and the name the save dialog suggests.
    expect(batchFileNames(names.name, [{ fileLabel: '1080p', options: { format: 'mp4' } as never }])[0]).toBe('Login code •••••• setup - 1080p.mp4')
    expect(names.baseName).toBe('Login code •••••• setup')
    // Without private bleeps the names are the stored ones, as before.
    const plain = { ...before, name: 'Login code 629153 setup' }
    const kept = exportNames(plain, 'mp4')
    expect(kept.name).toBe('Login code 629153 setup')
    expect(kept.baseName).toBe(safeFileName(exportBaseName(plain)))
    expect(kept.partNames).toEqual(partFileNames(chapterParts(plain), 'mp4'))
    expect(kept.chapters).toEqual(outputChapters(plain.chapters ?? [], plain.clips, planOf(plain)))
    // The stored texts stay as they were.
    expect(after.name).toBe('Login code 629153 setup')
    expect(after.chapters!.map((c) => c.title).join(' ')).toMatch(/629153/)
  })

  it('the export dialog takes Copy chapters, the parts, the batch names and the save name from exportNames', () => {
    const dialog = fs.readFileSync(path.join(__dirname, '../src/renderer/src/editor/ExportDialog.tsx'), 'utf8')
    expect(dialog).toContain('const names = useMemo(() => exportNames(project, FORMAT_EXTENSIONS[options.format]), [project, options.format])')
    expect(dialog).toContain('const { chapters, parts, partNames } = names')
    expect(dialog).toContain('const baseName = names.baseName')
    expect(dialog).toContain('const shownName = names.name')
    expect(dialog.match(/batchFileNames\(shownName, items\)/g)).toHaveLength(2)
    // Nothing named or copied from the stored texts.
    for (const stored of ['outputChapters(', 'chapterParts(', 'partFileNames(', 'exportBaseName(', 'batchFileNames(project.name']) expect(dialog).not.toContain(stored)
  })

  it("the guide is saved under the name of the private view: its title holding a code said aloud is masked, the stored title is not", async () => {
    const after = { ...found(project()), guide: { title: 'Enter code 629153', steps: [] } as unknown as Project['guide'] }
    saved.length = 0
    await saveGuide('markdown', { project: after, steps: [], images: new Map(), scale: 1, page: 'A4', signal: new AbortController().signal })
    expect(saved).toHaveLength(1)
    expect(saved[0].name).toBe('Enter code •••••• guide')
    expect(String(saved[0].markdown)).not.toMatch(CODE)
    expect(after.guide!.title).toBe('Enter code 629153')
  })
})
