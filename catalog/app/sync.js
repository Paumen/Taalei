import { format, parse } from './feedback.mjs?v=7333a0179f';
import { allEntries, mergeIn, onEdit } from './feedback-store.js?v=d48d6d9050';

const ISSUE = 'https://api.github.com/repos/Paumen/Taalei/issues/1475';
const TOKEN_KEY = 'taalei-github-key';
const SEND_AFTER = 1200;

const readToken = () => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};

let token = readToken();
let state = { id: token ? 'busy' : 'off', text: '' };
let show = () => {};
let busy = false;
let again = false;
let timer = 0;

export const syncNote = () => (token ? 'on every connected device' : 'in this browser');

const ERRORS = {
  401: 'GitHub refuses the key: it is wrong or has expired.',
  403: 'The key may not change issues in this repo, or GitHub is limiting requests.',
  404: 'The key does not reach this repo.',
};

async function call(options = {}) {
  let response;
  try {
    response = await fetch(ISSUE, {
      ...options,
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error('GitHub cannot be reached. Changes stay in this browser and are sent later.');
  }
  if (!response.ok) throw new Error(ERRORS[response.status] ?? `GitHub did not accept the list (${response.status}).`);
  return response.json();
}

function setState(id, text) {
  state = { id, text };
  show();
}

async function sync({ write = false } = {}) {
  clearTimeout(timer);
  if (!token) return;
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  setState('busy', 'Saving…');
  try {
    do {
      again = false;
      const remote = parse((await call()).body);
      mergeIn(remote);
      const body = format(allEntries());
      if (write || body !== format(remote)) await call({ method: 'PATCH', body: JSON.stringify({ body }) });
    } while (again);
    setState('ok', 'Saved on GitHub, shared with your other devices.');
  } catch (error) {
    setState('error', error.message);
  } finally {
    busy = false;
  }
}

export function startSync() {
  onEdit(() => {
    clearTimeout(timer);
    timer = setTimeout(sync, SEND_AFTER);
  });
  addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  sync();
}

export function mountSync() {
  const button = document.querySelector('#sync');
  const dialog = document.querySelector('#sync-dialog');
  const field = document.querySelector('#sync-key');
  const connected = document.querySelector('#sync-on');
  const form = document.querySelector('#sync-form');

  show = () => {
    button.dataset.state = state.id;
    form.hidden = Boolean(token);
    connected.hidden = !token;
    document.querySelector('#sync-state').textContent = token
      ? state.text
      : 'Flags, comments, tag edits and colour marks are now kept in this browser only.';
  };

  button.addEventListener('click', () => dialog.showModal());
  document.querySelector('#sync-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    token = field.value.trim();
    if (!token) return;
    field.value = '';
    try { localStorage.setItem(TOKEN_KEY, token); } catch {}
    sync({ write: true });
  });
  document.querySelector('#sync-again').addEventListener('click', () => sync());
  document.querySelector('#sync-off').addEventListener('click', () => {
    token = null;
    localStorage.removeItem(TOKEN_KEY);
    setState('off', '');
  });
  show();
  startSync();
}
