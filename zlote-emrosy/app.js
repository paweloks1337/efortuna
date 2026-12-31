// ==========================================
// ZŁOTE EMROSY 2026 - APP.JS
// CZĘŚĆ 1/3
// ==========================================

const SUPABASE_URL = "https://ksrcojuduynkryhqtxzq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_B6oXUGeFhj2ZPrj9dtK5xQ_adfpc3A1";

const db = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

const $ = (id) => document.getElementById(id);

let session = null;
let profile = null;

let categories = [];
let nominees = [];

let selectedVotes = new Map();
let saveStates = new Map();
let savingCategories = new Set();

let votingOpen = false;
let activeCategoryIndex = 0;
let showSummary = false;
let expandedNomineeId = null;

let toastTimeout = null;
let authListenerStarted = false;
let dataLoaded = false;

// ==========================================
// POMOCNICZE
// ==========================================

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };

    return entities[char];
  });
}

function setVisible(element, visible) {
  if (!element) return;
  element.classList.toggle("hidden", !visible);
}

function isAdmin() {
  return profile?.is_admin === true;
}

function getWizardRoot() {
  return $("votingWizard") || $("categories");
}

function showToast(message, type = "") {
  const toast = $("toast");
  if (!toast) return;

  toast.textContent = message;
  toast.className = "toast show";

  if (type === "error") {
    toast.classList.add("error");
  }

  clearTimeout(toastTimeout);

  toastTimeout = setTimeout(() => {
    toast.classList.remove("show", "error");
  }, 3500);
}

function getNomineeById(nomineeId) {
  return nominees.find(
    (nominee) => String(nominee.id) === String(nomineeId)
  );
}

function getCategoryById(categoryId) {
  return categories.find(
    (category) => String(category.id) === String(categoryId)
  );
}

function getSelectedNominee(categoryId) {
  const nomineeId = selectedVotes.get(String(categoryId));

  if (!nomineeId) return null;

  return getNomineeById(nomineeId);
}

function getAvatar(url, name, className = "wizard-avatar") {
  if (url) {
    return `
      <img
        class="${className}"
        src="${escapeHtml(url)}"
        alt="${escapeHtml(name)}"
        loading="lazy"
        onerror="this.style.display='none'"
      >
    `;
  }

  return `
    <div class="${className} avatar-placeholder">
      ${escapeHtml((name || "?").charAt(0).toUpperCase())}
    </div>
  `;
}

// ==========================================
// LOGOWANIE DISCORD
// ==========================================

async function loginWithDiscord() {
  try {
    const { error } = await db.auth.signInWithOAuth({
      provider: "discord",
      options: {
        redirectTo: "https://dc-ranking.pl/zlote-emrosy/",
        scopes: "identify"
      }
    });

    if (error) {
      console.error("Discord login error:", error);
      showToast("Nie udało się rozpocząć logowania.", "error");
    }
  } catch (error) {
    console.error(error);
    showToast("Wystąpił błąd logowania.", "error");
  }
}

async function logout() {
  const { error } = await db.auth.signOut();

  if (error) {
    console.error("Logout error:", error);
    showToast("Nie udało się wylogować.", "error");
    return;
  }

  session = null;
  profile = null;
  selectedVotes.clear();
  saveStates.clear();

  activeCategoryIndex = 0;
  showSummary = false;

  await refreshApp();
  showToast("Wylogowano z konta.");
}

// ==========================================
// PROFIL UŻYTKOWNIKA
// ==========================================

async function loadProfile() {
  if (!session?.user) {
    profile = null;
    updateAuthUI();
    return;
  }

  const user = session.user;
  const metadata = user.user_metadata || {};

  const username =
    metadata.global_name ||
    metadata.full_name ||
    metadata.name ||
    metadata.username ||
    metadata.user_name ||
    "Użytkownik Discord";

  const avatarUrl =
    metadata.avatar_url ||
    metadata.picture ||
    "";

  const discordId =
    metadata.provider_id ||
    metadata.sub ||
    metadata.discord_id ||
    user.id;

  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Profile load error:", error);
  }

  profile = data || {
    id: user.id,
    discord_id: discordId,
    username,
    avatar_url: avatarUrl,
    is_admin: false,
    vip_verified: false
  };

  updateAuthUI();
  updateAdminUI();
}

