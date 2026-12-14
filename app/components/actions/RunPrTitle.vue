<script setup lang="ts">
import type { ActionRun } from '@core/actions/run'

// Which PR a run was on, from the cache, or as the run remembers it once the PR is gone.
const props = defineProps<{ run: ActionRun }>()

const { prHeaderOf } = useWorkspace()

const header = computed(() => prHeaderOf(props.run.prKey))
</script>

<template>
  <ThreadsPrTitleRow :title="header?.title ?? run.prTitle" />
</template>
