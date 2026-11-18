// Minimal react-select-like searchable dropdown (as on Greenhouse's job boards): the menu shows only options that
// CONTAIN the typed text, so typing "No." shows nothing. Options get react-select style ids. Selection clears the typed
// text and shows a single value. Hidden input carries the value. Required ones are validated on submit.
function comboboxes() {
  for (const box of document.querySelectorAll('[data-combobox]')) {
    const input = box.querySelector('input[role="combobox"]'), hidden = box.querySelector('input[type="hidden"]'), single = box.querySelector('.select__single-value');
    const options = JSON.parse(box.dataset.combobox);
    let menu = null;
    const close = () => { menu?.remove(); menu = null; input.setAttribute('aria-expanded', 'false'); };
    const open = () => {
      close();
      menu = document.createElement('div'); menu.setAttribute('role', 'listbox'); menu.className = 'select__menu'; menu.id = `react-select-${input.id}-listbox`;
      const typed = input.value.toLowerCase();
      options.filter(o => o.toLowerCase().includes(typed)).forEach((o, i) => {
        const el = document.createElement('div'); el.setAttribute('role', 'option'); el.id = `react-select-${input.id}-option-${i}`; el.textContent = o;
        el.addEventListener('mousedown', e => { e.preventDefault(); hidden.value = o; single.textContent = o; input.value = ''; close(); });
        menu.appendChild(el);
      });
      box.appendChild(menu); input.setAttribute('aria-expanded', 'true');
    };
    input.addEventListener('focus', open); input.addEventListener('click', open); input.addEventListener('input', open);
    input.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    input.addEventListener('blur', () => setTimeout(() => { close(); input.value = ''; }, 120));
  }
  document.querySelector('form').addEventListener('submit', e => {
    const missing = [...document.querySelectorAll('[data-required] input[type="hidden"]')].filter(h => !h.value);
    document.querySelectorAll('.error').forEach(x => x.remove());
    if (missing.length) { e.preventDefault(); for (const h of missing) { const err = document.createElement('div'); err.className = 'error'; err.setAttribute('role', 'alert'); err.textContent = 'This field is required'; h.closest('.field').appendChild(err); } }
  });
}
document.addEventListener('DOMContentLoaded', comboboxes);
