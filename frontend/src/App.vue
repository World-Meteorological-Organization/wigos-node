<script setup>
import { computed, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useDisplay } from "vuetify";
import { listPublications } from "./api";
import LoginPage from "./components/LoginPage.vue";
import PublicationsPage from "./components/PublicationsPage.vue";
import StationsList from "./components/StationsList.vue";
import WmdrForm from "./components/WmdrForm.vue";
import BatchWizard from "./components/batch/BatchWizard.vue";
import LocaleSwitcher from "./components/LocaleSwitcher.vue";
import { useAuth } from "./composables/useAuth";
import { useLocale } from "./composables/useLocale";

const { t } = useI18n();
const { pending, active } = useLocale();

// The tab title follows the language too; index.html carries the English one
// for the moment before the app mounts. `lang` matters beyond the title: screen
// readers pick their pronunciation from it, and so do :lang() CSS rules.
watch(
  active,
  () => {
    document.title = t("app.title");
    document.documentElement.lang = active.value;
  },
  { immediate: true }
);

const { status, user, setUser, logout } = useAuth();

// { mode: "list" | "new" | "edit" | "read" | "batch" | "publications", stationId?, wsi?, stationIds? }
// /read/<wsi> opens a station read-only (after login, like the editor).
const readMatch = window.location.pathname.match(/^\/read\/([^/]+)\/?$/);
const readWsi = readMatch && decodeURIComponent(readMatch[1]);
const view = ref(readWsi ? { mode: "read", wsi: readWsi } : { mode: "list" });

function leaveRead() {
  window.history.replaceState(null, "", "/");
  view.value = { mode: "list" };
}
// Station IDs ticked in the list; kept here so they survive the batch wizard.
const selected = ref(new Set());

// The sidebar is for the main pages; the form and the wizard have their own way out.
const NAV_ITEMS = [
  { mode: "list", titleKey: "nav.stations", icon: "mdi-map-marker-multiple" },
  { mode: "publications", titleKey: "nav.publishing", icon: "mdi-history" },
];
const showNav = computed(() => status.value === "authenticated" && NAV_ITEMS.some((item) => item.mode === view.value.mode));
// null: open on large screens, closed on small ones (Vuetify's default)
const navOpen = ref(null);
const { mobile } = useDisplay();

// On small screens the drawer covers the page, so it closes once a page is picked.
function openPage(mode) {
  view.value = { mode };
  if (mobile.value) navOpen.value = false;
}

// Failed stations the user can edit, on the Publishing item. It only shows with
// the sidebar, so it is only kept up to date then.
const FAILURES_REFRESH_MS = 30000;
const failures = ref(0);
let failuresTimer = null;
let failuresRequests = 0;

async function refreshFailures() {
  const request = ++failuresRequests;
  try {
    const { count } = await listPublications({ status: "failed", limit: 1 });
    // A slower, older answer must not replace a newer one.
    if (request === failuresRequests) failures.value = count;
  } catch {
    // keeps the last number: the rest of the app works without it
  }
}

watch(showNav, (shown) => {
  clearInterval(failuresTimer);
  if (shown) {
    refreshFailures();
    failuresTimer = setInterval(refreshFailures, FAILURES_REFRESH_MS);
  }
}, { immediate: true });
onUnmounted(() => clearInterval(failuresTimer));

async function handleLogout() {
  await logout();
  window.history.replaceState(null, "", "/");
  view.value = { mode: "list" };
  selected.value = new Set();
  failures.value = 0;
}
</script>

