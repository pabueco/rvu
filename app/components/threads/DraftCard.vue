<script setup lang="ts">
import { previewOf } from '@core/domain/preview'
import { shownDescription } from '@core/domain/prTitle'
import { draftLocation, draftThreadKey, type Draft, type DraftStatus } from '@core/drafts/drafts'
import { DRAFT_BADGES, type Badge } from '~/lib/badges'

const props = defineProps<{
  draft: Draft
  /** For a card outside a PR's group, which can't otherwise say which PR it's on. */
  withTitle?: boolean
}>()

const { send, discard } = useDrafts()
const { snapshots, findThread, titleParser, selectedThreadKey } = useWorkspace()
const { openDraft } = useThreadNavigation()

const threadKey = computed(() => draftThreadKey(props.draft))
const view = computed(() => findThread(threadKey.value))
const selected = computed(() => selectedThreadKey.value === threadKey.value)

const root = ref<HTMLElement>()
useScrollIntoView(root, () => selected.value)
const pr = computed(() => snapshots.value.get(props.draft.prKey)?.pr ?? null)
const prTitle = computed(() => (pr.value ? shownDescription(titleParser.value(pr.value.title)) : ''))

const where = computed(() => draftLocation(view.value?.thread, props.draft))

const preview = computed(() => previewOf(props.draft.body))

const STATES: Record<DraftStatus, Pick<Badge, 'icon' | 'text'> & { label: string }> = {
  // The list keeps held drafts quiet, so they stay grey where the others take the draft color.
  held: { label: 'Draft', icon: DRAFT_BADGES.held.icon, text: 'text-dimmed' },
  queued: { label: 'After next push', icon: DRAFT_BADGES.queued.icon, text: DRAFT_BADGES.queued.text },
  sending: { label: 'Sending…', icon: 'i-lucide-loader-circle', text: `${DRAFT_BADGES.sending.text} animate-spin` },
  failed: { label: 'Failed', icon: DRAFT_BADGES.failed.icon, text: DRAFT_BADGES.failed.text },
}
const state = computed(() => STATES[props.draft.status])
// Everything here is a draft, so saying so on a held one adds nothing.
const stateLabel = computed(() => (props.draft.status === 'held' ? null : state.value.label))
</script>

<template>
  <div
    ref="root"
    class="rounded-md px-2.5 py-1.5 space-y-1 text-sm"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
  >
    <button
      type="button"
      class="block w-full text-left"
      :aria-current="selected ? 'true' : undefined"
      @click="openDraft(draft)"
    >
      <template v-if="withTitle">
        <ThreadsPrTitleRow v-if="pr" :title="prTitle">
          <template #icon>
            <UIcon :name="state.icon" class="size-4 shrink-0" :class="state.text" :aria-label="state.label" />
          </template>
          <span v-if="pr.status !== 'open'" class="shrink-0 text-warning">(closed)</span>
        </ThreadsPrTitleRow>
        <span v-else class="flex items-center gap-1.5 leading-tight text-default">
          <UIcon :name="state.icon" class="size-4 shrink-0" :class="state.text" :aria-label="state.label" />
          <span class="truncate">{{ draft.prKey }}</span>
        </span>
        <span class="mt-1 block truncate pl-5.5 text-muted">
          <template v-if="stateLabel">
            <span :class="{ 'text-error': draft.status === 'failed' }">{{ stateLabel }}</span>
            <span> · </span>
          </template>
          <span>{{ where }}: </span>
          <span class="text-dimmed">{{ preview }}</span>
        </span>
      </template>

      <template v-else>
        <span class="flex items-center gap-1.5">
          <UIcon :name="state.icon" class="size-4 shrink-0" :class="state.text" :aria-label="state.label" />
          <span class="truncate font-medium text-default">
            <template v-if="stateLabel">
              <span :class="{ 'text-error': draft.status === 'failed' }">{{ stateLabel }}</span>
              <span> · </span>
            </template>
            <span>{{ where }}</span>
          </span>
        </span>
        <span class="mt-0.5 block truncate pl-5.5 text-muted">{{ preview }}</span>
      </template>
    </button>
    <p v-if="draft.error" class="text-error select-text" role="alert">
      {{ draft.error }}
    </p>
    <div class="flex gap-1">
      <UButton
        :label="draft.edit ? 'Save now' : 'Send now'"
        variant="soft"
        :disabled="draft.status === 'sending'"
        @click="send(draft)"
      />
      <UButton
        label="Discard"
        variant="ghost"
        color="neutral"
        :disabled="draft.status === 'sending'"
        @click="discard(draft.threadKey)"
      />
    </div>
  </div>
</template>
