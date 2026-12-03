import type { EditorHandle } from '../editor/MarkdownEditor'

/** The mounted source editor, if any. Lets commands reach it without prop drilling. */
export const editorBridge: { current: EditorHandle | null } = { current: null }