function updateAuthUI() {
  const loggedIn = Boolean(session?.user);

  setVisible($("loginBtn"), !loggedIn);
  setVisible($("logoutBtn"), loggedIn);
  setVisible($("accessPanel"), !loggedIn);

  const userMini = $("userMini");

  if (userMini) {
    userMini.textContent = loggedIn
      ? (profile?.username || session.user.user_metadata?.username || "Zalogowano")
      : "";
  }

  setVisible($("admin"), isAdmin());
}

// ==========================================
// STATUS GŁOSOWANIA
// ==========================================

async function loadVotingStatus() {
  const { data, error } = await db
    .from("app_settings")
    .select("value")
    .eq("key", "voting_open")
    .maybeSingle();

  if (error) {
    console.error("Voting status error:", error);
    return;
  }

  votingOpen = Boolean(data?.value);

  renderVotingStatus();
  updateAdminUI();
}

function renderVotingStatus() {
  const status = $("voteStatus");

  if (status) {
    status.textContent = votingOpen
      ? "GŁOSOWANIE OTWARTE"
      : "GŁOSOWANIE ZAMKNIĘTE";
  }

  const adminState = $("adminVoteState");

  if (adminState) {
    adminState.textContent = votingOpen
      ? "Głosowanie jest aktualnie otwarte."
      : "Głosowanie jest aktualnie zamknięte.";
  }

  const toggleButton = $("toggleVoting");

  if (toggleButton) {
    toggleButton.textContent = votingOpen
      ? "Zamknij głosowanie"
      : "Uruchom głosowanie";

    toggleButton.classList.toggle("btn-gold", !votingOpen);
    toggleButton.classList.toggle("btn-outline", votingOpen);
  }
}

// ==========================================
// POBIERANIE KATEGORII I NOMINOWANYCH
// ==========================================

async function loadVotingData() {
  const categoriesResult = await db
    .from("categories")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (categoriesResult.error) {
    console.error("Categories error:", categoriesResult.error);
    showToast("Nie udało się pobrać kategorii.", "error");
    categories = [];
    nominees = [];
    return;
  }

  categories = categoriesResult.data || [];

  const nomineesResult = await db
    .from("nominees")
    .select("*")
    .eq("is_active", true)
    .order("display_name", { ascending: true });

  if (nomineesResult.error) {
    console.error("Nominees error:", nomineesResult.error);
    showToast("Nie udało się pobrać nominowanych.", "error");
    nominees = [];
  } else {
    nominees = nomineesResult.data || [];
  }

  dataLoaded = true;

  if (activeCategoryIndex >= categories.length) {
    activeCategoryIndex = Math.max(0, categories.length - 1);
  }

  syncNomineeCategorySelect();
}

// ==========================================
// WCZYTYWANIE WCZEŚNIEJSZYCH GŁOSÓW
// ==========================================

async function loadUserVotes() {
  selectedVotes.clear();
  saveStates.clear();

  if (!session?.user) {
    return;
  }

  const { data, error } = await db
    .from("votes")
    .select("category_id, nominee_id")
    .eq("user_id", session.user.id);

  if (error) {
    console.error("Loading votes error:", error);
    return;
  }

  (data || []).forEach((vote) => {
    selectedVotes.set(
      String(vote.category_id),
      String(vote.nominee_id)
    );

    saveStates.set(String(vote.category_id), "saved");
  });
}

// ==========================================
// LICZNIK WYBORÓW
// ==========================================

function updateSelectionCount() {
  const count = selectedVotes.size;
  const total = categories.length;

  const selectionCount = $("selectionCount");

  if (selectionCount) {
    selectionCount.textContent = `${count} / ${total}`;
  }

  const submitArea = $("submitArea");

  if (submitArea) {
    submitArea.classList.toggle(
      "hidden",
      !session || total === 0
    );
  }
}
// ==========================================
// RENDEROWANIE KREATORA GŁOSOWANIA
// ==========================================

