import { playerIcons, playerSkin } from './playerSkin';
import { createVieFlixPageScript, getPlaybackSource, phimFoe, type VieFlixSource } from './videoSources';
import { isEmojiOnlyMessage } from './chatUtils';
import { palettes } from './theme';

const { siteUrlPattern, playUrlPattern } = phimFoe;

export const phimFoeBrowserScript = `
  (() => {
    if (!${siteUrlPattern}.test(location.href) || window.watchPartyBrowserListening) return;
    window.watchPartyBrowserListening = true;
    const style = document.createElement('style');
    style.textContent = 'header a.logo, aside .logo, nav a.logo, footer { display: none !important; } body { padding-bottom: 76px !important; }';
    document.head.append(style);
    document.addEventListener('click', (event) => {
      const link = event.target.closest?.('a[href]');
      if (link && ${playUrlPattern}.test(link.href)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        window.ReactNativeWebView.postMessage(link.href);
        return;
      }

      // Episode playback uses a season/episode selector and a button. Open
      // the site's watch page directly with the selected episode id.
      const button = event.target.closest?.('button, [role="button"]');
      if (!button) return;
      const label = (button.getAttribute('title') || button.getAttribute('aria-label') || button.textContent || '').trim().toLocaleLowerCase();
      if (label !== 'xem' && label !== 'xem ngay') return;
      let episodeId;
      for (let controls = button; controls && !episodeId; controls = controls.parentElement) {
        episodeId = controls.querySelector('select')?.value;
        if (controls === document.body) break;
      }
      if (!episodeId) return;
      const playUrl = new URL('/watch/' + encodeURIComponent(episodeId), location.origin).href;
      if (!${playUrlPattern}.test(playUrl)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.ReactNativeWebView.postMessage(playUrl);
    }, true);
  })();
  true;
`;