<template>
  <v-app>
    <v-app-bar class="app-bar" height="100" flat>
      <template v-if="showNav" #prepend>
        <v-app-bar-nav-icon aria-label="Toggle the menu" @click="navOpen = !navOpen" />
      </template>
      <img class="app-bar-logo" src="./assets/img/logo.png" alt="WMO logo" />
      <div class="app-bar-title">
        <h1>{{ t("app.title") }}</h1>
        <!-- On narrower screens it would run into the dark part of the banner. -->
        <p class="d-none d-lg-block">{{ t("app.subtitle") }}</p>
      </div>
      <template #append>
        <div class="app-bar-actions">
          <div v-if="status === 'authenticated'" class="app-bar-account">
            <span class="app-bar-user d-none d-sm-inline">{{ user.email || user.username }}</span>
            <v-divider vertical class="app-bar-account-divider d-none d-sm-block" aria-hidden="true" />
            <v-btn class="app-bar-user d-none d-sm-flex" variant="tonal" @click="handleLogout">{{ t("app.logout") }}</v-btn>
            <v-btn
              class="app-bar-user d-sm-none"
              variant="tonal"
              icon="mdi-logout"
              size="small"
              :aria-label="t('app.logoutUser', { user: user.email || user.username })"
              :title="t('app.logoutUser', { user: user.email || user.username })"
              @click="handleLogout"
            />
          </div>
          <div class="app-bar-locale">
            <LocaleSwitcher />
          </div>
        </div>
      </template>
    </v-app-bar>

    <!-- Before the drawer, so that it spans the whole width below it. -->
    <v-footer class="app-footer" height="12" app />

    <v-navigation-drawer v-if="showNav" v-model="navOpen">
      <v-list nav>
        <v-list-item
          v-for="item in NAV_ITEMS"
          :key="item.mode"
          :title="t(item.titleKey)"
          :prepend-icon="item.icon"
          :active="view.mode === item.mode"
          color="primary"
          @click="openPage(item.mode)"
        >
          <template v-if="item.mode === 'publications' && failures > 0" #append>
            <v-chip size="x-small" color="error" variant="flat" :aria-label="`${failures} failed`">{{ failures }}</v-chip>
          </template>
        </v-list-item>
      </v-list>
    </v-navigation-drawer>

    <v-main>
      <v-container :class="['app-main', { 'app-main-wide': view.mode === 'batch' }]">
        <v-alert v-if="pending" class="mb-4" type="info" variant="tonal" density="compact" data-testid="locale-pending">
          {{ t("locale.pendingNotice", { language: pending }) }}
        </v-alert>

        <p v-if="status === 'loading'">{{ t("app.loading") }}</p>

        <LoginPage v-else-if="status === 'anonymous'" @success="setUser" />

        <template v-else>
          <StationsList
            v-if="view.mode === 'list'"
            v-model:selected="selected"
            @new="view = { mode: 'new' }"
            @edit="(stationId) => (view = { mode: 'edit', stationId })"
            @batch="(stationIds) => (view = { mode: 'batch', stationIds })"
            @changed="refreshFailures"
          />
          <WmdrForm
            v-else-if="view.mode === 'new' || view.mode === 'edit'"
            :key="view.mode === 'edit' ? view.stationId : 'new'"
            :station-id="view.mode === 'edit' ? view.stationId : null"
            :any-issuer="!!user?.is_superuser"
            @saved="view = { mode: 'list' }"
            @cancel="view = { mode: 'list' }"
          />
          <WmdrForm v-else-if="view.mode === 'read'" :key="view.wsi" :wsi="view.wsi" @cancel="leaveRead" />
          <!-- Only the stations that failed stay selected after applying. -->
          <BatchWizard
            v-else-if="view.mode === 'batch'"
            :station-ids="view.stationIds"
            @applied="(failedIds) => (selected = new Set(failedIds))"
            @close="view = { mode: 'list' }"
          />
          <PublicationsPage v-else-if="view.mode === 'publications'" @changed="refreshFailures" />
        </template>
      </v-container>
    </v-main>
  </v-app>
</template>

<style scoped>
/* The clouds, with the coloured stripe below them. The banner is white on the
   left and blue on the right, so the title is dark and the user's details light. */
.app-bar {
  background:
    url("./assets/img/wmo-foot.png") bottom / 100% 12px no-repeat,
    url("./assets/img/wmo-banner.png") top / 100% calc(100% - 12px) no-repeat,
    #fff !important;
  color: #003a78 !important;
  padding: 0 1rem;
}

.app-bar :deep(.v-toolbar__content) {
  padding-bottom: 12px;
}

.app-bar-logo {
  height: 72px;
  margin-right: 1rem;
}

.app-bar-title {
  text-shadow: 0 0 6px rgba(255, 255, 255, 0.9);
}

.app-bar-title h1 {
  color: #003a78;
  font-size: 1.4rem;
  font-weight: 700;
  margin: 0;
}

.app-bar-title p {
  margin: 0.25rem 0 0;
  color: #1f2f46;
  font-size: 0.9rem;
}

.app-bar-user {
  color: #fff;
  text-shadow: 0 0 4px rgba(0, 58, 120, 0.9);
}

.app-bar-actions,
.app-bar-account {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.app-bar-account-divider {
  border-color: rgba(255, 255, 255, 0.6);
  opacity: 1;
  height: 28px;
}

.app-bar-locale {
  border-left: 1px solid rgba(255, 255, 255, 0.6);
  padding-left: 1rem;
}

.app-footer {
  background: url("./assets/img/wmo-foot.png") center / 100% 100% no-repeat;
  padding: 0;
}

.app-main {
  max-width: 1200px;
  padding: 2rem;
}

/* The batch wizard needs the width for wide grids. */
.app-main-wide {
  max-width: none;
}

/* Phones: smaller banner contents and less padding around the page. */
@media (max-width: 599.98px) {
  .app-bar {
    padding: 0 0.25rem;
  }

  .app-bar-logo {
    height: 44px;
    margin-right: 0.5rem;
  }

  .app-bar-title h1 {
    font-size: 1.1rem;
    line-height: 1.2;
  }

  .app-main {
    padding: 0.75rem;
  }
}
</style>
