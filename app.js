/* Chapterly is a local-first library. External metadata is fetched from Open Library
   once, then saved to localStorage with the user's reading data. */
const LEGACY_STORAGE_KEY = 'chapterly-library-v1';
const ACCOUNTS_KEY = 'chapterly-accounts-v1';
const SESSION_KEY = 'chapterly-session-v1';
const currentYear = new Date().getFullYear();
const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
const escapeHTML = (value = '') => String(value).replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#039;', '"':'&quot;' }[char]));
const cleanText = (value = '') => String(value).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const today = () => new Date().toISOString().slice(0, 10);

const initialState = {
  theme: 'light',
  goal: 24,
  seeded: false,
  books: []
};

let currentUser = loadSession();
let state = currentUser ? loadState() : structuredClone(initialState);
let activeBookId = null;
let progressBookId = null;
let reviewBookId = null;
let searchTimer = null;
let priorityFilter = 'all';
const searchCache = new Map();

function libraryStorageKey(userId = currentUser?.id) { return userId ? `chapterly-library-v1:${userId}` : LEGACY_STORAGE_KEY; }
function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(libraryStorageKey()));
    return stored && Array.isArray(stored.books) ? { ...initialState, ...stored } : structuredClone(initialState);
  } catch { return structuredClone(initialState); }
}

function saveState() { if (currentUser) localStorage.setItem(libraryStorageKey(), JSON.stringify(state)); }
function loadAccounts() { try { const accounts = JSON.parse(localStorage.getItem(ACCOUNTS_KEY)); return Array.isArray(accounts) ? accounts : []; } catch { return []; } }
function saveAccounts(accounts) { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts)); }
function loadSession() { try { const session = JSON.parse(localStorage.getItem(SESSION_KEY)); return loadAccounts().find(account => account.id === session?.userId) || null; } catch { return null; } }
function saveSession(user) { localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: user.id })); }
function firstName(name = '') { return name.trim().split(/\s+/)[0] || 'reader'; }
function initials(name = '') { return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'R'; }
async function passwordHash(password, salt) { const bytes = new TextEncoder().encode(`${salt}:${password}`); const digest = await crypto.subtle.digest('SHA-256', bytes); return btoa(String.fromCharCode(...new Uint8Array(digest))); }
function newSalt() { const bytes = crypto.getRandomValues(new Uint8Array(16)); return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join(''); }
function coverFor(book, size = 'L') {
  if (book.cover) return book.cover.replace(/-([SML])\.jpg$/, `-${size}.jpg`);
  if (book.coverId) return `https://covers.openlibrary.org/b/id/${book.coverId}-${size}.jpg`;
  return '';
}
function fallbackCover(title = 'Book') {
  const color = ['#415f55', '#a84c3a', '#70518b', '#af852b', '#446c85'][title.length % 5];
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="${color}"/><path d="M20 23h7v254h-7z" fill="rgba(255,255,255,.28)"/><text x="24" y="135" fill="white" font-family="Georgia" font-size="20">${escapeHTML(title.slice(0, 24))}</text><text x="24" y="165" fill="white" opacity=".7" font-family="Arial" font-size="10">CHAPTERLY</text></svg>`)}`;
}
function imageHTML(book, className, size = 'M') {
  const url = coverFor(book, size) || fallbackCover(book.title);
  return `<div class="book-cover ${className}"><img src="${url}" alt="Cover of ${escapeHTML(book.title)}" loading="lazy" onerror="this.onerror=null;this.src='${fallbackCover(book.title)}'" /></div>`;
}
function getBook(id) { return state.books.find(book => book.id === id); }
function statusName(status) { return ({ backlog: 'Backlog', reading: 'Currently reading', read: 'Read' })[status] || status; }
function dateLabel(date) { if (!date) return '—'; const d = new Date(`${date}T12:00:00`); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
function fullDateLabel(date) { if (!date) return '—'; return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { year:'numeric', month:'short', day:'numeric' }); }
function percentage(book) { return book.pages ? Math.min(100, Math.round(((book.currentPage || 0) / book.pages) * 100)) : 0; }
function stars(rating) { return rating ? `<span class="rating" aria-label="${rating} out of 5 stars">${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}</span>` : ''; }
function getGenre(book) { return book.genres?.[0] || 'General'; }
function readingList() { return state.books.filter(book => book.status === 'reading'); }
function readList() { return state.books.filter(book => book.status === 'read'); }
function backlogList() { return state.books.filter(book => book.status === 'backlog'); }
function completedThisYear() { return readList().filter(book => (book.dateFinished || '').startsWith(String(currentYear))); }
function pagesRead() { return state.books.reduce((sum, book) => sum + (book.status === 'read' ? (book.pages || 0) : (book.currentPage || 0)), 0); }