export function playerPageScript(vieFlix: VieFlixSource, playUrl: string | undefined, landscape: boolean, chatVisible: boolean, unread: number, previews: {
  id: string; content: string; expiresAt: number;
  attachment?: { type: string; previewUrl?: string; url?: string; title?: string; width?: number; height?: number } | null;
}[] = [], gifPickerVisible = false) {
  const source = playUrl && getPlaybackSource(playUrl, vieFlix);
  if (!source) return 'true;';
  const usesArtPlayer = source === vieFlix;
  const previewData = previews.map(({ id, content, expiresAt, attachment }) => ({
    id, content, expiresAt, emojiOnly: isEmojiOnlyMessage(content),
    attachment: attachment?.type === 'gif' ? {
      type: 'gif', previewUrl: attachment.previewUrl, url: attachment.url, title: attachment.title,
      width: attachment.width, height: attachment.height,
    } : undefined,
  }));
  return (usesArtPlayer ? createVieFlixPageScript(vieFlix) : '') + `
    (() => {
      if (!${source.siteUrlPattern}.test(location.href)) return;

      if (!window.watchPartySetPlayerOnly) {
        const marker = 'data-watch-party-player';
        const style = document.createElement('style');
        style.textContent = \`
          html:has([data-watch-party-player]) { overflow: hidden !important; background: black !important; }
          body:has([data-watch-party-player]) { visibility: hidden !important; }
          body :has([data-watch-party-player]) {
            overflow: visible !important;
            transform: none !important;
            filter: none !important;
            contain: none !important;
          }
          :is(body:has([data-watch-party-player]), body :has([data-watch-party-player])) > :not([data-watch-party-player], :has([data-watch-party-player])),
          :is(body:has([data-watch-party-player]), body :has([data-watch-party-player])) > :not([data-watch-party-player], :has([data-watch-party-player])) * {
            visibility: hidden !important;
            pointer-events: none !important;
          }
          [data-watch-party-player] {
            visibility: visible !important;
            position: fixed !important;
            inset: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            width: 100vw !important;
            height: 100dvh !important;
            min-width: 0 !important;
            min-height: 0 !important;
            max-width: none !important;
            max-height: none !important;
            z-index: 2147483647 !important;
            background: black !important;
          }
          video[data-watch-party-player], [data-watch-party-player] video {
            width: 100% !important;
            height: 100% !important;
            object-fit: contain !important;
          }
          [data-watch-party-player][data-watch-party-vieflix] > .watch-party-control {
            z-index: 13;
            background: rgba(0, 0, 0, .5);
            border-radius: 50%;
          }
          [data-watch-party-vieflix].art-video-player > .watch-party-control {
            inset-block-start: 50%;
            transform: translateY(calc(-50% + 10px));
            transition: transform .2s ease, opacity .2s ease, visibility 0s linear .2s;
          }
          [data-watch-party-vieflix].art-control-show > .watch-party-control {
            transform: translateY(-50%);
            transition-delay: 0s;
          }
          @media (prefers-reduced-motion: reduce) {
            [data-watch-party-vieflix].art-video-player > .watch-party-control {
              transform: translateY(-50%);
              transition: none;
            }
          }
          [data-watch-party-vieflix]:is(.art-control-show, :not(.art-video-player)) > .watch-party-control {
            visibility: visible;
            opacity: 1;
            pointer-events: auto;
          }
          [data-watch-party-player][data-watch-party-vieflix] > .watch-party-previews { z-index: 11; }
          [data-watch-party-vieflix] .art-control-setting { display: none !important; }
          [data-watch-party-gif-picker] :is(.art-control-fullscreen, .art-control-fullscreenWeb, .vjs-fullscreen-control),
          [data-watch-party-gif-picker].art-control-fullscreen,
          [data-watch-party-gif-picker].art-control-fullscreenWeb,
          [data-watch-party-gif-picker].vjs-fullscreen-control { display: none !important; }
          [data-watch-party-vieflix] .art-progress-played {
            background-color: transparent !important;
            background-image: linear-gradient(90deg, #8c39ac 0%, #6846bd 53%, #4b54b9 100%) !important;
          }
          [data-watch-party-vieflix] .art-control[data-watch-party-fullscreen="enter"] > :is(.art-icon-fullscreenOn, .art-icon-fullscreenWebOn),
          [data-watch-party-vieflix] .art-control[data-watch-party-fullscreen="exit"] > :is(.art-icon-fullscreenOff, .art-icon-fullscreenWebOff) {
            display: flex !important;
          }
          [data-watch-party-vieflix] .art-control[data-watch-party-fullscreen="enter"] > :is(.art-icon-fullscreenOff, .art-icon-fullscreenWebOff),
          [data-watch-party-vieflix] .art-control[data-watch-party-fullscreen="exit"] > :is(.art-icon-fullscreenOn, .art-icon-fullscreenWebOn) {
            display: none !important;
          }
          [data-watch-party-vieflix] > .watch-party-embed-status {
            position: absolute;
            top: 8px;
            left: 8px;
            max-width: calc(100% - 64px);
            z-index: 12;
            padding: 4px 8px;
            border-radius: 4px;
            background: rgba(0, 0, 0, .75);
            color: white;
            font: 12px system-ui, sans-serif;
            pointer-events: none;
          }
        \` + ${JSON.stringify(playerSkin)};
        const icons = ${JSON.stringify(playerIcons)};
        const usesArtPlayer = ${usesArtPlayer};
        const artFullscreenSelector = '.art-control-fullscreen, .art-control-fullscreenWeb';
        const playerSelector = ${JSON.stringify(source.playerSelector)};
        const videoSelector = ${JSON.stringify(source.videoSelector)};
        const embedSelector = ${JSON.stringify(usesArtPlayer ? vieFlix.embedSelector : '')};

        let player;
        let chatButton;
        let unreadBadge;
        let seekTip;
        let seekingPointerId = null;
        let seekingPointerType = '';
        let activeSeekTrack = null;
        let landscapeMode = false;
        let chatOpen = false;
        let gifPickerOpen = false;
        let unreadCount = 0;
        let previews = [];
        const previewList = document.createElement('div');
        previewList.className = 'watch-party-previews';
        const previewItems = new Map();
        let frame;
        const configuredPlayers = new WeakSet();
        const trackedVideos = new WeakSet();
        let remotePlayback;
        let expectedPaused;
        let expectedPausedUntil = 0;
        let pendingUserPlaybackAction;
        let lastArtVideoClick = -Infinity;
        let userSeekPending = false;
        let userSeekTimer;
        const requestedUrl = new URL(${JSON.stringify(playUrl)});
        const requestedEpisode = requestedUrl.pathname + requestedUrl.search;
        let lastEpisodeUrl = requestedEpisode;
        let pendingUserEpisodeUntil = 0;

        function reportEpisodeChange() {
          const episodeUrl = location.pathname + location.search;
          const url = location.href.split('#')[0];
          if (episodeUrl === lastEpisodeUrl || !${source.playUrlPattern}.test(url)) return;
          lastEpisodeUrl = episodeUrl;
          expectedPaused = undefined;
          expectedPausedUntil = 0;
          pendingUserPlaybackAction = undefined;
          userSeekPending = false;
          clearTimeout(userSeekTimer);
          const userAction = pendingUserEpisodeUntil >= performance.now();
          pendingUserEpisodeUntil = 0;
          window.ReactNativeWebView.postMessage('party-episode:' + JSON.stringify({ url, userAction }));
        }

        function markUserEpisodeAction(event) {
          const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
          if (!target) return;
          const link = target.closest('a[href]');
          if (link && ${source.playUrlPattern}.test(link.href.split('#')[0])) {
            const url = link.href.split('#')[0];
            if (url !== location.href.split('#')[0]) {
              event.preventDefault();
              event.stopImmediatePropagation();
              window.ReactNativeWebView.postMessage('party-episode:' + JSON.stringify({ url, userAction: true }));
            }
            return;
          }
          const watchButton = target.closest('button, [role="button"]');
          const watchLabel = (watchButton?.getAttribute('title') || watchButton?.getAttribute('aria-label') || watchButton?.textContent || '').trim().toLocaleLowerCase();
          let episodeId;
          if (watchButton && (watchLabel === 'xem' || watchLabel === 'xem ngay')) {
            for (let controls = watchButton; controls && !episodeId; controls = controls.parentElement) {
              episodeId = controls.querySelector('select')?.value;
              if (controls === player || controls === document.body) break;
            }
          }
          if (episodeId) {
            const url = new URL('/watch/' + encodeURIComponent(episodeId), location.origin).href;
            if (${source.playUrlPattern}.test(url)) {
              event.preventDefault();
              event.stopImmediatePropagation();
              window.ReactNativeWebView.postMessage('party-episode:' + JSON.stringify({ url, userAction: true }));
              return;
            }
          }
          if (target.closest('[data-episode-id], [data-episode-url], [data-episode], .art-episodes-item, .episode-item, .episode-link') ||
            (watchButton && (watchLabel === 'xem' || watchLabel === 'xem ngay'))) {
            pendingUserEpisodeUntil = performance.now() + 3000;
          }
        }
        document.addEventListener('click', markUserEpisodeAction, true);

        const originalPushState = history.pushState;
        history.pushState = function(...args) {
          const result = originalPushState.apply(this, args);
          reportEpisodeChange();
          return result;
        };
        const originalReplaceState = history.replaceState;
        history.replaceState = function(...args) {
          const result = originalReplaceState.apply(this, args);
          reportEpisodeChange();
          return result;
        };
        window.addEventListener('popstate', reportEpisodeChange);
        window.addEventListener('hashchange', reportEpisodeChange);
        reportEpisodeChange();

        function sendPlayback(video, type, userAction = false) {
          if (video !== player?.querySelector(videoSelector) || !Number.isFinite(video.currentTime)) return;
          if (usesArtPlayer && location.pathname + location.search !== requestedEpisode) {
            reportEpisodeChange();
            return;
          }
          window.ReactNativeWebView.postMessage('party-playback:' + JSON.stringify({
            type, currentTime: video.currentTime, isPlaying: !video.paused,
            ...(userAction ? { userAction: true } : {}),
            episodeUrl: location.pathname + location.search,
          }));
        }

        function getSeekTrack(target) {
          // ArtPlayer wraps the thumb and .art-control-progress inside .art-progress.
          const control = target.closest('.vjs-progress-control, .art-progress');
          if (!control || !player?.contains(control)) return null;
          return control.matches('.vjs-progress-control') ? control.querySelector('.vjs-progress-holder') : control;
        }

        function formatSeekTime(seconds) {
          const total = Math.max(0, Math.floor(seconds));
          const hours = Math.floor(total / 3600);
          const minutes = Math.floor(total / 60) % 60;
          const remainder = total % 60;
          return hours
            ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(remainder).padStart(2, '0')
            : Math.floor(total / 60) + ':' + String(remainder).padStart(2, '0');
        }

        function updateSeekTip(event, track) {
          const video = player?.querySelector(videoSelector);
          if (!player || !track || !video) return;
          if (seekTip?.parentElement !== player) {
            seekTip?.remove();
            seekTip = document.createElement('div');
            seekTip.className = 'watch-party-seek-tip';
            seekTip.setAttribute('aria-hidden', 'true');
            player.append(seekTip);
          }
          const trackRect = track.getBoundingClientRect();
          const playerRect = player.getBoundingClientRect();
          if (!trackRect.width || !playerRect.width) return;
          const progress = Math.max(0, Math.min(1, (event.clientX - trackRect.left) / trackRect.width));
          const seekTime = Number.isFinite(video.duration) && video.duration > 0
            ? progress * video.duration
            : (Number.isFinite(video.currentTime) ? video.currentTime : 0);
          seekTip.textContent = formatSeekTime(seekTime);
          const margin = seekTip.offsetWidth / 2 + 4;
          const left = Math.max(margin, Math.min(playerRect.width - margin, event.clientX - playerRect.left));
          seekTip.style.left = left + 'px';
          seekTip.style.top = Math.max(42, trackRect.top - playerRect.top - 26) + 'px';
          seekTip.classList.add('is-visible');
        }

        function hideSeekTip() {
          seekingPointerId = null;
          seekingPointerType = '';
          activeSeekTrack = null;
          seekTip?.classList.remove('is-visible');
        }

        document.addEventListener('pointerdown', (event) => {
          const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
          if (!target) return;
          const track = getSeekTrack(target);
          if (!track) return;
          seekingPointerId = event.pointerId;
          seekingPointerType = event.pointerType || '';
          activeSeekTrack = track;
          updateSeekTip(event, track);
        }, true);
        document.addEventListener('pointermove', (event) => {
          if (event.pointerId === seekingPointerId && activeSeekTrack) updateSeekTip(event, activeSeekTrack);
        }, true);
        document.addEventListener('pointerup', (event) => {
          if (event.pointerId === seekingPointerId && seekingPointerType !== 'touch') hideSeekTip();
        }, true);
        document.addEventListener('pointercancel', (event) => {
          if (event.pointerId === seekingPointerId && seekingPointerType !== 'touch') hideSeekTip();
        }, true);
        document.addEventListener('touchmove', (event) => {
          if (seekingPointerType !== 'touch' || !activeSeekTrack) return;
          const touch = event.touches?.[0] || event.changedTouches?.[0];
          if (touch) updateSeekTip(touch, activeSeekTrack);
        }, { capture: true, passive: true });
        document.addEventListener('touchend', () => {
          if (seekingPointerType === 'touch') hideSeekTip();
        }, true);
        document.addEventListener('touchcancel', () => {
          if (seekingPointerType === 'touch') hideSeekTip();
        }, true);

        function markUserPlaybackAction(event) {
          const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
          if (!target || !player?.contains(target)) return;
          if (usesArtPlayer && target.matches(videoSelector)) {
            // ArtPlayer shows controls on the first click and toggles playback on a second within 300 ms.
            if (event.type !== 'click') return;
            const now = performance.now();
            if (now - lastArtVideoClick <= 320) {
              event.preventDefault();
              event.stopImmediatePropagation();
              return;
            }
            lastArtVideoClick = now;
            return;
          }
          const seekControl = target.closest('.vjs-progress-control, .art-control-progress, .art-progress') ||
            (event.type === 'click' && target.closest('.art-control-rewind-10, .art-control-forward-10'));
          const toggleControl = target.closest('.vjs-play-control, .art-control-playAndPause, video.vjs-tech');
          if (!seekControl && !toggleControl) return;
          pendingUserPlaybackAction = {
            type: seekControl ? 'SEEK' : 'TOGGLE',
            expiresAt: performance.now() + (seekControl ? 10000 : 1800),
          };
        }

        document.addEventListener('pointerdown', markUserPlaybackAction, true);
        document.addEventListener('click', markUserPlaybackAction, true);

        function consumeUserPlaybackAction(type) {
          const pending = pendingUserPlaybackAction;
          if (!pending || pending.expiresAt < performance.now()) {
            pendingUserPlaybackAction = undefined;
            return false;
          }
          const matches = pending.type === 'SEEK' ? type === 'SEEK' : type === 'PLAY' || type === 'PAUSE';
          if (matches) pendingUserPlaybackAction = undefined;
          return matches;
        }

        function applyPlayback(video) {
          if (!video?.readyState || !remotePlayback) return;
          const state = remotePlayback;
          remotePlayback = undefined;
          if (state.episodeUrl !== location.pathname + location.search) return;
          // A heartbeat from the previous leader can arrive before the local seek is sent.
          const localSeek = video.seeking && pendingUserPlaybackAction?.type === 'SEEK' &&
            pendingUserPlaybackAction.expiresAt >= performance.now();
          if (state.heartbeat && (userSeekPending || localSeek)) return;
          const elapsed = state.isPlaying && Number.isFinite(state.receivedAt)
            ? Math.min(10, Math.max(0, (Date.now() - state.receivedAt) / 1000)) : 0;
          const targetTime = state.currentTime + elapsed;
          const drift = Math.abs(video.currentTime - targetTime);
          const seekThreshold = state.heartbeat ? (state.isPlaying ? 1.25 : 0.2) : 0.35;
          if (drift > seekThreshold) {
            if (pendingUserPlaybackAction?.type === 'SEEK') pendingUserPlaybackAction = undefined;
            clearTimeout(userSeekTimer);
            userSeekPending = false;
            const seekTo = Number.isFinite(video.duration) ? Math.min(targetTime, video.duration) : targetTime;
            video.currentTime = seekTo;
          }
          if (video.paused !== !state.isPlaying) {
            expectedPaused = !state.isPlaying;
            expectedPausedUntil = performance.now() + 2000;
            if (state.isPlaying) {
              video.play()?.catch(() => { if (expectedPaused === false) expectedPaused = undefined; });
            } else {
              video.pause();
            }
          }
        }

        window.watchPartyApplyPlayback = (state) => {
          remotePlayback = state;
          applyPlayback(player?.querySelector(videoSelector));
        };

        function trackPlayback(video) {
          if (trackedVideos.has(video)) return;
          trackedVideos.add(video);
          for (const type of ['play', 'pause']) {
            video.addEventListener(type, () => {
              const action = type.toUpperCase();
              if (consumeUserPlaybackAction(action)) {
                expectedPaused = undefined;
                sendPlayback(video, action, true);
                return;
              }
              if (expectedPausedUntil >= performance.now() && (type === 'pause') === expectedPaused) {
                expectedPaused = undefined;
                return;
              }
              if (expectedPausedUntil < performance.now()) expectedPaused = undefined;
            });
          }
          video.addEventListener('seeked', () => {
            if (consumeUserPlaybackAction('SEEK')) userSeekPending = true;
            if (userSeekPending) {
              clearTimeout(userSeekTimer);
              userSeekTimer = setTimeout(() => {
                userSeekPending = false;
                if (!video.seeking && video === player?.querySelector(videoSelector)) sendPlayback(video, 'SEEK', true);
              }, 220);
            }
          });
          video.addEventListener('loadedmetadata', () => applyPlayback(video));
          video.addEventListener('ended', () => {
            setTimeout(reportEpisodeChange, 0);
            setTimeout(reportEpisodeChange, 500);
          });
        }
        setInterval(() => {
          const video = player?.querySelector(videoSelector);
          if (video?.readyState && !video.seeking) sendPlayback(video, 'HEARTBEAT');
        }, 3000);
        let lastFullscreenRequest = -Infinity;
        const embedStatus = document.createElement('div');
        embedStatus.className = 'watch-party-embed-status';
        embedStatus.textContent = 'Nguồn nhúng không đồng bộ phát, dừng và tua';

        function clearPlayer() {
          lastArtVideoClick = -Infinity;
          hideSeekTip();
          seekTip?.remove();
          seekTip = undefined;
          player?.removeAttribute(marker);
          player?.removeAttribute('data-watch-party-vieflix');
          chatButton?.remove();
          previewList.remove();
          embedStatus.remove();
          player = chatButton = unreadBadge = undefined;
        }

        function updatePreviews() {
          for (const [id, item] of previewItems) {
            if (previews.some((message) => message.id === id)) continue;
            clearTimeout(item.timer);
            item.node.remove();
            previewItems.delete(id);
          }
          if (!player) return;
          if (previewList.parentElement !== player) player.append(previewList);
          previewList.style.visibility = landscapeMode && !chatOpen ? 'visible' : 'hidden';
          for (const { id, content, expiresAt, attachment, emojiOnly } of previews) {
            if (previewItems.has(id)) continue;
            const remaining = Math.max(0, expiresAt - Date.now());
            const node = document.createElement('div');
            node.className = 'watch-party-preview';
            if (attachment?.type === 'gif' && (attachment.previewUrl || attachment.url)) {
              const image = document.createElement('img');
              image.src = attachment.previewUrl || attachment.url;
              image.alt = attachment.title || 'GIF';
              if (attachment.width > 0 && attachment.height > 0) {
                image.style.aspectRatio = attachment.width + ' / ' + attachment.height;
              }
              node.append(image);
            } else {
              node.textContent = content;
              if (emojiOnly) node.classList.add('watch-party-preview-emoji');
            }
            node.style.animationDelay = '-' + (5000 - remaining) + 'ms';
            if (remaining) previewList.append(node);
            const timer = setTimeout(() => {
              node.remove();
              window.ReactNativeWebView.postMessage('party-preview-ended:' + id);
            }, remaining);
            previewItems.set(id, { node, timer });
          }
        }

        function setIcon(button, name) {
          const namespace = 'http://www.w3.org/2000/svg';
          const svg = document.createElementNS(namespace, 'svg');
          svg.setAttribute('viewBox', '0 0 24 24');
          svg.setAttribute('aria-hidden', 'true');
          const path = document.createElementNS(namespace, 'path');
          path.setAttribute('d', icons[name]);
          path.setAttribute('fill', 'none');
          path.setAttribute('stroke', 'currentColor');
          path.setAttribute('stroke-width', '1.8');
          path.setAttribute('stroke-linecap', 'round');
          path.setAttribute('stroke-linejoin', 'round');
          svg.append(path);
          button.replaceChildren(svg);
        }

        function updateChatButton() {
          if (!player || !landscapeMode) {
            chatButton?.remove();
            chatButton = unreadBadge = undefined;
            return;
          }
          if (chatButton?.parentElement !== player) {
            chatButton?.remove();
            chatButton = document.createElement('button');
            chatButton.type = 'button';
            chatButton.className = 'vjs-button watch-party-control';
            unreadBadge = document.createElement('span');
            unreadBadge.className = 'watch-party-unread';
            unreadBadge.setAttribute('aria-hidden', 'true');
            chatButton.addEventListener('click', (event) => {
              event.stopPropagation();
              window.ReactNativeWebView.postMessage('party-toggle-chat');
            });
            player.append(chatButton);
          }
          const icon = chatOpen ? 'chatOff' : 'chat';
          if (chatButton.dataset.icon !== icon) {
            chatButton.dataset.icon = icon;
            setIcon(chatButton, icon);
            chatButton.append(unreadBadge);
          }
          const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);
          if (unreadBadge.textContent !== badgeLabel) unreadBadge.textContent = badgeLabel;
          unreadBadge.hidden = unreadCount === 0;
          chatButton.setAttribute('aria-expanded', String(chatOpen));
          chatButton.title = chatOpen ? 'Ẩn chat' : 'Mở chat';
          chatButton.setAttribute('aria-label', chatButton.title + (unreadCount ? ', ' + unreadCount + ' tin chưa đọc' : ''));
        }

        function connectFullscreen(target) {
          const instance = target.player;
          if (!instance?.requestFullscreen || configuredPlayers.has(instance)) return;
          instance.requestFullscreen = () => {
            requestPartyFullscreen();
            return Promise.resolve();
          };
          configuredPlayers.add(instance);
        }

        function requestPartyFullscreen() {
          const now = performance.now();
          // A mobile tap can be followed by a click for the same gesture.
          if (now - lastFullscreenRequest < 700) return;
          lastFullscreenRequest = now;
          window.ReactNativeWebView.postMessage(landscapeMode ? 'party-collapse' : 'party-expand');
        }

        if (usesArtPlayer) {
          document.addEventListener('click', (event) => {
            const button = event.target.closest?.(artFullscreenSelector);
            if (!button || !player?.contains(button)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            requestPartyFullscreen();
          }, true);
        }

        function updateFullscreenButton(target) {
          const mode = landscapeMode ? 'exit' : 'enter';
          if (usesArtPlayer) {
            const label = landscapeMode ? 'Thoát toàn màn hình' : 'Toàn màn hình';
            for (const control of target.querySelectorAll(artFullscreenSelector)) {
              if (control.dataset.watchPartyFullscreen !== mode) control.dataset.watchPartyFullscreen = mode;
              if (control.getAttribute('aria-label') !== label) control.setAttribute('aria-label', label);
            }
            return;
          }

          const button = target.querySelector('.vjs-fullscreen-control');
          if (!button || button.dataset.watchPartyFullscreen === mode) return;
          button.dataset.watchPartyFullscreen = mode;

          const control = target.player?.getChild?.('controlBar')?.getChild?.('fullscreenToggle');
          if (control?.controlText) {
            control.controlText(landscapeMode ? 'Exit Fullscreen' : 'Fullscreen');
            control.setIcon?.('fullscreen-' + mode);
          } else {
            const label = landscapeMode ? 'Thu nhỏ' : 'Toàn màn hình';
            button.title = label;
            const text = button.querySelector('.vjs-control-text');
            if (text) text.textContent = label;
          }
        }

        function findPlayer() {
          const video = document.querySelector(playerSelector + ' ' + videoSelector);
          const embed = !video && embedSelector ? document.querySelector(embedSelector) : null;
          const target = video?.closest(playerSelector) || embed?.parentElement;
          if (!target) {
            if (player) {
              clearPlayer();
              window.ReactNativeWebView.postMessage('party-player-missing');
            }
            return;
          }
          if (video) trackPlayback(video);
          if (!target.hasAttribute('data-watch-party-skin')) target.setAttribute('data-watch-party-skin', '');
          target.toggleAttribute('data-watch-party-gif-picker', gifPickerOpen);
          if (!usesArtPlayer) connectFullscreen(target);
          updateFullscreenButton(target);
          if (target === player) {
            updateChatButton();
            updatePreviews();
            return;
          }
          clearPlayer();
          player = target;
          player.setAttribute(marker, '');
          if (usesArtPlayer) player.setAttribute('data-watch-party-vieflix', '');
          if (embed) player.append(embedStatus);
          applyPlayback(video);
          updateChatButton();
          updatePreviews();
          window.ReactNativeWebView.postMessage('party-player-ready');
        }

        window.watchPartySetPlayerOnly = (isLandscape, showChat, pendingMessages, incomingPreviews, showGifPicker) => {
          landscapeMode = isLandscape;
          chatOpen = showChat;
          gifPickerOpen = showGifPicker;
          unreadCount = pendingMessages;
          previews = incomingPreviews;
          if (!style.isConnected) document.head.append(style);
          findPlayer();
        };

        const observer = new MutationObserver(() => {
          if (frame !== undefined) return;
          frame = requestAnimationFrame(() => {
            frame = undefined;
            findPlayer();
          });
        });
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      }

      window.watchPartySetPlayerOnly(${landscape}, ${chatVisible}, ${unread}, ${JSON.stringify(previewData)}, ${gifPickerVisible});
    })();
    true;
  `;
}

