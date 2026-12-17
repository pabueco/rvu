<script setup lang="ts">
import type { Peek } from './usePeek'

/** What a link points at, or that it's loading or couldn't be loaded. */
const props = defineProps<{ peek: Peek }>()
defineEmits<{ opened: [] }>()

/** Code has long lines, where the rest is read as text. */
const width = computed(() => (props.peek.kind === 'code' ? 'w-[36rem]' : 'w-[28rem]'))
</script>

<template>
  <div class="max-w-[90vw] text-sm" :class="width">
    <div v-if="peek.kind === 'loading'" class="space-y-3 p-4">
      <USkeleton class="h-5 w-3/4" />
      <USkeleton class="h-4 w-full" />
      <USkeleton class="h-4 w-5/6" />
    </div>
    <p v-else-if="peek.kind === 'failed'" class="p-4 text-muted">{{ peek.message }}</p>
    <PeekPr v-else-if="peek.kind === 'pr'" :snapshot="peek.snapshot" @opened="$emit('opened')" />
    <PeekComment
      v-else-if="peek.kind === 'comment'"
      :snapshot="peek.snapshot"
      :comment="peek.comment"
      @opened="$emit('opened')"
    />
    <PeekCommit v-else-if="peek.kind === 'commit'" :repo="peek.repo" :commit="peek.commit" />
    <PeekCode v-else :target="peek.target" :text="peek.text" @opened="$emit('opened')" />
  </div>
</template>
