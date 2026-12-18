import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

const releasesUrl = 'https://github.com/ndson03/watch-party/releases';
const latestReleaseUrl = 'https://api.github.com/repos/ndson03/watch-party/releases/latest';
const cacheKey = 'watch-party-github-release-apk';
const dismissedVersionKey = 'watch-party-dismissed-release';
const checkInterval = 24 * 60 * 60 * 1000;
const retryInterval = 60 * 60 * 1000;
const isReleaseApp = !__DEV__ && Application.applicationId === 'com.watchparty.mobile';
const installedBuild = isReleaseApp ? Number(Application.nativeBuildVersion) : Constants.expoConfig?.android?.versionCode ?? 0;
const installedVersion = isReleaseApp ? Application.nativeApplicationVersion : Constants.expoConfig?.version;
const versionPattern = /^\d+\.\d+\.\d+$/;

type Release = { version: string; notes: string; releaseUrl: string; apkName: string; apkUrl: string };
type Cache = { nextCheckAt: number; release?: Release };

function parseRelease(value: unknown): Release | undefined {
  if (!value || typeof value !== 'object') return;
  const { version, notes, releaseUrl, apkName, apkUrl } = value as Partial<Release>;
  if (typeof version !== 'string' || !versionPattern.test(version) || typeof notes !== 'string' ||
    (releaseUrl !== releasesUrl + '/tag/v' + version && releaseUrl !== releasesUrl + '/tag/v.' + version) ||
    typeof apkName !== 'string' || !/^[\w.-]+\.apk$/i.test(apkName) ||
    apkUrl !== releaseUrl.replace('/tag/', '/download/') + '/' + apkName) return;
  return { version, notes, releaseUrl, apkName, apkUrl };
}

function readGitHubRelease(value: unknown) {
  if (!value || typeof value !== 'object') return;
  const { tag_name, html_url, body, assets } = value as Record<string, unknown>;
  if (typeof tag_name !== 'string' || !Array.isArray(assets)) return;
  const apk = assets.find((asset) => typeof asset?.name === 'string' && /\.apk$/i.test(asset.name));
  if (!apk) return;
  return parseRelease({
    version: tag_name.replace(/^v\.?/, ''),
    notes: typeof body === 'string' ? body.trim() : '',
    releaseUrl: html_url,
    apkName: apk.name,
    apkUrl: apk.browser_download_url,
  });
}

function isNewer(version: string) {
  if (!installedVersion || !versionPattern.test(installedVersion)) return false;
  const installed = installedVersion.split('.').map(Number);
  for (const [index, part] of version.split('.').map(Number).entries()) {
    if (part !== installed[index]) return part > installed[index];
  }
  return false;
}

export function useAppUpdate(inRoom: boolean) {
  const available = Platform.OS === 'android' && (isReleaseApp || __DEV__) &&
    Boolean(installedVersion && versionPattern.test(installedVersion));
  const [release, setRelease] = useState<Release>();
  const [prompt, setPrompt] = useState<Release>();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const cache = useRef<Cache | undefined>(undefined);
  const dismissedVersion = useRef<string | null>(null);
  const pending = useRef(false);

  const closePrompt = useCallback(() => {
    if (!prompt) return;
    dismissedVersion.current = prompt.version;
    void SecureStore.setItemAsync(dismissedVersionKey, prompt.version).catch(() => undefined);
    setPrompt(undefined);
  }, [prompt]);

  const check = useCallback(async (manual = false) => {
    if (!available || pending.current || (!manual && AppState.currentState !== 'active')) return;
    pending.current = true;
    if (manual) {
      setChecking(true);
    }
    try {
      if (!cache.current) {
        let saved: Partial<Cache> = {};
        try {
          const [stored, dismissed] = await Promise.all([
            SecureStore.getItemAsync(cacheKey),
            SecureStore.getItemAsync(dismissedVersionKey),
          ]);
          dismissedVersion.current = dismissed;
          saved = JSON.parse(stored ?? '{}') ?? {};
        } catch {
          // A missing or unreadable cache can be rebuilt from the release.
        }
        cache.current = {
          nextCheckAt: typeof saved.nextCheckAt === 'number' ? Math.min(saved.nextCheckAt, Date.now() + checkInterval) : 0,
          release: parseRelease(saved.release),
        };
        setRelease(cache.current.release);
      }
      if (!manual && AppState.currentState !== 'active') return;
      if (!manual && Date.now() < cache.current.nextCheckAt) {
        const cached = cache.current.release;
        if (cached && isNewer(cached.version) && cached.version !== dismissedVersion.current) setPrompt(cached);
        return;
      }

      setChecking(true);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8_000);
      try {
        const response = await fetch(latestReleaseUrl, {
          signal: controller.signal,
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (response.status === 404) {
          cache.current = { ...cache.current, nextCheckAt: Date.now() + checkInterval };
          if (manual) setMessage('Hiện chưa có thông tin về bản cập nhật. Vui lòng thử lại sau.');
        } else {
          if (!response.ok) throw new Error('GitHub release unavailable');
          const next = readGitHubRelease(await response.json());
          cache.current = { nextCheckAt: Date.now() + checkInterval, release: next };
          setRelease(next);
          setMessage(manual && !next ? 'Hiện chưa có thông tin về bản cập nhật. Vui lòng thử lại sau.' : '');
          if (next && isNewer(next.version) && (manual || next.version !== dismissedVersion.current)) setPrompt(next);
        }
      } catch {
        cache.current = { ...cache.current, nextCheckAt: Date.now() + retryInterval };
        if (manual) setMessage('Chưa kiểm tra được bản cập nhật. Vui lòng thử lại sau.');
      } finally {
        clearTimeout(timeout);
      }
      await SecureStore.setItemAsync(cacheKey, JSON.stringify(cache.current)).catch(() => undefined);
    } finally {
      pending.current = false;
      setChecking(false);
    }
  }, [available]);

  useEffect(() => {
    if (!available || inRoom) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (state: typeof AppState.currentState) => {
      clearTimeout(timer);
      if (state === 'active') timer = setTimeout(() => void check(), 4_000);
    };
    schedule(AppState.currentState);
    const subscription = AppState.addEventListener('change', schedule);
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [available, check, inRoom]);

  return {
    available,
    installedVersion,
    installedBuild,
    update: release && isNewer(release.version) ? release : undefined,
    prompt,
    openPrompt: setPrompt,
    closePrompt,
    checking,
    message: message || (release && !isNewer(release.version)
      ? 'Ứng dụng đã được cập nhật lên phiên bản mới nhất.'
      : ''),
    check,
  };
}
