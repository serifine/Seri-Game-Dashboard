<script setup lang="ts">
import ServerDetail from '../dashboard/components/server-detail.vue'
import { provideLiveStatus } from '../../composables/use-live-status'
import { usePageData } from '../../composables/use-page-data'

const { data } = usePageData('server')
provideLiveStatus(() => [data.card])
</script>

<template>
  <p><RouterLink to="/">← All servers</RouterLink></p>
  <article class="detail-page">
    <ServerDetail :card="data.card" :admin="data.admin" />
  </article>
</template>

<style scoped>
.detail-page {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  overflow: hidden;
  max-width: 640px;
}
</style>
