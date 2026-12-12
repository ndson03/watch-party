const phimFoeSite = /^https:\/\/(?:www\.)?phimfoe\.com(?:[/?#]|$)/;
const phimFoePlayback = /^https:\/\/(?:www\.)?phimfoe\.com\/(?:api\/play|watch)\/[a-zA-Z0-9_-]+(?:\?[^#\s]*)?$/;
const vieFlixSite = /^https:\/\/(?:www\.)?vieflix\.pro(?:[/?#]|$)/;
const vieFlixPlayback = /^https:\/\/(?:www\.)?vieflix\.pro\/phim\/[a-z0-9-]+\/(?!trailer(?:[/?]|$))[a-z0-9-]+\/?(?:\?[^#\s]*)?$/;
const vieFlixTitleBranding = /^vieflix(?:\s*[-|]\s*|$)|\s*[-|]\s*vieflix$/gi;

export const phimFoe = {
  home: 'https://phimfoe.com/',
  siteUrlPattern: phimFoeSite,
  playUrlPattern: phimFoePlayback,
  playerSelector: '.video-js',
  videoSelector: 'video.vjs-tech',
};

export const vieFlix = {
  home: 'https://vieflix.pro/',
  siteUrlPattern: vieFlixSite,
  playUrlPattern: vieFlixPlayback,
  playerSelector: '.art-video-player',
  videoSelector: 'video.art-video',
  embedSelector: '.aspect-video.bg-black > iframe[allowfullscreen]',
};

const videoSources = [vieFlix, phimFoe];

export function getPlaybackSource(url: string) {
  if (url.length > 1500) return;
  return videoSources.find((source) => source.playUrlPattern.test(url));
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

export const vieFlixPageScript = `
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

    const candidates = 'button, a, h1.sr-only';
    const hiddenLabels = new Set(['vieflix', 'thông báo', 'chia sẻ', 'bình luận', 'yêu thích', 'cộng đồng']);
    const hideByLabel = (element) => {
      const label = element.textContent.trim().toLowerCase();
      if (label === 'đăng nhập' || label === 'đăng ký') {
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

export const vieFlixBrowserScript = vieFlixPageScript + `
  (() => {
    if (!${vieFlix.siteUrlPattern}.test(location.href) || window.watchPartyBrowserListening) return;
    window.watchPartyBrowserListening = true;
    const style = document.createElement('style');
    style.textContent = 'body { padding-bottom: 76px !important; }';
    document.head.append(style);
    let pendingUserEpisodeUntil = 0;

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
      if (target.closest('[data-episode-id], [data-episode-url], [data-episode], .art-episodes-item, .episode-item, .episode-link')) {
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
