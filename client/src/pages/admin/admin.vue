<script setup lang="ts">
import { reactive, ref } from 'vue'
import { STATUS_LABEL } from '@shared/types'
import { api, errorText } from '../../utils/api'
import CopyValue from '../../components/copy-value.vue'
import { usePageData } from '../../composables/use-page-data'

const { data, reload } = usePageData('admin')
const flash = ref<string | null>(null)
const busy = ref(false)

/** Runs a change, shows any error, then refreshes the page's data. */
async function act(change: () => Promise<unknown>, confirmText?: string) {
  if (confirmText && !confirm(confirmText)) return
  busy.value = true
  flash.value = null
  try {
    await change()
    await reload()
  } catch (err) {
    flash.value = errorText(err)
  } finally {
    busy.value = false
  }
}

const newLink = reactive({ label: '', days: '' })
function createLink() {
  return act(async () => {
    await api.post('/api/admin/links', {
      label: newLink.label,
      days: Number(newLink.days) || 0,
    })
    newLink.label = ''
    newLink.days = ''
  })
}

const fileInput = ref<HTMLInputElement | null>(null)
function upload() {
  const file = fileInput.value?.files?.[0]
  if (!file) return
  const form = new FormData()
  form.append('file', file)
  return act(async () => {
    await api.post('/api/admin/images', form)
    if (fileInput.value) fileInput.value.value = ''
  })
}

const settings = reactive({
  addressOverride: data.addressOverride,
  publicUrl: data.publicUrl,
})
function saveSettings() {
  return act(async () => {
    await api.put('/api/admin/settings', settings)
    flash.value = 'Settings saved.'
  })
}

const formatDate = (iso: string | null) =>
  iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : ''
const kilobytes = (bytes: number) => `${Math.ceil(bytes / 1024)} KB`
const PROFILE_LABEL = {
  custom: 'Your settings',
  'built-in': 'Built-in',
  none: '',
} as const
</script>

