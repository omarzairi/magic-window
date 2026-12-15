const BASE = 'https://api.spotify.com/v1';

export class ApiError extends Error {
  constructor(status, message, retryAfter) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const withoutNulls = (items = []) => items.filter(Boolean);
const clampPercent = (value) => Math.min(100, Math.max(0, Math.round(value)));
const CHAPTER_PAGE = 50; // the most Spotify returns per page
const MAX_CHAPTERS = 500;

/** Spotify Web API calls for one account. getToken() supplies a fresh access token. */
export function createApi({ getToken, fetchImpl = fetch }) {
  async function request(method, path, { query, body } = {}) {
    const url = `${BASE}${path}${query ? `?${new URLSearchParams(query)}` : ''}`;
    const headers = { authorization: `Bearer ${await getToken()}` };
    const init = { method, headers };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetchImpl(url, init);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null; // some player endpoints answer 200 with a non-JSON body
    }
    if (!res.ok) {
      const retryAfter = res.headers.get('retry-after');
      throw new ApiError(
        res.status,
        data?.error?.message || `Spotify request failed (${res.status})`,
        retryAfter === null ? null : Number(retryAfter),
      );
    }
    return data;
  }

  return {
    getMe: () => request('GET', '/me'),
    getCurrentlyPlaying: () => request('GET', '/me/player/currently-playing', { query: { additional_types: 'episode' } }),
    getPlaybackState: () => request('GET', '/me/player', { query: { additional_types: 'episode' } }),
    pause: () => request('PUT', '/me/player/pause'),
    resume: () => request('PUT', '/me/player/play'),
    next: () => request('POST', '/me/player/next'),
    previous: () => request('POST', '/me/player/previous'),
    setVolume: (percent) => request('PUT', '/me/player/volume', { query: { volume_percent: clampPercent(percent) } }),
    /** Play one uri, or a list Spotify plays in order (the rest of a book). */
    play: (deviceId, uris, positionMs) => request('PUT', '/me/player/play', {
      query: { device_id: deviceId },
      body: { uris: [uris].flat(), position_ms: Math.max(0, Math.round(positionMs)) },
    }),
    getDevices: async () => (await request('GET', '/me/player/devices'))?.devices || [],
    /** Start music on the main account: a playlist, album or artist as a context, a track by uri. */
    playMusic: (uri, deviceId) => request('PUT', '/me/player/play', {
      query: deviceId ? { device_id: deviceId } : undefined,
      body: uri.startsWith('spotify:track:') ? { uris: [uri] } : { context_uri: uri },
    }),
    /** Name and picture of a playlist, album or artist; null for anything else. */
    getContextInfo: async (uri) => {
      const [, type, id] = uri.split(':');
      const paths = { playlist: `/playlists/${id}`, album: `/albums/${id}`, artist: `/artists/${id}` };
      if (!paths[type] || !id) return null;
      const data = await request('GET', paths[type], type === 'playlist' ? { query: { fields: 'name,images' } } : undefined);
      return { name: data?.name || '', image: data?.images?.[0]?.url || '' };
    },
    getSavedShows: async () => {
      const data = await request('GET', '/me/shows', { query: { limit: 50 } });
      return withoutNulls(data?.items).map((item) => item.show);
    },
    getShowEpisodes: async (showId) => {
      const data = await request('GET', `/shows/${encodeURIComponent(showId)}/episodes`, { query: { limit: 50, market: 'from_token' } });
      return withoutNulls(data?.items);
    },
    getSavedAudiobooks: async () => {
      const data = await request('GET', '/me/audiobooks', { query: { limit: 50 } });
      return withoutNulls(data?.items).map((item) => item.audiobook || item);
    },
    getAudiobookChapters: async (bookId) => {
      const chapters = [];
      for (let offset = 0; offset < MAX_CHAPTERS; offset += CHAPTER_PAGE) {
        const data = await request('GET', `/audiobooks/${encodeURIComponent(bookId)}/chapters`, {
          query: { limit: CHAPTER_PAGE, offset, market: 'from_token' },
        });
        chapters.push(...withoutNulls(data?.items));
        if (!data?.next) break;
      }
      return chapters;
    },
    getChapter: (id) => request('GET', `/chapters/${encodeURIComponent(id)}`, { query: { market: 'from_token' } }),
    getEpisode: (id) => request('GET', `/episodes/${encodeURIComponent(id)}`, { query: { market: 'from_token' } }),
    search: async (query) => {
      const data = await request('GET', '/search', { query: { q: query, type: 'show,episode,audiobook', limit: 10, market: 'from_token' } });
      return {
        shows: withoutNulls(data?.shows?.items),
        episodes: withoutNulls(data?.episodes?.items),
        audiobooks: withoutNulls(data?.audiobooks?.items),
      };
    },
  };
}
