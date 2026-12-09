const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /sk-ant-[A-Za-z0-9_-]{16,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /gho_[A-Za-z0-9]{20,}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /(?<=Bearer\s)[A-Za-z0-9._-]{20,}/g,
  /(?<=(?:api[_-]?key|token|password|secret)\s*[=:]\s*)["']?[A-Za-z0-9._\-+/=]{12,}["']?/gi
];

/** Removes credentials from any text before it is logged or stored. */
export function redact(text) {
  if (text == null) return text;
  let out = String(text);
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, '[REDACTED]');
  return out;
}

export function containsSecret(text) {
  const copy = String(text ?? '');
  return SECRET_PATTERNS.some((p) => {
    p.lastIndex = 0;
    return p.test(copy);
  });
}
