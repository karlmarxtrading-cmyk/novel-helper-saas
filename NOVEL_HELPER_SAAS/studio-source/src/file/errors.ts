import { uiText } from '../i18n/messages/file-errors'
export type FileErrorCode =
  | 'unsupported-type'
  | 'too-large'
  | 'unreadable'
  | 'binary'
  | 'encoding'
  | 'permission-denied'
  | 'file-gone'
  | 'write-failed'
  | 'invalid-backup'
  | 'cancelled'

/** An error with a message a writer can act on. `cancelled` is never shown. */
export class FileError extends Error {
  readonly code: FileErrorCode
  readonly canRetryLegacy: boolean
  readonly title: string

  constructor(code: FileErrorCode, title: string, message: string, options?: { cause?: unknown; canRetryLegacy?: boolean }) {
    super(message, options)
    this.name = 'FileError'
    this.canRetryLegacy = options?.canRetryLegacy === true
    this.code = code
    this.title = title
  }
}

export function isCancelled(err: unknown): boolean {
  return (
    (err instanceof FileError && err.code === 'cancelled') ||
    (err instanceof DOMException && err.name === 'AbortError')
  )
}

/** Turn anything thrown by a browser file API into a FileError. */
export function toFileError(err: unknown, action: 'read' | 'write'): FileError {
  if (err instanceof FileError) return err
  const name = (err as { name?: string } | null)?.name
  const detail = err instanceof Error && err.message ? ` (${err.message})` : ''
  if (name === 'AbortError') return new FileError('cancelled', uiText("cancelled"), uiText("cancelled2"), { cause: err })
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return new FileError(
      'permission-denied',
      action === 'write' ? uiText("permissionToSaveWasNotGranted") : uiText("permissionToReadWasNotGranted"),
      action === 'write'
        ? uiText("theBrowserDidNotAllowWritingToThis")
        : uiText("theBrowserDidNotAllowReadingThisFile"),
      { cause: err },
    )
  if (name === 'NotFoundError')
    return new FileError(
      'file-gone',
      uiText("theFileIsNoLongerThere"),
      action === 'write'
        ? uiText("theOriginalFileWasMovedRenamedOrDeleted")
        : uiText("theFileCouldNotBeFoundItMay"),
      { cause: err },
    )
  if (name === 'NoModificationAllowedError' || name === 'InvalidStateError')
    return new FileError(
      'write-failed',
      uiText("theFileCouldNotBeWritten"),
      uiText("theFileIsLockedOrReadOnlyOr"),
      { cause: err },
    )
  if (name === 'QuotaExceededError')
    return new FileError('write-failed', uiText("notEnoughDiskSpace"), uiText("theDiskIsFullFreeSomeSpaceOr"), { cause: err })
  return action === 'write'
    ? new FileError('write-failed', uiText("savingFailed"), uiText("theFileCouldNotBeWrittenYourManuscript", detail), { cause: err })
    : new FileError('unreadable', uiText("theFileCouldNotBeRead"), uiText("theBrowserCouldNotReadThisFile", detail), { cause: err })
}
