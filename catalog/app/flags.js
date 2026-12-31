import { keyOf } from './feedback.mjs?v=7333a0179f';
import { put, valueOf } from './feedback-store.js?v=d48d6d9050';

export { onChange } from './feedback-store.js?v=d48d6d9050';

export const isFlagged = (id) => valueOf('flag', id) !== null;

export const setFlag = (id, on) => put({ [keyOf('flag', id)]: on ? true : null });
