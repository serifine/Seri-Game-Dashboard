<script setup lang="ts">
import { computed, inject, watchEffect } from 'vue'
import NotFound from './pages/not-found/not-found.vue'
import { PAGE } from './composables/use-page-data'
import { titleFor } from './routes'

const page = inject(PAGE)!
const admin = computed(
  () => (page.data as { admin?: boolean } | null)?.admin === true,
)

// The server sets the first title; this keeps it right as you navigate.
watchEffect(() => {
  if (typeof document !== 'undefined')
    document.title = titleFor(page.page, page.data, page.notFound)
})
</script>

<template>
  <header v-if="admin" class="top">
    <RouterLink class="brand" to="/">Seri Games</RouterLink>
    <nav>
      <RouterLink to="/">Servers</RouterLink
      ><RouterLink to="/admin">Admin</RouterLink>
    </nav>
  </header>
  <main>
    <p v-if="page.error" class="alert" role="alert">{{ page.error }}</p>
    <NotFound v-if="page.notFound" />
    <!-- Keyed by route, so each page starts fresh with its own data. -->
    <RouterView v-else-if="page.data" v-slot="{ Component }">
      <component :is="Component" :key="page.key" />
    </RouterView>
  </main>
</template>

<style scoped>
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}
.brand {
  font-weight: 700;
  font-size: 1.1rem;
  text-decoration: none;
  color: var(--text);
}
.top nav {
  display: flex;
  gap: 16px;
}
</style>
