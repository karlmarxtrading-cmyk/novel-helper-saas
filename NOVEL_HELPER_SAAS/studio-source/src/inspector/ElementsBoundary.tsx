import { lazyPanel } from '../components/LazyPanel'
export const ElementsBoundary = lazyPanel<object>(() => import('./NotesPanel').then(module => ({ default: module.NotesPanel })))
