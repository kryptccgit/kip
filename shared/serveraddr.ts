// A model server's address as a person types it.

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

const hostOf = (address: string): string => {
  const a = address.trim();
  try {
    return new URL(SCHEME.test(a) ? a : `http://${a}`).hostname.toLowerCase();
  } catch {
    return '';
  }
};

/** On this computer or the same network: a server of the person's own, which may be slow to start answering. */
export function nearby(address: string | undefined): boolean {
  const h = hostOf(address ?? '');
  if (!h) return false;
  if (h.startsWith('[')) return h === '[::1]' || /^\[f[cd]|^\[fe80:/.test(h);
  if (/^\d+(\.\d+){3}$/.test(h)) return /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)|^0\.0\.0\.0$/.test(h);
  return !h.includes('.') || /\.(local|localhost|lan|home|internal)$/.test(h);
}

/** The address with http:// or https:// in front when it was typed without: http for one's own computer or network, else https. */
export function withScheme(address: string | undefined): string {
  const a = (address ?? '').trim();
  return !a || SCHEME.test(a) ? a : `${nearby(a) ? 'http' : 'https'}://${a}`;
}
