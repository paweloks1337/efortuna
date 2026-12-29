
/* ZŁOTE EMROSY 2026 — konfiguracja */
const SUPABASE_URL = 'https://ksrcojuduynkryhqtxzq.supabase.co';

const SUPABASE_ANON_KEY = 'sb_publishable_B6oXUGeFhj2ZPrj9dtK5xQ_adfpc3A1';

const sbReady =
  SUPABASE_URL.startsWith('https://') &&
  !SUPABASE_ANON_KEY.startsWith('UZUPELNIJ');

const db = sbReady
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

let currentUser = null;
let currentProfile = null;
let categories = [];
let nominees = [];
let votingOpen = false;
let selections = {};

const $ = id => document.getElementById(id);

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3500);
}

function esc(s = '') {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function avatar(url) {
  return url || 'https://cdn.discordapp.com/embed/avatars/0.png';
}

function setStatus(text) {
  $('voteStatus').textContent = text;
}

$('mobileMenu').addEventListener('click', () =>
  $('nav').classList.toggle('open')
);

document.querySelectorAll('#nav a').forEach(a =>
  a.addEventListener('click', () =>
    $('nav').classList.remove('open')
  )
);

$('loginBtn').onclick = login;
$('accessLogin').onclick = login;
$('logoutBtn').onclick = logout;
$('submitVotes').onclick = submitVotes;

async function login() {
  if (!db) {
    toast('Najpierw uzupełnij URL i klucz Supabase w app.js.');
    return;
  }

  const { error } = await db.auth.signInWithOAuth({
    provider: 'discord',
    options: {
      redirectTo: location.origin + location.pathname,
      scopes: 'identify'
    }
  });

  if (error) toast(error.message);
}

async function logout() {
  if (db) await db.auth.signOut();

  currentUser = null;
  currentProfile = null;

  renderAuth();
  renderCategories();
}

async function init() {
  if (!db) {
    setStatus('Wymaga konfiguracji Supabase');
    $('accessPanel').classList.remove('hidden');

    $('categories').innerHTML =
      '<div class="empty-state">Projekt gotowy do konfiguracji. Uzupełnij dane Supabase w app.js i ustaw Discord OAuth zgodnie z README.</div>';

    return;
  }

  const {
    data: { session }
  } = await db.auth.getSession();

  if (session) {
    currentUser = session.user;
    await afterLogin();
  } else {
    setStatus('Zaloguj się przez Discord');
  }

  db.auth.onAuthStateChange(async (_event, session) => {
    currentUser = session?.user || null;

    if (currentUser) {
      await afterLogin();
    } else {
      currentProfile = null;
      renderAuth();
      renderCategories();
    }
  });

  await loadPublicData();
}

async function afterLogin() {
  renderAuth();
  setStatus('Weryfikacja roli VIP…');

  const { data, error } =
    await db.functions.invoke('verify-vip');

  if (error) {
    toast('Nie udało się zweryfikować roli VIP.');
    setStatus('Niezweryfikowany');
    currentProfile = null;
  } else {
    currentProfile = data?.profile || null;

    setStatus(
      data?.eligible
        ? 'Dostęp VIP aktywny'
        : 'Brak dostępu VIP'
    );

    if (!data?.eligible) {
      toast(data?.message || 'Wymagana rola VIP na serwerze.');
    }
  }

  await loadPublicData();
  renderAuth();
  renderCategories();
}

function renderAuth() {
  const logged = !!currentUser;

  $('loginBtn').classList.toggle('hidden', logged);
  $('logoutBtn').classList.toggle('hidden', !logged);

  $('userMini').textContent = logged
    ? (
        currentUser.user_metadata?.full_name ||
        currentUser.user_metadata?.name ||
        'Zalogowano'
      )
    : '';

  $('accessPanel').classList.toggle(
    'hidden',
    !!currentProfile?.vip_verified
  );

  $('submitArea').classList.toggle(
    'hidden',
    !currentProfile?.vip_verified || !votingOpen
  );

  $('admin').classList.toggle(
    'hidden',
    !currentProfile?.is_admin
  );
}

async function loadPublicData() {
  if (!db) return;

  const [c, n, s] = await Promise.all([
    db.from('categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order'),

    db.from('nominees')
      .select('*')
      .eq('is_active', true)
      .order('display_name'),

    db.from('app_settings')
      .select('value')
      .eq('key', 'voting_open')
      .maybeSingle()
  ]);

  if (!c.error) categories = c.data || [];
  if (!n.error) nominees = n.data || [];

  votingOpen = s.data?.value === true;

  renderCategories();
  renderDirectory();

  if (currentProfile?.is_admin) {
    $('adminVoteState').textContent =
      'Status: ' + (votingOpen ? 'OTWARTE' : 'ZAMKNIĘTE');

    $('toggleVoting').textContent =
      votingOpen ? 'Zamknij głosowanie' : 'Otwórz głosowanie';

    populateCategorySelect();
  }
}

function renderCategories() {
  const allowed = !!currentProfile?.vip_verified;
  const root = $('categories');

  if (!categories.length) {
    root.innerHTML =
      '<div class="empty-state">Kategorie zostaną dodane przez organizatorów.</div>';
    return;
  }

  root.innerHTML = categories.map(c => {
    const list = nominees.filter(n => n.category_id === c.id);

    return `
      <article class="category-card">
        <h3>${esc(c.name)}</h3>

        <div class="nominee-list">
          ${
            list.length
              ? list.map(n => `
                <label class="nominee-option ${
                  selections[c.id] === n.id ? 'selected' : ''
                }">
                  <input
                    type="radio"
                    name="cat-${c.id}"
                    value="${n.id}"
                    ${selections[c.id] === n.id ? 'checked' : ''}
                    ${!allowed || !votingOpen ? 'disabled' : ''}
                  >

                  <img
                    src="${esc(avatar(n.avatar_url))}"
                    alt=""
                    onerror="this.src='https://cdn.discordapp.com/embed/avatars/0.png'"
                  >

                  <span>${esc(n.display_name)}</span>
                </label>
              `).join('')
              : '<p class="no-nominees">Nominowani pojawią się wkrótce.</p>'
          }
        </div>
      </article>
    `;
  }).join('');

  root.querySelectorAll('input[type=radio]').forEach(i => {
    i.addEventListener('change', () => {
      selections[i.name.replace('cat-', '')] = i.value;
      renderCategories();
      updateSelectionCount();
    });
  });

  $('submitArea').classList.toggle(
    'hidden',
    !allowed || !votingOpen
  );

  updateSelectionCount();
}

