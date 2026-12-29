
const SUPABASE_URL = 'https://ksrcojuduynkryhqtxzq.supabase.co';
const SUPABASE_KEY = 'sb_publishable_B6oXUGeFhj2ZPrj9dtK5xQ_adfpc3A1';

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let currentUser = null;
let categories = [];
let nominees = [];

const $ = id => document.getElementById(id);

function message(text, error = false) {
  const el = $('message');
  el.textContent = text;
  el.classList.remove('hidden');
  el.style.border = error ? '1px solid #a83249' : '1px solid #16794b';
}

function status(text) {
  $('globalStatus').textContent = text;
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[char]);
}

async function login() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'discord',
    options: {
      redirectTo: window.location.href
    }
  });

  if (error) message('Błąd logowania: ' + error.message, true);
}

async function logout() {
  await supabase.auth.signOut();
  window.location.reload();
}

async function checkAdmin() {
  const { data: { session }, error } = await supabase.auth.getSession();

  if (error || !session) {
    $('loginCard').classList.remove('hidden');
    $('adminApp').classList.add('hidden');
    $('logoutBtn').classList.add('hidden');
    return;
  }

  currentUser = session.user;

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('username, discord_id, is_admin, vip_verified')
    .eq('id', currentUser.id)
    .single();

  if (profileError || !profile || profile.is_admin !== true) {
    $('loginCard').classList.remove('hidden');
    $('adminApp').classList.add('hidden');
    $('logoutBtn').classList.remove('hidden');
    $('loginCard').innerHTML = `
      <h2>Brak uprawnień</h2>
      <p>To konto Discord nie ma dostępu do panelu administratora.</p>
      <button class="danger" id="deniedLogoutBtn">Wyloguj</button>
    `;
    $('deniedLogoutBtn').addEventListener('click', logout);
    return;
  }

  $('loginCard').classList.add('hidden');
  $('adminApp').classList.remove('hidden');
  $('logoutBtn').classList.remove('hidden');

  $('userInfo').textContent =
    `Zalogowano jako ${profile.username || profile.discord_id || 'Administrator'} • Administrator`;

  await loadAll();
}

async function loadCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) throw error;

  categories = data || [];
  renderCategories();
  renderCategorySelect();
  $('statCategories').textContent = categories.length;
}

async function loadNominees() {
  const { data, error } = await supabase
    .from('nominees')
    .select('*')
    .order('created_at', { ascending: true });

  if (error) throw error;

  nominees = data || [];
  renderNominees();
  $('statNominees').textContent = nominees.length;
}

async function loadSettings() {
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', 'voting_open')
    .maybeSingle();

  if (error) throw error;

  const isOpen = data?.value === true;
  $('votingStatus').textContent = isOpen
    ? '🟢 GŁOSOWANIE JEST OTWARTE'
    : '🔴 GŁOSOWANIE JEST ZAMKNIĘTE';

  $('openVotingBtn').disabled = isOpen;
  $('closeVotingBtn').disabled = !isOpen;
}

async function loadStats() {
  const { count, error } = await supabase
    .from('votes')
    .select('*', { count: 'exact', head: true });

  if (error) throw error;
  $('statVotes').textContent = count ?? 0;
}

async function loadAll() {
  try {
    status('Ładowanie danych...');
    await loadCategories();
    await loadNominees();
    await loadSettings();
    await loadStats();
    await loadResults();
    status('Panel gotowy. Wszystkie dane zostały załadowane.');
  } catch (error) {
    status('Błąd: ' + error.message);
  }
}

function renderCategories() {
  const container = $('categoriesList');

  if (!categories.length) {
    container.innerHTML = '<p>Nie dodano jeszcze żadnych kategorii.</p>';
    return;
  }

  container.innerHTML = categories.map(category => `
    <div class="item">
      <div class="item-title">
        ${escapeHTML(category.name)}
        <span class="badge">${category.is_active ? 'Aktywna' : 'Ukryta'}</span>
      </div>
      <div class="muted">
        ${escapeHTML(category.description || 'Brak opisu')}
        • Kolejność: ${category.sort_order}
      </div>
      <button class="secondary" data-edit-category="${category.id}">Edytuj</button>
      <button class="secondary" data-toggle-category="${category.id}">
        ${category.is_active ? 'Ukryj' : 'Aktywuj'}
      </button>
      <button class="danger" data-delete-category="${category.id}">Usuń</button>
    </div>
  `).join('');
}

function renderCategorySelect() {
  const select = $('nomineeCategory');
  const previous = select.value;

  select.innerHTML = categories.map(category => `
    <option value="${category.id}">${escapeHTML(category.name)}</option>
  `).join('');

  if (categories.some(category => category.id === previous)) {
    select.value = previous;
  }
}