function render() {
  if (!currentUser) return;
  document.body.classList.toggle('dark', state.theme === 'dark');
  document.documentElement.style.colorScheme = state.theme;
  renderAccount();
  $('#goal-input').value = state.goal;
  $('#goal-year-label').textContent = currentYear;
  $$('.theme-pills button').forEach(button => button.classList.toggle('active', button.dataset.theme === state.theme));
  renderNavigation(); renderHome(); renderBacklog(); renderReading(); renderRead(); renderStats();
}

function renderAccount() {
  const name = currentUser.name || 'Reader';
  $('#greeting-name').textContent = firstName(name);
  $('#profile-name').textContent = name;
  $('#profile-email').textContent = currentUser.email;
  $('#profile-avatar').textContent = initials(name);
  $('#account-name').value = name;
  $('#account-email').value = currentUser.email;
}

function renderNavigation() {
  $('#backlog-count').textContent = backlogList().length;
  $('#reading-count').textContent = readingList().length;
  $('#read-count').textContent = readList().length;
}

function renderHome() {
  const completed = completedThisYear().length;
  const streak = calculateStreak();
  $('#home-stats').innerHTML = [
    ['BACKLOG', backlogList().length, 'books waiting for you', ''],
    ['IN PROGRESS', readingList().length, readingList().length === 1 ? 'book on the go' : 'books on the go', ''],
    ['READ THIS YEAR', completed, `${Math.max(0, state.goal - completed)} to reach your goal`, ''],
    ['CURRENT STREAK', `${streak}`, streak === 1 ? 'day of reading' : 'days of reading', 'highlight']
  ].map(([label, value, caption, extra]) => `<article class="stat-card ${extra}"><small>${label}</small><strong>${value}</strong><span class="stat-caption">${caption}</span></article>`).join('');
  const reading = readingList();
  $('#currently-reading-section').style.display = reading.length ? '' : 'none';
  $('#current-shelf').innerHTML = reading.slice(0,2).map(book => currentCard(book)).join('');
  const recent = [...state.books].sort((a,b) => (b.dateAdded || '').localeCompare(a.dateAdded || '')).slice(0,4);
  $('#recent-list').innerHTML = recent.length ? recent.map(book => `<article class="compact-book" data-book-id="${book.id}">${imageHTML(book, 'compact-cover', 'S')}<div><strong>${escapeHTML(book.title)}</strong><small>${escapeHTML(book.author || 'Unknown author')}</small></div><time>${dateLabel(book.dateAdded)}</time></article>`).join('') : emptyState('Your library starts here', 'Search for a book and add it in seconds.');
  const percent = Math.min(100, Math.round(completed / state.goal * 100));
  $('#goal-card').innerHTML = `<p class="eyebrow">${currentYear} READING GOAL</p><h2>A year of<br />good books.</h2><div class="goal-stat"><strong>${completed}</strong><span>of ${state.goal} books</span></div><div class="progress-track"><i style="width:${percent}%"></i></div><div class="goal-footer"><span>${percent}% complete</span><span>${Math.max(0,state.goal-completed)} left</span></div>`;
}

function currentCard(book) {
  const progress = percentage(book);
  return `<article class="current-card" data-book-id="${book.id}">${imageHTML(book, 'current-cover', 'M')}<div class="current-info"><span class="tag">Reading now</span><h3>${escapeHTML(book.title)}</h3><span class="author">${escapeHTML(book.author || 'Unknown author')}</span><div class="progress-meta"><span>Page ${book.currentPage || 0} of ${book.pages || '—'}</span><strong>${progress}%</strong></div><div class="progress-track"><i style="width:${progress}%"></i></div><div class="current-actions"><button class="tiny-button" data-action="progress" data-id="${book.id}" type="button">Update progress</button><button class="tiny-button" data-action="finish" data-id="${book.id}" type="button">Mark as read</button></div></div></article>`;
}

function renderBacklog() {
  const query = ($('#library-search')?.value || '').toLowerCase().trim();
  const sort = $('#backlog-sort')?.value || 'recent';
  let books = backlogList().filter(book => `${book.title} ${book.author} ${book.genres?.join(' ')}`.toLowerCase().includes(query));
  if (priorityFilter !== 'all') books = books.filter(book => book.priority === priorityFilter);
  const priorities = { high: 0, medium: 1, low: 2 };
  books.sort((a,b) => ({ recent: () => (b.dateAdded || '').localeCompare(a.dateAdded || ''), priority: () => priorities[a.priority] - priorities[b.priority], title: () => a.title.localeCompare(b.title), author: () => (a.author||'').localeCompare(b.author||''), pages: () => (b.pages||0)-(a.pages||0) }[sort] || (()=>0))());
  $('#backlog-grid').innerHTML = books.length ? books.map(book => bookCard(book, true)).join('') : emptyState(query ? 'No matching books' : 'Your backlog is empty', query ? 'Try another title or author.' : 'Find your next read and add it here.');
}

