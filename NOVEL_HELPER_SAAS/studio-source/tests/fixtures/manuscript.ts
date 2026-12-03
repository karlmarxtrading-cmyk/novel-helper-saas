import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildStandInManuscript } from './standIn'

export const REAL_MANUSCRIPT_NAME = 'ARTIFICIAL_SUPERINTELLIGENCE_BLACKOUT_PRODUCTION_READY(3).md'

const candidates = [
  process.env.NOVEL_HELPER_MANUSCRIPT,
  fileURLToPath(new URL(`./${REAL_MANUSCRIPT_NAME}`, import.meta.url)),
  fileURLToPath(new URL('./manuscript.md', import.meta.url)),
].filter((p): p is string => !!p)

export const realManuscriptPath = candidates.find((p) => existsSync(p)) ?? null

/**
 * The real acceptance manuscript, read into memory (read-only: tests never
 * write to this path). Null when the file has not been placed in
 * tests/fixtures/.
 */
export function loadRealManuscript(): string | null {
  return realManuscriptPath ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(realManuscriptPath)) : null
}

export interface ManuscriptFixture {
  label: string
  fileName: string
  source: string
  real: boolean
}

export function manuscriptFixtures(): ManuscriptFixture[] {
  const fixtures: ManuscriptFixture[] = [
    { label: 'stand-in manuscript (generated)', fileName: 'stand-in.md', source: buildStandInManuscript(), real: false },
  ]
  const real = loadRealManuscript()
  if (real !== null) fixtures.push({ label: 'REAL manuscript', fileName: REAL_MANUSCRIPT_NAME, source: real, real: true })
  return fixtures
}
