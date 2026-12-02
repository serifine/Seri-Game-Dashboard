<script setup lang="ts">
import type { Card } from '@shared/types'
import Badges from '../../../components/badges.vue'
import ServerBanner from './server-banner.vue'
import ServerBasics from './server-basics.vue'
import StatusPill from '../../../components/status-pill.vue'

defineProps<{ card: Card; admin: boolean }>()
const emit = defineEmits<{ open: [] }>()

/** Clicking anywhere on the card opens its details, except on its own buttons, links and values. */
function onClick(event: MouseEvent) {
  if (
    (event.target as HTMLElement).closest(
      'button, a, code, input, select, textarea, label',
    )
  )
    return
  emit('open')
}
</script>

<template>
  <article class="card clickable" @click="onClick">
    <ServerBanner :card="card" />
    <div class="card-body">
      <div class="card-head">
        <div>
          <h2>
            <!-- A real link, so the details also work as a page of their own (and without JavaScript). -->
            <RouterLink
              class="card-link"
              :to="`/server/${card.id}`"
              @click.prevent="emit('open')"
              >{{ card.name }}</RouterLink
            >
          </h2>
          <Badges :badges="card.badges" />
        </div>
        <StatusPill :status="card.status" />
      </div>
      <ServerBasics :card="card" />
      <template v-if="admin">
        <div class="admin-row">
          <span class="muted small">{{
            card.localConnect ? `LAN: ${card.localConnect}` : ''
          }}</span>
          <RouterLink v-if="card.editHref" class="small" :to="card.editHref"
            >Edit</RouterLink
          >
        </div>
        <p v-if="card.todo" class="todo-note">
          <strong>To do:</strong> {{ card.todo }}
        </p>
      </template>
    </div>
  </article>
</template>

<style scoped>
.card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; display: flex; flex-direction: column; }
.card-body { padding: 14px 16px 16px; }
.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.card.clickable { cursor: pointer; transition: border-color .15s; }
.card.clickable:hover { border-color: var(--accent); }
.card-link { color: inherit; text-decoration: none; }
.card-link:hover, .card-link:focus-visible { text-decoration: underline; }
.admin-row { display: flex; justify-content: space-between; gap: 8px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--line); }
.todo-note { margin: 8px 0 0; font-size: .9rem; }
</style>
