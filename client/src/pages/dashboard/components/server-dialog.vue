<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { Card } from '@shared/types'
import ServerDetail from './server-detail.vue'

defineProps<{ card: Card; admin: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)

onMounted(() => dialog.value?.showModal())

/** Close when clicking the dimmed area outside the window. */
function onClick(event: MouseEvent) {
  const dialogElement = dialog.value
  if (!dialogElement || event.target !== dialogElement) return
  const bounds = dialogElement.getBoundingClientRect()
  const inside =
    event.clientX >= bounds.left &&
    event.clientX <= bounds.right &&
    event.clientY >= bounds.top &&
    event.clientY <= bounds.bottom
  if (!inside) dialogElement.close()
}
</script>

<template>
  <dialog
    ref="dialog"
    class="server-dialog"
    aria-labelledby="server-dialog-title"
    @close="emit('close')"
    @click="onClick">
    <form method="dialog" class="dialog-close">
      <button aria-label="Close" class="close-btn">×</button>
    </form>
    <ServerDetail :card="card" :admin="admin" title-id="server-dialog-title" />
  </dialog>
</template>

<style scoped>
.server-dialog { width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 32px); padding: 0; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); color: var(--text); }
.server-dialog::backdrop { background: rgb(10 8 20 / .6); }
.dialog-close { position: sticky; top: 0; height: 0; display: flex; justify-content: flex-end; z-index: 1; }
.close-btn { margin: 8px; width: 34px; height: 34px; padding: 0; border-radius: 999px; font-size: 1.3rem; line-height: 1; background: rgb(0 0 0 / .55); color: #fff; }
</style>
