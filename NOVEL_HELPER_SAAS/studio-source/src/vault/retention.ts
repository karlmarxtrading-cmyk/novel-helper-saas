import { uiText } from '../i18n/messages/vault-retention'
import { isAutomaticReason, type RevisionMeta } from './types'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/**
 * How long snapshots are kept. History is a safety net, not an archive:
 *
 *  - the newest few are always kept, whatever they are;
 *  - periodic snapshots: all of the last 2 hours, then one per hour for
 *    2 days, then one per day for 30 days;
 *  - named checkpoints ("Before deleting Chapter 8", "File saved"): 90 days;
 *  - never more than `maxCount` per manuscript.
 */
export const RETENTION = {
  keepNewest: 12,
  automaticFullMs: 2 * HOUR,
  automaticHourlyMs: 2 * DAY,
  automaticDailyMs: 30 * DAY,
  checkpointMs: 90 * DAY,
  maxCount: 150,
} as const

export const retentionSummary = () =>
  uiText("novelHelperKeepsEverySnapshotFromTheLast")

/**
 * Ids of the revisions that may be deleted now. `protect` lists checksums that
 * must survive (the text last synced with the external file).
 */
export function revisionsToPrune(metas: readonly RevisionMeta[], now: number, protect: ReadonlySet<string> = new Set()): string[] {
  const newestFirst = [...metas].sort((a, b) => b.createdAt - a.createdAt)
  const keep = new Set<string>()
  const protectedSeen = new Set<string>()
  const buckets = new Set<string>()

  newestFirst.forEach((rev, index) => {
    const age = now - rev.createdAt
    if (index < RETENTION.keepNewest) {
      if (protect.has(rev.checksum)) protectedSeen.add(rev.checksum)
      return void keep.add(rev.id)
    }
    if (protect.has(rev.checksum) && !protectedSeen.has(rev.checksum)) {
      protectedSeen.add(rev.checksum)
      return void keep.add(rev.id)
    }
    if (!isAutomaticReason(rev.reason)) {
      if (age <= RETENTION.checkpointMs) keep.add(rev.id)
      return
    }
    if (age <= RETENTION.automaticFullMs) return void keep.add(rev.id)
    const bucket =
      age <= RETENTION.automaticHourlyMs ? `h${Math.floor(rev.createdAt / HOUR)}` : age <= RETENTION.automaticDailyMs ? `d${Math.floor(rev.createdAt / DAY)}` : null
    // Newest first, so the first snapshot seen in a bucket is the one to keep.
    if (bucket && !buckets.has(bucket)) {
      buckets.add(bucket)
      keep.add(rev.id)
    }
  })

  // Still too many: let go of the oldest periodic snapshots first, then the oldest checkpoints.
  if (keep.size > RETENTION.maxCount) {
    const guarded = new Set(newestFirst.slice(0, RETENTION.keepNewest).map((r) => r.id))
    const droppable = (automatic: boolean) =>
      newestFirst.filter((r) => keep.has(r.id) && !guarded.has(r.id) && !protect.has(r.checksum) && isAutomaticReason(r.reason) === automatic).reverse()
    for (const rev of [...droppable(true), ...droppable(false)]) {
      if (keep.size <= RETENTION.maxCount) break
      keep.delete(rev.id)
    }
  }
  return newestFirst.filter((r) => !keep.has(r.id)).map((r) => r.id)
}