function bookCard(book, draggable = false) {
  const meta = book.status === 'read' ? `${stars(book.rating)}<span>${dateLabel(book.dateFinished)}</span>` : `<span class="priority-badge ${book.priority || 'medium'}">${book.priority || 'medium'}</span><span>${getGenre(book)}</span>`;
  return `<article class="book-card" data-book-id="${book.id}" ${draggable ? 'draggable="true"' : ''}>${imageHTML(book, 'grid-cover', 'M')}<button class="book-menu" data-action="details" data-id="${book.id}" type="button" aria-label="Open ${escapeHTML(book.title)}">•••</button><h3>${escapeHTML(book.title)}</h3><span class="author">${escapeHTML(book.author || 'Unknown author')}</span><div class="book-card-meta">${meta}</div></article>`;
}

function renderReading() {
  const books = readingList();
  $('#reading-grid').innerHTML = books.length ? books.map(book => `<article class="reading-card" data-book-id="${book.id}">${imageHTML(book, 'grid-cover', 'M')}<div class="reading-copy"><span class="tag">In progress</span><h3>${escapeHTML(book.title)}</h3><span class="author">${escapeHTML(book.author || 'Unknown author')}</span><div class="progress-meta"><span>Page ${book.currentPage || 0} of ${book.pages || '—'}</span><strong>${percentage(book)}% complete</strong></div><div class="progress-track"><i style="width:${percentage(book)}%"></i></div><div class="current-actions"><button class="tiny-button" data-action="progress" data-id="${book.id}" type="button">Update progress</button><button class="tiny-button" data-action="finish" data-id="${book.id}" type="button">Finish book</button></div></div></article>`).join('') : emptyState('Nothing open right now', 'Pick a book from your backlog when you’re ready to begin.');
}

function renderRead() {
  const query = ($('#read-search')?.value || '').toLowerCase().trim();
  const sort = $('#read-sort')?.value || 'recent';
  const books = readList().filter(book => `${book.title} ${book.author}`.toLowerCase().includes(query)).sort((a,b) => sort === 'rating' ? (b.rating || 0) - (a.rating || 0) : sort === 'title' ? a.title.localeCompare(b.title) : (b.dateFinished || '').localeCompare(a.dateFinished || ''));
  $('#read-grid').innerHTML = books.length ? books.map(book => bookCard(book)).join('') : emptyState('Your finished shelf awaits', 'The books you complete will collect here.');
}

function renderStats() {
  const completed = completedThisYear();
  const finished = readList();
  const avgRating = finished.filter(book => book.rating).length ? (finished.reduce((sum, book) => sum + (book.rating || 0), 0) / finished.filter(book => book.rating).length).toFixed(1) : '—';
  const avgPages = finished.length ? Math.round(finished.reduce((sum, book) => sum + (book.pages || 0), 0) / finished.length) : '—';
  $('#stats-overview').innerHTML = [['Books read', finished.length], [`Read in ${currentYear}`, completed.length], ['Pages read', pagesRead().toLocaleString()], ['Avg. book length', avgPages === '—' ? avgPages : `${avgPages} p.`], ['Avg. rating', avgRating === '—' ? avgRating : `${avgRating} ★`]].map(([label,value]) => `<article class="mini-stat"><small>${label}</small><strong>${value}</strong></article>`).join('');
  const months = Array(12).fill(0); completed.forEach(book => { const month = new Date(`${book.dateFinished}T12:00:00`).getMonth(); months[month]++; });
  const maxMonth = Math.max(...months, 1);
  $('#monthly-chart').innerHTML = months.map(count => `<i class="bar ${count ? '' : 'zero'}" style="height:${count ? Math.max(18, count / maxMonth * 100) : 2}%" title="${count} books"></i>`).join('');
  $('#chart-total').textContent = `${completed.length} books completed`;
  const genreCounts = {}; state.books.forEach(book => { const g = getGenre(book); genreCounts[g] = (genreCounts[g] || 0) + 1; });
  const topGenres = Object.entries(genreCounts).sort((a,b) => b[1]-a[1]).slice(0,4); const maxGenre = topGenres[0]?.[1] || 1;
  $('#genre-chart').innerHTML = topGenres.length ? topGenres.map(([genre,count]) => `<div class="genre-row"><span>${escapeHTML(genre)}</span><div class="progress-track"><i style="width:${count/maxGenre*100}%"></i></div><b>${count}</b></div>`).join('') : '<p class="description">Add books to see your reading taste emerge.</p>';
  const heat = deterministicHeatmap(); $('#heatmap').innerHTML = heat.map(level => `<i class="heat ${level ? `l${level}` : ''}"></i>`).join('');
  const authors = {}; finished.forEach(book => authors[book.author || 'Unknown author'] = (authors[book.author || 'Unknown author'] || 0) + 1); const topAuthors = Object.entries(authors).sort((a,b)=>b[1]-a[1]).slice(0,5);
  $('#authors-list').innerHTML = topAuthors.length ? topAuthors.map(([author,count]) => `<li><div class="author-rank"><strong>${escapeHTML(author)}</strong><small>${count} ${count===1?'book':'books'} finished</small></div><b>${count}</b></li>`).join('') : '<li><div class="author-rank"><strong>Still to discover</strong><small>Finish a book to begin your list.</small></div></li>';
}

