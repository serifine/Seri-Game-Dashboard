<script setup lang="ts">
import { playersText, type Card } from '@shared/types'
import CopyValue from '../../../components/copy-value.vue'

defineProps<{ card: Card }>()
</script>

<template>
  <dl>
    <dt>Connect</dt>
    <dd>
      <CopyValue v-if="card.connect" :value="card.connect" />
      <span v-else class="muted">Address unavailable</span>
    </dd>
    <template v-if="card.password">
      <dt>Password</dt>
      <dd><CopyValue :value="card.password" secret /></dd>
    </template>
    <template v-if="card.players">
      <dt>Players</dt>
      <dd>{{ playersText(card.players) }}</dd>
    </template>
    <template v-for="(detail, index) in card.details" :key="index">
      <dt>{{ detail.label }}</dt>
      <dd>{{ detail.value }}</dd>
    </template>
  </dl>
</template>
