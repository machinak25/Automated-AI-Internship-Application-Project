// Local replicas of the 24 previously unanswered questions from the live Greenhouse, Lever and Ashby
// forms (exact wording, similar controls), generated from tests/real-form-questions.mjs.
// They imitate risky employer behaviour: autosave on change, and Greenhouse-style résumé upload on
// attach that removes the file if the upload fails. Served only through Playwright routing.
import { REAL_FORM_QUESTIONS, TARGETS } from './tests/real-form-questions.mjs';

export const REPLICA_ORIGIN = 'https://replica.applyra-autofill.invalid';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function control(q, i) {
  const id = `q${i}`;
  switch (q.kind) {
    case 'text': return `<div class="field"><label for="${id}">${esc(q.label)}</label><input type="text" id="${id}" name="${id}" placeholder="${esc(q.placeholder)}"${q.required ? ' required' : ''}></div>`;
    case 'textarea': return `<div class="field"><label for="${id}">${esc(q.label)}</label><textarea id="${id}" name="${id}" placeholder="${esc(q.placeholder)}"${q.required ? ' required' : ''}></textarea></div>`;
    case 'select': return `<div class="field"><label for="${id}">${esc(q.label)}</label><select id="${id}" name="${id}"${q.required ? ' required' : ''}>${q.options.map((o, j) => `<option value="${j ? esc(o) : ''}">${esc(o)}</option>`).join('')}</select></div>`;
    case 'combobox': return `<div class="field combo"><label for="${id}">${esc(q.label)}</label><input type="text" id="${id}" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" data-options="${esc(JSON.stringify(q.menuOptions))}"${q.required ? ' required' : ''}><ul role="listbox" hidden></ul></div>`;
    case 'radio-group': case 'checkbox-group': {
      const type = q.kind === 'radio-group' ? 'radio' : 'checkbox';
      if (q.options.length === 1) return `<div class="application-question"><label><input type="checkbox" name="${id}"> ${esc(q.options[0])}</label></div>`;
      return `<fieldset><legend>${esc(q.label)}</legend>${q.options.map(o => `<label><input type="${type}" name="${id}" value="${esc(o)}"${q.required && type === 'radio' ? ' required' : ''}> ${esc(o)}</label>`).join('')}</fieldset>`;
    }
    case 'file':
      if (!q.label) return `<div class="autofill"><div><p>Autofill from resume</p><p>Upload your resume here to autofill key application fields.</p><input type="file" id="${id}" data-upload-now></div></div>`;
      return `<fieldset><legend>${q.group || esc(q.label)}</legend><label for="${id}">${esc(q.label)}</label><input type="file" id="${id}" name="${q.name || id}" data-upload-now${q.required ? ' required' : ''}></fieldset>`;
    default: throw new Error(`no replica control for ${q.kind}`);
  }
}

export function replicaHtml(provider) {
  const t = TARGETS[provider];
  const questions = REAL_FORM_QUESTIONS.filter(q => q.provider === provider && q.previouslyUnanswered);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(t.title)} - ${esc(t.company)} (REPLICA)</title>
<style>body{font:15px system-ui;margin:24px auto;max-width:720px}.field,fieldset,.application-question,.autofill{margin:14px 0;position:relative}
label,legend{display:block;font-weight:600}fieldset label{font-weight:400}input[type=text],textarea,select{width:100%;padding:6px;box-sizing:border-box}
[role=listbox]{position:absolute;z-index:3;background:#fff;border:1px solid #999;margin:0;padding:4px;list-style:none;width:100%}[role=option]{padding:3px 6px;cursor:pointer}</style></head>
<body><p>Synthetic REPLICA of the ${esc(t.company)} application (previously unanswered questions only). Nothing is sent anywhere.</p>
<form id="app" action="/submit" method="post">${questions.map(control).join('\n')}<button type="submit">Submit application</button></form>
<script>
  const post = (path, body) => fetch(path, { method: 'POST', body });
  document.getElementById('app').addEventListener('change', e => { if (e.target.type !== 'file') post('/autosave', JSON.stringify({ f: e.target.name })).catch(() => {}); });
  // Greenhouse/Ashby-style: upload on attach; if the upload fails, the file is removed.
  for (const f of document.querySelectorAll('[data-upload-now]')) f.addEventListener('change', () => {
    const fd = new FormData(); fd.append('file', f.files[0]);
    post('/upload', fd).catch(() => { f.value = ''; });
  });
  // Searchable dropdowns that keep only a picked option.
  for (const input of document.querySelectorAll('[role=combobox]')) {
    const list = input.nextElementSibling; const options = JSON.parse(input.dataset.options); let picked = '';
    const show = () => { const v = input.value.toLowerCase(); const hits = options.filter(o => o.toLowerCase().includes(v));
      list.innerHTML = hits.map(o => '<li role="option">' + o.replace(/</g, '&lt;') + '</li>').join(''); list.hidden = !hits.length; input.setAttribute('aria-expanded', String(!list.hidden)); };
    input.addEventListener('focus', show); input.addEventListener('click', show); input.addEventListener('input', show);
    list.addEventListener('mousedown', e => { if (e.target.getAttribute('role') !== 'option') return; e.preventDefault();
      picked = e.target.textContent; input.value = picked; list.hidden = true; input.dispatchEvent(new Event('change', { bubbles: true })); });
    input.addEventListener('blur', () => setTimeout(() => { if (input.value !== picked) input.value = ''; list.hidden = true; }, 150));
    input.addEventListener('keydown', e => { if (e.key === 'Escape') list.hidden = true; });
  }
</script></body></html>`;
}

export function replicaTarget(provider) {
  return { ...TARGETS[provider], url: `${REPLICA_ORIGIN}/${provider}` };
}

/** `local` handler for installGuard: serves GET pages; any POST would be recorded in `received`. */
export function replicaServer() {
  const received = [];
  return {
    received,
    local: {
      origin: REPLICA_ORIGIN,
      async fetch(path, req) {
        if (req.method() !== 'GET') { received.push(`${req.method()} ${path}`); return { status: 405, contentType: 'text/plain', body: 'no' }; }
        const provider = path.slice(1);
        if (TARGETS[provider]) return { status: 200, contentType: 'text/html; charset=utf-8', body: replicaHtml(provider) };
        return { status: 404, contentType: 'text/plain', body: 'not found' };
      },
    },
  };
}
