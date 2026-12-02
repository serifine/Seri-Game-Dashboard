<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ value: string; secret?: boolean }>()
const revealed = ref(false)
const copied = ref(false)

async function copy() {
  try {
    await navigator.clipboard.writeText(props.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    /* clipboard needs https or localhost; the text is still selectable */
  }
}
</script>

<template>
  <span class="copy">
    <code
      :class="{ secret, revealed }"
      :title="secret && !revealed ? 'Click to show' : undefined"
      @click="secret && (revealed = !revealed)"
      >{{ value }}</code
    >
    <button type="button" class="copy-btn" @click="copy">
      {{ copied ? 'Copied!' : 'Copy' }}
    </button>
  </span>
</template>

<style scoped>
.copy { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.copy code { background: var(--bg); padding: 1px 6px; border-radius: 6px; }
code.secret:not(.revealed) { filter: blur(5px); cursor: pointer; }
.copy-btn {
  font: inherit; font-size: .8rem; border: 1px solid var(--line); background: transparent; color: var(--accent);
  border-radius: 6px; padding: 0 8px; cursor: pointer;
}
</style>
