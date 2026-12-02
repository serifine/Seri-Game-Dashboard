<script setup lang="ts">
import type { Badge } from '@shared/types'

defineProps<{ badges: Badge[] }>()
</script>

<template>
  <ul class="badges">
    <li
      v-for="(badge, index) in badges"
      :key="index"
      class="badge"
      :class="`badge-${badge.kind}`"
      :title="badge.title">
      <span v-if="badge.title && badge.kind === 'setting'" class="visually-hidden"
        >{{ badge.title }}: </span
      >{{ badge.text }}
    </li>
  </ul>
</template>

<style scoped>
.badges { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; margin: 6px 0 0; padding: 0; }
.badge { font-size: .78rem; font-weight: 600; line-height: 1.5; padding: 0 8px; border-radius: 6px; background: var(--bg); color: var(--muted); border: 1px solid var(--line); }
.badge-game { color: var(--text); }
.badge-mods { color: var(--accent); border-color: var(--accent); }
</style>
