import { getAndroidAppVersion } from '../services/androidBridge';

declare const __APP_VERSION__: string | undefined;

export const APP_NAME = 'TRON';
export const GITHUB_REPO_SLUG = 'codenameskif/TRON';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO_SLUG}`;
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;

const CACHE_KEY = 'tron_github_update_v1';

export interface GitHubUpdateInfo {
  source: 'release' | 'tag' | 'commit';
  latestVersion: string;
  releaseName?: string;
  publishedAt?: string;
  notes?: string;
  htmlUrl: string;
  apkDownloadUrl?: string;
  apkFileName?: string;
  apkSizeBytes?: number;
  hasUpdate: boolean;
  checkedAt: number;
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

interface GitHubTagResponse {
  name?: string;
  commit?: { sha?: string };
}

interface GitHubRepoResponse {
  default_branch?: string;
}

interface GitHubCommitResponse {
  sha?: string;
  html_url?: string;
  commit?: {
    message?: string;
    committer?: { date?: string };
    author?: { date?: string };
  };
}

export function getCurrentAppVersion(): string {
  const androidVer = getAndroidAppVersion();
  if (androidVer) return androidVer;
  if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()) {
    return __APP_VERSION__.trim();
  }
  return '1.0.0';
}

const UPDATE_JSON_MIRRORS = [
  `https://raw.githubusercontent.com/${GITHUB_REPO_SLUG}/main/update.json`,
  `https://cdn.jsdelivr.net/gh/${GITHUB_REPO_SLUG}@main/update.json`,
];

interface MirrorUpdateManifest {
  version?: string;
  tag?: string;
  notes?: string;
  url?: string;
  apk?: string;
}

function cleanVersionString(raw: string): string {
  return raw.trim().replace(/^[^\d]+/, '');
}

function parseSemverParts(raw: string): number[] | null {
  const cleaned = cleanVersionString(raw);
  const match = cleaned.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return null;
  return [
    Number(match[1] || 0),
    Number(match[2] || 0),
    Number(match[3] || 0),
  ];
}

export function compareVersions(current: string, remote: string): number {
  const a = parseSemverParts(current);
  const b = parseSemverParts(remote);
  if (!a || !b) {
    const na = cleanVersionString(current);
    const nb = cleanVersionString(remote);
    if (na === nb) return 0;
    return na < nb ? -1 : 1;
  }
  for (let i = 0; i < 3; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

export function formatBytesRu(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  }
  return `${Math.round(bytes / 1024)} КБ`;
}

export function loadCachedGitHubUpdate(): GitHubUpdateInfo | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GitHubUpdateInfo;
    if (!parsed || typeof parsed !== 'object' || !parsed.latestVersion) return null;
    return {
      ...parsed,
      hasUpdate:
        parsed.source === 'commit'
          ? false
          : compareVersions(getCurrentAppVersion(), parsed.latestVersion) < 0,
    };
  } catch {
    return null;
  }
}

function saveCachedGitHubUpdate(info: GitHubUpdateInfo): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(info));
  } catch {
    // ignore storage errors
  }
}

async function fetchGitHubJson<T>(url: string): Promise<{ status: number; data: T | null }> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
    cache: 'no-store',
  });
  if (res.status === 404) {
    return { status: 404, data: null };
  }
  if (res.status === 403 || res.status === 429) {
    throw new Error('Превышен лимит запросов к GitHub API. Попробуйте чуть позже.');
  }
  if (!res.ok) {
    throw new Error(`Ошибка GitHub API (${res.status})`);
  }
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

function pickApkAsset(assets?: GitHubReleaseAsset[]): GitHubReleaseAsset | undefined {
  const apkAssets = (assets || []).filter(
    (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk') && Boolean(a.browser_download_url)
  );
  if (apkAssets.length === 0) return undefined;
  return (
    apkAssets.find((a) => !String(a.name).toLowerCase().includes('debug')) ||
    apkAssets[0]
  );
}

function isTrustedGitHubReleaseUrl(url?: string): url is string {
  return Boolean(url && url.startsWith(`${GITHUB_REPO_URL}/releases/`));
}

async function fetchMirrorUpdateManifest(currentVersion: string, checkedAt: number): Promise<GitHubUpdateInfo | null> {
  let best: GitHubUpdateInfo | null = null;
  for (const url of UPDATE_JSON_MIRRORS) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const manifest = (await res.json()) as MirrorUpdateManifest;
      const rawVersion = (manifest.tag || manifest.version || '').trim();
      if (!rawVersion || !parseSemverParts(rawVersion)) continue;
      const displayVersion = cleanVersionString(manifest.version || rawVersion) || rawVersion;
      const fallbackTag = manifest.tag?.trim() || `v${displayVersion}`;
      const apkUrl = isTrustedGitHubReleaseUrl(manifest.apk)
        ? manifest.apk
        : `${GITHUB_REPO_URL}/releases/download/${encodeURIComponent(fallbackTag)}/AutoDash-debug.apk`;
      const htmlUrl = isTrustedGitHubReleaseUrl(manifest.url)
        ? manifest.url
        : `${GITHUB_REPO_URL}/releases/tag/${encodeURIComponent(fallbackTag)}`;
      const candidate: GitHubUpdateInfo = {
        source: 'release',
        latestVersion: rawVersion,
        releaseName: rawVersion,
        notes: manifest.notes?.trim() || undefined,
        htmlUrl,
        apkDownloadUrl: apkUrl,
        apkFileName: apkUrl.split('/').pop() || 'AutoDash-debug.apk',
        hasUpdate: compareVersions(currentVersion, rawVersion) < 0,
        checkedAt,
      };
      if (!best || compareVersions(best.latestVersion, candidate.latestVersion) < 0) {
        best = candidate;
      }
    } catch {
      // try next mirror
    }
  }
  return best;
}