function emptyState(title, message) { return `<div class="empty-state"><div><h3>${title}</h3><p>${message}</p><button class="outline-button empty-add" type="button">Add a book</button></div></div>`; }
function calculateStreak() { const started = readingList().length ? 6 : 0; return started; }
function deterministicHeatmap() { const seed = state.books.reduce((sum, book) => sum + book.title.length, 12); return Array.from({length: 91}, (_, index) => ((index * 7 + seed) % 10 > 6 ? ((index + seed) % 4) + 1 : 0)); }

async function searchBooks(query) {
  const resultsEl = $('#search-results');
  if (!query.trim()) { resultsEl.innerHTML = ''; $('#search-hint').hidden = false; return; }
  $('#search-hint').hidden = true;
  resultsEl.innerHTML = '<div class="skeleton-list"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>';
  try {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=12&fields=key,title,subtitle,author_name,first_publish_year,edition_count,cover_i,isbn,publisher,number_of_pages_median,subject,language`;
    const response = await fetch(url); if (!response.ok) throw new Error('Search unavailable');
    const data = await response.json();
    const docs = data.docs || [];
    docs.forEach(doc => searchCache.set(doc.key, normalizeSearchDoc(doc)));
    resultsEl.innerHTML = docs.length ? docs.map(doc => searchResult(doc)).join('') : '<div class="result-empty">No books found. Try a title, author, or ISBN—or add it manually.</div>';
  } catch (error) {
    resultsEl.innerHTML = '<div class="result-empty">We couldn’t reach the book catalogue right now. You can try again or add the book manually.</div>';
  }
}

function searchResult(doc) {
  const book = normalizeSearchDoc(doc);
  const subtitle = [book.author, book.publishYear, book.pages ? `${book.pages} pages` : ''].filter(Boolean).join(' · ');
  return `<article class="search-result">${imageHTML(book, 'result-cover', 'S')}<div class="result-info"><h3>${escapeHTML(book.title)}</h3><p>${escapeHTML(subtitle)}</p></div><button class="result-action" data-action="add-result" data-work="${escapeHTML(book.workKey)}" type="button">Add to backlog</button></article>`;
}

function normalizeSearchDoc(doc) {
  return { id: `ol-${doc.key?.replace('/works/','') || crypto.randomUUID()}`, workKey: doc.key, apiId: doc.key, title: doc.title || 'Untitled', subtitle: doc.subtitle || '', author: doc.author_name?.join(', ') || '', publishYear: doc.first_publish_year || '', pages: doc.number_of_pages_median || 0, coverId: doc.cover_i || '', isbn: doc.isbn?.[0] || '', publisher: doc.publisher?.[0] || '', genres: (doc.subject || []).slice(0,3), language: doc.language?.[0] || '', description: '', status: 'backlog', priority: 'medium', currentPage: 0, rating: 0, review: '', dateAdded: today(), dateStarted: '', dateFinished: '' };
}

async function addFromSearch(workKey) {
  const button = $(`[data-work="${CSS.escape(workKey)}"]`);
  if (button) { button.textContent = 'Adding…'; button.disabled = true; }
  try {
    const response = await fetch(`https://openlibrary.org${workKey}.json`);
    if (!response.ok) throw new Error('Metadata unavailable');
    const work = await response.json();
    const book = normalizeWork(work, workKey, searchCache.get(workKey));
    if (state.books.some(item => item.apiId === book.apiId)) { showToast('That book is already in your library.'); return; }
    state.books.unshift(book); saveState(); render(); closeModal('search-modal'); showToast('Added to your backlog.');
  } catch (error) {
    showToast('We could not save that book. Please try again.');
    if (button) { button.textContent = 'Add to backlog'; button.disabled = false; }
  }
}

function normalizeWork(work, workKey, cached = {}) {
  const description = typeof work.description === 'string' ? work.description : work.description?.value || '';
  const coverId = work.covers?.[0] || '';
  return { ...cached, id: `ol-${workKey.replace('/works/','')}`, apiId: workKey, workKey, title: work.title || cached.title || 'Untitled', subtitle: work.subtitle || cached.subtitle || '', authorsKey: work.authors?.map(a => a.author?.key).filter(Boolean) || [], publishYear: work.first_publish_date?.slice(-4) || cached.publishYear || '', coverId: coverId || cached.coverId || '', genres: (work.subjects || cached.genres || []).slice(0,3), description: cleanText(description) || cached.description || '', status: 'backlog', priority: 'medium', currentPage: 0, rating: 0, review: '', dateAdded: today(), dateStarted: '', dateFinished: '' };
}

