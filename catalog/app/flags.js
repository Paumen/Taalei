import { keyOf } from './feedback.mjs?v=7333a0179f';
import { put, valueOf } from './feedback-store.js?v=b34ff6c682';

export { onChange } from './feedback-store.js?v=b34ff6c682';

export const isFlagged = (id) => valueOf('flag', id) !== null;

export const setFlag = (id, on) => put({ [keyOf('flag', id)]: on ? true : null });
