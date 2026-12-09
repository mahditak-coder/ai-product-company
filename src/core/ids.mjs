import { randomBytes, randomUUID } from 'node:crypto';

export function newId(prefix) {
  return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
}

export function shortId() {
  return randomBytes(6).toString('hex');
}

export function nowIso() {
  return new Date().toISOString();
}

export function slugify(text, max = 48) {
  const base = String(text || '')
    .toLowerCase()
    .replace(/[^\x00-\x7F]+/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (base || 'item').slice(0, max);
}