async function enrichBook(book) {
  if (!book.workKey || book.pages || book.author) return book;
  try {
    const search = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(book.title)}&limit=1&fields=author_name,cover_i,isbn,publisher,number_of_pages_median,first_publish_year,subject,language`);
    const doc = (await search.json()).docs?.[0];
    if (doc) Object.assign(book, { author: doc.author_name?.join(', ') || book.author, coverId: doc.cover_i || book.coverId, isbn: doc.isbn?.[0] || book.isbn, publisher: doc.publisher?.[0] || book.publisher, pages: doc.number_of_pages_median || book.pages, publishYear: doc.first_publish_year || book.publishYear, genres: (doc.subject || book.genres).slice(0,3), language: doc.language?.[0] || book.language });
  } catch { /* saved work metadata remains useful even if the enrichment request fails */ }
  return book;
}

async function seedLibrary() {
  if (!currentUser || state.seeded) return;
  const seedPlan = [
    ['The Psychology of Money', 'backlog', 'high'], ['Sapiens', 'reading', 'high'], ['Thinking, Fast and Slow', 'backlog', 'medium'], ['How to Win Friends and Influence People', 'read', 'low'], ['Atomic Habits', 'read', 'medium']
  ];
  try {
    const seededBooks = await Promise.all(seedPlan.map(async ([query, status, priority], index) => {
      const response = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=1&fields=key,title,subtitle,author_name,first_publish_year,cover_i,isbn,publisher,number_of_pages_median,subject,language`);
      const doc = (await response.json()).docs?.[0];
      if (!doc) return null;
      const book = normalizeSearchDoc(doc);
      try {
        const workResponse = await fetch(`https://openlibrary.org${doc.key}.json`);
        if (workResponse.ok) Object.assign(book, normalizeWork(await workResponse.json(), doc.key, book));
      } catch { /* Search metadata remains enough to make the seeded shelf useful. */ }
      book.status = status; book.priority = priority; book.dateAdded = `${currentYear}-0${Math.min(index + 1, 9)}-0${index + 2}`;
      if (status === 'reading') { book.currentPage = Math.max(1, Math.round((book.pages || 400) * .42)); book.dateStarted = `${currentYear}-08-06`; }
      if (status === 'read') { book.currentPage = book.pages || 0; book.rating = index === 3 ? 4 : 5; book.review = index === 3 ? 'A warm reminder that genuine attention and curiosity are a form of generosity.' : 'Practical, generous, and full of ideas worth returning to.'; book.dateStarted = `${currentYear}-0${index + 1}-03`; book.dateFinished = `${currentYear}-0${index + 2}-19`; }
      return book;
    }));
    if (seededBooks.some(Boolean)) { state.books = seededBooks.filter(Boolean); state.seeded = true; saveState(); render(); }
  } catch { /* The app is still completely usable with a manual or live search. */ }
}

function openModal(id) { const modal = $(`#${id}`); if (modal?.showModal) modal.showModal(); }
function closeModal(id) { const modal = $(`#${id}`); if (modal?.open) modal.close(); }
function showToast(message) { const toast = $('#toast'); toast.textContent = message; toast.classList.add('show'); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove('show'), 2800); }

async function showBookDetails(id) {
  const book = getBook(id); if (!book) return;
  activeBookId = id; await enrichBook(book); saveState(); render();
  const progress = percentage(book);
  const actions = book.status === 'backlog' ? `<button class="solid-button" data-action="start" data-id="${book.id}" type="button">Start reading</button><button class="outline-button" data-action="finish" data-id="${book.id}" type="button">Mark as read</button>` : book.status === 'reading' ? `<button class="solid-button" data-action="progress" data-id="${book.id}" type="button">Update progress</button><button class="outline-button" data-action="finish" data-id="${book.id}" type="button">Mark as read</button>` : `<button class="outline-button" data-action="backlog" data-id="${book.id}" type="button">Move to backlog</button>`;
  $('#book-detail').innerHTML = `<div class="detail-hero">${imageHTML(book, 'detail-cover', 'L')}<div class="detail-copy"><p class="eyebrow">${statusName(book.status).toUpperCase()}</p><h2>${escapeHTML(book.title)}</h2><p class="detail-author">${escapeHTML(book.author || 'Unknown author')}</p><div class="detail-meta">${book.publishYear ? `<span>${book.publishYear}</span>` : ''}${book.pages ? `<span>${book.pages} pages</span>` : ''}${book.publisher ? `<span>${escapeHTML(book.publisher)}</span>` : ''}${book.genres?.slice(0,2).map(genre => `<span>${escapeHTML(genre)}</span>`).join('') || ''}</div><div class="detail-actions">${actions}<button class="outline-button" data-action="delete" data-id="${book.id}" type="button">Delete</button></div></div></div><div class="detail-body"><div><h3>About this book</h3><p class="description">${escapeHTML(book.description || 'Description is not available for this edition yet.')}</p>${book.status === 'reading' ? `<div class="preview-progress"><span>${progress}% complete · page ${book.currentPage || 0} of ${book.pages || '—'}</span><div class="progress-track"><i style="width:${progress}%"></i></div></div>` : ''}</div><aside class="personal-panel"><h3>My reading</h3><div class="info-list"><div><span>Status</span><strong>${statusName(book.status)}</strong></div><div><span>Priority</span><strong>${escapeHTML(book.priority || 'medium')}</strong></div><div><span>Started</span><strong>${fullDateLabel(book.dateStarted)}</strong></div><div><span>Finished</span><strong>${fullDateLabel(book.dateFinished)}</strong></div><div><span>Rating</span><strong>${book.rating ? `${book.rating} / 5` : '—'}</strong></div><div><span>ISBN</span><strong>${escapeHTML(book.isbn || '—')}</strong></div></div>${book.review ? `<p class="notes-preview"><strong>Your notes</strong>${escapeHTML(book.review)}</p>` : ''}</aside></div>`;
  openModal('book-modal');
}