function renderWizard() {
  const root = getWizardRoot();
  if (!root) return;

  if (!dataLoaded) {
    root.innerHTML = `
      <div class="loading-card">
        Ładowanie głosowania...
      </div>
    `;
    return;
  }

  if (!session?.user) {
    root.innerHTML = `
      <div class="wizard-locked">
        <div class="locked-symbol">♛</div>
        <div class="eyebrow">ZŁOTE EMROSY 2026</div>
        <h3>Zaloguj się, aby głosować</h3>
        <p>
          Zaloguj się przez Discord, aby wziąć udział
          w głosowaniu i wybrać swoich faworytów.
        </p>
        <button class="btn btn-gold" data-action="login">
          Zaloguj przez Discord
        </button>
      </div>
    `;
    updateSelectionCount();
    return;
  }

  if (categories.length === 0) {
    root.innerHTML = `
      <div class="empty-state">
        Nie dodano jeszcze żadnych kategorii głosowania.
      </div>
    `;
    updateSelectionCount();
    return;
  }

  if (showSummary) {
    renderSummary();
    return;
  }

  if (!votingOpen && !isAdmin()) {
    root.innerHTML = `
      <div class="wizard-locked">
        <div class="locked-symbol">♛</div>
        <div class="eyebrow">ZŁOTE EMROSY 2026</div>
        <h3>Głosowanie jeszcze się nie rozpoczęło</h3>
        <p>
          Głosowanie zostanie uruchomione przez administrację.
          Wróć tutaj, gdy rozpocznie się wybieranie laureatów.
        </p>
      </div>
    `;
    updateSelectionCount();
    return;
  }

  renderCategoryStep();
  updateSelectionCount();
}

// ==========================================
// POJEDYNCZA KATEGORIA
// ==========================================

function renderCategoryStep() {
  const root = getWizardRoot();
  if (!root) return;

  const category = categories[activeCategoryIndex];

  if (!category) return;

  const categoryId = String(category.id);
  const currentStep = activeCategoryIndex + 1;
  const totalSteps = categories.length;

  const progress = Math.round(
    (currentStep / totalSteps) * 100
  );

  const categoryNominees = nominees.filter(
    (nominee) =>
      String(nominee.category_id) === categoryId
  );

  const selectedId = selectedVotes.get(categoryId);
  const selectedNominee = selectedId
    ? getNomineeById(selectedId)
    : null;

  const isSaving = savingCategories.has(categoryId);
  const saveState = saveStates.get(categoryId) || "waiting";

  const candidatesHtml = categoryNominees.length
    ? categoryNominees.map((nominee) => {
        const nomineeId = String(nominee.id);
        const chosen = nomineeId === selectedId;
        const expanded = expandedNomineeId === nomineeId;
        const disabled = isSaving || !votingOpen;

        return `
          <div class="candidate-card ${chosen ? "chosen" : ""}">
            <button
              type="button"
              class="candidate-select"
              data-action="choose"
              data-nominee-id="${escapeHtml(nomineeId)}"
              aria-pressed="${chosen}"
              ${disabled ? "disabled" : ""}
            >
              <span class="candidate-radio">
                ${chosen ? "✓" : ""}
              </span>

              ${getAvatar(
                nominee.avatar_url,
                nominee.display_name
              )}

              <span class="candidate-main">
                ${nominee.display_name ? `<strong>${escapeHtml(nominee.display_name)}</strong>` : ""}
                <small>
                  ${chosen ? "Twój wybór" : "Kliknij, aby zagłosować"}
                </small>
              </span>

              <span class="candidate-arrow">
                ${chosen ? "WYBRANO" : "WYBIERZ"}
              </span>
            </button>

            ${
              nominee.description
                ? `
                  <button
                    type="button"
                    class="candidate-details-toggle"
                    data-action="details"
                    data-nominee-id="${escapeHtml(nomineeId)}"
                  >
                    <span>Opis nominowanego</span>
                    <span>${expanded ? "−" : "+"}</span>
                  </button>

                  <div class="candidate-details ${expanded ? "open" : ""}">
                    ${escapeHtml(nominee.description)}
                  </div>
                `
                : ""
            }
          </div>
        `;
      }).join("")
    : `
      <div class="empty-state">
        W tej kategorii nie dodano jeszcze nominowanych.
      </div>
    `;

  let saveMarkup = `
    <span class="save-state waiting">
      Wybierz nominowanego w tej kategorii.
    </span>
  `;

  if (saveState === "saving") {
    saveMarkup = `
      <span class="save-state saving">
        <i></i>
        Zapisywanie głosu...
      </span>
    `;
  }

  if (saveState === "saved") {
    saveMarkup = `
      <span class="save-state saved">
        ✓ Głos został zapisany.
      </span>
    `;
  }

  if (saveState === "failed") {
    saveMarkup = `
      <span class="save-state failed">
        Nie udało się zapisać głosu.
        <button
          type="button"
          class="retry-save"
          data-action="retry"
          data-category-id="${escapeHtml(categoryId)}"
        >
          Spróbuj ponownie
        </button>
      </span>
    `;
  }

  root.innerHTML = `
    <div class="wizard-topline">
      <div class="wizard-step-label">
        <span>KATEGORIA</span>
        <strong>
          ${String(currentStep).padStart(2, "0")}
          <i>/ ${String(totalSteps).padStart(2, "0")}</i>
        </strong>
      </div>

      <div class="wizard-progress-copy">
        <span>POSTĘP GŁOSOWANIA</span>
        <strong>${progress}%</strong>
      </div>
    </div>

    <div class="wizard-progress">
      <span style="width:${progress}%"></span>
    </div>

    <div class="wizard-layout">
      <div class="wizard-category-intro">
        <div class="eyebrow">ZŁOTE EMROSY 2026</div>

        <h3>${escapeHtml(category.name)}</h3>

        <div class="category-description">
          ${
            category.description
              ? escapeHtml(category.description)
              : "Wybierz osobę, która Twoim zdaniem najbardziej zasługuje na tę nagrodę."
          }
        </div>

        <div class="category-save-line">
          ${saveMarkup}
        </div>

        ${
          !votingOpen
            ? `
              <div class="closed-note">
                Głosowanie jest obecnie zamknięte.
                Możesz przeglądać kategorie, ale nie możesz zapisywać głosów.
              </div>
            `
            : ""
        }
      </div>

      <div class="wizard-candidates-wrap">
        <div class="candidate-heading">
          <div>
            <div class="eyebrow">NOMINOWANI</div>
            <h4>Twój wybór</h4>
          </div>

          <span class="candidate-count">
            ${categoryNominees.length} ${
              categoryNominees.length === 1
                ? "osoba"
                : "osób"
            }
          </span>
        </div>

        <div class="candidate-list">
          ${candidatesHtml}
        </div>

        ${
          selectedNominee
            ? `
              <div class="selected-note">
                <strong>Wybrano:</strong>
                ${selectedNominee.display_name ? escapeHtml(selectedNominee.display_name) : "Materiał graficzny"}
                ${
                  saveState === "saved"
                    ? " · głos zapisany"
                    : ""
                }
              </div>
            `
            : `
              <div class="selection-hint">
                Nie musisz wybierać osoby w każdej kategorii.
                Możesz przejść dalej bez oddawania głosu.
              </div>
            `
        }
      </div>
    </div>

    <div class="wizard-navigation">
      <button
        type="button"
        class="btn btn-ghost"
        data-action="previous"
        ${activeCategoryIndex === 0 ? "disabled" : ""}
      >
        ← Wstecz
      </button>

      <button
        type="button"
        class="btn btn-gold wizard-next"
        data-action="next"
      >
        ${
          activeCategoryIndex === totalSteps - 1
            ? "Podsumowanie głosów →"
            : "Następna kategoria →"
        }
      </button>
    </div>

    <div class="wizard-bottom-note">
      <span>✦</span>
      Twój wybór zapisuje się automatycznie po kliknięciu nominowanego.
    </div>
  `;
}

