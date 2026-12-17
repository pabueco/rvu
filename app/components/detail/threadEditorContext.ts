import { editorContextOf, type PrEditorContext } from '@core/compose/editing'
import type { ThreadView } from '@core/domain/threadView'
import { historyOf } from '~/composables/workspace/history'

/** For an editor in a thread. A suggestion's lines are read in the repo's checkout. */
export const threadEditorContext = (view: ThreadView): PrEditorContext =>
  editorContextOf(view, (commit, path) => historyOf(view.pr.repo).fileText(commit, path))