function renderNominees() {
  const container = $('nomineesList');
  const selectedCategory = $('nomineeCategory').value;

  const filtered = nominees.filter(n => n.category_id === selectedCategory);

  if (!filtered.length) {
    container.innerHTML = '<p>Brak nominowanych w wybranej kategorii.</p>';
    return;
  }

  container.innerHTML = filtered.map(nominee => `
    <div class="item">
      <div class="item-title">
        ${escapeHTML(nominee.display_name)}
        <span class="badge">${nominee.is_active ? 'Aktywny' : 'Ukryty'}</span>
      </div>
      <div class="muted">${escapeHTML(nominee.description || 'Brak opisu')}</div>
      <button class="secondary" data-edit-nominee="${nominee.id}">Edytuj</button>
      <button class="secondary" data-toggle-nominee="${nominee.id}">
        ${nominee.is_active ? 'Ukryj' : 'Aktywuj'}
      </button>
      <button class="danger" data-delete-nominee="${nominee.id}">Usuń</button>
    </div>
  `).join('');
}

async function saveCategory() {
  const name = $('categoryName').value.trim();
  const description = $('categoryDescription').value.trim();
  const sort_order = Number($('categoryOrder').value) || 0;
  const editId = $('categoryEditId').value;

  if (!name) return message('Podaj nazwę kategorii.', true);

  const payload = { name, description, sort_order };

  const result = editId
    ? await supabase.from('categories').update(payload).eq('id', editId)
    : await supabase.from('categories').insert(payload);

  if (result.error) return message(result.error.message, true);

  resetCategoryForm();
  message(editId ? 'Zapisano zmiany kategorii.' : 'Dodano kategorię.');
  await loadCategories();
}

