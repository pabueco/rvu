<script setup lang="ts">
import type { CodeLines, CodeVersion, Reference } from '@core/agents/references'
import { subjectLabel } from '@core/agents/subject'
import { pathWithLines } from '@core/domain/codeLocation'
import { repoOfPrKey } from '@core/domain/types'
import { changesIn, commitsOf } from '~/composables/workspace/history'
import { AGENT_ICON } from '~/lib/badges'

/** What an agent points at, under the numbers its text names them by: code as snippets, the rest as links. */
const props = defineProps<{
  references: Reference[]
  prKey: string
  /** The commits the agent read the code at. */
  code: Pick<CodeVersion, 'base' | 'head'> | null
}>()

const { snapshots, findThread, openThread } = useWorkspace()
const { openFileIn } = useFiles()
const { itemOf } = useReports()

const repo = computed(() => repoOfPrKey(props.prKey))

const pr = computed(() => snapshots.value.get(props.prKey)?.pr ?? null)
const pointsAtFile = computed(() => props.references.some(({ kind }) => kind === 'file'))

/** The files the PR changes as it is now, as Files lists them. None until they're read, or when they can't be. */
const changedPaths = shallowRef<ReadonlySet<string>>(new Set())
watch(
  // Not `pr` itself, which every sync replaces.
  [pointsAtFile, () => props.prKey, () => pr.value?.baseOid, () => pr.value?.headOid],
  async (_, __, onCleanup) => {
    const superseded = new AbortController()
    onCleanup(() => superseded.abort())

    changedPaths.value = new Set()
    const current = pr.value
    if (!current || !pointsAtFile.value) return

    const files = await commitsOf(current)
      .then(commits => changesIn(current.repo, commits))
      .catch(() => [])
    if (!superseded.signal.aborted) changedPaths.value = new Set(files.map(file => file.path))
  },
  { immediate: true },
)

type Shown =
  | { kind: 'code'; lines: CodeLines; base: string; head: string }
  | { kind: 'link'; icon: string; label: string; open: () => void }
  /** Nothing to open. */
  | { kind: 'text'; text: string }

function itemLink(key: string): Shown {
  const item = itemOf(props.prKey, key)
  if (!item) return { kind: 'text', text: 'An item that isn’t there any more' }

  return {
    kind: 'link',
    icon: AGENT_ICON,
    label: item.title,
    open: () => openOnAgentTab(props.prKey, { kind: 'item', key }),
  }
}

function shownOf(reference: Reference): Shown {
  switch (reference.kind) {
    case 'lines':
      return props.code
        ? { kind: 'code', lines: reference, base: props.code.base, head: props.code.head }
        : { kind: 'text', text: pathWithLines(reference.path, reference) }

    case 'file':
      if (!changedPaths.value.has(reference.path)) return { kind: 'text', text: reference.path }

      return {
        kind: 'link',
        icon: 'i-lucide-file',
        label: reference.path,
        open: () => openFileIn(props.prKey, reference.path),
      }

    case 'comment': {
      const view = findThread(reference.threadKey)
      if (!view) return { kind: 'text', text: 'A comment that isn’t there any more' }

      return {
        kind: 'link',
        icon: 'i-lucide-message-square',
        label: subjectLabel({ kind: 'thread', threadKey: reference.threadKey }, view),
        open: () => void openThread(view),
      }
    }

    case 'item':
      return itemLink(reference.itemKey)
  }
}

const shown = computed(() => props.references.map(shownOf))
</script>

<template>
  <ol class="space-y-3">
    <!-- By place in the list, which is stored and never reordered: two references can be the same. -->
    <li v-for="(reference, index) in shown" :key="index" class="flex items-baseline gap-2 text-sm">
      <span class="shrink-0 text-muted tabular-nums">[{{ index + 1 }}]</span>
      <AgentSnippet
        v-if="reference.kind === 'code'"
        :lines="reference.lines"
        :repo="repo"
        :base="reference.base"
        :head="reference.head"
        class="flex-1"
      />
      <UButton
        v-else-if="reference.kind === 'link'"
        :label="reference.label"
        :icon="reference.icon"
        variant="link"
        color="neutral"
        class="min-w-0 self-center p-0"
        :ui="{ leadingIcon: 'size-4' }"
        @click="reference.open"
      />
      <span v-else class="min-w-0 text-muted select-text">{{ reference.text }}</span>
    </li>
  </ol>
</template>
