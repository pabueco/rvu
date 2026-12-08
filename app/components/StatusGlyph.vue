<script lang="ts">
import type { ProgressTone } from '@core/domain/prProgress'
import { prState } from '@core/domain/prStatus'
import { PR_STATE_BADGES } from '~/lib/badges'
import { stackIconClass } from '~/lib/progressStyles'

export type StatusGlyphSubject = { kind: 'pr'; prKey: string } | { kind: 'stack'; tone: ProgressTone | null }
</script>

<script setup lang="ts">
// How a PR or stack stands, as the sidebar shows it: an open PR's glyph, a merged or
// closed PR's state, or a stack's icon in its tone. For Activity and the PR and stack bars.
// `md` takes a crumb icon's room, as in the bars. An open PR's glyph keeps its own size inside it.
const props = withDefaults(defineProps<{ subject: StatusGlyphSubject; size?: 'sm' | 'md' }>(), { size: 'sm' })

const { snapshots, prHeaderOf } = useWorkspace()

const glyph = computed(() => {
  const { subject } = props
  if (subject.kind === 'stack') {
    return { kind: 'icon', icon: 'i-lucide-layers', text: stackIconClass(subject.tone) } as const
  }

  const pr = snapshots.value.get(subject.prKey)?.pr
  if (pr && pr.status !== 'open') {
    const { icon, text } = PR_STATE_BADGES[prState(pr)]
    return { kind: 'icon', icon, text } as const
  }

  const header = prHeaderOf(subject.prKey)
  return { kind: 'pr', tone: header?.tone ?? null, approved: header?.approved ?? false } as const
})
</script>

<template>
  <span class="flex shrink-0 items-center justify-center" :class="size === 'md' ? 'size-4' : 'size-3.5'">
    <PrGlyph v-if="glyph.kind === 'pr'" :tone="glyph.tone" :approved="glyph.approved" />
    <UIcon v-else :name="glyph.icon" class="size-full" :class="glyph.text" aria-hidden="true" />
  </span>
</template>
