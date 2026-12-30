
const SUPABASE_URL = "https://ksrcojuduynkryhqtxzq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_B6oXUGeFhj2ZPrj9dtK5xQ_adfpc3A1";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);

let currentUser = null;
let currentProfile = null;
let categories = [];
let nominees = [];
let selections = {};
let votingOpen = false;
let hasSubmitted = false;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function toast(message, error = false) {
  const element = $("toast");
  if (!element) return;

  element.textContent = message;
  element.classList.add("show");
  element.classList.toggle("error", error);

  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove("show"), 7000);
}

function setText(id, value) {
  if ($(id)) $(id).textContent = value;
}

function setHidden(id, hidden) {
  if ($(id)) $(id).classList.toggle("hidden", hidden);
}

function updateSelectionCount() {
  const count = Object.keys(selections).length;

  setText(
    "selectionCount",
    `Wybrano ${count} z ${categories.length} kategorii`
  );

  const button = $("submitVotes");

  if (button) {
    button.disabled = count === 0 || !votingOpen || hasSubmitted;
  }
}

async function login() {
  const { error } = await db.auth.signInWithOAuth({
    provider: "discord",
    options: {
      redirectTo: window.location.href
    }
  });

  if (error) {
    toast("Nie udało się rozpocząć logowania: " + error.message, true);
  }
}

async function logout() {
  const { error } = await db.auth.signOut();

  if (error) {
    toast("Nie udało się wylogować: " + error.message, true);
    return;
  }

  window.location.reload();
}

async function loadProfile() {
  if (!currentUser) return null;

  const { data, error } = await db
    .from("profiles")
    .select("id, discord_id, username, avatar_url, is_admin")
    .eq("id", currentUser.id)
    .maybeSingle();

  if (error) {
    console.error("Profile error:", error);
    toast("Nie udało się pobrać profilu użytkownika.", true);
    return null;
  }

  if (!data) {
    toast("Nie znaleziono profilu użytkownika w bazie.", true);
    return null;
  }

  return data;
}

async function loadVotingStatus() {
  const { data, error } = await db
    .from("app_settings")
    .select("value")
    .eq("key", "voting_open")
    .maybeSingle();

  if (error) {
    console.error("Voting status error:", error);
    votingOpen = false;
    toast("Nie udało się sprawdzić statusu głosowania: " + error.message, true);
  } else {
    votingOpen = data?.value === true;
  }

  updateVotingStatus();
}

function updateVotingStatus() {
  setText(
    "voteStatus",
    votingOpen ? "Głosowanie otwarte" : "Głosowanie zamknięte"
  );

  setText(
    "adminVoteState",
    votingOpen ? "Status: otwarte" : "Status: zamknięte"
  );

  const button = $("toggleVoting");

  if (button) {
    button.textContent = votingOpen
      ? "Zamknij głosowanie"
      : "Otwórz głosowanie";
  }

  renderCategories();
  updateSelectionCount();
}

async function loadData() {
  const [categoryResult, nomineeResult] = await Promise.all([
    db
      .from("categories")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),

    db
      .from("nominees")
      .select("*")
      .eq("is_active", true)
  ]);

  if (categoryResult.error) {
    console.error("Categories error:", categoryResult.error);
    toast("Nie udało się pobrać kategorii.", true);
    return;
  }

  if (nomineeResult.error) {
    console.error("Nominees error:", nomineeResult.error);
    toast("Nie udało się pobrać nominowanych.", true);
    return;
  }

  categories = categoryResult.data || [];
  nominees = nomineeResult.data || [];

  renderCategories();
  renderDirectory();
  renderNomineeCategoryOptions();
  updateSelectionCount();
}

async function loadExistingVotes() {
  if (!currentProfile) return;

  const { data, error } = await db
    .from("votes")
    .select("category_id, nominee_id")
    .eq("user_id", currentProfile.id);

  if (error) {
    console.error("Existing votes error:", error);
    toast("Nie udało się pobrać Twoich zapisanych głosów.", true);
    return;
  }

  selections = {};

  for (const vote of data || []) {
    selections[vote.category_id] = vote.nominee_id;
  }

  hasSubmitted = Object.keys(selections).length > 0;
}

