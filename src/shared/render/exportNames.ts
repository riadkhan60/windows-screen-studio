/**
 * What the export dialog names and copies (docs/design/auto-blur.md §7.5): Copy chapters' chapters,
 * the parts of one file per chapter and their file names (each part's thumbnail and sidecars take its
 * stem), the name the save dialog offers, and the name the batch's file names and a share's title
 * start with. All come from the private view, so a chapter named before Find (Polish names chapters
 * before its privacy step) or a name holding a code said aloud leaves Flown masked, as every other
 * output does. The view changes texts only, so the parts' ranges are the stored chapters' own. Pure.
 */
import { planOf } from '../engine/freeze'
import { exportBaseName } from '../import/imported'
import { privateView } from '../privacy/spoken'
import type { Project } from '../types'
import { outputChapters, type OutputChapter } from './chapters'
import { chapterParts, partFileNames, type ChapterPart } from './exportBundle'
import { safeFileName } from './exportPresets'

export interface ExportNames {
  /** The chapters Copy chapters copies, in output seconds. */
  chapters: OutputChapter[]
  /** The parts of one file per chapter. */
  parts: ChapterPart[]
  /** Each part's file name ("02 Billing.mp4"). */
  partNames: string[]
  /** The name the save dialog offers, without its extension. */
  baseName: string
  /** The name the batch's file names and a share's title start with. */
  name: string
}

/** The export dialog's names and Copy chapters' chapters for `project`, its files ending in `ext`, from the private view. */
export function exportNames(project: Project, ext: string): ExportNames {
  const view = privateView(project)
  const parts = chapterParts(view)
  return {
    chapters: outputChapters(view.chapters ?? [], view.clips, planOf(view)),
    parts,
    partNames: partFileNames(parts, ext),
    baseName: safeFileName(exportBaseName(view)),
    name: view.name
  }
}
