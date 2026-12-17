<script setup lang="ts">
import { agoText, previewOf } from '@core/domain/preview'
import type { Commit } from '@core/domain/types'
import { shortSha } from '@core/domain/words'

const props = defineProps<{ repo: string; commit: Commit }>()

const now = useNow(60_000)
const body = computed(() => previewOf(props.commit.body, 240))
</script>

<template>
  <div class="space-y-2 p-4">
    <div class="flex items-center gap-2">
      <DetailMessageAvatar v-if="commit.author" :actor="commit.author" size="card" />
      <MetaLine>
        <span>{{ repo }}</span>
        <span class="font-mono">{{ shortSha(commit.sha) }}</span>
        <span>{{ commit.author ? `@${commit.author.login}` : commit.authorName }}</span>
        <span>{{ agoText(commit.at, now) }}</span>
        <PrStats :stats="commit.stats" hide-files />
      </MetaLine>
    </div>
    <p class="text-base font-semibold text-highlighted">{{ commit.headline }}</p>
    <p v-if="body" class="line-clamp-3 text-muted">{{ body }}</p>
  </div>
</template>
