import { icon } from './icons.js';

/**
 * A small popover menu that opens from a button (the speed and sleep-timer menus).
 * The button's parent must be positioned; getItems() and getHeader() are read
 * every time the menu opens, so it always shows the current choice.
 */
export function attachMenu(button, { getItems, getHeader = () => '', align = 'left' }) {
  const wrap = button.parentElement;
  const menu = document.createElement('div');
  menu.className = `menu ${align}`;
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  wrap.append(menu);
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');

  const items = () => [...menu.querySelectorAll('.menu-item')];
  function close() {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  }
  function open() {
    menu.innerHTML = '';
    const header = getHeader();
    if (header) {
      const head = document.createElement('div');
      head.className = 'menu-head';
      head.textContent = header;
      menu.append(head);
    }
    for (const item of getItems()) {
      const row = document.createElement('button');
      row.className = 'menu-item';
      row.setAttribute('role', 'menuitemradio');
      row.setAttribute('aria-checked', String(Boolean(item.selected)));
      row.innerHTML = `<span class="menu-label"></span>${item.selected ? icon('check', 16) : ''}`;
      row.firstChild.textContent = item.label;
      row.onclick = () => { close(); item.onSelect(); };
      menu.append(row);
    }
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    (menu.querySelector('[aria-checked="true"]') || items()[0])?.focus();
  }

  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !wrap.contains(e.target)) close();
  });
  menu.addEventListener('keydown', (e) => {
    const list = items();
    const at = list.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      close();
      button.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      list[(at + step + list.length) % list.length]?.focus();
    }
  });
  return { close };
}
