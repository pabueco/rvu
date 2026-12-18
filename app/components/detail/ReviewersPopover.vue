<script setup lang="ts">
import { reviewerDetail, type Reviewer, type Reviewers } from '@core/domain/reviewers'
import { REVIEWER_ROW_BADGES } from '~/lib/badges'
import { HOVER_POPOVER } from '~/lib/hoverPopover'

// Who reviews a PR, on hover. The slot is what's hovered.
const props = defineProps<{
  list: Reviewers
  now: number
  /** Keeps it closed, such as while the picker it sits in is open, so the two don't stack. */
  shut?: boolean
}>()

// Always controlled, since the popover settles whether it is when it mounts.
const peeking = ref(false)

// People and bots are listed alike, the bots set apart and faded.
const sections = computed(() => [
  { heading: null, rows: props.list.people, class: '' },
  { heading: 'Bots', rows: props.list.bots, class: 'opacity-70' },
])

const name = (r: Reviewer) => (r.kind === 'team' ? r.name : `@${r.name}`)
</script>

<template>
  <UPopover
    v-bind="HOVER_POPOVER"
    :content="{ align: 'start' }"
    :open="peeking && !shut"
    @update:open="(open: boolean) => (peeking = open)"
  >
    <slot />
    <template #content>
      <div class="w-max min-w-72 max-w-[min(28rem,90vw)] p-1 text-sm">
        <p v-if="!list.people.length" class="px-2 py-1 text-muted">No reviewers yet.</p>

        <template v-for="section in sections" :key="section.heading ?? 'people'">
          <template v-if="section.rows.length">
            <p
              v-if="section.heading"
              class="mt-1 border-t border-default px-2 pt-2 pb-1 text-xs font-medium text-muted"
            >
              {{ section.heading }}
            </p>
            <ul :class="section.class">
              <li v-for="r in section.rows" :key="r.name" class="flex items-center gap-1.5 px-2 py-1">
                <UIcon
                  :name="REVIEWER_ROW_BADGES[r.state].icon"
                  class="size-4 shrink-0"
                  :class="REVIEWER_ROW_BADGES[r.state].text"
                />
                <span class="min-w-0 flex-1 truncate select-text" :title="name(r)">{{ name(r) }}</span>
                <span
                  class="ml-4 shrink-0 text-xs text-muted"
                  :title="r.at ? new Date(r.at).toLocaleString() : undefined"
                  >{{ reviewerDetail(r, now) }}</span
                >
              </li>
            </ul>
          </template>
        </template>
      </div>
    </template>
  </UPopover>
</template>
