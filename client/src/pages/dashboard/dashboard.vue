<script setup lang="ts">
import { computed, ref } from 'vue'
import { isUp } from '@shared/types'
import ServerCard from './components/server-card.vue'
import ServerDialog from './components/server-dialog.vue'
import { provideLiveStatus } from '../../composables/use-live-status'
import { usePageData } from '../../composables/use-page-data'

const { data } = usePageData('dashboard')
provideLiveStatus(() => data.cards)

/**
 * Running servers first, then stopped ones. The headers only appear when both
 * groups have servers; with one group they'd just repeat what the pills say.
 * Cards move between them by themselves as their status changes.
 */
const groups = computed(() => {
  // Starting servers sit with the running ones: they're on their way up.
  const inRunning = (card: (typeof data.cards)[number]) =>
    isUp(card.status) || card.status === 'starting'
  const running = data.cards.filter(inRunning)
  const stopped = data.cards.filter(card => !inRunning(card))
  return [
    { key: 'running', title: 'Running', cards: running },
    { key: 'stopped', title: 'Stopped', cards: stopped },
  ].filter(group => group.cards.length)
})
const split = computed(() => groups.value.length > 1)

const openId = ref<string | null>(null)
const openCard = computed(
  () => data.cards.find(card => card.id === openId.value) ?? null,
)
</script>

<template>
  <p v-if="data.admin && data.ampError" class="alert">
    Can't reach AMP: {{ data.ampError }}. No servers can be shown until it's
    back.
  </p>
  <section v-if="data.admin && data.todos.length" class="todos">
    <h2>Still to do</h2>
    <ul>
      <li v-for="(todo, index) in data.todos" :key="index">
        <RouterLink v-if="todo.href" :to="todo.href">{{ todo.text }}</RouterLink>
        <template v-else>{{ todo.text }}</template>
      </li>
    </ul>
  </section>

  <template v-if="data.cards.length">
    <section
      v-for="group in groups"
      :key="group.key"
      class="servers"
      :aria-labelledby="split ? `${group.key}-head` : undefined">
      <h2
        v-if="split"
        :id="`${group.key}-head`"
        class="section-head"
        :class="`section-${group.key}`">
        {{ group.title }} <span class="count">{{ group.cards.length }}</span>
      </h2>
      <div class="grid">
        <ServerCard
          v-for="card in group.cards"
          :key="card.id"
          :card="card"
          :admin="data.admin"
          @open="openId = card.id" />
      </div>
    </section>
  </template>
  <p v-else class="empty">
    {{
      data.admin ? 'No servers in AMP yet.' : 'No servers to show right now.'
    }}
  </p>
  <p class="muted small footer-note">Status updates by itself</p>

  <ServerDialog
    v-if="openCard"
    :card="openCard"
    :admin="data.admin"
    @close="openId = null" />
</template>

<style scoped>
/* Cards are 370–400px wide and don't stretch past that, so wide screens get
   more columns instead of bigger cards. On screens narrower than 370px a card
   takes the full width (min() stops it overflowing a phone). */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(370px, 100%), 400px));
  gap: 16px;
  margin-top: 16px;
}

.servers + .servers {
  margin-top: 28px;
}

.section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 20px;
  font-size: 1rem;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.section-running {
  color: var(--running);
}

.section-stopped {
  color: var(--stopped);
}

@media (prefers-color-scheme: dark) {
  .section-stopped {
    color: var(--muted);
  }
}

.todos {
  background: var(--surface);
  border: 1px solid var(--line);
  border-left: 4px solid var(--warn);
  border-radius: var(--radius);
  padding: 12px 16px;
  margin-top: 16px;
}

.todos ul {
  margin: 8px 0 0;
  padding-left: 20px;
}

.footer-note {
  margin-top: 24px;
  text-align: center;
}
</style>