// ==========================================
// PODSUMOWANIE GŁOSÓW
// ==========================================

function renderSummary() {
  const root = getWizardRoot();
  if (!root) return;

  const total = categories.length;
  const selectedCount = selectedVotes.size;

  const rows = categories.map((category, index) => {
    const categoryId = String(category.id);
    const nominee = getSelectedNominee(categoryId);
    const state = saveStates.get(categoryId) || "waiting";

    let statusText = "Pominięto";
    let statusClass = "";

    if (state === "saved" && nominee) {
      statusText = "Zapisano";
      statusClass = "ok";
    } else if (state === "saving") {
      statusText = "Zapisywanie";
    } else if (state === "failed") {
      statusText = "Błąd zapisu";
      statusClass = "error";
    }

    return `
      <div class="summary-row">
        <span class="summary-number">
          ${String(index + 1).padStart(2, "0")}
        </span>

        <div class="summary-info">
          <span>${escapeHtml(category.name)}</span>

          ${
            nominee
              ? `
                ${nominee.avatar_url
                  ? `<img src="${escapeHtml(nominee.avatar_url)}" alt="" onerror="this.style.display='none'">`
                  : ""
                }
                ${nominee.display_name ? `<strong>${escapeHtml(nominee.display_name)}</strong>` : ""}
              `
              : "<strong>Bez wyboru</strong>"
          }
        </div>

        <span class="summary-state ${statusClass}">
          ${statusText}
        </span>

        <button
          type="button"
          class="summary-edit"
          data-action="edit"
          data-index="${index}"
        >
          Edytuj
        </button>
      </div>
    `;
  }).join("");

  const pending = [...savingCategories].length;

  root.innerHTML = `
    <div class="summary-view">
      <div class="eyebrow">ZŁOTE EMROSY 2026</div>

      <h3>Podsumowanie <em>głosowania</em></h3>

      <p class="summary-lead">
        Sprawdź swoje wybory. Głosy zapisują się automatycznie,
        więc nie musisz wysyłać ich ponownie.
        Możesz wrócić do dowolnej kategorii i zmienić swój wybór,
        dopóki głosowanie pozostaje otwarte.
      </p>

      <div class="summary-stat">
        <strong>${selectedCount}/${total}</strong>
        <span>kategorii, w których oddano głos</span>
      </div>

      <div class="summary-list">
        ${rows}
      </div>

      <div class="summary-actions">
        <span class="summary-autosave">
          ${
            pending > 0
              ? "Trwa zapisywanie głosów..."
              : "✓ Twoje wybory są zapisywane automatycznie."
          }
        </span>

        <button
          type="button"
          class="btn btn-gold"
          data-action="finish"
        >
          Zakończ przeglądanie
        </button>
      </div>
    </div>
  `;
}

