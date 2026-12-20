<script setup lang="ts">
import { shownName } from '@core/agents/agent'
import { awaitsYou, itemOutcome, itemStatus, type Item } from '@core/agents/reports'
import { shortAgo } from '@core/domain/preview'
import { plural } from '@core/domain/words'
import { AGENT_ICON, ITEM_ANSWER_BADGES } from '~/lib/badges'
import { renderLocally } from '~/lib/localMarkdown'

/** An item an agent reported, at its code. Laid out as a thread's card, and dashed, as only the user sees it. */
const props = defineProps<{ item: Item; collapsed: boolean }>()
const emit = defineEmits<{ toggle: [] }>()

const { snapshots } = useWorkspace()
const { reportOf } = useReports()
const { agents } = usePreferences()
const { copyForAgent } = useItemActions()
const { openPanel } = useAgentQuestions()
const attempt = useAttempt()
const now = useNow(60_000)

const pr = computed(() => snapshots.value.get(props.item.prKey)?.pr ?? null)
/** On a stack page, which PR the item is on. */
const place = useStackPlace(() => props.item.prKey)

/** How it ended, as the Agent tab's row shows it. */
const outcome = computed(() => {
  const kind = itemOutcome(props.item)
  const status = itemStatus(props.item, agent => shownName(agent, agents.value))
  return kind && status && { label: status.text, icon: ITEM_ANSWER_BADGES[kind].icon }
})

const actionName = computed(() => reportOf(props.item.prKey, props.item.reportKey)?.actionName ?? 'Agent')
const when = computed(() => shortAgo(props.item.at, now.value))
const absolute = computed(() => new Date(props.item.at).toLocaleString())
const textHtml = computed(() => renderLocally(props.item.text))

/** A single one is mostly the code the card is at. */
const referencesLabel = computed(() => {
  const { length } = props.item.references
  return length > 1 ? plural(length, 'reference') : null
})

const askAgent = () => openPanel({ prKey: props.item.prKey, subject: { kind: 'item', itemKey: props.item.key } })

const menu = [
  [
    {
      label: 'Open on the Agent tab',
      icon: 'i-lucide-maximize-2',
      onSelect: () => openOnAgentTab(props.item.prKey, { kind: 'item', key: props.item.key }),
    },
    {
      label: 'Copy for agent',
      icon: 'i-lucide-copy',
      onSelect: () => void attempt(() => copyForAgent(props.item)),
    },
  ],
]
</script>

<template>
  <CommentCard dashed class="@container" :collapsed="collapsed" @toggle="emit('toggle')">
    <template #badges>
      <StackPlace v-if="place !== null && pr" :place="place" :pr="pr" />
      <UBadge v-if="awaitsYou(item)" label="Needs your decision" color="primary" variant="soft" class="shrink-0" />
      <UBadge
        v-else-if="outcome"
        :label="outcome.label"
        :icon="outcome.icon"
        color="neutral"
        variant="soft"
        class="shrink-0"
      />
      <span
        v-if="item.important"
        class="shrink-0 text-sm font-semibold text-highlighted"
        role="img"
        aria-label="Important"
        >!</span
      >
    </template>

    <template #summary>
      <span class="font-medium text-toned">{{ actionName }}</span> {{ item.title }}
    </template>

    <template #actions>
      <!-- Together, so a narrow card wraps them as one. -->
      <div class="ms-auto flex items-center gap-1.5">
        <AgentAnswerButtons :item="item" in-header />
        <UDropdownMenu :items="menu" :content="{ align: 'end' }">
          <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" aria-label="More" />
        </UDropdownMenu>
      </div>
    </template>

    <!-- As a thread's message. -->
    <article class="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5 p-3">
      <UAvatar :icon="AGENT_ICON" size="xs" />
      <div class="min-w-0">
        <header class="mb-4 flex h-6 items-center gap-1.5 text-sm whitespace-nowrap">
          <span class="min-w-0 truncate font-semibold text-highlighted">{{ actionName }}</span>
          <InlineTag v-for="label in item.labels" :key="label" class="truncate text-muted">{{ label }}</InlineTag>
          <time :datetime="item.at" :title="absolute" class="text-muted">{{ when }}</time>
        </header>

        <div class="space-y-3">
          <h3 class="font-semibold text-highlighted select-text">{{ item.title }}</h3>
          <!-- In a box of its own, as the markdown's styles take its margin. -->
          <div v-if="item.text">
            <MarkdownBody :html="textHtml" variant="comment" />
          </div>
          <UCollapsible v-if="referencesLabel">
            <UButton
              :label="referencesLabel"
              variant="link"
              color="neutral"
              size="xs"
              class="group p-0 text-xs text-muted"
            >
              <template #leading>
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-3.5 transition-transform group-data-[state=open]:rotate-90"
                />
              </template>
            </UButton>
            <template #content>
              <AgentReferences class="mt-1.5" :references="item.references" :pr-key="item.prKey" :code="item.code" />
            </template>
          </UCollapsible>
          <AgentResponses :item="item" />
        </div>
      </div>
    </article>

    <footer class="flex flex-col gap-2 border-t border-default p-3">
      <!-- `data-composer` keeps the card from folding while the note is typed. -->
      <div v-if="item.answer" data-composer>
        <AgentNoteField :item="item" />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <AgentCommentButton :item="item" />
        <UButton label="Ask agent" :icon="AGENT_ICON" size="sm" variant="soft" color="neutral" @click="askAgent" />
      </div>
    </footer>
  </CommentCard>
</template>