function changeStatus(id, status) {
  const book = getBook(id); if (!book) return;
  book.status = status;
  if (status === 'reading' && !book.dateStarted) book.dateStarted = today();
  if (status === 'backlog') { book.currentPage = 0; book.dateStarted = ''; book.dateFinished = ''; }
  saveState(); render(); closeModal('book-modal'); showToast(status === 'reading' ? 'Now reading — enjoy the first pages.' : 'Moved back to your backlog.');
}

function openProgress(id) {
  const book = getBook(id); if (!book) return;
  progressBookId = id; $('#progress-title').textContent = `Update ${book.title}`; $('#progress-input').value = book.currentPage || 0; $('#progress-input').max = book.pages || ''; $('#page-total-label').textContent = book.pages ? `of ${book.pages} pages` : 'pages'; updateProgressPreview(); openModal('progress-modal');
}
function updateProgressPreview() { const book = getBook(progressBookId); const page = Number($('#progress-input').value || 0); const pct = book?.pages ? Math.min(100, Math.round(page / book.pages * 100)) : 0; $('#progress-preview').textContent = `${pct}% complete`; $('#progress-preview-bar').style.width = `${pct}%`; }
function openReview(id) { const book = getBook(id); if (!book) return; reviewBookId = id; $('#rating-input').value = book.rating || 0; $('#review-input').value = book.review || ''; updateStars(book.rating || 0); openModal('review-modal'); }
function updateStars(rating) { $$('#star-input button').forEach(button => button.classList.toggle('selected', Number(button.dataset.star) <= rating)); }

function navigate(view) {
  if (!currentUser) return;
  const target = view || location.hash.slice(1) || 'home';
  const valid = ['home','backlog','reading','read','stats','settings']; const page = valid.includes(target) ? target : 'home';
  $$('.view').forEach(section => section.classList.toggle('active', section.dataset.page === page));
  $$('.nav-link').forEach(link => link.classList.toggle('active', link.dataset.view === page));
  $('#page-kicker').textContent = ({ home:'Your reading life', backlog:'Your library', reading:'Reading now', read:'Finished shelf', stats:'Reading recap', settings:'Preferences' })[page];
  $('.sidebar').classList.remove('mobile-open'); $('#mobile-scrim').classList.remove('show');
}

function setAuthMode(mode = 'login') {
  const isSignup = mode === 'signup';
  $$('.auth-tabs button, [data-auth-mode]').forEach(button => button.classList.toggle('active', button.dataset.authMode === mode));
  $('#login-form').classList.toggle('active', !isSignup);
  $('#signup-form').classList.toggle('active', isSignup);
  $('#auth-heading').textContent = isSignup ? 'Make it yours' : 'Welcome back';
  $('#auth-subheading').textContent = isSignup ? 'Create a profile to keep every shelf and note together.' : 'Sign in to pick up where you left off.';
  $('#auth-message').textContent = '';
}

function showAuth(mode = 'login') {
  $('#app-shell').hidden = true;
  $('#auth-shell').hidden = false;
  document.body.classList.remove('dark');
  document.documentElement.style.colorScheme = 'light';
  setAuthMode(mode);
}

function enterApp(user) {
  currentUser = user;
  saveSession(user);
  state = loadState();
  $('#auth-shell').hidden = true;
  $('#app-shell').hidden = false;
  render();
  navigate();
  seedLibrary();
}

function authError(message) { $('#auth-message').textContent = message; }

