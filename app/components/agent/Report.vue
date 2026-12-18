<script setup lang="ts">
import { reporterName, type Report } from '@core/agents/reports'
import { shortSha } from '@core/domain/words'
import { renderLocally } from '~/lib/localMarkdown'

/** What a report says as a whole, above its items in the list, and going on with the session or the run behind it. */
const props = defineProps<{ report: Report }>()

const { snapshots } = useWorkspace()
const { reportSession } = useSessionActions()
const { runs } = useActionRuns()
const { runAgain, canRunAgain } = usePrActions()
const { isOwnCopy } = useWorktrees()
const { deleteReport } = useItemActions()
const attempt = useAttempt()

const introductionHtml = computed(() => renderLocally(props.report.introduction))
const reporter = computed(() => reporterName(props.report))

const readAt = computed(() => {
  const { code, folder, prKey } = props.report
  if (!code) return null
  // A snapshot's commit names nothing the user knows.
  if (code.snapshot && !isOwnCopy(folder)) return 'Read in your checkout'

  const newest = snapshots.value.get(prKey)?.pr.headOid
  const isOutdated = !code.snapshot && newest !== undefined && code.head !== newest
  return `Read at ${shortSha(code.head)}${isOutdated ? ' · the PR has newer commits' : ''}`
})

/** Its run, until that's trimmed. */
const run = computed(() => runs.value.find(({ id }) => id === props.report.runId) ?? null)

/** As the pane narrows, the later buttons drop their labels first. */
const LABEL_HIDDEN_BELOW = ['@max-[30rem]:hidden', '@max-[38rem]:hidden', '@max-[44rem]:hidden']

const buttons = computed(() => {
  const session = reportSession(props.report)
  const ofRun = run.value
  return [
    ...(session ? [session] : []),
    ...(ofRun && canRunAgain(ofRun)
      ? [{ label: 'Run again', icon: 'i-lucide-rotate-cw', onSelect: () => void runAgain(ofRun) }]
      : []),
    ...(ofRun ? [{ label: 'Open run', icon: 'i-lucide-arrow-right', onSelect: () => void openRun(ofRun.id) }] : []),
  ].map((button, index) => ({ ...button, labelClass: LABEL_HIDDEN_BELOW[index] }))
})

const menu = [
  [
    {
      label: 'Delete',
      icon: 'i-lucide-trash-2',
      color: 'error' as const,
      onSelect: () => void attempt(() => deleteReport(props.report)),
    },
  ],
]
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Report">
    <AgentPaneHeader :buttons="buttons" :menu="menu">
      <p class="flex min-w-0 items-center gap-1.5 text-sm text-muted">
        <span class="truncate">{{ reporter }}</span>
        <template v-if="readAt">
          <span>·</span>
          <span class="shrink-0">{{ readAt }}</span>
        </template>
      </p>
    </AgentPaneHeader>

    <div tabindex="-1" data-arrow-scroll class="flex-1 min-h-0 overflow-y-auto p-4 pb-8 outline-none">
      <div class="mx-auto max-w-(--content-max-width) space-y-5">
        <h2 class="text-lg font-semibold text-highlighted select-text">{{ report.title }}</h2>
        <!-- In a box of its own, as the markdown's styles take its margin. -->
        <div v-if="report.introduction">
          <MarkdownBody :html="introductionHtml" variant="comment" />
        </div>
        <AgentReferences
          v-if="report.references.length"
          :references="report.references"
          :pr-key="report.prKey"
          :code="report.code"
        />
      </div>
    </div>
  </section>
</template>
