// Serves the synthetic question-bank form to a (local or cloud) browser through Playwright routing.
// The ".invalid" origin can never resolve publicly; requests are answered from this process only.
// Any POST that reached this server would be recorded in `received` (the guard should block all of them).
import { readFile } from 'node:fs/promises';

export const FIXTURE_ORIGIN = 'https://question-bank.applyra-autofill.invalid';
export const FIXTURE_URL = `${FIXTURE_ORIGIN}/apply`;

export async function fixtureServer() {
  const html = await readFile(new URL('./fixtures/question-bank.html', import.meta.url));
  const received = [];
  return {
    received,
    local: {
      origin: FIXTURE_ORIGIN,
      async fetch(path, req) {
        if (req.method() !== 'GET') { received.push(`${req.method()} ${path}`); return { status: 405, contentType: 'text/plain', body: 'no' }; }
        if (path === '/apply') return { status: 200, contentType: 'text/html; charset=utf-8', body: html };
        return { status: 404, contentType: 'text/plain', body: 'not found' };
      },
    },
  };
}
