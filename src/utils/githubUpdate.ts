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

function parseSemverParts(raw: string): number[] | null {
  const cleaned = raw.trim().replace(/^v/i, '');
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
    const na = current.trim().replace(/^v/i, '');
    const nb = remote.trim().replace(/^v/i, '');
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

export async function checkGitHubUpdate(currentVersion = getCurrentAppVersion()): Promise<GitHubUpdateInfo> {
  const checkedAt = Date.now();
  const baseApi = `https://api.github.com/repos/${GITHUB_REPO_SLUG}`;

  // 1. Check latest formal GitHub Release
  const relRes = await fetchGitHubJson<GitHubReleaseResponse>(`${baseApi}/releases/latest`);
  if (relRes.data && relRes.data.tag_name) {
    const rel = relRes.data;
    const tag = rel.tag_name!.trim();
    const apkAsset = (rel.assets || []).find(
      (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk') && Boolean(a.browser_download_url)
    );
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
      hasUpdate: compareVersions(currentVersion, tag) < 0,
      checkedAt,
    };
    saveCachedGitHubUpdate(info);
    return info;
  }

  // 3. Fallback: check latest commit on default branch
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