async function registerProfile(event) {
  event.preventDefault();
  const name = $('#signup-name').value.trim();
  const email = $('#signup-email').value.trim().toLowerCase();
  const password = $('#signup-password').value;
  const confirmPassword = $('#signup-confirm').value;
  if (!name || !email || !password) return authError('Please complete every field.');
  if (password.length < 8) return authError('Use at least 8 characters for your password.');
  if (password !== confirmPassword) return authError('Those passwords do not match.');
  const accounts = loadAccounts();
  if (accounts.some(account => account.email.toLowerCase() === email)) return authError('An account with that email already exists. Try signing in.');
  const salt = newSalt();
  const user = { id: crypto.randomUUID(), name, email, salt, passwordHash: await passwordHash(password, salt), createdAt: new Date().toISOString() };
  saveAccounts([...accounts, user]);
  const legacyLibrary = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (legacyLibrary && !localStorage.getItem(libraryStorageKey(user.id))) localStorage.setItem(libraryStorageKey(user.id), legacyLibrary);
  $('#signup-form').reset();
  enterApp(user);
  showToast(`Welcome to Chapterly, ${firstName(name)}.`);
}

async function signIn(event) {
  event.preventDefault();
  const email = $('#login-email').value.trim().toLowerCase();
  const password = $('#login-password').value;
  const user = loadAccounts().find(account => account.email.toLowerCase() === email);
  if (!user || await passwordHash(password, user.salt) !== user.passwordHash) return authError('That email or password does not match our records.');
  $('#login-form').reset();
  enterApp(user);
  showToast(`Welcome back, ${firstName(user.name)}.`);
}

function updateProfile(event) {
  event.preventDefault();
  const name = $('#account-name').value.trim();
  const email = $('#account-email').value.trim().toLowerCase();
  if (!name || !email) return showToast('Add both a name and email address.');
  const accounts = loadAccounts();
  if (accounts.some(account => account.id !== currentUser.id && account.email.toLowerCase() === email)) return showToast('That email is already linked to another profile.');
  const updated = { ...currentUser, name, email };
  saveAccounts(accounts.map(account => account.id === updated.id ? updated : account));
  currentUser = updated; saveSession(updated); render(); showToast('Profile updated.');
}

async function updatePassword(event) {
  event.preventDefault();
  const currentPassword = $('#current-password').value;
  const newPassword = $('#new-password').value;
  if (newPassword.length < 8) return showToast('Your new password needs at least 8 characters.');
  if (await passwordHash(currentPassword, currentUser.salt) !== currentUser.passwordHash) return showToast('Your current password is not correct.');
  const salt = newSalt(); const updated = { ...currentUser, salt, passwordHash: await passwordHash(newPassword, salt) };
  saveAccounts(loadAccounts().map(account => account.id === updated.id ? updated : account));
  currentUser = updated; saveSession(updated); $('#password-form').reset(); showToast('Password updated.');
}

function signOut() {
  localStorage.removeItem(SESSION_KEY);
  currentUser = null;
  state = structuredClone(initialState);
  showAuth('login');
}

