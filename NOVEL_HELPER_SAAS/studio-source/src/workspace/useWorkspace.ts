import { useSyncExternalStore } from 'react'
import { workspace } from './store'
import type { WorkspaceState } from './types'

/**
 * Subscribe to a slice of workspace state. The selector must return a value
 * that is referentially stable while the underlying state is unchanged
 * (a field of the state, or a primitive derived from it).
 */
export function useWorkspace<T>(selector: (state: WorkspaceState) => T): T {
  return useSyncExternalStore(workspace.subscribe, () => selector(workspace.getState()))
}
