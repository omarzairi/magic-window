const WEB_LINK = /^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z-]+\/)?episode\/([A-Za-z0-9]{22})(?:[/?#].*)?$/i;
const URI_LINK = /^spotify:episode:([A-Za-z0-9]{22})$/;

/** Turn a pasted episode link or URI into "spotify:episode:<id>", or null if it isn't one. */
export function parseEpisodeInput(text) {
  const input = String(text ?? '').trim();
  const match = WEB_LINK.exec(input) ?? URI_LINK.exec(input);
  return match ? `spotify:episode:${match[1]}` : null;
}
