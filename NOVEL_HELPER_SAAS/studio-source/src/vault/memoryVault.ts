import { checkRevision } from './types'
import type {
  BindingRecord,
  ManuscriptRecord,
  NoteRecord,
  ProjectBundle,
  ProjectRecord,
  ProjectSummary,
  RecoveryRecord,
  RevisionMeta,
  RevisionRecord,
  SegmentRecord,
  StoredProject,
  Vault,
  VaultDelta,
} from './types'

/**
 * The fallback vault: same contract, held in this tab's memory.
 *
 * Used when the browser offers no usable on-device database (and in unit
 * tests). Nothing here survives closing the tab, and the app says so plainly
 * instead of pretending the work is safe.
 */
export class MemoryVault implements Vault {
  readonly kind = 'memory' as const

  /** `durable` is only ever true in tests, where this stands in for the real database. */
  constructor(readonly durable = false) {}

  private projects = new Map<string, ProjectRecord>()
  private manuscripts = new Map<string, ManuscriptRecord>()
  private segments = new Map<string, Map<string, SegmentRecord>>()
  private bindings = new Map<string, BindingRecord>()
  private recoveries = new Map<string, RecoveryRecord>()
  private revisions = new Map<string, RevisionRecord>()
  private notes = new Map<string, NoteRecord>()

  /** Test hook: make writes fail the way a full disk would — all of them, or only the kinds listed in `failOnly`. */
  failWrites: Error | null = null
  failOnly: ReadonlySet<'manuscript' | 'project' | 'binding' | 'recovery' | 'revision' | 'note'> | null = null

  private guard(kind: 'manuscript' | 'project' | 'binding' | 'recovery' | 'revision' | 'note') {
    if (this.failWrites && (!this.failOnly || this.failOnly.has(kind))) throw this.failWrites
  }

  async listProjects(): Promise<ProjectSummary[]> {
    return [...this.projects.values()]
      .map((project) => ({
        project: structuredClone(project),
        binding: this.bindings.get(project.id) ?? null,
        recovery: this.recoveries.get(project.id) ?? null,
      }))
      .sort((a, b) => b.project.lastOpenedAt - a.project.lastOpenedAt)
  }

  async loadProject(id: string): Promise<StoredProject | null> {
    const project = this.projects.get(id)
    const manuscript = this.manuscripts.get(id)
    if (!project || !manuscript) return null
    return {
      project: structuredClone(project),
      manuscript: structuredClone(manuscript),
      segments: [...(this.segments.get(id)?.values() ?? [])],
      binding: this.bindings.get(id) ?? null,
      recovery: this.recoveries.get(id) ?? null,
    }
  }

  async commit(delta: VaultDelta): Promise<void> {
    this.guard('manuscript')
    const id = delta.project.id
    checkRevision(this.manuscripts.get(id), delta.expectedSeq ?? delta.manuscript.seq - 1)
    if (delta.notes?.length) this.guard('note')
    for (const { id, record } of delta.notes ?? []) {
      if (record) this.notes.set(id, structuredClone(record))
      else this.notes.delete(id)
    }
    const segments = this.segments.get(id) ?? new Map<string, SegmentRecord>()
    for (const segmentId of delta.deleteSegmentIds) segments.delete(segmentId)
    for (const record of delta.putSegments) segments.set(record.id, record)
    this.segments.set(id, segments)
    this.manuscripts.set(id, structuredClone(delta.manuscript))
    this.projects.set(id, structuredClone(delta.project))
    this.recoveries.set(id, { ...delta.recovery })
  }

  async putProject(project: ProjectRecord, expectedSeq?: number): Promise<void> {
    if (expectedSeq !== undefined) checkRevision(this.manuscripts.get(project.id), expectedSeq)
    this.guard('project')
    this.projects.set(project.id, structuredClone(project))
  }

  async putBinding(projectId: string, binding: BindingRecord | null): Promise<void> {
    this.guard('binding')
    if (binding) this.bindings.set(projectId, { ...binding })
    else this.bindings.delete(projectId)
  }

  async putRecovery(recovery: RecoveryRecord): Promise<void> {
    this.guard('recovery')
    this.recoveries.set(recovery.projectId, { ...recovery })
  }

  async writeProject(bundle: ProjectBundle, options: { replaceRevisions?: boolean; replaceNotes?: boolean } = {}): Promise<void> {
    this.guard('manuscript')
    const id = bundle.project.id
    if (options.replaceRevisions) for (const [key, r] of this.revisions) if (r.projectId === id) this.revisions.delete(key)
    if (options.replaceNotes) for (const [key, n] of this.notes) if (n.projectId === id) this.notes.delete(key)
    this.segments.set(id, new Map(bundle.segments.map((s) => [s.id, s])))
    this.manuscripts.set(id, structuredClone(bundle.manuscript))
    this.projects.set(id, structuredClone(bundle.project))
    this.recoveries.set(id, { ...bundle.recovery })
    for (const revision of bundle.revisions) this.revisions.set(revision.id, { ...revision })
    for (const note of bundle.notes) this.notes.set(note.id, { ...note })
  }

  async deleteProject(id: string, expectedSeq?: number): Promise<void> {
    if (expectedSeq !== undefined) checkRevision(this.manuscripts.get(id), expectedSeq)
    this.projects.delete(id)
    this.manuscripts.delete(id)
    this.segments.delete(id)
    this.bindings.delete(id)
    this.recoveries.delete(id)
    for (const [key, r] of this.revisions) if (r.projectId === id) this.revisions.delete(key)
    for (const [key, n] of this.notes) if (n.projectId === id) this.notes.delete(key)
  }

  async addRevision(revision: RevisionRecord): Promise<void> {
    this.guard('revision')
    this.revisions.set(revision.id, { ...revision })
  }

  async listRevisions(projectId: string): Promise<RevisionMeta[]> {
    return [...this.revisions.values()]
      .filter((r) => r.projectId === projectId)
      .map(({ markdown: _markdown, ...meta }) => meta)
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  async readRevision(id: string): Promise<RevisionRecord | null> {
    const revision = this.revisions.get(id)
    return revision ? { ...revision } : null
  }

  async deleteRevisions(ids: string[]): Promise<void> {
    for (const id of ids) this.revisions.delete(id)
  }

  async countNotes(projectId: string): Promise<number> {
    let count = 0
    for (const note of this.notes.values()) if (note.projectId === projectId) count++
    return count
  }
  async listNotes(projectId: string): Promise<NoteRecord[]> {
    return [...this.notes.values()].filter((n) => n.projectId === projectId).sort((a, b) => a.createdAt - b.createdAt)
  }

  async putNote(note: NoteRecord): Promise<void> {
    this.guard('note')
    this.notes.set(note.id, { ...note })
  }

  async deleteNote(id: string): Promise<void> {
    this.notes.delete(id)
  }

  close(): void {}
}
