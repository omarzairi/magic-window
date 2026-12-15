const SIZE_KEY = 'mw.size';
const MIN_W = 340;
const MIN_H = 480;

/**
 * A grip on the corner of the player that faces the middle of the screen. Dragging it
 * resizes the window with the opposite corner held still, and the size is remembered.
 */
export function addResizeGrip(parent) {
  try {
    const saved = JSON.parse(localStorage.getItem(SIZE_KEY));
    if (saved?.w && saved?.h) window.resizeTo(saved.w, saved.h);
  } catch { /* no saved size yet */ }

  const grip = document.createElement('div');
  grip.className = 'resize-grip';
  grip.setAttribute('aria-hidden', 'true');
  parent.append(grip);

  const side = () => ({
    left: window.screenX + window.outerWidth / 2 > screen.availWidth / 2,
    top: window.screenY + window.outerHeight / 2 > screen.availHeight / 2,
  });
  const place = () => {
    const { left, top } = side();
    grip.dataset.corner = `${top ? 't' : 'b'}${left ? 'l' : 'r'}`;
  };
  place();
  window.addEventListener('resize', place);

  grip.addEventListener('pointerdown', (down) => {
    down.preventDefault();
    grip.setPointerCapture(down.pointerId);
    const { left, top } = side();
    const start = { x: down.screenX, y: down.screenY, w: window.outerWidth, h: window.outerHeight };
    const move = (e) => {
      const dx = e.screenX - start.x;
      const dy = e.screenY - start.y;
      const w = Math.max(MIN_W, Math.round(start.w + (left ? -dx : dx)));
      const h = Math.max(MIN_H, Math.round(start.h + (top ? -dy : dy)));
      const mx = left ? window.outerWidth - w : 0;
      const my = top ? window.outerHeight - h : 0;
      window.resizeTo(w, h);
      if (mx || my) window.moveBy(mx, my);
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      localStorage.setItem(SIZE_KEY, JSON.stringify({ w: window.outerWidth, h: window.outerHeight }));
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
  });
}