function editCategory(id) {
  const category = categories.find(c => c.id === id);
  if (!category) return;

  $('categoryName').value = category.name;
  $('categoryDescription').value = category.description || '';
  $('categoryOrder').value = category.sort_order;
  $('categoryEditId').value = category.id;
  $('saveCategoryBtn').textContent = 'Zapisz zmiany';
  $('cancelCategoryEditBtn').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetCategoryForm() {
  $('categoryName').value = '';
  $('categoryDescription').value = '';
  $('categoryOrder').value = 0;
  $('categoryEditId').value = '';
  $('saveCategoryBtn').textContent = 'Dodaj kategorię';
  $('cancelCategoryEditBtn').classList.add('hidden');
}

async function toggleCategory(id) {
  const category = categories.find(c => c.id === id);
  if (!category) return;

  const { error } = await supabase
    .from('categories')
    .update({ is_active: !category.is_active })
    .eq('id', id);

  if (error) return message(error.message, true);

  message('Zmieniono status kategorii.');
  await loadCategories();
}

async function deleteCategory(id) {
  const category = categories.find(c => c.id === id);
  if (!category) return;

  const confirmed = confirm(
    `Czy na pewno usunąć kategorię "${category.name}"?\n\n` +
    'UWAGA: usunięcie kategorii usunie również jej nominowanych i powiązane głosy. Tej operacji nie można cofnąć.'
  );

  if (!confirmed) return;

  const { error } = await supabase
    .from('categories')
    .delete()
    .eq('id', id);

  if (error) return message(error.message, true);

  message('Usunięto kategorię.');
  await loadAll();
}

async function saveNominee() {
  const category_id = $('nomineeCategory').value;
  const display_name = $('nomineeName').value.trim();
  const avatar_url = $('nomineeAvatar').value.trim() || null;
  const description = $('nomineeDescription').value.trim();
  const editId = $('nomineeEditId').value;

  if (!category_id) return message('Najpierw dodaj kategorię.', true);
  if (!display_name) return message('Podaj nazwę nominowanego.', true);

  const payload = {
    category_id,
    display_name,
    avatar_url,
    description
  };

  const result = editId
    ? await supabase.from('nominees').update(payload).eq('id', editId)
    : await supabase.from('nominees').insert(payload);

  if (result.error) return message(result.error.message, true);

  resetNomineeForm();
  message(editId ? 'Zapisano zmiany nominowanego.' : 'Dodano nominowanego.');
  await loadNominees();
}

function editNominee(id) {
  const nominee = nominees.find(n => n.id === id);
  if (!nominee) return;

  $('nomineeCategory').value = nominee.category_id;
  $('nomineeName').value = nominee.display_name;
  $('nomineeAvatar').value = nominee.avatar_url || '';
  $('nomineeDescription').value = nominee.description || '';
  $('nomineeEditId').value = nominee.id;
  $('saveNomineeBtn').textContent = 'Zapisz zmiany';
  $('cancelNomineeEditBtn').classList.remove('hidden');
  renderNominees();
  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
}

function resetNomineeForm() {
  $('nomineeName').value = '';
  $('nomineeAvatar').value = '';
  $('nomineeDescription').value = '';
  $('nomineeEditId').value = '';
  $('saveNomineeBtn').textContent = 'Dodaj nominowanego';
  $('cancelNomineeEditBtn').classList.add('hidden');
}

async function toggleNominee(id) {
  const nominee = nominees.find(n => n.id === id);
  if (!nominee) return;

  const { error } = await supabase
    .from('nominees')
    .update({ is_active: !nominee.is_active })
    .eq('id', id);

  if (error) return message(error.message, true);

  message('Zmieniono status nominowanego.');
  await loadNominees();
}

async function deleteNominee(id) {
  const nominee = nominees.find(n => n.id === id);
  if (!nominee) return;

  if (!confirm(
    `Usunąć nominowanego "${nominee.display_name}"?\n\nPowiązane głosy również zostaną usunięte.`
  )) return;

  const { error } = await supabase
    .from('nominees')
    .delete()
    .eq('id', id);

  if (error) return message(error.message, true);

  message('Usunięto nominowanego.');
  await loadAll();
}

async function setVoting(open) {
  const { error } = await supabase
    .from('app_settings')
    .upsert({
      key: 'voting_open',
      value: open,
      updated_at: new Date().toISOString()
    });

  if (error) return message(error.message, true);

  message(open ? 'Głosowanie zostało otwarte.' : 'Głosowanie zostało zamknięte.');
  await loadSettings();
}

async function loadResults() {
  const container = $('resultsList');
  container.innerHTML = '<p>Ładowanie wyników...</p>';

  const { data: votes, error } = await supabase
    .from('votes')
    .select('category_id, nominee_id');

  if (error) {
    container.innerHTML = '<p>Błąd pobierania wyników: ' + escapeHTML(error.message) + '</p>';
    return;
  }

  const counts = {};
  for (const vote of votes || []) {
    counts[vote.nominee_id] = (counts[vote.nominee_id] || 0) + 1;
  }

  if (!votes?.length) {
    container.innerHTML = '<p>Nie oddano jeszcze żadnych głosów.</p>';
    return;
  }

  container.innerHTML = categories.map(category => {
    const categoryNominees = nominees
      .filter(n => n.category_id === category.id)
      .map(n => ({
        ...n,
        count: counts[n.id] || 0
      }))
      .sort((a, b) => b.count - a.count);

    return `
      <h3>${escapeHTML(category.name)}</h3>
      ${categoryNominees.length
        ? categoryNominees.map(n => `
          <div class="vote-row">
            <span>${escapeHTML(n.display_name)}</span>
            <strong>${n.count} głosów</strong>
          </div>
        `).join('')
        : '<p>Brak nominowanych.</p>'}
    `;
  }).join('');

  $('statVotes').textContent = votes.length;
}

$('loginBtn').addEventListener('click', login);
$('logoutBtn').addEventListener('click', logout);
$('backBtn').addEventListener('click', () => {
  window.location.href = './index.html';
});

$('saveCategoryBtn').addEventListener('click', saveCategory);
$('cancelCategoryEditBtn').addEventListener('click', resetCategoryForm);
$('saveNomineeBtn').addEventListener('click', saveNominee);
$('cancelNomineeEditBtn').addEventListener('click', resetNomineeForm);

$('nomineeCategory').addEventListener('change', renderNominees);
$('openVotingBtn').addEventListener('click', () => setVoting(true));
$('closeVotingBtn').addEventListener('click', () => setVoting(false));
$('refreshResultsBtn').addEventListener('click', loadResults);

$('categoriesList').addEventListener('click', event => {
  const target = event.target;
  if (target.dataset.editCategory) editCategory(target.dataset.editCategory);
  if (target.dataset.toggleCategory) toggleCategory(target.dataset.toggleCategory);
  if (target.dataset.deleteCategory) deleteCategory(target.dataset.deleteCategory);
});

$('nomineesList').addEventListener('click', event => {
  const target = event.target;
  if (target.dataset.editNominee) editNominee(target.dataset.editNominee);
  if (target.dataset.toggleNominee) toggleNominee(target.dataset.toggleNominee);
  if (target.dataset.deleteNominee) deleteNominee(target.dataset.deleteNominee);
});

supabase.auth.onAuthStateChange(() => {
  setTimeout(checkAdmin, 0);
});

checkAdmin();