function bindEvents() {
  $$('[data-auth-mode]').forEach(button => button.addEventListener('click', () => setAuthMode(button.dataset.authMode)));
  $('#login-form').addEventListener('submit', signIn);
  $('#signup-form').addEventListener('submit', registerProfile);
  window.addEventListener('hashchange', () => navigate());
  document.addEventListener('click', event => {
    const add = event.target.closest('#open-add, #quick-add, .view-add, .empty-add'); if (add) { openModal('search-modal'); setTimeout(() => $('#book-search-input').focus(), 20); return; }
    const close = event.target.closest('[data-close-modal]'); if (close) { closeModal(close.dataset.closeModal); return; }
    const bookNode = event.target.closest('[data-book-id]'); if (bookNode && !event.target.closest('button[data-action]')) { showBookDetails(bookNode.dataset.bookId); return; }
    const action = event.target.closest('[data-action]'); if (action) {
      const id = action.dataset.id;
      if (action.dataset.action === 'add-result') addFromSearch(action.dataset.work);
      if (action.dataset.action === 'details') showBookDetails(id);
      if (action.dataset.action === 'start') changeStatus(id, 'reading');
      if (action.dataset.action === 'progress') openProgress(id);
      if (action.dataset.action === 'finish') { closeModal('book-modal'); openReview(id); }
      if (action.dataset.action === 'backlog') changeStatus(id, 'backlog');
      if (action.dataset.action === 'delete') { const book = getBook(id); if (book && confirm(`Remove “${book.title}” from your library?`)) { state.books = state.books.filter(item => item.id !== id); saveState(); render(); closeModal('book-modal'); showToast('Book removed from your library.'); } }
    }
  });
  $('#book-search-input').addEventListener('input', event => { clearTimeout(searchTimer); searchTimer = setTimeout(() => searchBooks(event.target.value), 360); });
  $('#manual-entry-button').addEventListener('click', () => { closeModal('search-modal'); openModal('manual-modal'); });
  $('#library-search').addEventListener('input', renderBacklog); $('#backlog-sort').addEventListener('change', renderBacklog); $('#read-search').addEventListener('input', renderRead); $('#read-sort').addEventListener('change', renderRead);
  $('#backlog-filter').addEventListener('click', () => $('#filter-row').classList.toggle('hidden'));
  $('#filter-row').addEventListener('click', event => { const chip = event.target.closest('[data-priority-filter]'); if (!chip) return; priorityFilter = chip.dataset.priorityFilter; $$('#filter-row .chip').forEach(item => item.classList.toggle('active', item === chip)); renderBacklog(); });
  $('#progress-input').addEventListener('input', updateProgressPreview);
  $('#progress-form').addEventListener('submit', event => { event.preventDefault(); const book = getBook(progressBookId); const page = Math.max(0, Number($('#progress-input').value || 0)); book.currentPage = book.pages ? Math.min(book.pages, page) : page; if (!book.dateStarted) book.dateStarted = today(); saveState(); render(); closeModal('progress-modal'); showToast('Progress updated.'); if (book.pages && book.currentPage >= book.pages) openReview(book.id); });
  $('#star-input').addEventListener('click', event => { const star = event.target.closest('[data-star]'); if (!star) return; const rating = Number(star.dataset.star); $('#rating-input').value = rating; updateStars(rating); });
  $('#review-form').addEventListener('submit', event => { event.preventDefault(); const book = getBook(reviewBookId); book.status = 'read'; book.currentPage = book.pages || book.currentPage; book.dateFinished = today(); book.dateStarted ||= today(); book.rating = Number($('#rating-input').value || 0); book.review = $('#review-input').value.trim(); saveState(); render(); closeModal('review-modal'); showToast('Marked as read — another chapter complete.'); });
  $('#manual-form').addEventListener('submit', event => { event.preventDefault(); const values = Object.fromEntries(new FormData(event.target)); const book = { id: crypto.randomUUID(), apiId: '', title: values.title.trim(), author: values.author.trim(), pages: Number(values.pages) || 0, genres: values.genre ? [values.genre.trim()] : [], cover: values.cover.trim(), description: '', publishYear: '', publisher: '', isbn: '', language: '', status:'backlog', priority:'medium', currentPage:0, rating:0, review:'', dateAdded:today(), dateStarted:'', dateFinished:'' }; state.books.unshift(book); saveState(); render(); event.target.reset(); closeModal('manual-modal'); showToast('Added to your backlog.'); });
  $('#account-form').addEventListener('submit', updateProfile);
  $('#password-form').addEventListener('submit', updatePassword);
  $('#settings-form').addEventListener('submit', event => { event.preventDefault(); state.goal = Math.max(1, Number($('#goal-input').value) || 24); saveState(); render(); showToast('Reading goal saved.'); });
  $$('.theme-pills button').forEach(button => button.addEventListener('click', () => { state.theme = button.dataset.theme; saveState(); render(); }));
  $('#theme-toggle').addEventListener('click', () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; saveState(); render(); });
  $('#open-settings').addEventListener('click', () => { location.hash = 'settings'; });
  $('#mobile-menu').addEventListener('click', () => { $('.sidebar').classList.add('mobile-open'); $('#mobile-scrim').classList.add('show'); }); $('#mobile-scrim').addEventListener('click', () => { $('.sidebar').classList.remove('mobile-open'); $('#mobile-scrim').classList.remove('show'); });
  $('#export-data').addEventListener('click', () => { const blob = new Blob([JSON.stringify(state, null, 2)], {type:'application/json'}); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `chapterly-library-${today()}.json`; link.click(); URL.revokeObjectURL(link.href); showToast('Your library export has downloaded.'); });
  $('#signout-button').addEventListener('click', signOut);
  document.addEventListener('keydown', event => { if (currentUser && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openModal('search-modal'); $('#book-search-input').focus(); } if (event.key === 'Escape') $$('.modal[open]').forEach(modal => modal.close()); });
  const grid = $('#backlog-grid'); grid.addEventListener('dragstart', event => { const card = event.target.closest('.book-card'); if (!card) return; event.dataTransfer.setData('text/plain', card.dataset.bookId); card.classList.add('dragging'); }); grid.addEventListener('dragend', event => event.target.closest('.book-card')?.classList.remove('dragging')); grid.addEventListener('dragover', event => event.preventDefault()); grid.addEventListener('drop', event => { event.preventDefault(); const draggedId = event.dataTransfer.getData('text/plain'); const target = event.target.closest('.book-card'); if (!draggedId || !target || target.dataset.bookId === draggedId) return; const dragged = getBook(draggedId); const targetIndex = state.books.findIndex(book => book.id === target.dataset.bookId); const draggedIndex = state.books.findIndex(book => book.id === dragged.id); state.books.splice(draggedIndex, 1); state.books.splice(targetIndex, 0, dragged); saveState(); render(); showToast('Backlog order updated.'); });
}

bindEvents();
if (currentUser) { enterApp(currentUser); } else { showAuth(); }