// ==========================================
// KATALOG NOMINOWANYCH
// ==========================================

function renderNomineeDirectory() {
  const directory = $("nomineeDirectory");
  if (!directory) return;

  if (categories.length === 0) {
    directory.innerHTML = `
      <div class="empty-state">
        Brak kategorii do wyświetlenia.
      </div>
    `;
    return;
  }

  const groups = categories.map((category) => {
    const groupNominees = nominees.filter(
      (nominee) =>
        String(nominee.category_id) === String(category.id)
    );

    if (groupNominees.length === 0) return "";

    const cards = groupNominees.map((nominee) => `
      <div class="directory-card">
        ${getAvatar(
          nominee.avatar_url,
          nominee.display_name,
          "directory-avatar-placeholder"
        )}

        <div>
          ${nominee.display_name ? `<b>${escapeHtml(nominee.display_name)}</b>` : ""}

          ${
            nominee.description
              ? `<small>${escapeHtml(nominee.description)}</small>`
              : ""
          }
        </div>
      </div>
    `).join("");

    return `
      <div class="directory-group">
        <div class="directory-group-heading">
          <h3>${escapeHtml(category.name)}</h3>
          <span class="muted">${groupNominees.length} nominowanych</span>
        </div>

        <div class="directory-group-grid">
          ${cards}
        </div>
      </div>
    `;
  }).join("");

  directory.innerHTML = groups || `
    <div class="empty-state">
      Nie dodano jeszcze żadnych nominowanych.
    </div>
  `;
}

// ==========================================
// AKTUALIZACJA WYŚWIETLANIA ADMINA
// ==========================================

function updateAdminUI() {
  setVisible($("admin"), isAdmin());
  renderVotingStatus();
}

// ==========================================
// WYBÓR NOMINOWANEGO I AUTOMATYCZNY ZAPIS
// ==========================================

async function chooseNominee(nomineeId) {
  if (!session?.user) {
    showToast("Najpierw zaloguj się przez Discord.", "error");
    return;
  }

  if (!votingOpen) {
    showToast("Głosowanie jest obecnie zamknięte.", "error");
    return;
  }

  const nominee = getNomineeById(nomineeId);

  if (!nominee) {
    showToast("Nie znaleziono nominowanego.", "error");
    return;
  }

  const categoryId = String(nominee.category_id);

  if (savingCategories.has(categoryId)) {
    return;
  }

  const previousChoice = selectedVotes.get(categoryId);

  if (
    String(previousChoice || "") === String(nomineeId) &&
    saveStates.get(categoryId) === "saved"
  ) {
    return;
  }

  selectedVotes.set(categoryId, String(nomineeId));
  saveStates.set(categoryId, "saving");

  await persistVote(categoryId, String(nomineeId));
}

// ==========================================
// WYSŁANIE POJEDYNCZEGO GŁOSU DO EDGE FUNCTION
// ==========================================

