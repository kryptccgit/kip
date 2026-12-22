/**
 * The names of the app's own tool servers ('krypt' is Kip's). A connector with one of these names runs as `<name>-mcp`
 * (`serverName` in electron/connectors.ts, which also adds each module's SERVER, so a name missed here is still kept
 * off at run time; this list is for the note in the connector editor).
 */
export const APP_SERVERS: readonly string[] = ['krypt', 'desktop', 'chrome', 'crew', 'preview', 'iphone', 'android', 'images', 'docker', 'secrets', 'databases', 'codesearch', 'trim', 'batch', 'findings', 'kryptpay', 'marketo', 'krypt-editor'];

/** A connector name as a server name: plain, and off the app's own. */
export function plainServerName(name: string, fallback: string): string {
  const n = name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
  return APP_SERVERS.includes(n) ? `${n}-mcp` : n;
}
