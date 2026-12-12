const phimFoeSite = /^https:\/\/(?:www\.)?phimfoe\.com(?:[/?#]|$)/;
const phimFoePlayback = /^https:\/\/(?:www\.)?phimfoe\.com\/(?:api\/play|watch)\/[a-zA-Z0-9_-]+(?:\?[^#\s]*)?$/;
const vieFlixSite = /^https:\/\/(?:www\.)?vieflix\.pro(?:[/?#]|$)/;
const vieFlixPlayback = /^https:\/\/(?:www\.)?vieflix\.pro\/phim\/[a-z0-9-]+\/(?!trailer(?:[/?]|$))[a-z0-9-]+\/?(?:\?[^#\s]*)?$/;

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

export const vieFlixBrowserScript = `
  (() => {
    if (!${vieFlix.siteUrlPattern}.test(location.href) || window.watchPartyBrowserListening) return;
    window.watchPartyBrowserListening = true;
    const style = document.createElement('style');
    style.textContent = 'body { padding-bottom: 76px !important; }';
    document.head.append(style);

    document.addEventListener('click', (event) => {
      const link = event.target.closest?.('a[href]');
      if (!link) return;
      const url = link.href.split('#')[0];
      if (!${vieFlix.playUrlPattern}.test(url)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.ReactNativeWebView.postMessage(url);
    }, true);

    // Next.js can also open an episode through its router without a page load.
    const openRoutedEpisode = () => {
      const url = location.href.split('#')[0];
      if (!${vieFlix.playUrlPattern}.test(url)) return;
      window.ReactNativeWebView.postMessage(url);
      location.replace(location.pathname.replace(/\\/[^/]+\\/?$/, ''));
      clearInterval(routeCheck);
    };
    const routeCheck = setInterval(openRoutedEpisode, 250);
    openRoutedEpisode();
  })();
  true;
`;
