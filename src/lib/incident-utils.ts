/** Redacts personal and credential data before client diagnostics are persisted. */
export function safeIncidentSummary(value: unknown): string {
  let raw: string;
  try {
    raw =
      value instanceof Error
        ? value.message
        : typeof value === 'string'
          ? value
          : JSON.stringify(value ?? 'Unexpected application error') || String(value);
  } catch {
    raw = String(value ?? 'Unexpected application error');
  }
  return raw
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d ()-]{7,}\d)/g, '[phone]')
    .replace(/(token|authorization|password|secret|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    // Matches public.system_incidents.message CHECK (char_length(message) <= 500).
    .slice(0, 500);
}
