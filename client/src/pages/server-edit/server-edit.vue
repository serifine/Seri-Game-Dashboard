<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { STATUS_LABEL } from '@shared/types'
import { api, errorText } from '../../utils/api'
import { usePageData } from '../../composables/use-page-data'

const { data, reload } = usePageData('serverForm')
const router = useRouter()
const form = reactive({ ...data.server })
const error = ref<string | null>(null)
const busy = ref(false)
const isNew = form.id === null

const linked = computed(() => data.shards.find(shard => shard.id === form.amp_shard_id))
const title = computed(() =>
  isNew
    ? `Customise ${linked.value?.name ?? 'server'}`
    : `Edit ${form.name || linked.value?.name || 'server'}`,
)

const fileInput = ref<HTMLInputElement | null>(null)
/** Uploading a banner saves it straight away and picks it. */
async function uploadBanner() {
  const file = fileInput.value?.files?.[0]
  if (!file) return
  const body = new FormData()
  body.append('file', file)
  busy.value = true
  error.value = null
  try {
    const { id } = await api.post<{ id: number }>('/api/admin/images', body)
    await reload()
    form.banner_image_id = id
    if (fileInput.value) fileInput.value.value = ''
  } catch (err) {
    error.value = errorText(err)
  } finally {
    busy.value = false
  }
}

async function save() {
  busy.value = true
  error.value = null
  try {
    if (isNew) await api.post('/api/admin/servers', form)
    else await api.put(`/api/admin/servers/${form.id}`, form)
    await router.push('/')
  } catch (err) {
    error.value = errorText(err)
  } finally {
    busy.value = false
  }
}

async function remove() {
  if (
    !confirm(
      'Remove your customisations for this server? It stays in AMP and on the dashboard.',
    )
  )
    return
  busy.value = true
  try {
    await api.delete(`/api/admin/servers/${form.id}`)
    await router.push('/admin')
  } catch (err) {
    error.value = errorText(err)
    busy.value = false
  }
}
</script>

<template>
  <p><RouterLink to="/admin">← Back to admin</RouterLink></p>
  <h1>{{ title }}</h1>
  <p v-if="error" class="alert" role="alert">{{ error }}</p>
  <p v-if="data.hint" class="muted">{{ data.hint }}</p>

  <form class="stack panel" @submit.prevent="save">
    <label
      >AMP server
      <select v-model="form.amp_shard_id" required>
        <option :value="null">Choose one…</option>
        <option v-for="shard in data.shards" :key="shard.id" :value="shard.id">
          {{ shard.name }} ({{ STATUS_LABEL[shard.status] }})
        </option>
        <option v-if="form.amp_shard_id && !linked" :value="form.amp_shard_id">
          {{ form.amp_shard_id }} (not found in AMP)
        </option>
      </select>
    </label>
    <label
      >Name
      <input
        v-model="form.name"
        maxlength="80"
        :placeholder="linked?.name ?? `Leave empty to use AMP's name`"
    /></label>
    <label
      >Game
      <input v-model="form.game" maxlength="80" placeholder="e.g. Valheim"
    /></label>
    <label
      >Join port
      <input
        v-model.number="form.port"
        type="number"
        min="1"
        max="65535"
        placeholder="auto" />
      <span class="muted small">Leave empty to use the port AMP reports.</span>
    </label>
    <label
      >Password
      <input v-model="form.password" maxlength="200" autocomplete="off" />
      <span class="muted small"
        >Used when the game's password setting isn't set up, or AMP hides
        it.</span
      >
    </label>
    <label class="check"
      ><input v-model="form.show_password" type="checkbox" /> Show password to
      friends</label
    >
    <label
      >Other details
      <textarea
        v-model="form.details"
        rows="4"
        maxlength="2000"
        :placeholder="'One per line, like\nMods: none\nVersion: 1.2'"></textarea>
    </label>
    <label
      >Still to do (only you see this)
      <textarea v-model="form.todo" rows="2" maxlength="1000"></textarea>
    </label>
    <fieldset>
      <legend>Banner</legend>
      <div class="banner-pick">
        <label class="pick"
          ><input
            v-model="form.banner_image_id"
            type="radio"
            :value="null" /><span class="small-ph"
            >Auto</span
          ></label
        >
        <label v-for="image in data.images" :key="image.id" class="pick"
          ><input
            v-model="form.banner_image_id"
            type="radio"
            :value="image.id" /><img :src="`/img/${image.id}`" :alt="image.name"
        /></label>
      </div>
      <label
        >Or upload a new one
        <input
          ref="fileInput"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          :disabled="busy"
          @change="uploadBanner" />
        <span class="muted small"
          >A wide image works best (about 3:1). "Auto" uses the Steam artwork
          when there is one.</span
        >
      </label>
    </fieldset>
    <label class="check"
      ><input v-model="form.visible" type="checkbox" /> Show on the
      dashboard</label
    >
    <button :disabled="busy">{{ isNew ? 'Save' : 'Save changes' }}</button>
  </form>

  <div v-if="!isNew" class="danger-zone">
    <button type="button" class="danger" :disabled="busy" @click="remove">
      Remove my customisations
    </button>
    <span class="muted small"
      >The server stays in AMP and on the dashboard.</span
    >
  </div>
</template>

<style scoped>
.danger-zone { margin-top: 16px; }
.banner-pick { display: flex; flex-wrap: wrap; gap: 10px; }
.pick { position: relative; display: block; cursor: pointer; }
.pick input { position: absolute; opacity: 0; }
.pick img, .pick .small-ph { width: 150px; aspect-ratio: 3 / 1; object-fit: cover; border-radius: 8px; border: 3px solid transparent; display: grid; place-items: center; font-size: .9rem; }
.pick .small-ph { background: var(--bg); color: var(--muted); border-color: var(--line); }
.pick input:checked + img, .pick input:checked + .small-ph { border-color: var(--accent); }
.pick input:focus-visible + img, .pick input:focus-visible + .small-ph { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
