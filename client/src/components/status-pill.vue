<script setup lang="ts">
import { computed } from 'vue'
import { STATUS_LABEL, type Status } from '@shared/types'

const props = defineProps<{ status: Status }>()

/** On its way up or down: show a spinner instead of the dot. */
const transitioning = computed(
  () => props.status === 'starting' || props.status === 'stopping',
)
</script>

<template>
  <span class="pill" :class="`status-${status}`">
    <span v-if="transitioning" class="spinner" aria-hidden="true" />
    <span v-else class="dot" aria-hidden="true">●</span>
    {{ STATUS_LABEL[status] }}
  </span>
</template>

<style scoped>
.pill { display: inline-flex; align-items: center; gap: 5px; font-size: .8rem; font-weight: 600; padding: 2px 10px; border-radius: 999px; white-space: nowrap; color: #fff; background: var(--neutral); }
.status-online { background: var(--running); }
.status-starting, .status-stopping, .status-updating, .status-sleeping { background: var(--warn); }
.status-attention, .status-failed, .status-suspended { background: var(--offline); }
.status-offline { background: var(--stopped); }

/* A ring with one clear segment, the same size as the dot it replaces. */
.spinner {
  width: .7em; height: .7em; flex-shrink: 0;
  border: 2px solid rgb(255 255 255 / .35); border-top-color: #fff; border-radius: 50%;
  animation: spin .8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
/* Without motion, a slow pulse still says "in progress". */
@media (prefers-reduced-motion: reduce) {
  .spinner { animation: pulse 1.6s ease-in-out infinite; border-color: #fff; }
}
@keyframes pulse { 50% { opacity: .35; } }
</style>
