const phimFoeSite = /^https:\/\/(?:www\.)?phimfoe\.com(?:[/?#]|$)/;
const phimFoePlayback = /^https:\/\/(?:www\.)?phimfoe\.com\/(?:api\/play|watch)\/[a-zA-Z0-9_-]+(?:\?[^#\s]*)?$/;
const vieFlixTitleBranding = /^vieflix(?:\s*[-|]\s*|$)|\s*[-|]\s*vieflix$/gi;
export const browsePullPrefix = 'watch-party-browse-pull:';

export const phimFoe = {
  home: 'https://phimfoe.com/',
  siteUrlPattern: phimFoeSite,
  playUrlPattern: phimFoePlayback,
  playerSelector: '.video-js',
  videoSelector: 'video.vjs-tech',
};

export function vieFlixRedirect(requested: string, loaded: string, title: string) {
  if (!/\bvieflix\b/i.test(title)) return;
  try {
    const from = new URL(requested);
    const to = new URL(loaded);
    if (to.protocol !== 'https:' || to.username || to.password || to.port ||
      to.pathname !== from.pathname || to.hostname === from.hostname ||
      !/^(?:www\.)?vieflix\.[a-z]{2,63}$/.test(to.hostname)) return;
    return to.hostname;
  } catch {
    return;
  }
}

export function createVieFlixSource(serverDomain: string, domain = serverDomain) {
  const home = `https://${domain}/`;
  const origin = String.raw`^https://(?:www\.)?${domain.replace(/\./g, '\\.')}`;
  return {
    home,
    toServerUrl: (url: string) => url.replace(new RegExp(origin + '/'), `https://${serverDomain}/`),
    siteUrlPattern: new RegExp(origin + '(?:[/?#]|$)'),
    playUrlPattern: new RegExp(origin + String.raw`/phim/[a-z0-9-]+/(?!trailer(?:[/?]|$))[a-z0-9-]+/?(?:\?[^#\s]*)?$`),
    playerSelector: '.art-video-player',
    videoSelector: 'video.art-video',
    embedSelector: '.aspect-video.bg-black > iframe[allowfullscreen]',
  };
}

export type VieFlixSource = ReturnType<typeof createVieFlixSource>;

export function getPlaybackSource(url: string, vieFlix: VieFlixSource) {
  if (url.length > 1500) return;
  return [vieFlix, phimFoe].find((source) => source.playUrlPattern.test(url));
}

const telegramLinks = 'a:is([href^="https://t.me/"], [href^="https://telegram.me/"], [href^="tg:"])';
const shareButton = 'button:is([title="Chia sẻ" i], [aria-label="Chia sẻ" i])';
const shareLinks = 'a:is([href^="https://www.facebook.com/sharer/"], [href^="https://t.me/share/"])';
const mobileNav = ':is(nav, div).fixed.bottom-0.left-0.right-0.pointer-events-none';
const scrollToTop = 'button[aria-label="Trở về đầu trang"]';
const headerHomeLink = 'nav.fixed.top-0 a[href="/"][title="trang chủ" i]';

const vieFlixPageStyles = `
  button[aria-label$="thanh điều hướng" i],
  button[title="Bình luận"],
  [data-watch-party-hidden] {
    display: none !important;
  }

  button[aria-label="Bình luận"] {
    display: none !important;
  }

  ${mobileNav} > :not(${scrollToTop}, :has(${scrollToTop})) {
    display: none !important;
  }

  ${headerHomeLink} {
    min-height: 36px;
    padding-inline: 4px;
    color: white;
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
  }

  ${headerHomeLink}::before {
    content: "Trang chủ";
  }

  ${headerHomeLink} > div:has(img[alt="VIEFLIX" i]) {
    display: none !important;
  }

  footer,
  img[alt="VIEFLIX" i],
  a:has(img[alt="VIEFLIX" i]):not(${headerHomeLink}),
  .fixed:has(> div > div > img[alt="VIEFLIX" i]),
  a:is([href="/tai-khoan"], [href^="/tai-khoan/"], [href^="/tai-khoan?"], [href="/dang-nhap"], [href="/dang-ky"]),
  a[href="/cong-dong"],
  ${telegramLinks},
  .border-dashed:has(${telegramLinks}),
  ${shareButton},
  [data-slot="dialog-trigger"]:has(${shareButton}),
  [role="dialog"]:has(${shareLinks}),
  [data-base-ui-portal]:has([role="dialog"] ${shareLinks}),
  .art-contextmenu-version,
  button[title="Thêm vào yêu thích"],
  button:has(svg:is(.lucide-bell, .lucide-bell-ring)),
  [role="dialog"]:has(input[type="password"]),
  [aria-label="Thông báo"],
  section[aria-label^="Notifications"],
  [data-sonner-toaster],
  a[rel~="sponsored"],
  img[src*="/images/ads/"],
  a:has(img[src*="/images/ads/"]),
  .grid:has(> a > img[src*="/images/ads/"]),
  div:has(> div > button[aria-label="Đóng banner"]),
  [aria-label="Thông tin đối tác"],
  [role="dialog"]:has(button[aria-label="Đóng quảng cáo"]),
  [aria-label="Vùng quảng cáo"] {
    display: none !important;
  }
`;

export const createVieFlixPageScript = (vieFlix: VieFlixSource) => `
  (function hideVieFlixPageChrome() {
    if (location.href === 'about:blank' && document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', hideVieFlixPageChrome, { once: true });
      return;
    }
    if (!${vieFlix.siteUrlPattern}.test(location.href)) return;
    const css = ${JSON.stringify(vieFlixPageStyles)};
    if (window.watchPartyVieFlixPage) {
      window.watchPartyVieFlixPage(css);
      return;
    }

    // The provider opens a new window before redirecting the current tab to an ad.
    window.open = () => null;

    const style = document.createElement('style');
    const updatePageChrome = (nextCss) => {
      if (nextCss && style.textContent !== nextCss) style.textContent = nextCss;
      if (!style.isConnected) document.head?.append(style);
      const title = document.title.replace(${vieFlixTitleBranding}, '').trim();
      if (document.title !== title) document.title = title;
    };
    window.watchPartyVieFlixPage = updatePageChrome;
    updatePageChrome(css);

    if (!window.watchPartySetFrozen) {
      const freezeStyle = document.createElement('style');
      freezeStyle.textContent = 'html[data-watch-party-frozen] *, html[data-watch-party-frozen] *::before, html[data-watch-party-frozen] *::after { animation-play-state: paused !important; transition-duration: 0s !important; }';
      document.head?.append(freezeStyle);
      let frozen = false;
      let nextId = 1_000_000_000;
      const timers = new Map();
      const frames = new Map();
      const nativeSetTimeout = window.setTimeout.bind(window);
      const nativeSetInterval = window.setInterval.bind(window);
      const nativeClearTimeout = window.clearTimeout.bind(window);
      const nativeClearInterval = window.clearInterval.bind(window);
      const nativeRequestAnimationFrame = window.requestAnimationFrame.bind(window);
      const nativeCancelAnimationFrame = window.cancelAnimationFrame.bind(window);
      const invoke = (callback, args) => typeof callback === 'function' ? callback.apply(window, args) : window.eval(String(callback));
      const armTimer = (timer, delay = timer.delay) => {
        if (timer.repeat) {
          timer.nativeId = nativeSetInterval(() => invoke(timer.callback, timer.args), timer.delay);
        } else {
          timer.dueAt = Date.now() + delay;
          timer.nativeId = nativeSetTimeout(() => {
            timers.delete(timer.id);
            timer.nativeId = undefined;
            invoke(timer.callback, timer.args);
          }, delay);
        }
      };
      const clearTrackedTimer = (id) => {
        const timer = timers.get(id);
        if (!timer) return false;
        (timer.repeat ? nativeClearInterval : nativeClearTimeout)(timer.nativeId);
        timers.delete(id);
        return true;
      };
      window.setTimeout = (callback, delay = 0, ...args) => {
        const id = ++nextId;
        const timer = { id, callback, args, delay: Math.max(0, Number(delay) || 0), repeat: false };
        timers.set(id, timer);
        if (!frozen) armTimer(timer);
        return id;
      };
      window.setInterval = (callback, delay = 0, ...args) => {
        const id = ++nextId;
        const timer = { id, callback, args, delay: Math.max(1, Number(delay) || 1), repeat: true };
        timers.set(id, timer);
        if (!frozen) armTimer(timer);
        return id;
      };
      window.clearTimeout = (id) => { if (!clearTrackedTimer(id)) nativeClearTimeout(id); };
      window.clearInterval = (id) => { if (!clearTrackedTimer(id)) nativeClearInterval(id); };
      window.requestAnimationFrame = (callback) => {
        const id = ++nextId;
        const frame = { callback, nativeId: undefined };
        frames.set(id, frame);
        if (!frozen) frame.nativeId = nativeRequestAnimationFrame((time) => {
          frames.delete(id);
          callback(time);
        });
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        const frame = frames.get(id);
        if (!frame) return nativeCancelAnimationFrame(id);
        if (frame.nativeId !== undefined) nativeCancelAnimationFrame(frame.nativeId);
        frames.delete(id);
      };
      window.watchPartySetFrozen = (nextFrozen) => {
        if (frozen === nextFrozen) return;
        frozen = nextFrozen;
        document.documentElement.toggleAttribute('data-watch-party-frozen', frozen);
        if (frozen) {
          for (const timer of timers.values()) {
            if (timer.nativeId === undefined) continue;
            if (!timer.repeat) timer.remaining = Math.max(0, timer.dueAt - Date.now());
            (timer.repeat ? nativeClearInterval : nativeClearTimeout)(timer.nativeId);
            timer.nativeId = undefined;
          }
          for (const frame of frames.values()) {
            if (frame.nativeId !== undefined) nativeCancelAnimationFrame(frame.nativeId);
            frame.nativeId = undefined;
          }
          document.querySelectorAll('video, audio').forEach((media) => {
            media.__watchPartyWasPlaying = !media.paused;
            media.pause();
          });
          return;
        }
        for (const timer of timers.values()) {
          if (timer.nativeId === undefined) armTimer(timer, timer.remaining ?? timer.delay);
          delete timer.remaining;
        }
        for (const [id, frame] of frames) {
          frame.nativeId = nativeRequestAnimationFrame((time) => {
            frames.delete(id);
            frame.callback(time);
          });
        }
        document.querySelectorAll('video, audio').forEach((media) => {
          if (!media.__watchPartyWasPlaying) return;
          media.__watchPartyWasPlaying = false;
          void media.play().catch(() => {});
        });
      };
    }

    const candidates = 'button, a, span[role="button"], h1.sr-only, h2';
    const hiddenLabels = new Set(['vieflix', 'thông báo', 'chia sẻ', 'bình luận', 'yêu thích', 'cộng đồng']);
    const hideByLabel = (element) => {
      const label = element.textContent.trim().toLowerCase();
      if (element.matches('h2') && /^b\u00ecnh lu\u1eadn(?: +[(][^)]*[)])?$/.test(label)) {
        const panel = element.closest('.rounded-xl.border');
        if (panel && !panel.querySelector('video, iframe, a[href^="/phim/"]')) {
          (panel.parentElement?.matches('.pt-8.border-t') ? panel.parentElement : panel).setAttribute('data-watch-party-hidden', '');
        }
      } else if (label === 'đăng nhập' || label === 'đăng ký') {
        const trigger = element.closest('span.inline-block') || element;
        const prompt = trigger.parentElement;
        const target = prompt?.textContent.trim().toLowerCase() === 'vui lòng đăng nhập để tham gia bình luận.' ? prompt : trigger;
        target.setAttribute('data-watch-party-hidden', '');
      } else if (hiddenLabels.has(label) || element.matches('h1.sr-only') && label.includes('vieflix')) {
        element.setAttribute('data-watch-party-hidden', '');
      }
    };
    const hiddenActionSelector = ${JSON.stringify(shareButton + ', button[title="Bình luận"], button[aria-label="Bình luận"], button[title="Thêm vào yêu thích"]')};
    const hideActionSpace = () => {
      const actions = Array.from(document.querySelectorAll(hiddenActionSelector));
      for (const action of actions) action.setAttribute('data-watch-party-hidden', '');
      for (const action of actions) {
        let parent = action.parentElement;
        for (let depth = 0; parent && parent !== document.body && depth < 4; depth++, parent = parent.parentElement) {
          if (parent.querySelector('button:not([data-watch-party-hidden]), a:not([data-watch-party-hidden]), [role="button"]:not([data-watch-party-hidden])')) break;
          parent.setAttribute('data-watch-party-hidden', '');
        }
      }
    };
    document.querySelectorAll(candidates).forEach(hideByLabel);
    hideActionSpace();
    const observer = new MutationObserver((records) => {
      updatePageChrome();
      for (const record of records) {
        const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
        const changed = target?.closest(candidates);
        if (changed) hideByLabel(changed);
        for (const node of record.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (node.matches(candidates)) hideByLabel(node);
          node.querySelectorAll(candidates).forEach(hideByLabel);
        }
      }
      hideActionSpace();
    });
    observer.observe(document, { childList: true, subtree: true, characterData: true });
  })();
  true;
`;

export const createVieFlixBrowserScript = (vieFlix: VieFlixSource) => createVieFlixPageScript(vieFlix) + `
  (() => {
    if (!${vieFlix.siteUrlPattern}.test(location.href) || window.watchPartyBrowserListening) return;
    window.watchPartyBrowserListening = true;
    const style = document.createElement('style');
    style.textContent = 'body { padding-bottom: 76px !important; }';
    document.head.append(style);
    let pendingUserEpisodeUntil = 0;
    let pullStart;
    let lastPullDistance = 0;

    const showPull = (distance) => {
      const nextDistance = Math.max(0, Math.min(144, Math.round(distance)));
      if (nextDistance === lastPullDistance || (nextDistance !== 0 && Math.abs(nextDistance - lastPullDistance) < 2)) return;
      lastPullDistance = nextDistance;
      window.ReactNativeWebView.postMessage('${browsePullPrefix}' + nextDistance);
    };

    const clearPull = () => {
      pullStart = undefined;
      showPull(0);
    };

    document.addEventListener('touchstart', (event) => {
      clearPull();
      if (event.touches.length !== 1 || window.scrollY > 1) return;
      const target = event.target instanceof Element ? event.target : event.target?.parentElement;
      if (target?.closest('input, textarea, select, [contenteditable]')) return;
      for (let node = target; node && node !== document.scrollingElement; node = node.parentElement) {
        if (node.scrollTop > 1) return;
      }
      const touch = event.touches[0];
      pullStart = { x: touch.clientX, y: touch.clientY };
    }, { passive: true, capture: true });

    document.addEventListener('touchmove', (event) => {
      if (!pullStart) return;
      if (event.touches.length !== 1 || window.scrollY > 1) {
        clearPull();
        return;
      }
      const touch = event.touches[0];
      const distanceY = touch.clientY - pullStart.y;
      const distanceX = Math.abs(touch.clientX - pullStart.x);
      if (distanceY < -6 || (distanceX > 10 && distanceX >= distanceY)) {
        clearPull();
      } else if (distanceY > 6 && distanceY > distanceX * 1.3) {
        if (event.cancelable) event.preventDefault();
        showPull(distanceY);
      } else {
        showPull(0);
      }
    }, { passive: false, capture: true });

    document.addEventListener('touchend', (event) => {
      const start = pullStart;
      clearPull();
      if (!start || event.touches.length || window.scrollY > 1) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      const distanceY = touch.clientY - start.y;
      if (distanceY >= 72 && distanceY > Math.abs(touch.clientX - start.x) * 1.3) {
        window.ReactNativeWebView.postMessage('watch-party-browse-refresh');
      }
    }, { passive: true, capture: true });

    document.addEventListener('touchcancel', clearPull, { passive: true, capture: true });

    document.addEventListener('click', (event) => {
      const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
      if (!target) return;
      const link = target.closest('a[href]');
      if (link) {
        const url = link.href.split('#')[0];
        if (!${vieFlix.playUrlPattern}.test(url)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        window.ReactNativeWebView.postMessage(JSON.stringify({ url, userAction: true }));
        return;
      }
      const button = target.closest('button, [role="button"]');
      const label = (button?.getAttribute('title') || button?.getAttribute('aria-label') || button?.textContent || '').trim().toLocaleLowerCase();
      if (label === 'xem' || label === 'xem ngay') {
        const container = button.closest('form') || button.parentElement;
        const episodeId = container?.querySelector('select')?.value;
        if (episodeId) {
          const url = new URL('/watch/' + encodeURIComponent(episodeId), location.origin).href;
          if (${vieFlix.playUrlPattern}.test(url)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            window.ReactNativeWebView.postMessage(JSON.stringify({ url, userAction: true }));
            return;
          }
        }
      }
      if (target.closest('[data-episode-id], [data-episode-url], [data-episode], .art-episodes-item, .episode-item, .episode-link') || label === 'xem' || label === 'xem ngay') {
        pendingUserEpisodeUntil = performance.now() + 3000;
      }
    }, true);

    // Next.js can also open an episode through its router without a page load.
    const openRoutedEpisode = () => {
      const url = location.href.split('#')[0];
      if (!${vieFlix.playUrlPattern}.test(url)) return;
      const userAction = pendingUserEpisodeUntil >= performance.now();
      pendingUserEpisodeUntil = 0;
      window.ReactNativeWebView.postMessage(JSON.stringify({ url, userAction }));
      location.replace(location.pathname.replace(/\\/[^/]+\\/?$/, ''));
      clearInterval(routeCheck);
    };
    const routeCheck = setInterval(openRoutedEpisode, 250);
    openRoutedEpisode();
  })();
  true;
`;