async function persistVote(categoryId, nomineeId) {
  categoryId = String(categoryId);
  nomineeId = String(nomineeId);

  if (!session?.user) {
    showToast("Sesja wygasła. Zaloguj się ponownie.", "error");
    saveStates.set(categoryId, "failed");
    renderWizard();
    return;
  }

  if (savingCategories.has(categoryId)) {
    return;
  }

  savingCategories.add(categoryId);
  saveStates.set(categoryId, "saving");

  renderWizard();

  try {
    const { data, error } = await db.functions.invoke(
      "submit-vote",
      {
        body: {
          votes: [
            {
              category_id: categoryId,
              nominee_id: nomineeId
            }
          ]
        }
      }
    );

    if (error) {
      throw error;
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    saveStates.set(categoryId, "saved");
    showToast("Twój głos został zapisany.");
  } catch (error) {
    console.error("Vote save error:", error);

    saveStates.set(categoryId, "failed");

    showToast(
      error?.message || "Nie udało się zapisać głosu.",
      "error"
    );
  } finally {
    savingCategories.delete(categoryId);
    renderWizard();
    updateSelectionCount();
  }
}

// ==========================================
// PONOWNA PRÓBA ZAPISU
// ==========================================

async function retryVote(categoryId) {
  const nomineeId = selectedVotes.get(String(categoryId));

  if (!nomineeId) {
    showToast("Nie znaleziono wyboru do zapisania.", "error");
    return;
  }

  await persistVote(categoryId, nomineeId);
}
// ==========================================
// OBSŁUGA KLIKNIĘĆ W KREATORZE
// ==========================================

function bindWizardEvents() {
  const root = getWizardRoot();

  if (!root || root.dataset.eventsBound === "true") {
    return;
  }

  root.dataset.eventsBound = "true";

  root.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");

    if (!button) return;

    const action = button.dataset.action;

    if (action === "login") {
      await loginWithDiscord();
      return;
    }

    if (action === "choose") {
      await chooseNominee(button.dataset.nomineeId);
      return;
    }

    if (action === "details") {
      const nomineeId = button.dataset.nomineeId;

      expandedNomineeId =
        expandedNomineeId === nomineeId
          ? null
          : nomineeId;

      renderWizard();
      return;
    }

    if (action === "retry") {
      await retryVote(button.dataset.categoryId);
      return;
    }

    if (action === "previous") {
      if (activeCategoryIndex > 0) {
        activeCategoryIndex--;
        expandedNomineeId = null;
        renderWizard();
      }

      return;
    }

    if (action === "next") {
      if (activeCategoryIndex < categories.length - 1) {
        activeCategoryIndex++;
        expandedNomineeId = null;
        renderWizard();
      } else {
        showSummary = true;
        renderWizard();
      }

      return;
    }

    if (action === "edit") {
      const index = Number(button.dataset.index);

      if (
        Number.isInteger(index) &&
        index >= 0 &&
        index < categories.length
      ) {
        activeCategoryIndex = index;
        showSummary = false;
        expandedNomineeId = null;
        renderWizard();
      }

      return;
    }

    if (action === "finish") {
      showSummary = false;
      activeCategoryIndex = 0;
      expandedNomineeId = null;
      renderWizard();
    }
  });
}

// ==========================================
// LISTA KATEGORII W PANELU ADMINA
// ==========================================

function syncNomineeCategorySelect() {
  const select = $("nomineeCategory");
  if (!select) return;

  const previousValue = select.value;

  select.innerHTML = `
    <option value="">Wybierz kategorię</option>
    ${categories.map((category) => `
      <option value="${escapeHtml(category.id)}">
        ${escapeHtml(category.name)}
      </option>
    `).join("")}
  `;

  if (
    previousValue &&
    categories.some(
      (category) => String(category.id) === previousValue
    )
  ) {
    select.value = previousValue;
  }
}

// ==========================================
// ODŚWIEŻANIE DANYCH PO ZMIANACH ADMINA
// ==========================================

async function reloadVotingContent() {
  await loadVotingData();

  dataLoaded = true;

  await loadUserVotes();

  renderWizard();
  renderNomineeDirectory();
  updateSelectionCount();
}

// ==========================================
// DODAWANIE KATEGORII
// ==========================================

async function handleCategorySubmit(event) {
  event.preventDefault();

  if (!isAdmin()) {
    showToast("Nie masz uprawnień administratora.", "error");
    return;
  }

  const nameInput = $("newCategory");
  const descriptionInput = $("newCategoryDescription");

  const name = nameInput?.value.trim();
  const description = descriptionInput?.value.trim() || "";

  if (!name) {
    showToast("Wpisz nazwę kategorii.", "error");
    return;
  }

  const maxOrder = categories.reduce(
    (max, category) =>
      Math.max(max, Number(category.sort_order) || 0),
    0
  );

  const { error } = await db
    .from("categories")
    .insert({
      name,
      description,
      sort_order: maxOrder + 1,
      is_active: true
    });

  if (error) {
    console.error("Add category error:", error);
    showToast(
      error.message || "Nie udało się dodać kategorii.",
      "error"
    );
    return;
  }

  event.target.reset();

  await reloadVotingContent();

  showToast("Kategoria została dodana.");
}

