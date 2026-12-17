<script setup lang="ts">
import { draftRule } from '@core/domain/commentLinks'
import { messageWebUrl, PROVIDER_LABELS } from '@core/domain/prLinks'
import { REACTIONS } from '@core/domain/reactions'
import { threadForAgent } from '@core/domain/threadForAgent'
import type { ThreadView } from '@core/domain/threadView'
import { canReplyIn, type ConvEvent, type ReactionContent } from '@core/domain/types'
import { openExternal } from '~/platform/tauri'

const props = defineProps<{ event: ConvEvent; view: ThreadView; editSending: boolean }>()
const emit = defineEmits<{ edit: [] }>()

const { providerOf, currentLinkComments } = useWorkspace()
const { linkRuleEdit } = useAppDialogs()
const { requestQuote } = useThreadNavigation()
const { react, remove } = useMessageActions()
const copy = useCopy()

const root = ref<HTMLElement | null>(null)
const pickerOpen = ref(false)
const confirmOpen = ref(false)

const noun = computed(() => {
  if (props.event.kind === 'description') return 'description'
  return props.event.kind === 'review' ? 'review' : 'comment'
})

const reacted = (content: ReactionContent) =>
  Boolean(props.event.reactions?.some(r => r.content === content && r.viewerReacted))

async function pick(content: ReactionContent) {
  pickerOpen.value = false
  const message = root.value?.closest('article')
  react(props.event, content)
  // A first reaction adds a row under the message, which can land below the pane.
  await nextTick()
  message?.scrollIntoView({ block: 'nearest' })
}

/** Clicking the menu's button can clear the selection, so this reads it first. */
let selectedText = ''
function rememberSelection() {
  const selection = window.getSelection()
  const message = root.value?.closest('article')
  const inside =
    selection &&
    !selection.isCollapsed &&
    message &&
    message.contains(selection.anchorNode) &&
    message.contains(selection.focusNode)
  selectedText = inside ? selection.toString() : ''
}

/**
 * What moves focus has to wait for the menu to close. It holds on to focus until
 * then, and afterwards would hand it back to its button.
 */
let afterClose: (() => void) | null = null
const whenClosed = (action: () => void) => () => {
  afterClose = action
}

function onMenuClosed(focus: Event) {
  if (!afterClose) return
  focus.preventDefault()
  afterClose()
  afterClose = null
}

const menu = computed(() => {
  const { event, view } = props
  const provider = providerOf(view.pr.repo)
  const host = PROVIDER_LABELS[provider]
  const url = messageWebUrl(event, view.pr, provider)
  const onGraphite = provider === 'graphite'
  const github = event.url ?? view.pr.url
  const open = (target: string) => () => void openExternal(target)

  return [
    [
      { label: 'Copy link', icon: 'i-lucide-link', onSelect: () => void copy(url, 'link') },
      ...(onGraphite
        ? [
            {
              label: 'Copy link to GitHub',
              icon: 'i-lucide-github',
              onSelect: () => void copy(github, 'link to GitHub'),
            },
          ]
        : []),
      ...(event.body
        ? [
            {
              label: 'Copy text',
              icon: 'i-lucide-text-cursor',
              onSelect: () => void copy(event.body, 'text', { showText: false }),
            },
          ]
        : []),
      // The whole thread, as one comment without the replies around it can mean something else.
      ...(view.thread.kind === 'code'
        ? [
            {
              label: 'Copy thread for agent',
              icon: 'i-lucide-bot',
              onSelect: () => void copy(threadForAgent(view), 'thread for an agent', { showText: false }),
            },
          ]
        : []),
      { label: `Open on ${host}`, icon: 'i-lucide-external-link', onSelect: open(url) },
      ...(onGraphite ? [{ label: 'Open on GitHub', icon: 'i-lucide-external-link', onSelect: open(github) }] : []),
    ],
    // Tools post links as conversation comments, such as a deployed preview.
    ...(event.actor?.kind === 'bot' &&
    event.remote?.kind === 'issue_comment' &&
    !currentLinkComments.value.has(event.id)
      ? [
          [
            {
              label: 'Add to PR links…',
              icon: 'i-lucide-link-2',
              onSelect: whenClosed(() => {
                linkRuleEdit.value = { draft: draftRule(event, view.pr.repo), ruleId: null }
              }),
            },
          ],
        ]
      : []),
    ...(event.body && canReplyIn(view.thread)
      ? [
          [
            {
              label: 'Quote reply',
              icon: 'i-lucide-quote',
              onSelect: whenClosed(() => requestQuote(view.thread.key, selectedText || event.body!)),
            },
          ],
        ]
      : []),
    [
      ...(event.body && event.remote?.can.edit && !props.editSending
        ? [{ label: 'Edit', icon: 'i-lucide-pencil', onSelect: whenClosed(() => emit('edit')) }]
        : []),
      ...(event.remote?.can.delete
        ? [
            {
              label: 'Delete',
              icon: 'i-lucide-trash-2',
              color: 'error' as const,
              onSelect: whenClosed(() => {
                confirmOpen.value = true
              }),
            },
          ]
        : []),
    ],
  ].filter(group => group.length)
})

const deleteConsequence = computed(() =>
  props.event.pending
    ? 'It’s removed from your review. This can’t be undone.'
    : 'It’s removed from GitHub for everyone. This can’t be undone.',
)

function confirmDelete() {
  remove(props.event)
  confirmOpen.value = false
}
</script>

<template>
  <div
    ref="root"
    class="ms-auto -my-1 flex shrink-0 items-center opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100"
  >
    <UPopover v-if="event.remote?.can.react" v-model:open="pickerOpen" :content="{ align: 'end' }">
      <AppTooltip text="React">
        <UButton
          icon="i-lucide-smile-plus"
          size="xs"
          variant="ghost"
          color="neutral"
          :aria-label="`React to this ${noun}`"
        />
      </AppTooltip>
      <template #content>
        <div class="flex gap-0.5 p-1">
          <AppTooltip v-for="reaction in REACTIONS" :key="reaction.content" :text="reaction.label">
            <!-- Stays a plain button: a UButton draws a focus ring on the first emoji when the popover opens. -->
            <button
              type="button"
              class="size-8 rounded-md text-base transition-colors hover:bg-elevated"
              :class="{ 'bg-primary/10 ring-1 ring-primary/60': reacted(reaction.content) }"
              :aria-label="reaction.label"
              :aria-pressed="reacted(reaction.content)"
              @click="pick(reaction.content)"
            >
              {{ reaction.emoji }}
            </button>
          </AppTooltip>
        </div>
      </template>
    </UPopover>

    <UDropdownMenu :items="menu" :content="{ align: 'end', onCloseAutoFocus: onMenuClosed }">
      <AppTooltip text="More actions">
        <UButton
          icon="i-lucide-ellipsis"
          size="xs"
          variant="ghost"
          color="neutral"
          :aria-label="`Actions for this ${noun}`"
          @pointerdown.capture="rememberSelection"
        />
      </AppTooltip>
    </UDropdownMenu>

    <UModal v-model:open="confirmOpen" :title="`Delete this ${noun}?`" :description="deleteConsequence">
      <template #body>
        <div class="flex justify-end gap-2">
          <UButton label="Cancel" variant="ghost" color="neutral" @click="confirmOpen = false" />
          <UButton label="Delete" color="error" @click="confirmDelete" />
        </div>
      </template>
    </UModal>
  </div>
</template>
