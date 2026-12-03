/**
 * One manuscript, one tab.
 *
 * Two windows writing the same working copy would overwrite each other, so a
 * tab holds a Web Lock on the manuscript it has open. Locks belong to the
 * page: when a tab closes, crashes or reloads, the browser releases them.
 * Where the Locks API does not exist, the app works without this protection.
 */
const lockName = (projectId: string) => `novel-helper:project:${projectId}`

const lockManager = () => (typeof navigator !== 'undefined' ? navigator.locks : undefined)

/**
 * Take the lock for a manuscript. Resolves to a function that releases it, or
 * to false when another tab has it. `waitMs` allows for the page that held it
 * a moment ago (this very tab, before a reload) to finish letting go.
 */
export function acquireProjectLock(projectId: string, waitMs = 400): Promise<(() => void) | false> {
  const locks = lockManager()
  if (!locks) return Promise.resolve(() => undefined)
  return new Promise((resolve) => {
    // No patience at all means "only if it is free right now".
    const waiting = waitMs > 0 && typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = waiting ? setTimeout(() => waiting.abort(), waitMs) : undefined
    locks
      .request(lockName(projectId), waiting ? { signal: waiting.signal } : { ifAvailable: true }, (lock) => {
        clearTimeout(timer)
        if (!lock) return void resolve(false)
        return new Promise<void>((release) => resolve(release))
      })
      .catch((err: unknown) => {
        clearTimeout(timer)
        // Timed out waiting: someone else really has it. Anything else: locks are unusable, carry on without.
        resolve((err as { name?: string } | null)?.name === 'AbortError' ? false : () => undefined)
      })
  })
}

/** Run `work` only if no other live tab has this manuscript open (`own`: this tab is the one that has it). */
export async function whenUnlocked(projectId: string, own: boolean, work: () => Promise<void>): Promise<void> {
  const locks = lockManager()
  if (own || !locks) return work()
  try {
    await locks.request(lockName(projectId), { ifAvailable: true }, async (lock) => {
      if (lock) await work()
    })
  } catch {
    await work()
  }
}
