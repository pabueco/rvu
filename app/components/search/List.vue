<script setup lang="ts">
import { pickFor, pickKey, type FileScope, type SearchGroup, type SearchRow } from '@core/views/prSearch'
import type { Segment } from '~/components/SegmentedControl.vue'

/** The search's list pane: the field with its options, the group and scope switches, and the results of one group. */
const search = useSearch()
const { term, group, groups, settings, setSettings, results, rows, readingFiles, picked } = search

const field = useTemplateRef<{ inputRef: HTMLInputElement | null }>('field')
/** Starting a search can come before the list is there, so the field looks on mounting too. */
function takeFocus() {
  const input = field.value?.inputRef
  if (!search.focusPending.value || !input) return
  input.focus()
  input.select()
  search.focusPending.value = false
}
onMounted(takeFocus)
watch(search.focusPending, takeFocus, { flush: 'post' })

const GROUP_LABELS: Record<SearchGroup, string> = { files: 'Files', conversation: 'Conversation', agent: 'Agent' }
const groupItems = computed<Segment<SearchGroup>[]>(() =>
  groups.value.map(value => ({ value, label: GROUP_LABELS[value] })),
)

/** Each group's matches. The files' only once they're read, as a count that's still growing would mislead. */
const counts = computed<Record<SearchGroup, number | null>>(() => ({
  files: readingFiles.value ? null : (results.value?.fileMatches ?? null),
  conversation: results.value?.threadMatches ?? null,
  agent: results.value?.itemMatches ?? null,
}))

const SCOPES: Segment<FileScope>[] = [
  { value: 'whole', label: 'Whole files', tooltip: 'Each changed file in full, and the lines the PR removed' },
  { value: 'changed', label: 'Changed lines', tooltip: 'Only the lines the PR added or removed' },
]

const toggles = computed(
  () =>
    [
      { key: 'wholeWord', label: 'ab', tooltip: 'Whole word', on: settings.value.wholeWord },
      { key: 'matchCase', label: 'Aa', tooltip: 'Match case', on: settings.value.matchCase },
    ] as const,
)

const NO_MATCHES: Record<SearchGroup, string> = {
  files: '',
  conversation: 'No matches in the conversation',
  agent: 'No matches in agent items',
}

/** What the list says instead of results. Nothing below two characters, where there's no search yet. */
const emptyText = computed(() => {
  if (!results.value) return null
  if (group.value === 'files' && readingFiles.value) return 'Reading files…'
  if (rows.value.length > 0) return null
  if (group.value !== 'files') return NO_MATCHES[group.value]
  return settings.value.scope === 'whole' ? 'No matches in whole files' : 'No matches in changed lines'
})

const pickedKey = computed(() => (picked.value ? pickKey(picked.value) : null))

function isPicked(row: SearchRow): boolean {
  const pick = pickFor(row)
  return pick !== null && pickKey(pick) === pickedKey.value
}

function open(row: SearchRow) {
  if (row.kind === 'file') {
    search.toggleFold(row.file.path)
    return
  }
  const pick = pickFor(row)
  if (pick) search.pick(pick)
}

const ROW_HEIGHTS: Record<SearchRow['kind'], number> = { file: 30, hit: 24, thread: 52, item: 72 }
const virtualize = computed(() => ({ estimateSize: (index: number) => ROW_HEIGHTS[rows.value[index]?.kind ?? 'hit'] }))

// Only the rows on screen exist, so the picked one is brought into view by its index.
const scroller = useTemplateRef<{
  virtualizer?: { scrollToIndex: (index: number, options: { align: 'auto' }) => void }
}>('scroller')
watch(pickedKey, () => {
  const index = rows.value.findIndex(isPicked)
  if (index !== -1) scroller.value?.virtualizer?.scrollToIndex(index, { align: 'auto' })
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <div class="flex flex-col gap-2 border-b border-default p-3">
      <UInput
        ref="field"
        v-model="term"
        icon="i-lucide-search"
        placeholder="Search"
        size="sm"
        class="w-full"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="off"
        :spellcheck="false"
        :ui="{ trailing: 'pe-1 gap-0.5' }"
        @keydown.esc="field?.inputRef?.blur()"
      >
        <template #trailing>
          <UTooltip v-for="toggle in toggles" :key="toggle.key" :text="toggle.tooltip">
            <UButton
              :label="toggle.label"
              size="xs"
              color="neutral"
              :variant="toggle.on ? 'soft' : 'ghost'"
              :aria-pressed="toggle.on"
              :aria-label="toggle.tooltip"
              class="font-mono"
              :class="toggle.on ? 'text-highlighted' : 'text-dimmed'"
              @click="setSettings({ [toggle.key]: !toggle.on })"
            />
          </UTooltip>
        </template>
      </UInput>

      <SegmentedControl v-model="group" :items="groupItems" size="xs" full>
        <template #trailing="{ item }">
          <span v-if="counts[item.value] !== null" class="text-dimmed">{{ counts[item.value] }}</span>
        </template>
      </SegmentedControl>

      <SegmentedControl
        v-if="group === 'files'"
        :model-value="settings.scope"
        :items="SCOPES"
        size="xs"
        full
        @update:model-value="scope => setSettings({ scope })"
      />
    </div>

    <p v-if="emptyText" class="px-4 py-3 text-sm text-muted">{{ emptyText }}</p>
    <UScrollArea
      v-else-if="results"
      ref="scroller"
      v-slot="{ item: row }"
      :items="rows"
      :virtualize="virtualize"
      class="min-h-0 flex-1 px-1.5 py-1"
    >
      <button
        v-if="row.kind === 'file'"
        type="button"
        class="flex w-full items-center gap-2 rounded-md px-2 pb-0.5 pt-2 text-left text-xs hover:bg-elevated/50"
        :aria-expanded="!row.folded"
        @click="open(row)"
      >
        <UIcon
          :name="row.folded ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'"
          class="size-3.5 shrink-0 text-dimmed"
        />
        <FilesFileIcon :status="row.file.status" />
        <FilePath :path="row.file.path" :marks="row.file.nameSpans" class="min-w-0 flex-1 font-mono text-muted" />
        <span v-if="row.file.changedOnly" class="shrink-0 text-dimmed">Only changed lines</span>
        <span class="shrink-0 text-dimmed">{{ row.file.count }}</span>
      </button>
      <SearchFileHit
        v-else-if="row.kind === 'hit'"
        :path="row.path"
        :hit="row.hit"
        :selected="isPicked(row)"
        @click="open(row)"
      />
      <SearchThreadRow
        v-else-if="row.kind === 'thread'"
        :thread="row.thread"
        :selected="isPicked(row)"
        @click="open(row)"
      />
      <SearchItemRow v-else :item="row.item" :selected="isPicked(row)" @click="open(row)" />
    </UScrollArea>
  </div>
</template>
