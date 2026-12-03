<script setup lang="ts">
import { shownDescription } from '@core/domain/prTitle'
import { sameLogin } from '@core/domain/threadState'
import type { StackPr } from '@core/views/stacks'
import { HOVER_POPOVER } from '~/lib/hoverPopover'
import { progressLabelClass } from '~/lib/progressStyles'

// What a mark in a stack's strip stands for: the status its PRs share, then each PR's
// description and author, top of the stack first as in the list. Each opens its PR.
const props = defineProps<{ prs: StackPr[] }>()
const emit = defineEmits<{ open: [prKey: string] }>()
const { viewer } = useWorkspace()

const lead = computed(() => props.prs[0]!)
const status = computed(() => lead.value.progress?.label ?? (lead.value.loaded ? 'No status' : 'Loading…'))
const topFirst = computed(() => [...props.prs].reverse())

const titleClass = (m: StackPr) => (m.pr.isDraft ? 'text-muted' : 'text-highlighted')
const descriptionOf = (m: StackPr) => shownDescription(m.title)
const authorOf = (m: StackPr) => {
  const login = m.pr.author?.login
  return viewer.value && sameLogin(login, viewer.value.login) ? 'You' : (login ?? 'ghost')
}
</script>

<template>
  <UPopover v-bind="HOVER_POPOVER">
    <slot />
    <template #content>
      <div class="w-80 max-w-full p-1 text-sm">
        <p class="flex items-center gap-1.5 px-2 pt-1 pb-1.5 text-xs text-muted">
          <PrGlyph :tone="lead.progress?.tone ?? null" :approved="lead.progress?.approved" />
          <span :class="progressLabelClass(lead.progress?.tone)">{{ status }}</span>
          <span v-if="prs.length > 1">· {{ prs.length }} PRs</span>
        </p>
        <ul class="max-h-72 overflow-y-auto">
          <li v-for="member in topFirst" :key="member.pr.key">
            <button
              type="button"
              class="flex w-full items-baseline gap-3 rounded-sm px-2 py-1 text-start transition-colors hover:bg-elevated"
              @click="emit('open', member.pr.key)"
            >
              <span class="min-w-0 flex-1 truncate" :class="titleClass(member)">{{ descriptionOf(member) }}</span>
              <span class="shrink-0 text-xs text-muted">{{ authorOf(member) }}</span>
            </button>
          </li>
        </ul>
      </div>
    </template>
  </UPopover>
</template>
