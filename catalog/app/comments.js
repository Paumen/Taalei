import { keyOf } from './feedback.mjs?v=7333a0179f';
import { put, valueOf } from './feedback-store.js?v=cc6fae55d6';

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

  const field = document.createElement('textarea');
  field.className = 'opmerking-veld';
  field.rows = 1;
  field.placeholder = 'Comment: what is off or missing';
  field.value = commentOf(model);
  field.setAttribute('aria-label', `Comment on ${model.name}`);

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
  });
  field.addEventListener('change', commit);
  field.addEventListener('blur', commit);

  container.append(field);
}
