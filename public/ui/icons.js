// Inline SVG icons (24x24 grid, drawn with currentColor) so every control matches
// the theme and nothing depends on emoji or font glyphs.
const S = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';

const skipArrow = `<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" ${S} stroke-width="1.8"/><path d="M6.4 2.9v4.2h4.2" ${S} stroke-width="1.8"/>`;
const skipLabel = '<text x="12" y="15" text-anchor="middle" font-size="7.2" font-weight="700" fill="currentColor" font-family="Segoe UI, system-ui, sans-serif">15</text>';

const PATHS = {
  play: '<path d="M7 4.8v14.4a.8.8 0 0 0 1.2.7l11.5-7.2a.8.8 0 0 0 0-1.4L8.2 4.1A.8.8 0 0 0 7 4.8z"/>',
  pause: '<rect x="6" y="4" width="4.2" height="16" rx=".8"/><rect x="13.8" y="4" width="4.2" height="16" rx=".8"/>',
  prev: '<path d="M6 4.5a1 1 0 0 1 2 0v6.1l10.5-6.3A1 1 0 0 1 20 5.2v13.6a1 1 0 0 1-1.5.9L8 13.4v6.1a1 1 0 0 1-2 0z"/>',
  next: '<path d="M18 4.5a1 1 0 0 0-2 0v6.1L5.5 4.3A1 1 0 0 0 4 5.2v13.6a1 1 0 0 0 1.5.9L16 13.4v6.1a1 1 0 0 0 2 0z"/>',
  back15: skipArrow + skipLabel,
  fwd15: `<g transform="matrix(-1 0 0 1 24 0)">${skipArrow}</g>${skipLabel}`,
  moon: `<path d="M20.2 14.6A8.5 8.5 0 0 1 9.4 3.8a8.5 8.5 0 1 0 10.8 10.8z" ${S} stroke-width="1.8"/>`,
  search: `<circle cx="10.5" cy="10.5" r="6.5" ${S} stroke-width="2"/><path d="M15.4 15.4 20 20" ${S} stroke-width="2"/>`,
  close: `<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" ${S} stroke-width="2"/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5" ${S} stroke-width="2.2"/>`,
  volume: `<path d="M4 9.3h3.4L12 5.4v13.2l-4.6-3.9H4z"/><path d="M15.4 9a4.2 4.2 0 0 1 0 6M17.9 6.4a7.8 7.8 0 0 1 0 11.2" ${S} stroke-width="1.8"/>`,
  muted: `<path d="M4 9.3h3.4L12 5.4v13.2l-4.6-3.9H4z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5" ${S} stroke-width="1.8"/>`,
  note: `<path d="M9 17.5V6.2l10-2.2v11.5" ${S} stroke-width="1.8"/><circle cx="6.6" cy="17.5" r="2.4"/><circle cx="16.6" cy="15.5" r="2.4"/>`,
  chevronLeft: `<path d="M14.5 5.5 8 12l6.5 6.5" ${S} stroke-width="2"/>`,
  addQueue: `<path d="M4 6.5h11M4 11.5h11M4 16.5h6.5M17.5 13.5v7M14 17h7" ${S} stroke-width="1.8"/>`,
  queued: `<path d="M4 6.5h11M4 11.5h11M4 16.5h6.5" ${S} stroke-width="1.8"/><path d="M13.8 17.2l2.3 2.3 4.4-4.6" ${S} stroke-width="2"/>`,
  up: `<path d="M6 14.5 12 8.5l6 6" ${S} stroke-width="2"/>`,
  duck: `<path d="M4 8v8M8 5v14M12 9.5v5" ${S} stroke-width="2"/><path d="M18 5v12.5M15 14.5l3 3 3-3" ${S} stroke-width="2"/>`,
  swap: `<path d="M8 19V5M4.5 8.5 8 5l3.5 3.5M16 5v14M12.5 15.5 16 19l3.5-3.5" ${S} stroke-width="2"/>`,
  scenes: `<rect x="3.5" y="5" width="11" height="11" rx="2.5" ${S} stroke-width="1.8"/><rect x="9.5" y="9" width="11" height="11" rx="2.5" fill="currentColor"/>`,
  save: `<path d="M12 5v14M5 12h14" ${S} stroke-width="2"/>`,
};

export function icon(name, size = 20) {
  return `<svg class="ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
}
