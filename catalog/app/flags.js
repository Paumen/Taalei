import { keyOf } from './feedback.mjs?v=7333a0179f';
import { put, valueOf } from './feedback-store.js?v=cc6fae55d6';

export { onChange } from './feedback-store.js?v=cc6fae55d6';

export const isFlagged = (id) => valueOf('flag', id) !== null;

export const setFlag = (id, on) => put({ [keyOf('flag', id)]: on ? true : null });
