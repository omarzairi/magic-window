import { debounce } from '../lib/debounce.js';
import { parseEpisodeInput } from '../lib/links.js';
import { STALE, latestOnly } from '../lib/latest.js';
import { pickImage } from '../lib/now-playing.js';
import { icon } from './icons.js';

const TABS = [['scenes', 'Scenes'], ['library', 'Library'], ['search', 'Search'], ['queue', 'Queue']];
const SHELVES = [['shows', 'Podcasts'], ['books', 'Audiobooks']];
const FILTERS = [['all', 'All'], ['shows', 'Podcasts'], ['books', 'Audiobooks'], ['episodes', 'Episodes']];
const THUMB_PX = 96;
const ART_PX = 120; // what the player shows for a queued item
const SEARCH_DELAY_MS = 220;

const fmtMinutes = (ms) => {
  const min = Math.max(1, Math.round(ms / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} hr ${min % 60} min`;
};

function fmtDate(iso) {
  if (!iso || iso.length < 10) return iso || '';
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, thisYear
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "45 min", or how much is left / "Played" once it was started. */
function lengthLine(ep) {
  const resume = ep.resume_point;
  if (resume?.fully_played) return 'Played';
  if (resume?.resume_position_ms > 0 && ep.duration_ms) return `${fmtMinutes(ep.duration_ms - resume.resume_position_ms)} left`;
  return ep.duration_ms ? fmtMinutes(ep.duration_ms) : '';
}

/** "Mar 3 · 45 min" */
const episodeLine = (ep) => [fmtDate(ep.release_date), lengthLine(ep)].filter(Boolean).join(' · ');

const names = (people) => (people || []).map((p) => p.name).filter(Boolean).join(', ');

const episodeProgress = (ep) => {
  const resume = ep.resume_point;
  if (!resume || resume.fully_played || !resume.resume_position_ms || !ep.duration_ms) return null;
  return Math.min(1, resume.resume_position_ms / ep.duration_ms);
};

/** A list row; actions add small round buttons after it: { icon, label, onClick, on, uri }. */
function listItem({ img, l1, l2, progress = null, onClick, actions = [] }) {
  const btn = document.createElement('button');
  btn.className = 'list-item';
  btn.innerHTML = '<div class="thumb"></div><div class="lines"><div class="l1"></div><div class="l2"></div></div>';
  if (img) btn.querySelector('.thumb').style.backgroundImage = `url("${img}")`;
  btn.querySelector('.l1').textContent = l1;
  btn.querySelector('.l2').textContent = l2 || '';
  if (progress !== null) {
    const bar = document.createElement('div');
    bar.className = 'progress';
    bar.innerHTML = '<i></i>';
    bar.firstChild.style.width = `${Math.round(progress * 100)}%`;
    btn.querySelector('.lines').append(bar);
  }
  btn.onclick = onClick;
  if (!actions.length) return btn;
  const row = document.createElement('div');
  row.className = 'row';
  row.append(btn);
  for (const action of actions) {
    const act = document.createElement('button');
    act.className = 'row-act';
    act.innerHTML = icon(action.icon, 18);
    act.setAttribute('aria-label', action.label);
    act.title = action.label;
    if (action.uri) act.dataset.uri = action.uri;
    act.classList.toggle('on', Boolean(action.on));
    act.onclick = action.onClick;
    row.append(act);
  }
  return row;
}

function note(text) {
  const div = document.createElement('div');
  div.className = 'list-empty';
  div.textContent = text;
  return div;
}

/** The "Your shows / Search / Link" area under the player. */
export function buildLibrary({
  mainApi, magicApi, playEpisodeUri, playChapter, queue, playQueued, scenes, captureScene, startScene,
}) {
  const tabsEl = document.getElementById('tabs');
  const listEl = document.getElementById('list');
  let active = scenes.list().length ? 'scenes' : 'library';
  let shelf = 'shows';
  let savedShows = null; // cached for the window's life
  let savedBooks = null;
  const search = { query: '', data: null, filter: 'all', failed: false, linked: null };
  const runSearch = latestOnly();

  tabsEl.innerHTML = '';
  for (const [key, label] of TABS) {
    const btn = document.createElement('button');
    btn.className = 'tab';
    btn.textContent = label;
    if (key === 'queue') btn.insertAdjacentHTML('beforeend', ' <span class="count" id="queueCount"></span>');
    btn.onclick = () => { active = key; render(); };
    tabsEl.append(btn);
  }

  const clear = () => { listEl.innerHTML = ''; listEl.scrollTop = 0; };
  const play = (ep) => playEpisodeUri(ep.uri, ep.name);

  // The + button on episodes and chapters; it turns into a check while the item is queued.
  function queueAction(item) {
    const queued = queue.has(item.uri);
    return {
      icon: queued ? 'queued' : 'addQueue',
      label: queued ? 'Remove from queue' : 'Add to queue',
      uri: item.uri,
      on: queued,
      onClick: () => (queue.has(item.uri) ? queue.remove(item.uri) : queue.add(item)),
    };
  }
  const queueItem = (ep, kind, show, fallbackImg, bookId = null) => ({
    uri: ep.uri, kind, bookId, title: ep.name, show: show || ep.show?.name || '',
    image: pickImage(ep.images, ART_PX) || fallbackImg || '', durationMs: ep.duration_ms || 0,
  });

  const episodeItem = (ep, fallbackImg, showName) => listItem({
    img: pickImage(ep.images, THUMB_PX) || fallbackImg,
    l1: ep.name,
    l2: episodeLine(ep),
    progress: episodeProgress(ep),
    onClick: () => play(ep),
    actions: [queueAction(queueItem(ep, 'episode', showName, fallbackImg))],
  });
  const showItem = (show, backTo) => listItem({
    img: pickImage(show.images, THUMB_PX),
    l1: show.name,
    l2: `Podcast · ${show.publisher || ''}`.replace(/ · $/, ''),
    onClick: () => openShow(show, backTo),
  });

  const bookItem = (book, backTo) => listItem({
    img: pickImage(book.images, THUMB_PX),
    l1: book.name,
    l2: ['Audiobook', names(book.authors)].filter(Boolean).join(' · '),
    onClick: () => openBook(book, backTo),
  });

  function backRow(title, backTo) {
    const head = document.createElement('div');
    head.className = 'back-row';
    head.innerHTML = `<button class="round-btn" aria-label="Back">${icon('chevronLeft', 18)}</button><div class="back-title"></div>`;
    head.querySelector('.back-title').textContent = title;
    head.querySelector('button').onclick = backTo;
    return head;
  }

  async function openBook(book, backTo) {
    clear();
    listEl.append(backRow(book.name, backTo), note('Loading chapters…'));
    let chapters;
    try {
      chapters = await mainApi.getAudiobookChapters(book.id);
    } catch {
      listEl.lastChild.replaceWith(note('Could not load chapters. Check your connection and try again.'));
      return;
    }
    listEl.lastChild.remove();
    if (!chapters.length) return listEl.append(note('This audiobook has no chapters you can play here.'));
    const fallback = pickImage(book.images, THUMB_PX);
    chapters.forEach((ch, index) => listEl.append(listItem({
      img: pickImage(ch.images, THUMB_PX) || fallback,
      l1: ch.name,
      l2: lengthLine(ch),
      progress: episodeProgress(ch),
      onClick: () => playChapter({ book, chapters, index }),
      actions: [queueAction(queueItem(ch, 'chapter', book.name, fallback, book.id))],
    })));
  }

  async function openShow(show, backTo) {
    clear();
    listEl.append(backRow(show.name, backTo), note('Loading episodes…'));
    let episodes;
    try {
      episodes = await mainApi.getShowEpisodes(show.id);
    } catch {
      listEl.lastChild.replaceWith(note('Could not load episodes. Check your connection and try again.'));
      return;
    }
    listEl.lastChild.remove();
    if (!episodes.length) return listEl.append(note('This show has no episodes yet.'));
    const fallback = pickImage(show.images, THUMB_PX);
    for (const ep of episodes) listEl.append(episodeItem(ep, fallback, show.name));
  }

  function shelfChips() {
    const chips = document.createElement('div');
    chips.className = 'chips shelf';
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Show');
    for (const [key, label] of SHELVES) {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.textContent = label;
      chip.setAttribute('aria-pressed', String(key === shelf));
      chip.onclick = () => { shelf = key; renderLibrary(); };
      chips.append(chip);
    }
    return chips;
  }

  async function renderLibrary() {
    clear();
    const books = shelf === 'books';
    listEl.append(shelfChips(), note(books ? 'Loading your audiobooks…' : 'Loading your shows…'));
    try {
      if (books && !savedBooks) savedBooks = await mainApi.getSavedAudiobooks();
      if (!books && !savedShows) savedShows = await mainApi.getSavedShows();
    } catch {
      listEl.lastChild.replaceWith(note(books
        ? 'Could not load your audiobooks. Check your connection and try again.'
        : 'Could not load your shows. Check your connection and try again.'));
      return;
    }
    if (shelf !== (books ? 'books' : 'shows')) return; // switched while loading
    listEl.lastChild.remove();
    if (books) {
      if (!savedBooks.length) return listEl.append(note('Save an audiobook in Spotify and it shows up here. Spotify sells audiobooks in some countries only.'));
      for (const book of savedBooks) listEl.append(bookItem(book, renderLibrary));
      return;
    }
    if (!savedShows.length) return listEl.append(note('Follow a podcast in Spotify and it shows up here.'));
    for (const show of savedShows) listEl.append(showItem(show, renderLibrary));
  }

  function renderSearch() {
    clear();
    const head = document.createElement('div');
    head.className = 'search-head';
    head.innerHTML = `
      <label class="searchbar">${icon('search', 18)}
        <input type="text" placeholder="Search, or paste an episode link" aria-label="Search podcasts, episodes and audiobooks, or paste an episode link"
          autocomplete="off" spellcheck="false" enterkeyhint="search">
        <button class="clear" type="button" aria-label="Clear search" hidden>${icon('close', 16)}</button>
      </label>
      <div class="chips" role="group" aria-label="Show"></div>`;
    const input = head.querySelector('input');
    const clearBtn = head.querySelector('.clear');
    const chips = head.querySelector('.chips');
    const results = document.createElement('div');
    results.className = 'results';
    listEl.append(head, results);

    for (const [key, label] of FILTERS) {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.textContent = label;
      chip.onclick = () => { search.filter = key; paint(); };
      chip.dataset.key = key;
      chips.append(chip);
    }

    function section(title, items, makeItem) {
      if (!items.length) return;
      if (search.filter === 'all') {
        const h = document.createElement('div');
        h.className = 'section-title';
        h.textContent = title;
        results.append(h);
      }
      for (const item of items) results.append(makeItem(item));
    }

    function paint() {
      results.innerHTML = '';
      const hasResults = Boolean(search.data
        && (search.data.shows.length || search.data.episodes.length || search.data.audiobooks.length));
      chips.hidden = !hasResults || Boolean(search.linked);
      for (const chip of chips.children) chip.setAttribute('aria-pressed', String(chip.dataset.key === search.filter));
      if (!search.query.trim()) return results.append(note('Find any podcast, episode or audiobook, or paste an episode link.'));
      if (search.linked) {
        return results.append(listItem({ l1: 'Play the linked episode', l2: 'From the link you pasted', onClick: () => playEpisodeUri(search.linked) }));
      }
      if (search.failed) return results.append(note('Search failed. Check your connection and try again.'));
      if (!search.data) return;
      if (!hasResults) return results.append(note(`No results for “${search.query.trim()}”.`));
      const { shows, episodes, audiobooks } = search.data;
      const all = search.filter === 'all';
      if (all || search.filter === 'shows') {
        section('Podcasts', all ? shows.slice(0, 4) : shows, (show) => showItem(show, renderSearch));
      }
      if (all || search.filter === 'books') {
        section('Audiobooks', all ? audiobooks.slice(0, 3) : audiobooks, (book) => bookItem(book, renderSearch));
      }
      if (all || search.filter === 'episodes') section('Episodes', episodes, (ep) => episodeItem(ep));
      if (!results.children.length) {
        const kind = FILTERS.find(([key]) => key === search.filter)[1].toLowerCase();
        results.append(note(`No ${kind} for “${search.query.trim()}”.`));
      }
    }

    const fetchResults = debounce(async () => {
      const query = search.query.trim();
      if (!query || search.linked) return;
      results.classList.add('loading');
      try {
        const data = await runSearch(() => magicApi.search(query));
        if (data === STALE) return;
        Object.assign(search, { data, failed: false });
      } catch {
        Object.assign(search, { data: null, failed: true });
      }
      results.classList.remove('loading');
      paint();
    }, SEARCH_DELAY_MS);

    function setQuery(value) {
      search.query = value;
      search.linked = parseEpisodeInput(value);
      clearBtn.hidden = !value;
      if (!value.trim()) Object.assign(search, { data: null, failed: false });
      paint();
      fetchResults(value);
    }

    input.value = search.query;
    clearBtn.hidden = !search.query;
    input.oninput = () => setQuery(input.value);
    input.onkeydown = (e) => {
      if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; setQuery(''); }
      if (e.key === 'Enter' && search.linked) playEpisodeUri(search.linked);
      else if (e.key === 'Enter') fetchResults.flush();
    };
    clearBtn.onclick = (e) => {
      e.preventDefault();
      input.value = '';
      setQuery('');
      input.focus();
    };
    paint();
    input.focus();
  }

  function renderQueue() {
    clear();
    const items = queue.list();
    if (!items.length) {
      const empty = note('Nothing queued. Press ');
      empty.insertAdjacentHTML('beforeend', `<span class="inline-ico">${icon('addQueue', 15)}</span> on an episode or chapter and it plays when the current one ends.`);
      return listEl.append(empty);
    }
    const head = document.createElement('div');
    head.className = 'queue-head';
    head.innerHTML = '<div class="section-title">Up next</div><button class="text-btn">Clear queue</button>';
    head.querySelector('button').onclick = () => queue.clear();
    listEl.append(head);
    items.forEach((item, i) => listEl.append(listItem({
      img: item.image,
      l1: item.title,
      l2: [item.kind === 'chapter' ? 'Chapter' : 'Episode', item.show].filter(Boolean).join(' · '),
      onClick: () => playQueued(item),
      actions: [
        ...(i ? [{ icon: 'up', label: 'Move up', onClick: () => queue.move(item.uri, -1) }] : []),
        { icon: 'close', label: 'Remove from queue', onClick: () => queue.remove(item.uri) },
      ],
    })));
  }

  /** Keep the Queue tab count, the + buttons and an open queue in step with the queue. */
  function queueChanged() {
    const count = document.getElementById('queueCount');
    if (count) count.textContent = queue.size ? String(queue.size) : '';
    for (const act of listEl.querySelectorAll('.row-act[data-uri]')) {
      const queued = queue.has(act.dataset.uri);
      act.innerHTML = icon(queued ? 'queued' : 'addQueue', 18);
      act.classList.toggle('on', queued);
      act.setAttribute('aria-label', queued ? 'Remove from queue' : 'Add to queue');
      act.title = act.getAttribute('aria-label');
    }
    if (active === 'queue') renderQueue();
  }

  /* ----- scenes ----- */
  function sceneTile(scene) {
    const tile = document.createElement('div');
    tile.className = 'scene';
    tile.innerHTML = `<button class="scene-main">
        <div class="scene-art"><div class="back"></div><div class="front"></div></div>
        <div class="scene-name"></div><div class="scene-sub"></div>
        <span class="scene-play" aria-hidden="true">${icon('play', 16)}</span>
      </button>
      <button class="scene-del" aria-label="Delete scene" title="Delete scene">${icon('close', 14)}</button>`;
    const back = tile.querySelector('.back');
    const front = tile.querySelector('.front');
    if (scene.music?.image) back.style.backgroundImage = `url("${scene.music.image}")`;
    if (scene.podcast?.image) front.style.backgroundImage = `url("${scene.podcast.image}")`;
    if (!scene.podcast) front.remove();
    if (!scene.music) back.remove();
    tile.querySelector('.scene-name').textContent = scene.name;
    tile.querySelector('.scene-sub').textContent = [scene.podcast && (scene.podcast.show || scene.podcast.title), scene.music?.name]
      .filter(Boolean).join(' · ');
    tile.querySelector('.scene-main').setAttribute('aria-label', `Start scene ${scene.name}`);
    tile.querySelector('.scene-main').onclick = () => startScene(scene);
    tile.querySelector('.scene-del').onclick = () => { scenes.remove(scene.id); renderScenes(); };
    return tile;
  }

  async function renderScenes(saving = false) {
    clear();
    const bar = document.createElement('form');
    bar.className = 'scene-save';
    listEl.append(bar);
    if (saving) {
      bar.innerHTML = `<span class="list-empty left">Getting what’s playing…</span>`;
      const draft = await captureScene();
      if (active !== 'scenes') return;
      if (!draft) {
        bar.innerHTML = `<span class="list-empty left">Play a podcast, a book or some music first, then save it.</span>`;
        setTimeout(() => active === 'scenes' && renderScenes(), 3500);
        return;
      }
      bar.innerHTML = `<input class="pill-input" type="text" maxlength="40" aria-label="Scene name" autocomplete="off" spellcheck="false">
        <button class="btn primary small" type="submit">Save</button>
        <button class="btn small" type="button">Cancel</button>`;
      const input = bar.querySelector('input');
      input.value = draft.name;
      bar.querySelector('button[type=button]').onclick = () => renderScenes();
      bar.onsubmit = (e) => {
        e.preventDefault();
        scenes.add({ ...draft, name: input.value.trim() || draft.name });
        renderScenes();
      };
      input.focus();
      input.select();
    } else {
      bar.innerHTML = `<button class="btn small wide" type="submit">${icon('save', 16)}<span>Save what’s playing as a scene</span></button>`;
      bar.onsubmit = (e) => { e.preventDefault(); renderScenes(true); };
    }
    const saved = scenes.list();
    if (!saved.length) {
      listEl.append(note('A scene remembers your podcast or book, your music, both volumes and the speed. Start it again with one click.'));
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'scenes';
    for (const scene of saved) grid.append(sceneTile(scene));
    listEl.append(grid);
  }

  function render() {
    [...tabsEl.children].forEach((btn, i) => btn.setAttribute('aria-selected', String(TABS[i][0] === active)));
    if (active === 'library') return renderLibrary();
    if (active === 'search') return renderSearch();
    if (active === 'queue') return renderQueue();
    return renderScenes();
  }

  render();
  queueChanged();
  return { queueChanged };
}
