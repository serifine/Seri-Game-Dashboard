<script setup lang="ts">
import { ref } from 'vue'
import { api, ApiFailure, errorText } from '../../utils/api'
import Badges from '../../components/badges.vue'
import { usePageData } from '../../composables/use-page-data'

const { data, reload } = usePageData('game')
const text = ref(data.text)
const errors = ref<string[]>([])
const flash = ref<string | null>(null)
const busy = ref(false)
const url = `/api/admin/games/${encodeURIComponent(data.slug)}`

async function save() {
  busy.value = true
  errors.value = []
  flash.value = null
  try {
    await api.put(url, { text: text.value })
    await reload()
    flash.value = 'Saved.'
  } catch (err) {
    const list = err instanceof ApiFailure ? err.body.errors : undefined
    errors.value = Array.isArray(list) ? (list as string[]) : [errorText(err)]
  } finally {
    busy.value = false
  }
}

async function reset() {
  if (
    !confirm(
      data.hasDefault
        ? 'Go back to the built-in settings for this game?'
        : 'Clear your settings for this game?',
    )
  )
    return
  busy.value = true
  try {
    await api.delete(url)
    await reload()
    text.value = data.text
    flash.value = data.hasDefault
      ? 'Back to the built-in settings.'
      : 'Cleared.'
  } catch (err) {
    errors.value = [errorText(err)]
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <p><RouterLink to="/admin">← Back to admin</RouterLink></p>
  <h1>{{ data.name }}</h1>
  <p class="muted small">
    AMP template <code>{{ data.slug }}</code
    >.
    {{
      data.saved
        ? 'Using your settings.'
        : data.hasDefault
          ? 'Using the built-in settings until you save.'
          : 'Nothing set up yet: cards show just the game name.'
    }}
  </p>
  <p v-if="flash" class="flash" role="status">{{ flash }}</p>
  <div v-if="errors.length" class="alert" role="alert">
    <strong>Not saved.</strong>
    <ul>
      <li v-for="(error, index) in errors" :key="index">{{ error }}</li>
    </ul>
  </div>

  <form class="stack panel" @submit.prevent="save">
    <label
      >What to show
      <textarea
        v-model="text"
        rows="14"
        maxlength="5000"
        spellcheck="false"
        class="mono"></textarea>
    </label>
    <details class="help">
      <summary>How to write this</summary>
      <p class="small">
        One rule per line. Name settings as AMP shows them or by their field
        name (see the list below). Case doesn't matter. Lines starting with
        <code>#</code> are ignored.
      </p>
      <table class="small">
        <tbody>
          <tr>
            <td><code>password Server Password</code></td>
            <td>
              Show this setting as the join password. AMP hides most password
              settings; when it does, the password typed on the server's Edit
              page is used.
            </td>
          </tr>
          <tr>
            <td><code>badge mods</code></td>
            <td>A badge with the number of mods, when there are any.</td>
          </tr>
          <tr>
            <td><code>badge World Preset</code></td>
            <td>A badge with a setting's value.</td>
          </tr>
          <tr>
            <td><code>setting World Preset</code></td>
            <td>List a setting in the details window.</td>
          </tr>
          <tr>
            <td><code>setting Crossplay = Enable Crossplay</code></td>
            <td>The same, with your own label.</td>
          </tr>
          <tr>
            <td><code>setting … | suffix days</code></td>
            <td>Add text after the value.</td>
          </tr>
          <tr>
            <td><code>setting … | if Allow Sleep</code></td>
            <td>
              Only show it while another setting is switched on (<code
                >if not …</code
              >
              for off).
            </td>
          </tr>
          <tr>
            <td><code>mods folder BepInEx/plugins | only .dll</code></td>
            <td>
              List what's in a folder. Needs files.read on it. If the folder
              isn't at the top, it's looked for two folders down.
            </td>
          </tr>
          <tr>
            <td>
              <code
                >mods workshop Install Workshop Items | loaded Load Mods</code
              >
            </td>
            <td>
              Steam Workshop IDs from a setting, named from Steam. The
              <code>loaded</code> setting says which mods are switched on.
            </td>
          </tr>
        </tbody>
      </table>
    </details>
    <div class="button-row">
      <button :disabled="busy">Save</button>
      <button
        v-if="data.saved"
        type="button"
        class="secondary"
        :disabled="busy"
        @click="reset">
        {{ data.hasDefault ? 'Go back to the built-in settings' : 'Clear' }}
      </button>
    </div>
  </form>

  <section v-if="data.sample" class="panel">
    <h2>Preview: {{ data.sample.card.name }}</h2>
    <p class="muted small">
      How the saved settings look for one of your {{ data.name }} servers.
    </p>
    <Badges :badges="data.sample.card.badges" />
    <dl v-if="data.sample.card.settings.length">
      <template v-for="(setting, index) in data.sample.card.settings" :key="index">
        <dt>{{ setting.label }}</dt>
        <dd>{{ setting.value }}</dd>
      </template>
    </dl>
    <p v-if="data.sample.card.mods" class="small">
      {{ data.sample.card.mods.count }} mod{{
        data.sample.card.mods.count === 1 ? '' : 's'
      }}
      <span v-if="data.sample.card.mods.source" class="muted"
        >from <code>{{ data.sample.card.mods.source }}</code></span
      >
    </p>
    <p v-if="data.sample.card.password" class="small">Password: found.</p>
    <ul v-if="data.sample.card.notes.length" class="notes">
      <li v-for="(note, index) in data.sample.card.notes" :key="index">{{ note }}</li>
    </ul>
  </section>

  <section v-if="data.sample?.settings" class="panel">
    <h2>Settings AMP reports for {{ data.sample.card.name }}</h2>
    <p class="muted small">
      Use the name or the field name in the rules above.
    </p>
    <table>
      <thead>
        <tr>
          <th>Name</th>
          <th>Field name</th>
          <th>Category</th>
          <th>Value</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="setting in data.sample.settings" :key="setting.fieldName">
          <td>{{ setting.displayName }}</td>
          <td class="small">
            <code>{{ setting.fieldName }}</code>
          </td>
          <td class="small">{{ setting.category }}</td>
          <td class="small">
            <span v-if="setting.secret" class="muted">Hidden by AMP</span>
            <template v-else-if="setting.value !== null">{{ setting.value }}</template>
            <span v-else class="muted">Empty</span>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
  <p v-else-if="data.sample" class="muted">
    AMP didn't let us read this server's settings, so there's no list of names
    to choose from.
  </p>
</template>

<style scoped>
.help summary { cursor: pointer; color: var(--accent); }
.help td { vertical-align: top; }
</style>
