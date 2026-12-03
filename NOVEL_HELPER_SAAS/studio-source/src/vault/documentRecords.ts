import { uiText } from '../i18n/messages/vault-documentRecords'
import { makeSegment, reserveSegmentIds, unitSegments, type MarkdownDocument, type Segment } from '../document'
import { VaultError, type ManuscriptRecord, type SegmentRecord } from './types'

/**
 * The manuscript is stored as its segment model, not as one serialized string:
 *
 *  - an autosave rewrites only the chapters whose object changed;
 *  - `savedRaw` and `savedOrder` survive a reload, so "what differs from the
 *    external file" is still known afterwards;
 *  - `originalNextId` survives too, so the byte-exact joins between untouched
 *    chapters are the same before and after a crash.
 */
export function segmentRecord(projectId: string, segment: Segment): SegmentRecord {
  const record: SegmentRecord = {
    projectId,
    id: segment.id,
    kind: segment.kind,
    raw: segment.raw,
    origin: segment.origin,
    originalNextId: segment.originalNextId,
  }
  // Untouched chapters would otherwise be stored twice.
  if (segment.savedRaw !== segment.raw) record.savedRaw = segment.savedRaw
  return record
}

export function totalWordsOf(doc: MarkdownDocument): number {
  let n = 0
  for (const s of doc.segments) n += s.words
  return n
}

export function manuscriptRecord(projectId: string, doc: MarkdownDocument, seq: number, updatedAt: number): ManuscriptRecord {
  return {
    projectId,
    seq,
    meta: { ...doc.meta, notices: [] },
    order: doc.segments.map((s) => s.id),
    savedOrder: [...doc.savedOrder],
    wordCount: totalWordsOf(doc),
    updatedAt,
  }
}

/** Rebuild the in-memory document exactly as it was when it was stored. */
export function documentFromRecords(manuscript: ManuscriptRecord, records: readonly SegmentRecord[]): MarkdownDocument {
  const byId = new Map(records.map((r) => [r.id, r]))
  const segments = manuscript.order.map((id) => {
    const r = byId.get(id)
    if (!r)
      throw new VaultError(
        'corrupt',
        uiText("theLocalCopyIsIncomplete"),
        uiText("partOfThisManuscriptIsMissingFromOn"),
      )
    return makeSegment({
      id: r.id,
      kind: r.kind,
      raw: r.raw,
      savedRaw: r.savedRaw === undefined ? r.raw : r.savedRaw,
      origin: r.origin,
      originalNextId: r.originalNextId,
    })
  })
  reserveSegmentIds(manuscript.order)
  reserveSegmentIds(manuscript.savedOrder)
  return { meta: { ...manuscript.meta, notices: [] }, segments, savedOrder: [...manuscript.savedOrder] }
}

/** Which segment objects differ between two versions of a document. */
export function diffSegments(previous: MarkdownDocument | null, next: MarkdownDocument): { changed: Segment[]; removedIds: string[] } {
  if (!previous) return { changed: [...next.segments], removedIds: [] }
  const before = new Map(previous.segments.map((s) => [s.id, s]))
  const changed: Segment[] = []
  for (const segment of next.segments) {
    if (before.get(segment.id) !== segment) changed.push(segment)
    before.delete(segment.id)
  }
  return { changed, removedIds: [...before.keys()] }
}

export function unitSummary(doc: MarkdownDocument): { unitCount: number; unitNoun: 'chapter' | 'section' } {
  const units = unitSegments(doc)
  return { unitCount: units.length, unitNoun: doc.segments.some((s) => s.kind === 'chapter') ? 'chapter' : 'section' }
}
