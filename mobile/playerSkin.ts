import { palettes } from './theme';

const colors = palettes.dark;

export const playerIcons = {
  chat: 'M20 11.5a8 8 0 0 1-8 8H5l1.4-3.1A8 8 0 1 1 20 11.5Z',
  chatOff: 'M4 4l16 16M10 3.8a8 8 0 0 1 9.6 10.3M17 17.8a8 8 0 0 1-5 1.7H5l1.4-3.1a8 8 0 0 1-.3-9.8',
};

export const playerSkin = `
  [data-watch-party-skin] :is(.art-notice, .art-state, .art-progress-tip, .vjs-mouse-display, .vjs-time-tooltip, media-status-indicator, media-seek-indicator) {
    display: none !important;
  }
  [data-watch-party-skin] > .watch-party-seek-tip {
    position: absolute;
    z-index: 2147483647;
    padding: 4px 7px;
    border-radius: 9px;
    background: rgba(18,18,18,.92);
    color: white;
    font: 600 12px/1.2 system-ui, sans-serif;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    visibility: hidden;
    transform: translate(-50%, -100%);
    transition: opacity .1s, visibility .1s;
  }
  [data-watch-party-skin] > .watch-party-seek-tip.is-visible { opacity: 1; visibility: visible; }
  [data-watch-party-skin] > .watch-party-previews {
    position: absolute;
    inset: 58px 22px 40px auto;
    z-index: 5;
    max-width: 45%;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
    overflow: hidden;
    pointer-events: none;
  }
  .watch-party-preview {
    flex: none;
    padding: 5px 10px;
    border: 0;
    border-radius: 9px;
    background: rgba(135, 135, 135, .24);
    backdrop-filter: blur(7px) saturate(120%);
    color: white;
    text-shadow: 0 1px 3px rgba(0, 0, 0, .75);
    font: 500 13px/1.4 system-ui, sans-serif;
    text-align: right;
    overflow-wrap: anywhere;
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    animation: watch-party-preview-life 5s both;
  }
  .watch-party-preview:has(img) {
    display: block;
    padding: 4px;
    border: 0;
    border-radius: 0;
    background: transparent;
    backdrop-filter: none;
    box-shadow: none;
  }
  .watch-party-preview-emoji {
    display: block;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    backdrop-filter: none;
    box-shadow: none;
    color: white;
    font-size: 30px;
    line-height: 1.2;
    text-shadow: none;
    overflow: visible;
    -webkit-line-clamp: unset;
  }
  .watch-party-preview img {
    display: block;
    width: auto;
    height: auto;
    max-width: min(220px, 40vw);
    max-height: 120px;
    border-radius: 6px;
    object-fit: contain;
  }
  @keyframes watch-party-preview-life {
    0% { opacity: 0; transform: translateX(8px); animation-timing-function: ease-out; }
    6%, 91% { opacity: 1; transform: translateX(0); animation-timing-function: ease-in-out; }
    100% { opacity: 0; transform: translateX(5px); }
  }
  @media (prefers-reduced-motion: reduce) {
    .watch-party-preview { animation: none; }
  }
  .video-js[data-watch-party-skin] {
    color: ${colors.text};
    background: #000;
    font-family: system-ui, sans-serif;
    font-size: 11px;
  }
  [data-watch-party-skin] .vjs-control-bar {
    align-items: center;
    height: 38px;
    padding: 0 6px;
    box-sizing: border-box;
    background: ${colors.panel};
    box-shadow: 0 -10px 32px rgba(0,0,0,.4);
  }
  [data-watch-party-skin] .vjs-control-bar > :is(.vjs-button, .vjs-menu-button),
  [data-watch-party-skin] .vjs-control-bar .vjs-mute-control {
    width: 35px;
    min-width: 35px;
    height: 38px;
  }
  [data-watch-party-skin] .vjs-control-bar .vjs-button > .vjs-icon-placeholder::before {
    font-size: 17px;
    line-height: 38px;
  }
  [data-watch-party-skin] .vjs-control-bar .vjs-svg-icon svg { width: 17px; height: 17px; }
  [data-watch-party-skin] .vjs-control-bar .vjs-playback-rate-value { font-size: 12px; line-height: 38px; }
  [data-watch-party-skin] .vjs-fullscreen-control[data-watch-party-fullscreen="exit"] .vjs-icon-placeholder:not(.vjs-svg-icon)::before {
    content: '\\f109';
  }
  [data-watch-party-skin] .vjs-control-bar > .vjs-time-control {
    color: ${colors.muted};
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    line-height: 38px;
    padding-inline: 3px;
    min-width: 0;
  }
  [data-watch-party-skin] .vjs-control-bar > .vjs-remaining-time {
    margin-inline-start: auto;
  }
  [data-watch-party-skin] .vjs-control-bar .vjs-progress-control {
    position: absolute;
    inset: auto 0 100%;
    width: 100%;
    height: 16px;
    padding-inline: 10px;
    box-sizing: border-box;
  }
  [data-watch-party-skin] .vjs-progress-control .vjs-progress-holder {
    margin: 0;
    height: 4px;
    border-radius: 99px;
    background: ${colors.selected};
  }
  [data-watch-party-skin] .vjs-progress-holder .vjs-play-progress {
    border-radius: 99px;
    background-color: transparent;
    background-image: linear-gradient(90deg, #8c39ac 0%, #6846bd 53%, #4b54b9 100%);
  }
  [data-watch-party-skin] .vjs-volume-level { background: ${colors.accent}; }
  [data-watch-party-skin] .vjs-play-progress::before { color: #8c39ac; }
  [data-watch-party-skin] .vjs-time-tooltip { font-size: 10px; padding: 2px 4px; }
  [data-watch-party-skin] .vjs-load-progress,
  [data-watch-party-skin] .vjs-load-progress div { background: rgba(255,255,255,.22); }
  [data-watch-party-skin] .vjs-menu .vjs-menu-content,
  [data-watch-party-skin] .vjs-subtitle-panel,
  [data-watch-party-skin] .vjs-modal-dialog {
    background: ${colors.panel};
    color: ${colors.text};
  }
  [data-watch-party-skin] .vjs-subtitle-panel { max-width: calc(100% - 16px); }
  [data-watch-party-skin] :is(.vjs-menu .vjs-menu-content li, .vjs-sp-tab, .vjs-sp-select, .vjs-sp-filter-row) {
    font-size: 12px;
  }
  [data-watch-party-skin] .vjs-menu li.vjs-selected,
  [data-watch-party-skin] .vjs-menu li:hover { background: ${colors.selected}; color: ${colors.text}; }
  [data-watch-party-skin] .vjs-title-bar { background: linear-gradient(${colors.screen}, transparent); padding: 8px 10px; }
  [data-watch-party-skin] .vjs-title-bar-title { font-size: 16px; line-height: 1.25; }
  [data-watch-party-skin] .vjs-title-bar-description { font-size: 12px; line-height: 1.3; }
  [data-watch-party-skin] > .watch-party-control {
    position: absolute;
    inset: 50% 22px auto auto;
    z-index: 5;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    transform: translateY(-50%);
    border: 0;
    padding: 0;
    background: transparent;
    color: ${colors.text};
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: opacity .1s, visibility .1s;
  }
  [data-watch-party-skin]:is(.vjs-has-started, .vjs-audio-only-mode, :has(.vjs-control-bar.vjs-lock-showing)) > .watch-party-control {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
  }
  [data-watch-party-skin].vjs-has-started.vjs-user-inactive.vjs-playing:not(.vjs-audio, .vjs-audio-only-mode) > .watch-party-control {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: opacity 1s, visibility 1s;
  }
  [data-watch-party-skin]:is(.vjs-controls-disabled, .vjs-using-native-controls, .vjs-error) > .watch-party-control {
    display: none;
  }
  [data-watch-party-skin]:has(.watch-party-control) .vjs-title-bar { padding-inline-end: 48px; }
  [data-watch-party-skin] .watch-party-control svg {
    display: block;
    width: 23px;
    height: 23px;
    filter: drop-shadow(0 1px 2px #000);
    pointer-events: none;
  }
  [data-watch-party-skin] .watch-party-unread {
    position: absolute;
    inset: 2px 2px auto auto;
    min-width: 15px;
    padding: 0 3px;
    border-radius: 99px;
    background: ${colors.unread};
    color: ${colors.text};
    box-shadow: 0 0 0 1px ${colors.panel};
    font: 700 9px/15px system-ui, sans-serif;
    text-align: center;
    pointer-events: none;
  }
  @media (max-width: 430px) {
    [data-watch-party-skin] .vjs-control-bar > .vjs-time-divider,
    [data-watch-party-skin] .vjs-control-bar > .vjs-duration { display: none; }
    [data-watch-party-skin] .vjs-control-bar { padding-inline: 4px; }
  }
`;