export async function checkGitHubUpdate(currentVersion = getCurrentAppVersion()): Promise<GitHubUpdateInfo> {
  const checkedAt = Date.now();
  const baseApi = `https://api.github.com/repos/${GITHUB_REPO_SLUG}`;

  let primaryError: Error | null = null;

  try {
    // 1. Check latest formal GitHub Release
    const relRes = await fetchGitHubJson<GitHubReleaseResponse>(`${baseApi}/releases/latest`);
    if (relRes.data && relRes.data.tag_name) {
      const rel = relRes.data;
      const tag = rel.tag_name!.trim();
      const apkAsset = pickApkAsset(rel.assets);
      const info: GitHubUpdateInfo = {
        source: 'release',
        latestVersion: tag,
        releaseName: rel.name?.trim() || tag,
        publishedAt: rel.published_at,
        notes: rel.body?.trim() || undefined,
        htmlUrl: rel.html_url || GITHUB_RELEASES_URL,
        apkDownloadUrl: apkAsset?.browser_download_url,
        apkFileName: apkAsset?.name,
        apkSizeBytes: apkAsset?.size,
        hasUpdate: compareVersions(currentVersion, tag) < 0,
        checkedAt,
      };
      saveCachedGitHubUpdate(info);
      return info;
    }

    // 2. Fallback: check Git tags if releases are not published yet
    const tagsRes = await fetchGitHubJson<GitHubTagResponse[]>(`${baseApi}/tags?per_page=1`);
    const firstTag = tagsRes.data?.[0];
    if (firstTag?.name) {
      const tag = firstTag.name.trim();
      const info: GitHubUpdateInfo = {
        source: 'tag',
        latestVersion: tag,
        releaseName: `Тег ${tag}`,
        htmlUrl: `${GITHUB_REPO_URL}/releases/tag/${encodeURIComponent(tag)}`,
        apkDownloadUrl: `${GITHUB_REPO_URL}/releases/download/${encodeURIComponent(tag)}/AutoDash-debug.apk`,
        apkFileName: 'AutoDash-debug.apk',
        hasUpdate: compareVersions(currentVersion, tag) < 0,
        checkedAt,
      };
      saveCachedGitHubUpdate(info);
      return info;
    }

    // 3. Fallback: check static update.json mirrors before falling back to commit info
    const mirrorInfo = await fetchMirrorUpdateManifest(currentVersion, checkedAt);
    if (mirrorInfo) {
      saveCachedGitHubUpdate(mirrorInfo);
      return mirrorInfo;
    }

    // 4. Fallback: check latest commit on default branch
    const repoRes = await fetchGitHubJson<GitHubRepoResponse>(baseApi);
    const branch = repoRes.data?.default_branch || 'main';
    const commitRes = await fetchGitHubJson<GitHubCommitResponse>(`${baseApi}/commits/${encodeURIComponent(branch)}`);
    const commit = commitRes.data;
    const shortSha = commit?.sha ? commit.sha.slice(0, 7) : branch;
    const msg = commit?.commit?.message?.split('\n')[0]?.trim();
    const commitDate = commit?.commit?.committer?.date || commit?.commit?.author?.date;

    const info: GitHubUpdateInfo = {
      source: 'commit',
      latestVersion: shortSha,
      releaseName: `Ветка ${branch} · ${shortSha}`,
      publishedAt: commitDate,
      notes: msg || 'Публичных релизов пока нет — отображён последний коммит репозитория.',
      htmlUrl: commit?.html_url || GITHUB_REPO_URL,
      hasUpdate: false,
      checkedAt,
    };
    saveCachedGitHubUpdate(info);
    return info;
  } catch (err) {
    primaryError = err instanceof Error ? err : new Error('Ошибка проверки GitHub API');
  }

  // Fallback when api.github.com fails (403/429 rate-limit or network restriction)
  const mirrorInfo = await fetchMirrorUpdateManifest(currentVersion, checkedAt);
  if (mirrorInfo) {
    saveCachedGitHubUpdate(mirrorInfo);
    return mirrorInfo;
  }

  throw primaryError || new Error('Не удалось проверить обновления');
}

export async function refreshWebAppServiceWorker(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    await reg.update();
    if (reg.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    return true;
  } catch {
    return false;
  }
}