function updateSelectionCount() {
  $('selectionCount').textContent =
    `Wybrano ${Object.keys(selections).length} z ${categories.length} kategorii`;
}

function renderDirectory() {
  const root = $('nomineeDirectory');

  if (!nominees.length) {
    root.innerHTML =
      '<div class="empty-state">Lista nominowanych pojawi się po dodaniu ich przez organizatorów.</div>';
    return;
  }

  root.innerHTML = nominees.map(n => `
    <div class="directory-card">
      <img
        src="${esc(avatar(n.avatar_url))}"
        alt=""
        onerror="this.src='https://cdn.discordapp.com/embed/avatars/0.png'"
      >

      <div>
        <b>${esc(n.display_name)}</b>
        <small>
          ${esc(
            categories.find(c => c.id === n.category_id)?.name ||
            'Nominowany'
          )}
        </small>
      </div>
    </div>
  `).join('');
}

async function submitVotes() {
  if (!currentUser || !currentProfile?.vip_verified) {
    toast('Głosowanie dostępne wyłącznie dla VIP.');
    return;
  }

  if (!votingOpen) {
    toast('Głosowanie jest zamknięte.');
    return;
  }

  if (Object.keys(selections).length !== categories.length) {
    toast('Wybierz po jednej osobie w każdej kategorii.');
    return;
  }

  const votes = Object.entries(selections).map(
    ([category_id, nominee_id]) => ({
      category_id,
      nominee_id
    })
  );

  $('submitVotes').disabled = true;
  $('submitVotes').textContent = 'Zapisywanie…';

  const { data, error } =
    await db.functions.invoke('submit-vote', {
      body: { votes }
    });

  $('submitVotes').disabled = false;
  $('submitVotes').textContent = 'Zapisz moje głosy';

  if (error) {
    toast(error.message || 'Nie udało się zapisać głosów.');
    return;
  }

  toast(data?.message || 'Głosy zostały zapisane.');
}

function populateCategorySelect() {
  $('nomineeCategory').innerHTML = categories.map(c =>
    `<option value="${c.id}">${esc(c.name)}</option>`
  ).join('');
}

$('categoryForm').addEventListener('submit', async e => {
  e.preventDefault();

  if (!currentProfile?.is_admin) return;

  const name = $('newCategory').value.trim();

  const { error } = await db.from('categories').insert({
    name,
    sort_order: categories.length + 1,
    is_active: true
  });

  if (error) {
    toast(error.message);
  } else {
    $('newCategory').value = '';
    toast('Dodano kategorię.');
    await loadPublicData();
  }
});

$('nomineeForm').addEventListener('submit', async e => {
  e.preventDefault();

  if (!currentProfile?.is_admin) return;

  const { error } = await db.from('nominees').insert({
    category_id: $('nomineeCategory').value,
    display_name: $('newNominee').value.trim(),
    avatar_url: $('newAvatar').value.trim() || null,
    is_active: true
  });

  if (error) {
    toast(error.message);
  } else {
    $('newNominee').value = '';
    $('newAvatar').value = '';
    toast('Dodano nominowanego.');
    await loadPublicData();
  }
});

$('toggleVoting').onclick = async () => {
  if (!currentProfile?.is_admin) return;

  const { error } = await db.from('app_settings').upsert(
    {
      key: 'voting_open',
      value: !votingOpen
    },
    {
      onConflict: 'key'
    }
  );

  if (error) {
    toast(error.message);
  } else {
    toast('Zmieniono status głosowania.');
    await loadPublicData();
  }
};

init();