// ==========================================
// DODAWANIE NOMINOWANEGO
// ==========================================

async function uploadNomineeImage(file) {
  if (!file) return null;

  const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("Wybierz zdjęcie JPG, PNG, WEBP lub GIF.");
  }

  if (file.size > 8 * 1024 * 1024) {
    throw new Error("Zdjęcie może mieć maksymalnie 8 MB.");
  }

  const extensionByType = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif"
  };

  const extension = extensionByType[file.type] || "jpg";
  const filePath = `${session.user.id}/${Date.now()}-${crypto.randomUUID()}.${extension}`;

  const { error: uploadError } = await db.storage
    .from("nominee-images")
    .upload(filePath, file, {
      cacheControl: "3600",
      contentType: file.type,
      upsert: false
    });

  if (uploadError) {
    throw new Error(uploadError.message || "Nie udało się przesłać zdjęcia. Sprawdź konfigurację Storage.");
  }

  const { data } = db.storage
    .from("nominee-images")
    .getPublicUrl(filePath);

  return data?.publicUrl || null;
}

async function handleNomineeSubmit(event) {
  event.preventDefault();

  if (!isAdmin()) {
    showToast("Nie masz uprawnień administratora.", "error");
    return;
  }

  const form = event.target;
  const submitButton = form.querySelector('button[type="submit"]');
  const categoryId = $("nomineeCategory")?.value;
  const name = $("newNominee")?.value.trim() || "";
  const avatarUrlInput = $("newAvatar")?.value.trim() || "";
  const description = $("newNomineeDescription")?.value.trim() || "";
  const imageFile = $("newNomineeImage")?.files?.[0] || null;

  if (!categoryId) {
    showToast("Wybierz kategorię.", "error");
    return;
  }

  if (!name && !avatarUrlInput && !imageFile) {
    showToast("Wpisz nazwę albo dodaj zdjęcie lub link do zdjęcia.", "error");
    return;
  }

  if (avatarUrlInput && !/^https?:\/\//i.test(avatarUrlInput)) {
    showToast("Link do zdjęcia musi zaczynać się od http:// lub https://.", "error");
    return;
  }

  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = "Dodawanie…";
  }

  try {
    let avatarUrl = avatarUrlInput;
    if (imageFile) {
      showToast("Przesyłanie zdjęcia…");
      avatarUrl = await uploadNomineeImage(imageFile);
    }

    const { error } = await db
      .from("nominees")
      .insert({
        category_id: categoryId,
        display_name: name,
        avatar_url: avatarUrl || null,
        description,
        is_active: true
      });

    if (error) throw error;

    form.reset();
    const previewWrap = $("nomineeImagePreviewWrap");
    const preview = $("nomineeImagePreview");
    if (preview) preview.removeAttribute("src");
    if (previewWrap) previewWrap.classList.add("hidden");

    await reloadVotingContent();
    showToast("Nominowany został dodany.");
  } catch (error) {
    console.error("Add nominee error:", error);
    showToast(error?.message || "Nie udało się dodać nominowanego.", "error");
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "Dodaj nominowanego";
    }
  }
}

// ==========================================
// OTWIERANIE I ZAMYKANIE GŁOSOWANIA
// ==========================================

async function toggleVotingStatus() {
  if (!isAdmin()) {
    showToast("Nie masz uprawnień administratora.", "error");
    return;
  }

  const button = $("toggleVoting");

  if (button) {
    button.disabled = true;
  }

  const newStatus = !votingOpen;

  try {
    const { error } = await db
      .from("app_settings")
      .upsert(
        {
          key: "voting_open",
          value: newStatus
        },
        {
          onConflict: "key"
        }
      );

    if (error) {
      throw error;
    }

    await loadVotingStatus();

    renderWizard();

    showToast(
      newStatus
        ? "Głosowanie zostało uruchomione."
        : "Głosowanie zostało zamknięte."
    );
  } catch (error) {
    console.error("Voting toggle error:", error);

    showToast(
      error?.message || "Nie udało się zmienić statusu głosowania.",
      "error"
    );
  } finally {
    if (button) {
      button.disabled = false;
    }

    renderVotingStatus();
  }
}