<template>
  <p v-if="flash" class="flash" role="status">{{ flash }}</p>
  <h1>Admin</h1>
  <p class="muted">
    You're an admin because this copy runs with <code>ENABLE_ADMIN=true</code>.
    The copy Cloudflare serves should run without it.
  </p>

  <section class="panel">
    <h2>Servers in AMP</h2>
    <p v-if="data.ampError" class="alert">
      Can't reach AMP at <code>{{ data.ampUrl || '(AMP_URL not set)' }}</code
      >: {{ data.ampError }}
    </p>
    <p v-else class="muted small">
      Every server the <code>{{ data.ampUser }}</code> account can see in AMP is
      shown to friends, unless you hide it.
    </p>
    <table v-if="data.shards.length">
      <thead>
        <tr>
          <th>Name</th>
          <th>Game</th>
          <th>Status</th>
          <th>Shown</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="shard in data.shards" :key="shard.id">
          <td>{{ shard.name }}</td>
          <td class="small">{{ shard.game }}</td>
          <td>{{ STATUS_LABEL[shard.status] }}</td>
          <td>{{ shard.visible ? 'Yes' : 'Hidden' }}</td>
          <td>
            <RouterLink v-if="shard.rowId" :to="`/admin/servers/${shard.rowId}`"
              >Edit</RouterLink
            >
            <RouterLink v-else :to="`/admin/servers/new?shard=${shard.id}`"
              >Customise</RouterLink
            >
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else-if="!data.ampError" class="muted">
      AMP has no servers this account can see.
    </p>
  </section>

  <section v-if="data.orphans.length" class="panel">
    <h2>Entries not linked to an AMP server</h2>
    <p class="muted small">
      Left over from the Docker version, or the server was deleted in AMP.
      Friends don't see these. Link each one to an AMP server to keep its
      password and notes, or delete it.
    </p>
    <table>
      <thead>
        <tr>
          <th>Name</th>
          <th>Game</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="orphan in data.orphans" :key="orphan.id">
          <td>{{ orphan.name }}</td>
          <td>{{ orphan.game }}</td>
          <td><RouterLink :to="`/admin/servers/${orphan.id}`">Edit</RouterLink></td>
        </tr>
      </tbody>
    </table>
  </section>

  <section v-if="data.games.length" class="panel">
    <h2>Games</h2>
    <p class="muted small">
      Choose, per game, which badges a card shows, which settings and mods the
      details window lists, and which setting holds the password.
    </p>
    <table>
      <thead>
        <tr>
          <th>Game</th>
          <th>Servers</th>
          <th>Display</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="game in data.games" :key="game.slug">
          <td>{{ game.name }}</td>
          <td>{{ game.servers }}</td>
          <td class="small">
            <template v-if="game.profile !== 'none'">{{
              PROFILE_LABEL[game.profile]
            }}</template>
            <span v-else class="muted">Game name only</span>
          </td>
          <td>
            <RouterLink :to="`/admin/games/${encodeURIComponent(game.slug)}`"
              >Edit</RouterLink
            >
          </td>
        </tr>
      </tbody>
    </table>
  </section>

  <section class="panel">
    <h2>Share links</h2>
    <form class="inline-form" @submit.prevent="createLink">
      <label
        >Who is it for?
        <input
          v-model="newLink.label"
          required
          maxlength="80"
          placeholder="e.g. Sam"
      /></label>
      <label
        >Expires after
        <select v-model="newLink.days">
          <option value="">Never</option>
          <option value="1">1 day</option>
          <option value="7">7 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
        </select>
      </label>
      <button :disabled="busy">Create link</button>
    </form>
    <table v-if="data.links.length">
      <thead>
        <tr>
          <th>For</th>
          <th>Link</th>
          <th>Expires</th>
          <th>Last used</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="link in data.links"
          :key="link.id"
          :class="{ dead: link.state !== 'active' }">
          <td>{{ link.label }}</td>
          <td>
            <CopyValue v-if="link.url" :value="link.url" />
            <span v-else class="muted">{{
              link.state === 'revoked' ? 'Revoked' : 'Expired'
            }}</span>
          </td>
          <td class="small">{{ formatDate(link.expiresAt) || 'Never' }}</td>
          <td class="small">{{ formatDate(link.lastUsedAt) || 'Never' }}</td>
          <td>
            <button
              v-if="link.state === 'active'"
              type="button"
              class="link-btn danger"
              :disabled="busy"
              @click="
                act(
                  () => api.post(`/api/admin/links/${link.id}/revoke`),
                  `Revoke the link for ${link.label}? It stops working straight away.`,
                )
              ">
              Revoke
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </section>

  <section class="panel">
    <h2>Banner images</h2>
    <p class="muted small">
      Steam games use their Steam artwork automatically. Upload your own to
      override it.
    </p>
    <form class="inline-form" @submit.prevent="upload">
      <label
        >Upload
        <input
          ref="fileInput"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          required
      /></label>
      <button :disabled="busy">Upload</button>
    </form>
    <div class="thumbs">
      <figure v-for="image in data.images" :key="image.id">
        <img :src="`/img/${image.id}`" alt="" />
        <figcaption class="small">
          {{ image.name }} · {{ kilobytes(image.size) }}
          <button
            type="button"
            class="link-btn danger"
            :disabled="busy"
            @click="
              act(
                () => api.delete(`/api/admin/images/${image.id}`),
                `Delete ${image.name}? Servers using it go back to automatic artwork.`,
              )
            ">
            Delete
          </button>
        </figcaption>
      </figure>
    </div>
  </section>

  <section class="panel">
    <h2>Settings</h2>
    <form class="stack" @submit.prevent="saveSettings">
      <label
        >Connection address override
        <input
          v-model="settings.addressOverride"
          maxlength="253"
          placeholder="Leave empty to use the public address AMP reports" />
        <span class="muted small"
          >Use a DDNS hostname here if you have one. The port still comes from
          AMP.</span
        >
      </label>
      <label
        >Public dashboard URL for share links
        <input
          v-model="settings.publicUrl"
          maxlength="200"
          placeholder="https://games.example.com" />
        <span class="muted small"
          >Your Cloudflare Tunnel hostname. Leave empty to use the address
          you're browsing from.</span
        >
      </label>
      <button :disabled="busy">Save settings</button>
    </form>
  </section>
</template>

<style scoped>
tr.dead { opacity: .55; }
.thumbs { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 12px; }
.thumbs figure { margin: 0; width: 180px; }
.thumbs img { width: 100%; aspect-ratio: 3 / 1; object-fit: cover; border-radius: 8px; }
.thumbs figcaption { display: flex; justify-content: space-between; gap: 6px; overflow-wrap: anywhere; }
</style>