function renderCategories() {
  const container = $("categories");
  if (!container) return;

  if (!categories.length) {
    container.innerHTML =
      '<div class="empty-state">Nie dodano jeszcze żadnych kategorii.</div>';
    return;
  }

  container.innerHTML = categories.map((category, index) => {
    const categoryNominees = nominees.filter(
      nominee => nominee.category_id === category.id
    );

    const selected = selections[category.id];

    return `
      <article class="category-card">
        <div class="category-number">${String(index + 1).padStart(2, "0")}</div>
        <div class="category-content">
          <h3>${escapeHTML(category.name)}</h3>
          ${category.description
            ? `<p>${escapeHTML(category.description)}</p>`
            : ""}
          <div class="nominee-options">
            ${categoryNominees.length
              ? categoryNominees.map(nominee => `
                <label class="nominee-option ${selected === nominee.id ? "selected" : ""}">
                  <input
                    type="radio"
                    name="category-${category.id}"
                    value="${nominee.id}"
                    ${selected === nominee.id ? "checked" : ""}
                    ${!currentUser || !votingOpen || hasSubmitted ? "disabled" : ""}
                  >
                  ${nominee.avatar_url
                    ? `<img src="${escapeHTML(nominee.avatar_url)}" alt="" class="nominee-avatar" onerror="this.style.display='none'">`
                    : ""}
                  <span>${escapeHTML(nominee.display_name)}</span>
                </label>
              `).join("")
              : '<p class="muted">Brak nominowanych w tej kategorii.</p>'
            }
          </div>
        </div>
      </article>
    `;
  }).join("");

  container.querySelectorAll('input[type="radio"]').forEach(input => {
    input.addEventListener("change", () => {
      const categoryId = input.name.replace("category-", "");
      selections[categoryId] = input.value;

      updateSelectionCount();
      renderCategories();
    });
  });
}

function renderDirectory() {
  const container = $("nomineeDirectory");
  if (!container) return;

  if (!nominees.length) {
    container.innerHTML =
      '<div class="empty-state">Lista nominowanych pojawi się po dodaniu ich przez organizatorów.</div>';
    return;
  }

  container.innerHTML = nominees.map(nominee => {
    const category = categories.find(c => c.id === nominee.category_id);

    return `
      <article class="directory-card">
        ${nominee.avatar_url
          ? `<img src="${escapeHTML(nominee.avatar_url)}" alt="" class="directory-avatar" onerror="this.style.display='none'">`
          : ""}
        <h3>${escapeHTML(nominee.display_name)}</h3>
        <p>${escapeHTML(category?.name || "Kategoria")}</p>
        ${nominee.description
          ? `<div class="muted">${escapeHTML(nominee.description)}</div>`
          : ""}
      </article>
    `;
  }).join("");
}

function renderNomineeCategoryOptions() {
  const select = $("nomineeCategory");
  if (!select) return;

  select.innerHTML = categories.map(category => `
    <option value="${category.id}">${escapeHTML(category.name)}</option>
  `).join("");
}

function updateInterface() {
  const loggedIn = Boolean(currentUser);
  const isAdmin = currentProfile?.is_admin === true;

  setHidden("loginBtn", loggedIn);
  setHidden("logoutBtn", !loggedIn);
  setHidden("accessPanel", loggedIn);
  setHidden("submitArea", !loggedIn || !votingOpen || hasSubmitted);
  setHidden("admin", !isAdmin);

  if (loggedIn) {
    setText(
      "userMini",
      currentProfile?.username || currentUser.email || "Zalogowano"
    );

    const accessPanel = $("accessPanel");

    if (accessPanel) {
      accessPanel.innerHTML = `
        <div class="access-icon">✓</div>
        <div>
          <h3>Jesteś zalogowany</h3>
          <p>Możesz oddać głos w wybranych kategoriach.</p>
        </div>
      `;
    }
  } else {
    setText("userMini", "");
  }

  if (hasSubmitted) {
    setText("voteStatus", "Głosy zostały zapisane");
  } else if (!loggedIn) {
    setText("voteStatus", "Zaloguj się, aby głosować");
  } else if (!votingOpen) {
    setText("voteStatus", "Głosowanie zamknięte");
  }

  renderCategories();
  updateSelectionCount();
}

async function getFunctionErrorDetails(error) {
  const details = {
    status: error?.context?.status || null,
    message: error?.message || "Nieznany błąd Edge Function"
  };

  console.error("EDGE FUNCTION ERROR:", error);

  if (error?.context && typeof error.context.clone === "function") {
    try {
      const raw = await error.context.clone().text();

      console.error("EDGE FUNCTION RESPONSE:", raw);

      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          details.message =
            parsed.error ||
            parsed.message ||
            parsed.msg ||
            raw;
        } catch {
          details.message = raw;
        }
      }
    } catch (readError) {
      console.error("Response read error:", readError);
    }
  }

  return details;
}