// ==========================================
// OBSŁUGA MENU I PRZYCISKÓW
// ==========================================

function bindGlobalEvents() {
  const loginButton = $("loginBtn");
  const accessLogin = $("accessLogin");
  const logoutButton = $("logoutBtn");

  if (loginButton) {
    loginButton.addEventListener("click", loginWithDiscord);
  }

  if (accessLogin) {
    accessLogin.addEventListener("click", loginWithDiscord);
  }

  if (logoutButton) {
    logoutButton.addEventListener("click", logout);
  }

  const mobileMenu = $("mobileMenu");
  const nav = $("nav");

  if (mobileMenu && nav) {
    mobileMenu.addEventListener("click", () => {
      nav.classList.toggle("open");
    });

    nav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        nav.classList.remove("open");
      });
    });
  }

  const categoryForm = $("categoryForm");

  if (categoryForm) {
    categoryForm.addEventListener(
      "submit",
      handleCategorySubmit
    );
  }

  const nomineeForm = $("nomineeForm");

  if (nomineeForm) {
    nomineeForm.addEventListener(
      "submit",
      handleNomineeSubmit
    );
  }

  const toggleButton = $("toggleVoting");

  if (toggleButton) {
    toggleButton.addEventListener(
      "click",
      toggleVotingStatus
    );
  }

  const submitButton = $("submitVotes");

  if (submitButton) {
    submitButton.addEventListener("click", () => {
      if (!session?.user) {
        showToast("Najpierw zaloguj się przez Discord.", "error");
        return;
      }

      showSummary = true;
      renderWizard();

      const root = getWizardRoot();

      if (root) {
        root.scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      }
    });
  }

  const nomineeImageInput = $("newNomineeImage");
  if (nomineeImageInput) {
    nomineeImageInput.addEventListener("change", () => {
      const file = nomineeImageInput.files?.[0];
      const previewWrap = $("nomineeImagePreviewWrap");
      const preview = $("nomineeImagePreview");

      if (!file) {
        if (preview) preview.removeAttribute("src");
        if (previewWrap) previewWrap.classList.add("hidden");
        return;
      }

      if (!file.type.startsWith("image/")) {
        nomineeImageInput.value = "";
        showToast("Wybrany plik nie jest zdjęciem.", "error");
        return;
      }

      if (file.size > 8 * 1024 * 1024) {
        nomineeImageInput.value = "";
        showToast("Zdjęcie może mieć maksymalnie 8 MB.", "error");
        return;
      }

      if (preview) preview.src = URL.createObjectURL(file);
      if (previewWrap) previewWrap.classList.remove("hidden");
    });
  }

  bindWizardEvents();
}

// ==========================================
// GŁÓWNE ODŚWIEŻENIE APLIKACJI
// ==========================================

async function refreshApp() {
  await loadProfile();

  await loadVotingStatus();

  await loadVotingData();

  // Nawet przy błędzie pobierania danych
  // nie pozostawiamy ekranu na etapie ładowania.
  dataLoaded = true;

  await loadUserVotes();

  updateAuthUI();
  updateAdminUI();

  renderWizard();
  renderNomineeDirectory();
  updateSelectionCount();
}

// ==========================================
// START APLIKACJI
// ==========================================

async function initialize() {
  bindGlobalEvents();

  // Listener musi być podpięty PRZED odczytaniem sesji.
  // Dzięki temu nie przegapimy zdarzenia SIGNED_IN po powrocie
  // z autoryzacji Discorda.
  if (!authListenerStarted) {
    authListenerStarted = true;

    db.auth.onAuthStateChange((event, newSession) => {
      session = newSession || null;

      if (
        event === "SIGNED_IN" ||
        event === "SIGNED_OUT" ||
        event === "USER_UPDATED" ||
        event === "TOKEN_REFRESHED"
      ) {
        // Nie wykonujemy zapytań Supabase bezpośrednio w callbacku.
        // Odkładamy odświeżenie, żeby uniknąć blokady auth.
        setTimeout(() => {
          refreshApp();
        }, 0);
      }
    });
  }

  const { data, error } = await db.auth.getSession();

  if (error) {
    console.error("Session error:", error);
  }

  session = data?.session || session || null;

  await refreshApp();
}

// ==========================================
// URUCHOMIENIE PO ZAŁADOWANIU HTML
// ==========================================

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    initialize,
    { once: true }
  );
} else {
  initialize();
}
