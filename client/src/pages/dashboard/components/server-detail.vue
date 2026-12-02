<script setup lang="ts">
import { ref } from 'vue'
import {
  canRequestStart,
  type Card,
  type ModStatus,
} from '@shared/types'
import { api, errorText } from '../../../utils/api'
import { useLiveStatus } from '../../../composables/use-live-status'
import Badges from '../../../components/badges.vue'
import ServerBanner from './server-banner.vue'
import ServerBasics from './server-basics.vue'
import StatusPill from '../../../components/status-pill.vue'

const props = defineProps<{ card: Card; admin: boolean; titleId?: string }>()
const live = useLiveStatus()

const MOD_STATUS: Record<ModStatus, string> = {
  loaded: '',
  installed: '',
  unknown: 'Might not be switched on',
  'not-loaded': 'Installed, not switched on',
}

const starting = ref(false)
const message = ref<{ ok: boolean; text: string } | null>(null)

async function requestStart() {
  starting.value = true
  message.value = null
  try {
    const reply = await api.post<{ ok: boolean; result: string; message: string }>(
      `/api/servers/${props.card.id}/start`,
    )
    message.value = { ok: reply.ok, text: reply.message }
    // Watch it closely, so the status changes here as soon as AMP reports it.
    if (reply.ok || reply.result === 'wait') live.watch(props.card.id)
  } catch (err) {
    message.value = { ok: false, text: errorText(err) }
  } finally {
    starting.value = false
  }
}
</script>

<template>
  <div class="detail">
    <ServerBanner :card="card" />
    <div class="detail-body">
      <div class="card-head">
        <div>
          <h2 :id="titleId">{{ card.name }}</h2>
          <Badges :badges="card.badges" />
        </div>
        <StatusPill :status="card.status" />
      </div>
      <ServerBasics :card="card" />

      <section v-if="card.settings.length" class="detail-section">
        <h3>Settings</h3>
        <dl>
          <template v-for="(setting, index) in card.settings" :key="index">
            <dt>{{ setting.label }}</dt>
            <dd>{{ setting.value }}</dd>
          </template>
        </dl>
      </section>

      <section v-if="card.mods" class="detail-section">
        <h3>
          Mods
          <span v-if="card.mods.count" class="count">{{
            card.mods.count
          }}</span>
        </h3>
        <ul v-if="card.mods.mods.length" class="mods">
          <li
            v-for="(mod, index) in card.mods.mods"
            :key="index"
            class="mod"
            :class="`mod-${mod.status}`">
            <a
              v-if="mod.url"
              :href="mod.url"
              target="_blank"
              rel="noopener noreferrer"
              >{{ mod.name }}</a
            >
            <template v-else>{{ mod.name }}</template>
            <span v-if="MOD_STATUS[mod.status]" class="muted small">{{
              MOD_STATUS[mod.status]
            }}</span>
          </li>
        </ul>
        <p v-else class="muted">
          {{
            card.mods.error
              ? "Couldn't read the mod list."
              : 'No mods installed.'
          }}
        </p>
      </section>

      <section v-if="admin && card.notes.length" class="detail-section notes">
        <h3>Only you can see this</h3>
        <ul>
          <li v-for="(note, index) in card.notes" :key="index">{{ note }}</li>
        </ul>
      </section>
      <p v-if="admin && card.editHref" class="small">
        <RouterLink :to="card.editHref">Edit this server</RouterLink>
      </p>

      <section
        v-if="canRequestStart(card.status) || message"
        class="detail-section start-form">
        <template v-if="canRequestStart(card.status)">
          <button type="button" :disabled="starting" @click="requestStart">
            {{ starting ? 'Asking…' : 'Request start' }}
          </button>
          <p class="muted small">It can take a few minutes to get going.</p>
        </template>
        <p
          v-if="message"
          class="notice"
          :class="message.ok ? 'notice-ok' : 'notice-error'"
          role="status">
          {{ message.text }}
        </p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.detail-body { padding: 14px 18px 18px; }
.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.detail-section { margin-top: 18px; padding-top: 12px; border-top: 1px solid var(--line); }
.detail-section h3 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: .85rem; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.detail-section dl { margin-top: 8px; }
.mods { list-style: none; margin: 8px 0 0; padding: 0; columns: 2 220px; column-gap: 20px; }
.mod { break-inside: avoid; padding: 3px 0; display: flex; flex-direction: column; }
.mod-not-loaded { opacity: .6; }
.notice { border-radius: var(--radius); padding: 10px 14px; margin: 16px 0 0; border: 1px solid var(--line); background: var(--surface); border-left: 4px solid var(--neutral); }
.notice-ok { border-left-color: var(--online); }
.notice-error { border-left-color: var(--offline); }
.start-form { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.start-form p { margin: 0; }
.start-form .notice { margin: 0; }
</style>