async function submitVotes() {
  if (!currentUser) {
    toast("Najpierw zaloguj się przez Discord.", true);
    return;
  }

  if (!votingOpen) {
    toast("Głosowanie jest obecnie zamknięte.", true);
    return;
  }

  const selectedCount = Object.keys(selections).length;

  if (selectedCount === 0) {
    toast("Wybierz przynajmniej jedną osobę.", true);
    return;
  }

  const votes = categories
    .filter(category => selections[category.id])
    .map(category => ({
      category_id: category.id,
      nominee_id: selections[category.id]
    }));

  const button = $("submitVotes");

  if (button) {
    button.disabled = true;
    button.textContent = "Zapisywanie głosów...";
  }

  try {
    const { data, error } = await db.functions.invoke("submit-vote", {
      body: { votes }
    });

    if (error) {
      const details = await getFunctionErrorDetails(error);
      const status = details.status ? `HTTP ${details.status}: ` : "";

      toast(status + details.message, true);
      return;
    }

    if (!data?.success) {
      toast(data?.error || "Nie udało się zapisać głosów.", true);
      return;
    }

    hasSubmitted = true;
    setHidden("submitArea", true);
    setText("voteStatus", "Głosy zostały zapisane");

    renderCategories();

    toast(
      `Zapisano ${data.count || votes.length} głosów. Dziękujemy!`
    );

  } catch (error) {
    console.error("Submit exception:", error);
    toast(error.message || "Wystąpił nieoczekiwany błąd.", true);

  } finally {
    if (button) button.textContent = "Zapisz moje głosy";
    updateSelectionCount();
  }
}

async function addCategory(event) {
  event.preventDefault();

  if (!currentProfile?.is_admin) return;

  const name = $("newCategory").value.trim();
  if (!name) return;

  const { error } = await db.from("categories").insert({
    name,
    sort_order: categories.length + 1,
    is_active: true
  });

  if (error) {
    console.error(error);
    toast("Nie udało się dodać kategorii: " + error.message, true);
    return;
  }

  $("categoryForm").reset();
  await loadData();
  toast("Dodano kategorię.");
}

async function addNominee(event) {
  event.preventDefault();

  if (!currentProfile?.is_admin) return;

  const categoryId = $("nomineeCategory").value;
  const name = $("newNominee").value.trim();
  const avatar = $("newAvatar").value.trim();

  if (!categoryId || !name) return;

  const { error } = await db.from("nominees").insert({
    category_id: categoryId,
    display_name: name,
    avatar_url: avatar || null,
    is_active: true
  });

  if (error) {
    console.error(error);
    toast("Nie udało się dodać nominowanego: " + error.message, true);
    return;
  }

  $("nomineeForm").reset();
  await loadData();
  toast("Dodano nominowanego.");
}

async function toggleVoting() {
  if (!currentProfile?.is_admin) return;

  const newValue = !votingOpen;

  const { error } = await db.from("app_settings").upsert({
    key: "voting_open",
    value: newValue,
    updated_at: new Date().toISOString()
  }, {
    onConflict: "key"
  });

  if (error) {
    console.error("Toggle voting error:", error);
    toast("Nie udało się zmienić statusu: " + error.message, true);
    return;
  }

  votingOpen = newValue;
  updateVotingStatus();
  updateInterface();

  toast(
    newValue
      ? "Głosowanie zostało otwarte."
      : "Głosowanie zostało zamknięte."
  );
}

function setupEvents() {
  $("loginBtn")?.addEventListener("click", login);
  $("accessLogin")?.addEventListener("click", login);
  $("logoutBtn")?.addEventListener("click", logout);
  $("submitVotes")?.addEventListener("click", submitVotes);
  $("categoryForm")?.addEventListener("submit", addCategory);
  $("nomineeForm")?.addEventListener("submit", addNominee);
  $("toggleVoting")?.addEventListener("click", toggleVoting);

  $("mobileMenu")?.addEventListener("click", () => {
    $("nav")?.classList.toggle("open");
  });

  $("nav")?.querySelectorAll("a").forEach(link => {
    link.addEventListener("click", () => {
      $("nav")?.classList.remove("open");
    });
  });
}

async function refreshUserData() {
  currentProfile = null;
  selections = {};
  hasSubmitted = false;

  if (currentUser) {
    currentProfile = await loadProfile();
  }

  await loadVotingStatus();
  await loadData();

  if (currentProfile) {
    await loadExistingVotes();
  }

  updateInterface();
}

async function initialize() {
  setupEvents();

  const { data, error } = await db.auth.getSession();

  if (error) {
    console.error(error);
    toast("Nie udało się sprawdzić sesji logowania.", true);
  }

  currentUser = data?.session?.user || null;

  await refreshUserData();

  db.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION") return;

    currentUser = session?.user || null;

    // Opóźnienie zapobiega wykonywaniu zapytań Supabase
    // bezpośrednio wewnątrz callbacku zmiany sesji.
    setTimeout(() => {
      refreshUserData();
    }, 0);
  });
}

initialize();
