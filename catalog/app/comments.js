import { keyOf } from './feedback.mjs?v=7333a0179f';
import { put, valueOf } from './feedback-store.js?v=b34ff6c682';

const SAVE_AFTER = 400;

const commentOf = (model) => valueOf('comment', model.id)?.text ?? '';

let saveNow = null;
addEventListener('pagehide', () => saveNow?.());

// The view is whatever the panel was showing when the note was written, so a note
// about a part carries the angle the part was visible from.
function setComment(model, text, view) {
  const trimmed = text.trim();
  put({ [keyOf('comment', model.id)]: trimmed ? { text: trimmed, ...(view && { view }) } : null });
}

export function renderCommentBox(container, model, { onChange: onEdit, readView } = {}) {
  container.replaceChildren();
  container.classList.add('opmerking');

  const head = document.createElement('span');
  head.className = 'detail-keuze-kop';
  head.textContent = 'Comment';

  const field = document.createElement('textarea');
  field.className = 'opmerking-veld';
  field.rows = 2;
  field.placeholder = 'What is off about this model, or what it still needs';
  field.value = commentOf(model);
  field.setAttribute('aria-label', `Comment on ${model.name}`);

  // What the note will carry, so the angle recorded is never a surprise. It follows
  // the last camera the reader drove, not wherever auto-rotate has spun to.
  const hint = document.createElement('span');
  hint.className = 'opmerking-zicht';
  const showView = () => {
    const view = readView?.();
    hint.textContent = view
      ? `records view ${view.view}${view.zoom && view.zoom !== 1 ? ` · ${view.zoom}× in` : ''}`
      : '';
    hint.hidden = !view;
  };
  showView();

  let timer = null;
  let typed = false;
  const commit = () => {
    clearTimeout(timer);
    if (!typed) return;
    typed = false;
    if (field.value.trim() === commentOf(model)) return;
    setComment(model, field.value, readView?.() ?? null);
    onEdit?.();
  };

  saveNow = commit;

  field.addEventListener('input', () => {
    typed = true;
    clearTimeout(timer);
    timer = setTimeout(commit, SAVE_AFTER);
    showView();
  });
  field.addEventListener('change', commit);
  field.addEventListener('blur', commit);

  container.append(head, field, hint);
  return { field, showView };
}
