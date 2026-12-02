<script setup lang="ts">
import type { Card } from '@shared/types'

defineProps<{ card: Card }>()
</script>

<template>
  <img v-if="card.banner" class="banner" :src="card.banner" alt="" />
  <div v-else class="banner placeholder" aria-hidden="true">
    {{ (card.game || card.name).slice(0, 1).toUpperCase() }}
  </div>
</template>

<style scoped>
.banner { display: block; width: 100%; aspect-ratio: 3 / 1; object-fit: cover; }
.banner.placeholder {
  display: grid; place-items: center; font-size: 2.5rem; font-weight: 800; color: var(--accent-text);
  background: linear-gradient(135deg, var(--accent), #ff7ab6);
}
</style>
