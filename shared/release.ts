// Reading the newest Kip Agent release off its download page (krypt.cc/kip), the way Krypt Marketo
// reads its own. The page links the installers with the version in their names, e.g.
//   https://cdn.krypt.cc/tools/agent/download-windows/Kip_Agent_Setup_0.2.0_1797220376869.exe
//   https://cdn.krypt.cc/tools/agent/download-macos/Kip_Agent-0.2.0-arm64_1797220194156.dmg
// (electron-builder's artifactName in package.json makes those names), so putting a higher number on the
// page is all it takes for every install to see the update. Pure, so it can be tested.
//
// And off the public repository's latest release on GitHub (`RELEASE_REPO`), which is asked first: publishing the
// draft that the Release workflow makes is then all it takes. The page stays as the second place to look, for the
// day the repository is renamed, moved or gone.

/**
 * The public repository whose releases update installed copies, as "owner/name". Empty: GitHub is not asked.
 * It is a constant for the same reason the page is: an update is code that runs. Set it only to the repository
 * the owner named, spelled exactly: a wrong name is one somebody else can register and publish to.
 */
export const RELEASE_REPO = 'kryptccgit/kip';
const REPO_SHAPE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
export const repoOk = (repo: string): boolean => REPO_SHAPE.test(repo) && !repo.includes('..');

export interface Release {
  version: string;
  /** The installer for this computer, when the page has one. */
  file?: string;
  /** The file's SHA-256 as GitHub published it (hex), when it did. */
  sha256?: string;
}

const INSTALLER = /https?:\/\/[^\s"'<>\\]*?(?:Kip(?:_|-|%20)Agent|Krypt(?:_|-|%20)(?:Kip|Agent))[^\s"'<>\\/]*?\.(?:exe|dmg)/gi;
const VERSION_IN = /(?:Kip[_ -]Agent|Krypt[_ -](?:Kip|Agent))(?:[_ -]Setup)?[_ -](\d+\.\d+(?:\.\d+)?)/i;

const parts = (v: string): number[] => v.split('.').map((x) => Number.parseInt(x, 10) || 0);
export const compare = (a: string, b: string): number => {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

const versionOf = (url: string): string | undefined => {
  try {
    return VERSION_IN.exec(decodeURIComponent(url))?.[1];
  } catch {
    return VERSION_IN.exec(url)?.[1];
  }
};

/**
 * Only installers on krypt.cc's own hosts, or a release file of the one repository (`repo`, "owner/name":
 * https://github.com/<repo>/releases/download/…), over https. `extra`: more origins, for a test feed in a development build.
 */
export function trustedDownload(url: string, extra?: string | string[], repo = RELEASE_REPO): boolean {
  try {
    const u = new URL(url);
    if (!/\.(exe|dmg)$/i.test(u.pathname)) return false;
    for (const e of [extra ?? []].flat()) if (e && u.origin === new URL(e).origin) return true;
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (repo && repoOk(repo) && u.hostname === 'github.com' && u.pathname.toLowerCase().startsWith(`/${repo.toLowerCase()}/releases/download/`) && !u.pathname.includes('..')) return true;
    return u.hostname === 'krypt.cc' || u.hostname === 'cdn.krypt.cc';
  } catch {
    return false;
  }
}

/** Does this installer fit this computer: the .exe on Windows, the .dmg on a Mac (an arm64 one only on Apple silicon). */
function fits(url: string, platform: string, arch: string): boolean {
  if (platform === 'win32') return /\.exe$/i.test(url);
  if (platform === 'darwin') return /\.dmg$/i.test(url) && (!/arm64/i.test(url) || arch === 'arm64');
  return false;
}

/** The highest version on the page (from any installer, so a Linux install still hears of it) and this computer's installer at that version. */
export function pickRelease(html: string, platform: string, arch: string, extra?: string | string[]): Release | null {
  const links = [...new Set(html.match(INSTALLER) ?? [])].filter((l) => trustedDownload(l, extra));
  let best: string | null = null;
  for (const l of links) {
    const v = versionOf(l);
    if (v && (!best || compare(v, best) > 0)) best = v;
  }
  if (!best) return null;
  const file = links.find((l) => versionOf(l) === best && fits(l, platform, arch));
  return { version: best, ...(file ? { file } : {}) };
}

/** The name it is saved under: the page's name without the upload number ("Kip_Agent_Setup_0.2.0.exe"). */
export function releaseFileName(url: string): string {
  let name = new URL(url).pathname.split('/').pop() ?? 'Kip_Agent_Setup.exe';
  try {
    name = decodeURIComponent(name);
  } catch {
    /* keep it as it is */
  }
  return name.replace(/_\d{10,}(\.(?:exe|dmg))$/i, '$1').replace(/[^\w.-]/g, '_');
}

/**
 * The same from GitHub's answer to GET /repos/<repo>/releases/latest (read off docs.github.com/en/rest/releases on
 * 2026-12-19: tag_name, draft, prerelease, assets[] with name, state "uploaded", browser_download_url and digest,
 * a string or null). The version is the tag ("v0.2.0"); a draft or a pre-release is not an update. The answer is
 * outside data: a file counts only when its address is that repository's own release download and its name is an
 * installer of that version.
 */
export function pickGithub(json: unknown, repo: string, platform: string, arch: string, extra?: string | string[]): Release | null {
  const r = json && typeof json === 'object' ? (json as Record<string, unknown>) : null;
  if (!r || r.draft !== false || r.prerelease !== false || typeof r.tag_name !== 'string') return null;
  const version = /^v?(\d+\.\d+(?:\.\d+)?)$/.exec(r.tag_name.trim())?.[1];
  if (!version) return null;
  for (const raw of Array.isArray(r.assets) ? r.assets.slice(0, 60) : []) {
    const a = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const url = typeof a.browser_download_url === 'string' ? a.browser_download_url : '';
    if (a.state !== 'uploaded' || !url || !trustedDownload(url, extra, repo)) continue;
    if (versionOf(url) !== version || !fits(url, platform, arch)) continue;
    const sha256 = typeof a.digest === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(a.digest.trim())?.[1]?.toLowerCase() : undefined;
    return { version, file: url, ...(sha256 ? { sha256 } : {}) };
  }
  return { version };
}
