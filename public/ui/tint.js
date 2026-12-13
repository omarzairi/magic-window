// A dark tint taken from cover art, for the player background (like Spotify's
// now-playing view). Resolves to null when the image can't be read.
const cache = new Map();
const SAMPLE = 12;
const MAX_CHANNEL = 104; // dark enough for white text on top

export function artTint(url) {
  if (!url) return Promise.resolve(null);
  if (!cache.has(url)) cache.set(url, readTint(url));
  return cache.get(url);
}

function readTint(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE;
        canvas.height = SAMPLE;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
        const px = ctx.getImageData(0, 0, SAMPLE, SAMPLE).data;
        let r = 0; let g = 0; let b = 0; let n = 0;
        for (let i = 0; i < px.length; i += 4) {
          const light = (px[i] + px[i + 1] + px[i + 2]) / 3;
          if (light < 20 || light > 235) continue; // skip near-black and near-white
          r += px[i]; g += px[i + 1]; b += px[i + 2]; n += 1;
        }
        if (!n) return resolve(null);
        const scale = MAX_CHANNEL / Math.max(r / n, g / n, b / n, 1);
        const c = (v) => Math.round(Math.min(255, (v / n) * scale));
        resolve(`rgb(${c(r)}, ${c(g)}, ${c(b)})`);
      } catch {
        resolve(null); // the image server didn't allow reading the pixels
      }
    };
    img.src = url;
  });
}
