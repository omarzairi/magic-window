import { debounce } from '../lib/debounce.js';
import { parseEpisodeInput } from '../lib/links.js';
import { STALE, latestOnly } from '../lib/latest.js';
import { pickImage } from '../lib/now-playing.js';
import { icon } from './icons.js';

const TABS = [['shows', 'Your shows'], ['search', 'Search'], ['link', 'Link']];
const FILTERS = [['all', 'All'], ['shows', 'Podcasts'], ['episodes', 'Episodes']];
const THUMB_PX = 96;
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

/** "Mar 3 · 45 min", or how much is left / "Played" when the episode was started. */
function episodeLine(ep) {
  const resume = ep.resume_point;
  let length = ep.duration_ms ? fmtMinutes(ep.duration_ms) : '';
  if (resume?.fully_played) length = 'Played';
  else if (resume?.resume_position_ms > 0 && ep.duration_ms) length = `${fmtMinutes(ep.duration_ms - resume.resume_position_ms)} left`;
  return [fmtDate(ep.release_date), length].filter(Boolean).join(' · ');
}

const episodeProgress = (ep) => {
  const resume = ep.resume_point;
  if (!resume || resume.fully_played || !resume.resume_position_ms || !ep.duration_ms) return null;
  return Math.min(1, resume.resume_position_ms / ep.duration_ms);
};

function listItem({ img, l1, l2, progress = null, onClick }) {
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
  return btn;
}

function note(text) {
  const div = document.createElement('div');
  div.className = 'list-empty';
  div.textContent = text;
  return div;
}

/** The "Your shows / Search / Link" area under the player. */
export function buildLibrary({ mainApi, magicApi, playEpisodeUri }) {
  const tabsEl = document.getElementById('tabs');
  const listEl = document.getElementById('list');
  let active = 'shows';
  let savedShows = null; // cached for the window's life
  const search = { query: '', data: null, filter: 'all', failed: false };
  const runSearch = latestOnly();

  tabsEl.innerHTML = '';
  for (const [key, label] of TABS) {
    const btn = document.createElement('button');
    btn.className = 'tab';
    btn.textContent = label;
    btn.onclick = () => { active = key; render(); };
    tabsEl.append(btn);
  }

  const clear = () => { listEl.innerHTML = ''; listEl.scrollTop = 0; };
  const play = (ep) => playEpisodeUri(ep.uri, ep.name);
  const episodeItem = (ep, fallbackImg) => listItem({
    img: pickImage(ep.images, THUMB_PX) || fallbackImg,
    l1: ep.name,
    l2: episodeLine(ep),
    progress: episodeProgress(ep),
    onClick: () => play(ep),
  });
  const showItem = (show, backTo) => listItem({
    img: pickImage(show.images, THUMB_PX),
    l1: show.name,
    l2: `Podcast · ${show.publisher || ''}`.replace(/ · $/, ''),
    onClick: () => openShow(show, backTo),
  });

  async function openShow(show, backTo) {
    clear();
    const head = document.createElement('div');
    head.className = 'back-row';
    head.innerHTML = `<button class="round-btn" aria-label="Back">${icon('chevronLeft', 18)}</button><div class="back-title"></div>`;
    head.querySelector('.back-title').textContent = show.name;
    head.querySelector('button').onclick = backTo;
    listEl.append(head, note('Loading episodes…'));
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
    for (const ep of episodes) listEl.append(episodeItem(ep, fallback));
  }

  async function renderShows() {
    clear();
    listEl.append(note('Loading your shows…'));
    try {
      if (!savedShows) savedShows = await mainApi.getSavedShows();
    } catch {
      clear();
      return listEl.append(note('Could not load your shows. Check your connection and try again.'));
    }
    clear();
    if (!savedShows.length) return listEl.append(note('Follow a podcast in Spotify and it shows up here.'));
    for (const show of savedShows) listEl.append(showItem(show, renderShows));
  }

  function renderSearch() {
    clear();
    const head = document.createElement('div');
    head.className = 'search-head';
    head.innerHTML = `
      <label class="searchbar">${icon('search', 18)}
        <input type="text" placeholder="What do you want to listen to?" aria-label="Search podcasts and episodes"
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
      const hasResults = Boolean(search.data && (search.data.shows.length || search.data.episodes.length));
      chips.hidden = !hasResults;
      for (const chip of chips.children) chip.setAttribute('aria-pressed', String(chip.dataset.key === search.filter));
      if (!search.query.trim()) return results.append(note('Find any podcast or episode and play it here.'));
      if (search.failed) return results.append(note('Search failed. Check your connection and try again.'));
      if (!search.data) return;
      if (!hasResults) return results.append(note(`No results for “${search.query.trim()}”.`));
      const { shows, episodes } = search.data;
      if (search.filter !== 'episodes') {
        section('Podcasts', search.filter === 'all' ? shows.slice(0, 4) : shows, (show) => showItem(show, renderSearch));
      }
      if (search.filter !== 'shows') section('Episodes', episodes, (ep) => episodeItem(ep));
    }

    const fetchResults = debounce(async () => {
      const query = search.query.trim();
      if (!query) return;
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
      if (e.key === 'Enter') fetchResults.flush();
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

  function renderLink() {
    clear();
    const form = document.createElement('form');
    form.className = 'link-form';
    form.innerHTML = `
      <input class="pill-input" type="text" placeholder="Paste a Spotify episode link" aria-label="Episode link"
        autocomplete="off" spellcheck="false">
      <button class="btn primary small" type="submit">Play</button>`;
    const input = form.querySelector('input');
    const hint = note('Plays any episode, even one you don’t follow.');
    hint.classList.add('left');
    listEl.append(form, hint);
    form.onsubmit = (e) => {
      e.preventDefault();
      const uri = parseEpisodeInput(input.value);
      if (!uri) { hint.textContent = 'That isn’t an episode link. Copy one with Share › Copy link to episode.'; return; }
      hint.textContent = 'Plays any episode, even one you don’t follow.';
      playEpisodeUri(uri);
    };
    input.focus();
  }

  function render() {
    [...tabsEl.children].forEach((btn, i) => btn.setAttribute('aria-selected', String(TABS[i][0] === active)));
    if (active === 'shows') return renderShows();
    if (active === 'search') return renderSearch();
    return renderLink();
  }

  render();
}
