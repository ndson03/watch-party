import { StatusBar } from 'expo-status-bar';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { lockAsync, OrientationLock, unlockAsync } from 'expo-screen-orientation';
import { Accelerometer } from 'expo-sensors';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, type ReactNode, type Ref, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, BackHandler, Dimensions, Easing, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, type StyleProp, StyleSheet, Text, TextInput, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Image } from 'expo-image';
import * as SecureStore from 'expo-secure-store';
import { playerPageScript } from './playerPage';
import { LoadingIndicator } from './LoadingIndicator';
import { PullRefreshIndicator } from './PullRefreshIndicator';
import { ChatBubbleGradient, ChatGradientCell, ChatGradientViewport } from './ChatBubbleGradient';
import { browsePullPrefix, createVieFlixBrowserScript, createVieFlixPageScript, createVieFlixSource, getPlaybackSource, vieFlixRedirect } from './videoSources';
import { ThemeProvider, useTheme, type ThemeColors } from './theme';
import { usePartyChat } from './usePartyChat';
import { useAppUpdate } from './useAppUpdate';
import { AppUpdateDialog, PartyDialogProvider, PartyLobby, PartyProfile, shareRoom, usePartyAccount, usePartyDialog } from './PartyAccount';
import { partyRequest, roomCodePattern, type GifAttachment, type RoomEvent, type VieFlixConfig } from './partyApi';
import { isEmojiOnlyMessage } from './chatUtils';

const tabs = ['Browser', 'Party', 'Profile'] as const;
const chatTabs = [
  { kind: 'chat', label: 'Tin nhắn', icon: 'message-circle' },
  { kind: 'activity', label: 'Nhật ký', icon: 'list' },
] as const;
const defaultQuickMessages = [':)))', '😂', '👍'];
const previousDefaultQuickMessages = [':)))', 'haha', '😂', '❤️', '👍', '😮'];
const gifCategories = [
  { id: 'trending', label: 'Trending', icon: 'trending-up', query: '' },
  { id: 'laugh', label: 'Cười', icon: 'smile', query: 'funny' },
  { id: 'love', label: 'Tim', icon: 'heart', query: 'love' },
  { id: 'sad', label: 'Buồn', icon: 'frown', query: 'sad' },
  { id: 'hello', label: 'Chào', materialIcon: 'hand-wave-outline', query: 'hello' },
  { id: 'angry', label: 'Giận', materialIcon: 'emoticon-angry-outline', query: 'angry' },
  { id: 'like', label: 'Like', icon: 'thumbs-up', query: 'thumbs up' },
] as const;
type GifCategory = (typeof gifCategories)[number]['id'];
type GiphySearchResult = { gifs: GifAttachment[]; nextOffset: number; hasMore: boolean };
type CachedGifResults = GiphySearchResult & { cachedAt: number };
const dockPadding = 5;
const dockTabHeight = 42;
const dockIconSize = 23;
const dockIndicatorInset = 3;
const dockBottomGap = 6;
const dockClearance = dockTabHeight + 2 * dockPadding + dockBottomGap + 8;
const chatSendWidth = 44;
const composerControlHeight = 34;
const composerVerticalInset = 4;
const composerLineHeight = 20;
const composerVerticalPadding = 4;
const reactionOptions = ['👍', '👌', '🤣', '😮', '😢', '🔥'];
const reactionOptionWidth = 30;
const reactionPickerGap = 2;
const reactionPickerPadding = 4;
const reactionPickerWidth = reactionOptions.length * reactionOptionWidth
  + (reactionOptions.length - 1) * reactionPickerGap + 2 * reactionPickerPadding;
const reactionPickerHeight = 40;
type Tab = (typeof tabs)[number];
const tabIcons: Record<Exclude<Tab, 'Party'>, keyof typeof Feather.glyphMap> = { Browser: 'compass', Profile: 'user' };
const tabLabels: Record<Tab, string> = { Browser: 'Duyệt phim', Party: 'Xem chung', Profile: 'Hồ sơ' };

function gifResultsCacheKey(platform: string, trending: boolean, query: string) {
  return trending ? `${platform}:trending` : query.trim() ? `${platform}:search:${query.trim().toLocaleLowerCase()}` : '';
}

function ChatPane({ children, style, visible, animatedProgress, onTouchStart, paneRef }: {
  children: ReactNode;
  style: StyleProp<ViewStyle>;
  visible: boolean;
  animatedProgress?: Animated.Value;
  onTouchStart?: () => void;
  paneRef: Ref<ComponentRef<typeof Animated.View>>;
}) {
  return (
    <Animated.View
      ref={paneRef}
      collapsable={false}
      style={animatedProgress ? [style, {
        opacity: animatedProgress,
        transform: [{ translateX: animatedProgress.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }],
      }] : style}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      onTouchStart={onTouchStart}
    >
      {children}
    </Animated.View>
  );
}

function AnimatedReactionBar({ children, style }: { children: ReactNode; style: StyleProp<ViewStyle> }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(progress, { toValue: 1, tension: 190, friction: 17, useNativeDriver: true }).start();
    return () => progress.stopAnimation();
  }, [progress]);
  return (
    <Animated.View onTouchStart={(event) => event.stopPropagation()} style={[style, {
      opacity: progress,
      transform: [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [7, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
      ],
    }]}>
      {children}
    </Animated.View>
  );
}

function AnimatedStaggeredItem({ children, index }: { children: ReactNode; index: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: 130, delay: index * 35, useNativeDriver: true }).start();
    return () => progress.stopAnimation();
  }, [index, progress]);
  return (
    <Animated.View onTouchStart={(event) => event.stopPropagation()} style={{ opacity: progress, transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-9, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

function PageLoadError({ description, retry, styles }: {
  description: string;
  retry: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.error}>
      <Text style={styles.heading}>Không tải được trang</Text>
      <Text style={styles.hint}>{description}</Text>
      <Pressable accessibilityRole="button" style={styles.retry} onPress={retry}>
        <Text style={styles.label}>Thử lại</Text>
      </Pressable>
    </View>
  );
}

function PlayerLoadingPlaceholder({ styles }: { styles: ReturnType<typeof createStyles> }) {
  const { colors } = useTheme();
  return (
    <View style={styles.playerPlaceholder} accessibilityLabel="Đang tải trình phát">
      <View style={styles.playerPlaceholderIcon}><Feather name="film" size={27} color={colors.muted} /></View>
    </View>
  );
}

function WatchParty() {
  const { colors, mode } = useTheme();
  const { showDialog } = usePartyDialog();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const browserView = useRef<WebView<unknown>>(null);
  const [browserPull] = useState(() => new Animated.Value(0));
  const [browserLoadPhase, setBrowserLoadPhase] = useState<'loading' | 'refreshing' | 'settled' | 'timeout'>('loading');
  const browserLoading = browserLoadPhase === 'loading';
  const browserRefreshing = browserLoadPhase === 'refreshing';
  const browserBusy = browserLoading || browserRefreshing;
  const partyView = useRef<WebView<unknown>>(null);
  const requestedPartyUrl = useRef<string | undefined>(undefined);
  const browserCanGoBack = useRef(false);
  const chatList = useRef<FlatList<RoomEvent>>(null);
  const [chatScrollY] = useState(() => new Animated.Value(0));
  const [chatViewportHeight, setChatViewportHeight] = useState(0);
  const chatGradient = useMemo(() => ({ height: chatViewportHeight, scrollY: chatScrollY }), [chatViewportHeight, chatScrollY]);
  const trackChatScroll = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y: chatScrollY } } }], { useNativeDriver: true }),
    [chatScrollY],
  );
  const chatPane = useRef<ComponentRef<typeof Animated.View>>(null);
  const messageAnchors = useRef(new Map<string, ComponentRef<typeof Pressable>>());
  const contentBounds = useRef<ComponentRef<typeof View>>(null);
  const { tab: requestedTab, room: invitedRoom } = useLocalSearchParams<{ tab?: string; room?: string }>();
  const tab = tabs.find((name) => name === requestedTab) ?? 'Browser';
  const tabIndex = tabs.indexOf(tab);
  const [tabPosition] = useState(() => new Animated.Value(tabIndex));
  const account = usePartyAccount();
  const [vieFlixConfig, setVieFlixConfig] = useState<CachedVieFlixConfig>(readVieFlixConfig);
  const latestVieFlixConfig = useRef(vieFlixConfig);
  const receivedServerConfig = useRef(false);
  const saveVieFlixConfig = useCallback((config: CachedVieFlixConfig) => {
    latestVieFlixConfig.current = config;
    setVieFlixConfig(config);
    void SecureStore.setItemAsync(vieFlixCacheKey, JSON.stringify(config)).catch(() => {});
  }, []);
  const applyVieFlixConfig = useCallback((config: VieFlixConfig) => {
    const current = latestVieFlixConfig.current;
    if (receivedServerConfig.current && config.revision <= current.revision) return;
    receivedServerConfig.current = true;
    if (current.domain === config.domain && current.revision === config.revision && JSON.stringify(current.previousDomains) === JSON.stringify(config.previousDomains)) return;
    if (config.domain !== current.domain) {
      browserCanGoBack.current = false;
      setBrowserLoadPhase('loading');
    }
    saveVieFlixConfig(config.domain === current.domain ? { ...config, resolvedDomain: current.resolvedDomain } : config);
  }, [saveVieFlixConfig]);
  const { domain, resolvedDomain } = vieFlixConfig;
  const vieFlix = useMemo(() => createVieFlixSource(domain, resolvedDomain), [domain, resolvedDomain]);

  function handleVieFlixLoad(requested: string, loaded: string, title: string) {
    if (vieFlix.siteUrlPattern.test(loaded)) return;
    const target = vieFlixRedirect(requested, loaded, title);
    const current = latestVieFlixConfig.current;
    if (!target || current.domain !== domain || current.resolvedDomain !== resolvedDomain) return;
    browserCanGoBack.current = false;
    setBrowserLoadPhase('loading');
    saveVieFlixConfig({ ...current, resolvedDomain: target });
  }
  const vieFlixPageScript = useMemo(() => createVieFlixPageScript(vieFlix), [vieFlix]);
  const vieFlixBrowserScript = useMemo(() => createVieFlixBrowserScript(vieFlix), [vieFlix]);

  const startupConfigRequest = useRef<Promise<VieFlixConfig> | null>(null);
  useEffect(() => {
    let active = true;
    startupConfigRequest.current ??= partyRequest<VieFlixConfig>('/config/vieflix');
    void startupConfigRequest.current.then((config) => {
      if (active) applyVieFlixConfig(config);
    }).catch(() => {
      // Keep the cached domain for this session.
    });
    return () => { active = false; };
  }, [applyVieFlixConfig]);

  const [quickMessages, setQuickMessages] = useState(defaultQuickMessages);
  const [loadedQuickMessageKey, setLoadedQuickMessageKey] = useState<string>();
  const quickMessageStorageKey = account.session ? `watch-party-quick-messages-${account.session.account.id}` : undefined;
  const [roomId, setRoomId] = useState<string>();
  const appUpdate = useAppUpdate(Boolean(roomId));
  const [pendingPlayUrl, setPendingPlayUrl] = useState<string>();
  const pendingPlayUserAction = useRef(false);
  const [draft, setDraft] = useState('');
  const [draftContentHeight, setDraftContentHeight] = useState(0);
  const hasDraft = Boolean(draft.trim());
  const [sendButtonProgress] = useState(() => new Animated.Value(0));
  const [quickMessagesOpen, setQuickMessagesOpen] = useState(false);
  const [gifPickerVisible, setGifPickerVisible] = useState(false);
  const [gifQuery, setGifQuery] = useState('');
  const [gifCategory, setGifCategory] = useState<GifCategory | null>('trending');
  const [gifSearchOpen, setGifSearchOpen] = useState(false);
  const gifCategoryQuery = gifCategory ? gifCategories.find(({ id }) => id === gifCategory)?.query ?? '' : '';
  const gifRequestQuery = (gifCategory && !gifSearchOpen ? gifCategoryQuery : gifQuery).trim();
  const gifTrendingRequest = !gifSearchOpen && gifCategory === 'trending' && !gifQuery.trim();
  const gifPlatform = Platform.OS === 'ios' ? 'ios' : 'android';
  const activeGifCacheKey = gifResultsCacheKey(gifPlatform, gifTrendingRequest, gifRequestQuery);
  const [gifResults, setGifResults] = useState<GifAttachment[]>([]);
  const gifResultsCache = useRef(new Map<string, CachedGifResults>());
  const [gifLoading, setGifLoading] = useState(false);
  const [gifLoadingMore, setGifLoadingMore] = useState(false);
  const [gifHasMore, setGifHasMore] = useState(false);
  const gifOffset = useRef(0);
  const gifPageRequest = useRef(false);
  const gifSearchVersion = useRef(0);
  const [gifError, setGifError] = useState('');
  const [gifModalBaseHeight, setGifModalBaseHeight] = useState(0);
  function restoreGifResultsFromCache(key: string) {
    const cached = key ? gifResultsCache.current.get(key) : undefined;
    setGifResults(cached?.gifs ?? []);
    gifOffset.current = cached?.nextOffset ?? 0;
    setGifHasMore(cached?.hasMore ?? false);
    setGifLoadingMore(false);
    return cached;
  }
  const [portraitChatTab, setChatTab] = useState<(typeof chatTabs)[number]['kind']>('chat');
  const [chatTabIndicator] = useState(() => new Animated.Value(0));
  const [reactionPicker, setReactionPicker] = useState<{ messageId: string; left: number; top: number }>();
  const [landscapeChat, setLandscapeChat] = useState<'closed' | 'open' | 'closing'>('closed');
  const [chatTransitionProgress] = useState(() => new Animated.Value(0));
  const chatOpen = landscapeChat === 'open';
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const [keyboardTop, setKeyboardTop] = useState(() => Keyboard.metrics()?.screenY);
  const [contentHeight, setContentHeight] = useState(0);
  const stableContentHeight = useRef(0);
  const [keyboardOverlap, setKeyboardOverlap] = useState(0);
  const [playerReady, setPlayerReady] = useState(false);
  const [playerTimedOut, setPlayerTimedOut] = useState(false);
  const [playerAttempt, setPlayerAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [requestedLandscape, setRequestedLandscape] = useState<boolean>();
  const changingOrientation = useRef(false);
  const { width, fontScale } = useWindowDimensions();
  const composerLineScreenHeight = Math.ceil(composerLineHeight * fontScale);
  const composerMinHeight = composerLineScreenHeight + composerVerticalPadding * 2;
  const composerMaxHeight = composerLineScreenHeight * 3 + composerVerticalPadding * 2;
  const composerInputHeight = draft.length
    ? Math.max(composerMinHeight, Math.min(composerMaxHeight, draftContentHeight))
    : composerMinHeight;
  const insets = useSafeAreaInsets();
  const screen = Dimensions.get('screen');
  const landscape = screen.width > screen.height;
  const chatTab = landscape ? 'chat' : portraitChatTab;
  const showChatMessages = chatTab === 'chat';
  useEffect(() => {
    Animated.spring(chatTabIndicator, { toValue: chatTab === 'activity' ? 1 : 0, tension: 220, friction: 22, useNativeDriver: true }).start();
  }, [chatTab, chatTabIndicator]);
  const party = tab === 'Party';
  useEffect(() => {
    if (tab !== 'Browser' || browserBusy) browserPull.setValue(0);
  }, [tab, browserBusy, browserPull]);
  const { messages, unread, previews, readReceipts, typingUsers, presence, connected, historyLoaded, error: roomError, send, sendGif, sendReaction, sendTyping, dismissPreview, playback, sourceVersion, sendPlayback, selectedSource, selectEpisode: sendEpisode, leaveRoom, retryJoinRoom } = usePartyChat(roomId, account.session?.token, showChatMessages && party && Boolean(roomId) && (!landscape || chatOpen || !playerReady), account.session?.account.id, account.session?.account.nickname);
  const messagePositions = useMemo(() => new Map(messages.map((message, index) => [message.id, index])), [messages]);
  const newestFirstMessages = useMemo(
    () => messages.filter((message) => message.kind === chatTab).reverse(),
    [messages, chatTab],
  );
  const [loadedGifIds, setLoadedGifIds] = useState<Set<string>>(() => new Set());
  const gifMessagesToLoad = useMemo(
    () => newestFirstMessages.filter((message) => message.attachment?.type === 'gif' && !loadedGifIds.has(message.id)),
    [newestFirstMessages, loadedGifIds],
  );
  const selectEpisode = useCallback((url: string, userAction: boolean) => {
    sendEpisode(vieFlix.toServerUrl(url), userAction);
  }, [sendEpisode, vieFlix]);
  const newestFirstIndexById = useMemo(
    () => new Map(newestFirstMessages.map((message, index) => [message.id, index])),
    [newestFirstMessages],
  );
  const lastOwnMessageId = useMemo(() => [...messages].reverse().find((message) => message.kind === 'chat' && message.accountId === account.session?.account.id)?.id,
    [messages, account.session?.account.id]);
  const currentEpisodeUrl = selectedSource?.replace(/^https:\/\/(?:www\.)?([^/]+)\//, (origin, domain: string) =>
    domain === vieFlixConfig.domain || vieFlixConfig.previousDomains.includes(domain) ? vieFlix.home : origin);
  const playbackSource = currentEpisodeUrl ? getPlaybackSource(currentEpisodeUrl, vieFlix) : undefined;
  const partyUrl = playbackSource ? currentEpisodeUrl : undefined;
  const inPlayback = party && Boolean(partyUrl);
  const expanded = inPlayback && landscape;
  const chatVisible = party && Boolean(roomId) && (!expanded || chatOpen);
  const chatPaneVisible = chatVisible || (expanded && landscapeChat === 'closing');
  useLayoutEffect(() => {
    if (chatPaneVisible) chatScrollY.setValue(0);
  }, [roomId, chatTab, chatPaneVisible, chatScrollY]);
  const typingInChat = showChatMessages && chatPaneVisible && keyboardVisible;
  const keepLandscapePlayerFrame = expanded && gifPickerVisible && gifSearchOpen && keyboardVisible && stableContentHeight.current > 0;
  const showDock = !expanded && !keyboardVisible;
  const dockInset = showDock ? dockClearance : 0;
  const landscapeChatWidth = Math.max(220, width * 0.35);
  const dockWidth = Math.max(0, Math.min(250, width - insets.left - insets.right - 56));
  const tabWidth = (dockWidth - dockPadding * 2) / tabs.length;
  const [gifResultsWidth, setGifResultsWidth] = useState(0);
  const gifRowHeight = 126;
  const gifRows = useMemo(() => {
    if (!gifResultsWidth) return [];
    const rows: { gif: GifAttachment; width: number; height: number; aspect: number }[][] = [];
    let row: { gif: GifAttachment; width: number; height: number; aspect: number }[] = [];
    let aspectSum = 0;
    const targetHeight = gifRowHeight;
    const gap = 6;
    const flushRow = (justify: boolean) => {
      if (!row.length) return;
      const availableWidth = gifResultsWidth - gap * (row.length - 1);
      const height = justify ? availableWidth / aspectSum : targetHeight;
      rows.push(row.map((item) => ({ ...item, width: item.aspect * height, height })));
      row = [];
      aspectSum = 0;
    };
    for (const gif of gifResults) {
      const width = gif.previewWidth || gif.width;
      const height = gif.previewHeight || gif.height;
      const aspect = width > 0 && height > 0 ? width / height : 1.5;
      const nextCount = row.length + 1;
      const nextAspectSum = aspectSum + aspect;
      const nextHeight = (gifResultsWidth - gap * (nextCount - 1)) / nextAspectSum;
      if (row.length && nextHeight < targetHeight * 0.78) flushRow(true);
      row.push({ gif, aspect, width: 0, height: 0 });
      aspectSum += aspect;
    }
    flushRow(false);
    return rows;
  }, [gifResults, gifResultsWidth, gifRowHeight]);
  const pageScript = playerPageScript(vieFlix, partyUrl, expanded, expanded && chatOpen, unread, previews, gifPickerVisible);

  useEffect(() => {
    if (!quickMessageStorageKey) return;
    let active = true;
    setLoadedQuickMessageKey(undefined);
    void SecureStore.getItemAsync(quickMessageStorageKey).then((stored) => {
      if (!active) return;
      if (stored) {
        try {
          const parsed: unknown = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
            const previousDefaultsMatch = previousDefaultQuickMessages.every((item, index) => parsed[index] === item);
            setQuickMessages(previousDefaultsMatch
              ? [...defaultQuickMessages, ...parsed.slice(previousDefaultQuickMessages.length)]
              : parsed);
          }
        } catch (error) {
          console.warn('Could not restore quick messages', error);
        }
      } else setQuickMessages(defaultQuickMessages);
      setLoadedQuickMessageKey(quickMessageStorageKey);
    }).catch((error) => {
      if (!active) return;
      console.warn('Could not restore quick messages', error);
      setQuickMessages(defaultQuickMessages);
      setLoadedQuickMessageKey(quickMessageStorageKey);
    });
    return () => { active = false; };
  }, [quickMessageStorageKey]);

  useEffect(() => {
    if (!quickMessageStorageKey || loadedQuickMessageKey !== quickMessageStorageKey) return;
    void SecureStore.setItemAsync(quickMessageStorageKey, JSON.stringify(quickMessages))
      .catch((error) => console.warn('Could not save quick messages', error));
  }, [loadedQuickMessageKey, quickMessageStorageKey, quickMessages]);

  useEffect(() => {
    if (!gifPickerVisible || !account.session?.token || (!gifTrendingRequest && !gifRequestQuery)) return;
    const cached = gifResultsCache.current.get(activeGifCacheKey);
    const searchVersion = ++gifSearchVersion.current;
    gifPageRequest.current = false;
    setGifError('');
    if (cached) {
      setGifResults(cached.gifs);
      gifOffset.current = cached.nextOffset;
      setGifHasMore(cached.hasMore);
    }
    if (cached && Date.now() - cached.cachedAt < 5 * 60 * 1000) {
      setGifLoading(false);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      if (!cached) setGifLoading(true);
      const path = gifTrendingRequest
        ? `/gifs/trending?platform=${gifPlatform}&offset=0`
        : `/gifs/search?q=${encodeURIComponent(gifRequestQuery)}&platform=${gifPlatform}&offset=0`;
      void partyRequest<GiphySearchResult>(path, account.session?.token)
        .then((result) => {
          if (!active || gifSearchVersion.current !== searchVersion) return;
          gifResultsCache.current.set(activeGifCacheKey, { ...result, cachedAt: Date.now() });
          setGifResults(result.gifs);
          gifOffset.current = result.nextOffset;
          setGifHasMore(result.hasMore);
        })
        .catch((error) => { if (active) setGifError((error as Error).message); })
        .finally(() => { if (active) setGifLoading(false); });
    }, 400);
    return () => { active = false; clearTimeout(timer); };
  }, [account.session?.token, activeGifCacheKey, gifPickerVisible, gifPlatform, gifRequestQuery, gifTrendingRequest]);

  const loadMoreGifs = useCallback(() => {
    if (!gifPickerVisible || !gifHasMore || gifLoading || gifPageRequest.current || !account.session?.token || (!gifTrendingRequest && !gifRequestQuery)) return;
    gifPageRequest.current = true;
    const searchVersion = gifSearchVersion.current;
    setGifLoadingMore(true);
    const offset = gifOffset.current;
    const path = gifTrendingRequest
      ? `/gifs/trending?platform=${gifPlatform}&offset=${offset}`
      : `/gifs/search?q=${encodeURIComponent(gifRequestQuery)}&platform=${gifPlatform}&offset=${offset}`;
    void partyRequest<GiphySearchResult>(path, account.session?.token)
      .then((result) => {
        if (gifSearchVersion.current !== searchVersion) return;
        const existingIds = new Set(gifResults.map((gif) => gif.id));
        const merged = [...gifResults, ...result.gifs.filter((gif) => !existingIds.has(gif.id))];
        setGifResults(merged);
        gifResultsCache.current.set(activeGifCacheKey, {
          gifs: merged, nextOffset: result.nextOffset, hasMore: result.hasMore, cachedAt: Date.now(),
        });
        gifOffset.current = result.nextOffset;
        setGifHasMore(result.hasMore);
      })
      .catch((error) => {
        if (gifSearchVersion.current === searchVersion) setGifError((error as Error).message);
      })
      .finally(() => {
        if (gifSearchVersion.current !== searchVersion) return;
        gifPageRequest.current = false;
        setGifLoadingMore(false);
      });
  }, [account.session?.token, activeGifCacheKey, gifHasMore, gifLoading, gifPickerVisible, gifPlatform, gifRequestQuery, gifResults, gifTrendingRequest]);

  function selectPartyUrl(url: string, userAction = false) {
    if (!playbackSource || getPlaybackSource(url, vieFlix) !== playbackSource || url === partyUrl || url === requestedPartyUrl.current) return;
    requestedPartyUrl.current = url;
    selectEpisode(url, userAction);
  }

  useEffect(() => {
    requestedPartyUrl.current = undefined;
  }, [roomId, partyUrl]);

  useEffect(() => {
    if (!partyUrl || playerReady || loadFailed) return;
    const timeout = setTimeout(() => setPlayerTimedOut(true), 20_000);
    return () => clearTimeout(timeout);
  }, [partyUrl, sourceVersion, playerAttempt, playerReady, loadFailed]);

  useEffect(() => {
    if (!browserBusy) return;
    const timeout = setTimeout(() => {
      setBrowserLoadPhase((phase) => phase === 'settled' ? phase : 'timeout');
    }, 20_000);
    return () => clearTimeout(timeout);
  }, [browserBusy, vieFlix]);

  useEffect(() => {
    sendButtonProgress.setValue(0);
    if (!hasDraft) return;
    const animation = Animated.timing(sendButtonProgress, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [hasDraft, sendButtonProgress]);

  useEffect(() => {
    const animation = Animated.timing(tabPosition, {
      toValue: tabIndex,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [tabIndex, tabPosition]);

  useEffect(() => {
    if (!expanded || landscapeChat === 'closed') {
      chatTransitionProgress.setValue(0);
      return;
    }
    if (landscapeChat === 'closing') Keyboard.dismiss();
    const animation = Animated.timing(chatTransitionProgress, {
      toValue: landscapeChat === 'open' ? 1 : 0,
      duration: 180,
      easing: landscapeChat === 'open' ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    animation.start(({ finished }) => {
      if (finished && landscapeChat === 'closing') {
        setLandscapeChat((state) => state === 'closing' ? 'closed' : state);
      }
    });
    return () => animation.stop();
  }, [chatTransitionProgress, expanded, landscapeChat]);

  useEffect(() => {
    if (typeof invitedRoom !== 'string' || !roomCodePattern.test(invitedRoom)) return;
    if (!account.session?.token) {
      if (requestedTab !== 'Profile') router.setParams({ tab: 'Profile' });
      return;
    }
    if (invitedRoom !== roomId) {
      setPlayerReady(false);
      setLoadFailed(false);
      setPlayerTimedOut(false);
      setDraft('');
      setLandscapeChat('closed');
      setRoomId(invitedRoom);
    }
    router.setParams({ room: undefined, tab: 'Party' });
  }, [account.session?.token, invitedRoom, requestedTab, roomId]);

  useEffect(() => {
    if (playerReady && playback) {
      partyView.current?.injectJavaScript(`window.watchPartyApplyPlayback?.(${JSON.stringify(playback)}); true;`);
    }
  }, [playback, playerReady]);

  useEffect(() => {
    if (!roomId || !pendingPlayUrl) return;
    const userAction = pendingPlayUserAction.current;
    pendingPlayUserAction.current = false;
    selectEpisode(pendingPlayUrl, userAction);
    setPendingPlayUrl(undefined);
  }, [roomId, pendingPlayUrl, selectEpisode]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (event) => {
      const { screenY, height } = event.endCoordinates;
      setKeyboardTop(Platform.OS === 'android' ? Math.min(screenY, Dimensions.get('screen').height - height) : screenY);
      setKeyboardVisible(true);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      setKeyboardTop(undefined);
      setKeyboardVisible(false);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    const view = contentBounds.current;
    if (Platform.OS !== 'android' || !keyboardVisible || keyboardTop === undefined || !view) {
      setKeyboardOverlap(0);
      return;
    }
    let active = true;
    view.measureInWindow((_x, y, _width, height) => {
      if (active) setKeyboardOverlap(Math.max(0, Math.ceil(y + height - keyboardTop)));
    });
    return () => { active = false; };
  }, [contentHeight, keyboardTop, keyboardVisible]);

  useEffect(() => {
    partyView.current?.injectJavaScript(pageScript);
  }, [pageScript]);

  useEffect(() => {
    browserView.current?.injectJavaScript(`window.watchPartySetFrozen?.(${tab !== 'Browser'}); true;`);
  }, [tab]);

  useEffect(() => {
    if (tab !== 'Browser') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const view = browserView.current;
      if (!view || !browserCanGoBack.current) return false;
      view.goBack();
      return true;
    });
    return () => subscription.remove();
  }, [tab]);

  useEffect(() => {
    if (!party) return;
    return () => {
      void unlockAsync().catch((error) => console.warn('Could not restore screen orientation', error));
    };
  }, [party]);

  useEffect(() => {
    if (!party || requestedLandscape === undefined || landscape !== requestedLandscape) return;
    let stillWatching = true;
    let subscription: ReturnType<typeof Accelerometer.addListener> | undefined;
    let matchingSamples = 0;
    let oppositeSamples = 0;
    let aligned = false;

    void Accelerometer.isAvailableAsync().then((available) => {
      if (!available || !stillWatching) return;
      Accelerometer.setUpdateInterval(150);
      subscription = Accelerometer.addListener(({ x, y }) => {
        const across = Math.abs(x);
        const upright = Math.abs(y);
        const heldLandscape = across > 0.65 && across > upright + 0.2;
        const heldPortrait = upright > 0.65 && upright > across + 0.2;
        const matches = requestedLandscape ? heldLandscape : heldPortrait;
        const opposite = requestedLandscape ? heldPortrait : heldLandscape;
        matchingSamples = matches ? matchingSamples + 1 : 0;
        if (matchingSamples >= 3) aligned = true;
        oppositeSamples = aligned && opposite ? oppositeSamples + 1 : 0;
        if (oppositeSamples < 4 || changingOrientation.current) return;

        changingOrientation.current = true;
        void unlockAsync()
          .then(() => { if (stillWatching) setRequestedLandscape(undefined); })
          .catch((error) => console.warn('Could not restore automatic rotation', error))
          .finally(() => { changingOrientation.current = false; });
      });
    }).catch((error) => console.warn('Could not detect device rotation', error));

    return () => {
      stillWatching = false;
      subscription?.remove();
    };
  }, [landscape, party, requestedLandscape]);

  function setTab(nextTab: Tab) {
    if (nextTab !== 'Party') {
      setRequestedLandscape(undefined);
    }
    router.setParams({ tab: nextTab });
  }

  const changeOrientation = useCallback(async (nextLandscape: boolean) => {
    if (!inPlayback || changingOrientation.current || landscape === nextLandscape) return;
    changingOrientation.current = true;
    try {
      await lockAsync(nextLandscape ? OrientationLock.LANDSCAPE : OrientationLock.PORTRAIT_UP);
      setRequestedLandscape(nextLandscape);
    } catch (error) {
      console.warn('Could not change screen orientation', error);
      showDialog('Không đổi được hướng màn hình', 'Hãy bật tự động xoay rồi thử lại.');
    } finally {
      changingOrientation.current = false;
    }
  }, [inPlayback, landscape, requestedLandscape, showDialog]);

  useEffect(() => {
    if (!party) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (expanded) {
        if (chatOpen) setLandscapeChat('closing');
        else void changeOrientation(false);
        return true;
      }
      setRequestedLandscape(undefined);
      router.setParams({ tab: 'Browser' });
      return true;
    });
    return () => subscription.remove();
  }, [party, expanded, chatOpen, changeOrientation]);

  function openPlaybackPage(url: string, userAction = false) {
    if (tab !== 'Browser' || getPlaybackSource(url, vieFlix) !== vieFlix) return;
    if (roomId) {
      selectEpisode(url, userAction);
    } else {
      pendingPlayUserAction.current = userAction;
      setPendingPlayUrl(url);
    }
    setTab('Party');
  }

  function switchRoom(id?: string) {
    if (id !== roomId) {
      sendTyping(false);
      setPlayerReady(false);
      setLoadFailed(false);
      setPlayerTimedOut(false);
      setDraft('');
      setLandscapeChat('closed');
      setRoomId(id);
    } else if (id && roomError) retryJoinRoom();
    if (id) setTab('Party');
  }

  function sendDraft() {
    if (!send(draft)) return;
    sendTyping(false);
    setDraft('');
    setDraftContentHeight(0);
    chatList.current?.scrollToOffset({ offset: 0, animated: false });
  }

  function selectChatTab(kind: (typeof chatTabs)[number]['kind']) {
    if (chatTab === kind) return;
    if (kind === 'activity') {
      Keyboard.dismiss();
      sendTyping(false);
      setQuickMessagesOpen(false);
      setGifPickerVisible(false);
      setReactionPicker(undefined);
    }
    setChatTab(kind);
  }

  function sendQuickMessage(message: string) {
    if (!send(message)) return;
    sendTyping(false);
    setQuickMessagesOpen(false);
    chatList.current?.scrollToOffset({ offset: 0, animated: false });
  }

  function sendGifMessage(gif: GifAttachment) {
    if (!sendGif(gif)) return;
    setGifPickerVisible(false);
    // Inverted chat lists keep the newest message at offset 0.
    chatList.current?.scrollToOffset({ offset: 0, animated: false });
  }

  function setMessageAnchor(id: string, view: ComponentRef<typeof Pressable> | null) {
    if (view) messageAnchors.current.set(id, view);
    else messageAnchors.current.delete(id);
  }

  function openReactionPicker(messageId: string, ownMessage: boolean) {
    const pane = chatPane.current;
    const anchor = messageAnchors.current.get(messageId);
    if (!pane || !anchor) return;

    pane.measureInWindow((paneX, paneY, paneWidth, paneHeight) => {
      anchor.measureInWindow((x, y, width, height) => {
        if (!width || !height || chatPane.current !== pane || messageAnchors.current.get(messageId) !== anchor) return;
        const desiredLeft = x - paneX + (ownMessage ? width - reactionPickerWidth : 0);
        const left = Math.max(4, Math.min(desiredLeft, paneWidth - reactionPickerWidth - 4));
        const top = Math.max(4, Math.min(y - paneY - reactionPickerHeight - 5, paneHeight - reactionPickerHeight - 4));
        setReactionPicker({ messageId, left, top });
      });
    });
  }

  function setGifSearchMode(open: boolean) {
    Keyboard.dismiss();
    setGifQuery('');
    setGifCategory(open ? null : 'trending');
    const cached = restoreGifResultsFromCache(open ? '' : gifResultsCacheKey(gifPlatform, true, ''));
    setGifLoading(Boolean(account.session?.token && !open && !cached));
    setGifError('');
    setGifSearchOpen(open);
  }

  function closeGifPicker() {
    if (gifSearchOpen) Keyboard.dismiss();
    setGifPickerVisible(false);
  }

  function confirmLeaveRoom() {
    if (!roomId) return;
    showDialog('Thoát phòng?', 'Bạn sẽ rời phiên xem chung hiện tại.', [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Thoát phòng', style: 'destructive', icon: 'log-out', onPress: async () => { await leaveRoom(); switchRoom(); } },
    ]);
  }

  function reloadBrowserHome() {
    setBrowserLoadPhase('loading');
    browserView.current?.reload();
  }

  return (
    <View style={styles.appRoot}>
    <AppUpdateDialog update={!roomId || tab === 'Profile' ? appUpdate.prompt : undefined} onClose={appUpdate.closePrompt} />
    <SafeAreaView style={styles.screen} edges={expanded ? [] : keyboardVisible ? ['top', 'left', 'right'] : undefined}>
      <Stack.Screen options={{ navigationBarHidden: expanded }} />
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} hidden={expanded} />
      <View ref={contentBounds} collapsable={false}
        style={[styles.content, keepLandscapePlayerFrame && { flex: 0, flexShrink: 0, height: stableContentHeight.current }]}
        onTouchStart={() => {
          if (reactionPicker) setReactionPicker(undefined);
          if (quickMessagesOpen) setQuickMessagesOpen(false);
        }}
        onLayout={({ nativeEvent }) => {
          setContentHeight(nativeEvent.layout.height);
          if (!(expanded && gifPickerVisible && gifSearchOpen)) stableContentHeight.current = nativeEvent.layout.height;
        }}>
        <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === 'ios' && !chatPaneVisible}
          style={[styles.content, !chatPaneVisible && keyboardVisible && keyboardOverlap > 0 && { paddingBottom: keyboardOverlap }]}>
          <View style={styles.content}>
            <View
              collapsable={false}
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.screen }]}
            />
            <View style={[styles.content, tab !== 'Profile' && styles.hidden]}>
              <PartyProfile account={account} roomId={roomId} connected={connected} bottomInset={dockInset} quickMessages={quickMessages} onQuickMessagesChange={setQuickMessages} vieFlixDomain={vieFlixConfig.domain} onVieFlixConfigChange={applyVieFlixConfig} appUpdate={appUpdate} onLogout={() => switchRoom()} onLeave={confirmLeaveRoom} onJoin={switchRoom} onBack={() => setTab('Browser')} visible={tab === 'Profile'} />
            </View>

            <View style={[styles.content, tab !== 'Browser' && styles.hidden]}>
              {browserLoadPhase === 'timeout' ? (
                <PageLoadError description="Trang mất quá lâu để phản hồi." retry={reloadBrowserHome} styles={styles} />
              ) : <WebView<unknown>
                key={vieFlix.home}
                ref={browserView}
                source={{ uri: vieFlix.home }}
                style={styles.browserWebView}
                originWhitelist={['https://*']}
                sharedCookiesEnabled
                injectedJavaScriptBeforeContentLoaded={vieFlixPageScript}
                injectedJavaScript={vieFlixBrowserScript}
                renderLoading={() => <></>}
                onLoad={({ nativeEvent }) => handleVieFlixLoad(vieFlix.home, nativeEvent.url, nativeEvent.title)}
                onLoadEnd={() => {
                  setBrowserLoadPhase((phase) => phase === 'timeout' ? phase : 'settled');
                  browserView.current?.injectJavaScript(`window.watchPartySetFrozen?.(${tab !== 'Browser'}); true;`);
                }}
                onNavigationStateChange={({ canGoBack }) => { browserCanGoBack.current = canGoBack; }}
                onShouldStartLoadWithRequest={({ isTopFrame, url }) => {
                  if (!isTopFrame) return true;
                  const nextUrl = url.split('#')[0];
                  if (getPlaybackSource(nextUrl, vieFlix) !== vieFlix) return true;
                  openPlaybackPage(nextUrl, true);
                  return false;
                }}
                onMessage={({ nativeEvent }) => {
                  if (!vieFlix.siteUrlPattern.test(nativeEvent.url)) {
                    try {
                      const selection = JSON.parse(nativeEvent.data);
                      if (typeof selection?.url === 'string' && getPlaybackSource(selection.url, vieFlix) === vieFlix) {
                        openPlaybackPage(selection.url, selection.userAction === true);
                      }
                    } catch { /* Ignore messages from unrelated frames. */ }
                    return;
                  }
                  if (nativeEvent.data.startsWith(browsePullPrefix)) {
                    const distance = Number(nativeEvent.data.slice(browsePullPrefix.length));
                    if (tab === 'Browser' && browserLoadPhase === 'settled' && Number.isFinite(distance)) {
                      browserPull.setValue(Math.max(0, distance));
                    }
                    return;
                  }
                  if (nativeEvent.data === 'watch-party-browse-refresh') {
                    if (tab === 'Browser' && browserLoadPhase === 'settled') {
                      setBrowserLoadPhase('refreshing');
                      browserView.current?.reload();
                    }
                    return;
                  }
                  try {
                    const selection = JSON.parse(nativeEvent.data);
                    if (typeof selection?.url === 'string') openPlaybackPage(selection.url, selection.userAction === true);
                  } catch {
                    openPlaybackPage(nativeEvent.data, true);
                  }
                }}
                renderError={(_domain, code, description) => (
                  <PageLoadError description={`${code} · ${description}`} retry={reloadBrowserHome} styles={styles} />
                )}
              />}
              {tab === 'Browser' && browserLoading && (
                <View pointerEvents="none" style={styles.browserLoadingIndicator}>
                  <LoadingIndicator size="large" accessibilityLabel="Đang tải trang phim" />
                </View>
              )}
              {tab === 'Browser' && (browserLoadPhase === 'settled' || browserRefreshing) && (
                <PullRefreshIndicator pull={browserPull} refreshing={browserRefreshing} label="Đang làm mới trang phim" />
              )}
            </View>
              <KeyboardAvoidingView
                behavior="padding"
                enabled={chatPaneVisible && !gifPickerVisible}
                style={[styles.content, expanded && styles.horizontal, !party && styles.hidden]}
            >
              {party && !roomId && <PartyLobby
                token={account.session?.token}
                roomId={roomId}
                presence={presence}
                bottomInset={dockInset}
                connected={connected}
                error={roomError}
                onJoin={switchRoom}
                onLeave={confirmLeaveRoom}
                onBrowse={() => setTab('Browser')}
                onProfile={() => setTab('Profile')}
              />}
              {party && roomId && !partyUrl && (
                <View style={[styles.video, styles.waitingPlayer, {
                  flex: 0,
                  height: Math.min(width * 9 / 16, Math.max(160, contentHeight * 0.5)),
                }]}>
                  <View style={styles.waitingPlayerContent}>
                    {connected ? (
                      <>
                        <Feather name="film" size={30} color={colors.muted} />
                        <Text style={styles.waitingPlayerTitle}>Chưa chọn phim</Text>
                        <Text style={styles.waitingPlayerHint}>Chọn phim để bắt đầu xem cùng phòng này.</Text>
                        <Pressable accessibilityRole="button" onPress={() => setTab('Browser')} style={styles.waitingPlayerAction}>
                          <Feather name="search" size={17} color={colors.onBrand} />
                          <Text style={styles.waitingPlayerActionText}>Chọn phim</Text>
                        </Pressable>
                      </>
                    ) : <PlayerLoadingPlaceholder styles={styles} />}
                  </View>
                </View>
              )}
              {partyUrl && <View style={[styles.video, inPlayback && !expanded && { flex: 0, flexShrink: 1, height: width * 9 / 16 }]}>
                {partyUrl && <WebView<unknown>
                  ref={partyView}
                  key={`${partyUrl}:${sourceVersion}:${playerAttempt}`}
                  source={{ uri: partyUrl }}
                  originWhitelist={['https://*']}
                  sharedCookiesEnabled
                  allowsFullscreenVideo
                  injectedJavaScriptBeforeContentLoaded={playbackSource === vieFlix ? vieFlixPageScript : undefined}
                  injectedJavaScript={pageScript}
                  mediaPlaybackRequiresUserAction={false}
                  onShouldStartLoadWithRequest={({ isTopFrame, url }) => {
                    const nextUrl = url.split('#')[0];
                    if (isTopFrame && getPlaybackSource(nextUrl, vieFlix) === playbackSource && nextUrl !== partyUrl) {
                      selectPartyUrl(nextUrl, true);
                      return false;
                    }
                    return true;
                  }}
                  onLoad={({ nativeEvent }) => {
                    if (playbackSource === vieFlix) handleVieFlixLoad(partyUrl, nativeEvent.url, nativeEvent.title);
                  }}
                  onLoadStart={() => {
                    setPlayerReady(false);
                    setLoadFailed(false);
                    setPlayerTimedOut(false);
                  }}
                  onError={({ nativeEvent: { code, description, url } }) => {
                    setLoadFailed(true);
                    console.warn('WebView load failed', { code, description, url });
                  }}
                  renderError={(_domain, code, description) => (
                    <PageLoadError description={`${code} · ${description}`} retry={() => partyView.current?.reload()} styles={styles} />
                  )}
                  onMessage={({ nativeEvent }) => {
                    if (nativeEvent.data.startsWith('party-episode:') && inPlayback) {
                      const payload = nativeEvent.data.slice('party-episode:'.length);
                      try {
                        const episode = JSON.parse(payload);
                        if (typeof episode?.url === 'string' && getPlaybackSource(episode.url, vieFlix) === playbackSource) {
                          selectPartyUrl(episode.url, episode.userAction === true);
                        }
                      } catch {
                        if (getPlaybackSource(payload, vieFlix) === playbackSource) selectPartyUrl(payload, true);
                      }
                      return;
                    }
                    if (!playbackSource?.siteUrlPattern.test(nativeEvent.url)) return;
                    if (nativeEvent.data.startsWith('party-playback:') && inPlayback) {
                      try {
                        const event = JSON.parse(nativeEvent.data.slice('party-playback:'.length));
                        if (['PLAY', 'PAUSE', 'SEEK', 'HEARTBEAT'].includes(event?.type) &&
                          (event.type === 'HEARTBEAT' || event.userAction === true) &&
                          Number.isFinite(event.currentTime) && event.currentTime >= 0 &&
                          typeof event.isPlaying === 'boolean' && typeof event.episodeUrl === 'string') {
                          sendPlayback(event);
                        }
                      } catch (error) {
                        console.warn('Invalid player event', error);
                      }
                    }
                    if (nativeEvent.data.startsWith('party-preview-ended:')) dismissPreview(nativeEvent.data.slice('party-preview-ended:'.length));
                    if (nativeEvent.data === 'party-player-ready') {
                      setPlayerReady(true);
                      setPlayerTimedOut(false);
                    }
                    if (nativeEvent.data === 'party-player-missing') setPlayerReady(false);
                    if (nativeEvent.data === 'party-toggle-chat' && expanded) {
                      setLandscapeChat((state) => state === 'open' ? 'closing' : 'open');
                    }
                    if (nativeEvent.data === 'party-expand') void changeOrientation(true);
                    if (nativeEvent.data === 'party-collapse') void changeOrientation(false);
                  }}
                />}
                {!playerReady && !loadFailed && (
                  <View style={playerTimedOut ? styles.error : styles.playerLoading}>
                    {playerTimedOut ? (
                      <>
                        <Text style={styles.heading}>Trình phát tải quá lâu</Text>
                        <Pressable accessibilityRole="button" style={styles.retry} onPress={() => {
                          setPlayerTimedOut(false);
                          setPlayerAttempt((attempt) => attempt + 1);
                        }}>
                          <Text style={styles.label}>Thử lại</Text>
                        </Pressable>
                      </>
                    ) : (
                      <PlayerLoadingPlaceholder styles={styles} />
                    )}
                  </View>
                )}
              </View>}

              {chatPaneVisible && (
                <ChatPane paneRef={chatPane} visible={chatVisible} animatedProgress={expanded ? chatTransitionProgress : undefined} style={[
                  styles.chat,
                  expanded && { flex: 0, width: landscapeChatWidth, alignSelf: 'flex-start' },
                  typingInChat && styles.chatTyping,
                  typingInChat && !expanded && styles.chatTypingPortrait,
                  !!dockInset && { paddingBottom: dockInset },
                  expanded && styles.chatLandscape,
                ]} onTouchStart={() => {
                  if (reactionPicker) setReactionPicker(undefined);
                  if (quickMessagesOpen) setQuickMessagesOpen(false);
                }}>
                  {!expanded && !keyboardVisible && (
                    <View style={styles.chatHeader}>
                      <View style={styles.chatRoomDetails}>
                        {(connected || roomError) && <Text numberOfLines={1} style={styles.chatTitle}>{presence?.name || roomId}</Text>}
                        <View style={styles.chatStatusRow}>
                          {connected || roomError
                            ? <View style={[styles.chatStatusDot, connected ? styles.chatStatusOnline : styles.chatStatusOffline]} />
                            : <ActivityIndicator size="small" color={colors.warning} />}
                          <Text numberOfLines={1} style={styles.chatStatusText}>{presence ? presence.memberCount + ' \u0111ang xem' : connected ? '\u0110\u00e3 k\u1ebft n\u1ed1i' : roomError ? 'M\u1ea5t k\u1ebft n\u1ed1i' : '\u0110ang k\u1ebft n\u1ed1i'}</Text>
                        </View>
                      </View>
                      <View accessibilityRole="tablist" style={styles.chatTabs}>
                        <Animated.View pointerEvents="none" style={[styles.chatTabIndicator, {
                          transform: [{ translateX: chatTabIndicator.interpolate({ inputRange: [0, 1], outputRange: [0, 32] }) }],
                        }]} />
                        {chatTabs.map(({ kind, label, icon }) => {
                          const selected = chatTab === kind;
                          const hasUnread = kind === 'chat' && !selected && unread > 0;
                          return (
                            <Pressable key={kind} accessibilityRole="tab" accessibilityState={{ selected }}
                              accessibilityLabel={hasUnread ? `${label}, ${unread} tin chưa đọc` : label}
                              style={[styles.chatTab, selected && styles.chatTabSelected]} onPress={() => selectChatTab(kind)}>
                              <Feather name={icon} size={19} color={selected ? colors.text : colors.muted} />
                              {hasUnread && <View style={styles.chatTabUnread} />}
                            </Pressable>
                          );
                        })}
                      </View>
                      {!!roomId && (
                        <>
                          <Pressable accessibilityRole="button" accessibilityLabel="Chia sẻ mã phòng" style={styles.chatAction} onPress={() => { void shareRoom(roomId); }}>
                            <Feather name="share-2" size={20} color={colors.muted} />
                          </Pressable>
                          <Pressable accessibilityRole="button" accessibilityLabel="Thoát phòng" style={styles.chatAction} onPress={confirmLeaveRoom}>
                            <Feather name="log-out" size={20} color={colors.muted} />
                          </Pressable>
                        </>
                      )}
                    </View>
                  )}
                  {!connected && !!roomError && <Text style={styles.chatConnectionHint}>{roomError}</Text>}
                  <ChatGradientViewport.Provider value={chatGradient}>
                  <View pointerEvents="none" style={styles.gifPreloader}>
                    {gifMessagesToLoad.map((message) => (
                      <Image key={message.id} source={{ uri: message.attachment!.url }} autoplay
                        onLoad={() => setLoadedGifIds((current) => current.has(message.id) ? current : new Set(current).add(message.id))}
                        style={styles.gifPreloadImage} />
                    ))}
                  </View>
                  <Animated.FlatList
                    key={`${roomId}:${chatTab}`}
                    ref={chatList}
                    data={newestFirstMessages}
                    inverted
                    CellRendererComponent={ChatGradientCell}
                    onLayout={(event) => setChatViewportHeight(event.nativeEvent.layout.height)}
                    onScroll={trackChatScroll}
                    scrollEventThrottle={16}
                    onScrollBeginDrag={() => setReactionPicker(undefined)}
                    maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 48 }}
                    keyExtractor={(message) => message.clientMessageId ?? message.id}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    style={styles.messages}
                    contentContainerStyle={[styles.messagesContent, !newestFirstMessages.length && styles.messagesEmptyContent]}
                    ListEmptyComponent={!newestFirstMessages.length ? !historyLoaded ? (
                      <View style={styles.chatLoadingPlaceholder} accessibilityLabel="Đang tải tin nhắn">
                        <View style={[styles.chatLoadingBubble, { width: '58%' }]} />
                        <View style={[styles.chatLoadingBubble, styles.chatLoadingBubbleOwn, { width: '42%' }]} />
                        <View style={[styles.chatLoadingBubble, { width: '70%' }]} />
                      </View>
                    ) : (
                      <View style={styles.chatEmpty}>
                        <View style={styles.chatEmptyIcon}><Feather name={showChatMessages ? 'message-circle' : 'list'} size={22} color={colors.accent} /></View>
                        <Text style={styles.chatEmptyTitle}>{showChatMessages ? 'Bắt đầu cuộc trò chuyện' : 'Chưa có hoạt động'}</Text>
                        {!showChatMessages && <Text style={styles.chatEmptyHint}>Khi có người vào phòng hoặc đổi tập, hoạt động sẽ hiện ở đây.</Text>}
                      </View>
                    ) : undefined}
                    renderItem={({ item: message }) => {
                      if (message.attachment?.type === 'gif' && !loadedGifIds.has(message.id)) return null;
                      const activity = message.kind === 'activity';
                      const ownMessage = !activity && message.accountId === account.session?.account.id;
                      const timestamp = new Date(message.createdAt);
                      const messageIndex = newestFirstIndexById.get(message.id) ?? -1;
                      const previousMessage = newestFirstMessages[messageIndex + 1];
                      const previousTimestamp = previousMessage ? new Date(previousMessage.createdAt) : undefined;
                      const nextMessage = newestFirstMessages[messageIndex - 1];
                      const messageTime = timestamp.getTime();
                      const previousTime = previousTimestamp?.getTime();
                      const nextTimestamp = nextMessage ? new Date(nextMessage.createdAt) : undefined;
                      const nextTime = nextTimestamp?.getTime();
                      const messageMinute = Math.floor(messageTime / 60_000);
                      const sameSenderGroup = !activity && previousMessage?.kind === 'chat' && previousMessage.accountId === message.accountId &&
                        previousTime !== undefined && Math.floor(previousTime / 60_000) === messageMinute;
                      const nextSameSenderGroup = !activity && nextMessage?.kind === 'chat' && nextMessage.accountId === message.accountId &&
                        nextTime !== undefined && Math.floor(nextTime / 60_000) === messageMinute;
                      const showTime = !previousTimestamp ||
                        timestamp.getFullYear() !== previousTimestamp.getFullYear() ||
                        timestamp.getMonth() !== previousTimestamp.getMonth() ||
                        timestamp.getDate() !== previousTimestamp.getDate() ||
                        timestamp.getHours() !== previousTimestamp.getHours() ||
                        timestamp.getMinutes() !== previousTimestamp.getMinutes();
                      const time = timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                      if (activity) {
                        return (
                          <View style={styles.chatMessageGroup}>
                            {showTime && <Text style={styles.chatTimestampDivider}>{time}</Text>}
                            <View style={styles.activityMessageRow}>
                              <View style={styles.activityMessage}>
                                <Feather name="activity" size={15} color={colors.accent} />
                                <Text style={styles.activityMessageText}><Text style={styles.activitySender}>{message.nickname} </Text>{message.content}</Text>
                              </View>
                            </View>
                          </View>
                        );
                      }
                      const gifMessage = message.attachment?.type === 'gif';
                      const emojiMessage = !gifMessage && isEmojiOnlyMessage(message.content);
                      const gifAspectRatio = gifMessage && message.attachment!.width > 0 && message.attachment!.height > 0
                        ? Math.max(0.5, Math.min(2.5, message.attachment!.width / message.attachment!.height))
                        : 1.5;
                      const chatGifWidth = Math.min(160, 140 * gifAspectRatio);
                      const messagePosition = messagePositions.get(message.id) ?? -1;
                      const seenByCount = readReceipts.filter((receipt) => receipt.accountId !== message.accountId &&
                        (messagePositions.get(receipt.lastReadEventId) ?? -1) >= messagePosition).length;
                      return (
                        <View style={[styles.chatMessageGroup, sameSenderGroup && !showTime && styles.chatMessageGroupContinued]}>
                          {showTime && <Text style={styles.chatTimestampDivider}>{time}</Text>}
                          <View style={[styles.chatMessageRow, ownMessage && styles.chatMessageRowOwn]}>
                            <View style={[styles.chatMessageBody, ownMessage && styles.chatMessageBodyOwn]}>
                              {!ownMessage && !sameSenderGroup && <Text style={styles.chatSender}>{message.nickname}</Text>}
                              <View style={styles.chatMessageLine}>
                              {gifMessage ? (
                                <Pressable ref={(view) => setMessageAnchor(message.id, view)}
                                  accessibilityRole="button" accessibilityLabel="Nhấn giữ để thả cảm xúc" delayLongPress={300}
                                  onLongPress={() => openReactionPicker(message.id, ownMessage)}
                                  style={[styles.gifMessage, ownMessage && styles.gifMessageOwn]}>
                                  <Image source={{ uri: message.attachment!.url }} contentFit="contain" autoplay
                                    style={[styles.chatGif, { width: chatGifWidth, height: chatGifWidth / gifAspectRatio }]}
                                    accessibilityLabel={message.attachment!.title || 'GIF'} />
                                </Pressable>
                              ) : (
                                <Pressable ref={(view) => setMessageAnchor(message.id, view)}
                                  accessibilityRole="button" accessibilityLabel="Nhấn giữ để thả cảm xúc" delayLongPress={300}
                                  onLongPress={() => openReactionPicker(message.id, ownMessage)}
                                  style={[
                                    styles.chatBubble,
                                    ownMessage ? styles.chatBubbleOwn : styles.chatBubbleOther,
                                    !emojiMessage && sameSenderGroup && (ownMessage ? styles.chatBubbleOwnGroupTop : styles.chatBubbleOtherGroupTop),
                                    !emojiMessage && nextSameSenderGroup && (ownMessage ? styles.chatBubbleOwnGroupBottom : styles.chatBubbleOtherGroupBottom),
                                    emojiMessage && styles.chatEmojiBubble,
                                  ]}>
                                  {ownMessage && !emojiMessage && <ChatBubbleGradient />}
                                  <Text style={[styles.chatMessageText, ownMessage && !emojiMessage && styles.chatOwnMessageText, emojiMessage && styles.chatEmojiText]}>{message.content}</Text>
                                </Pressable>
                              )}
                              </View>
                            {!!message.reactions?.length && <AnimatedReactionBar style={[styles.reactionRow, ownMessage && styles.reactionRowOwn]}>
                              {message.reactions.map((reaction) => {
                                const selected = reaction.accountIds.includes(account.session?.account.id ?? '');
                                return (
                                  <Pressable key={reaction.emoji} accessibilityRole="button" accessibilityLabel={`Cảm xúc ${reaction.emoji}`}
                                    accessibilityState={{ selected }} onPress={() => sendReaction(message.id, reaction.emoji)}
                                    style={[styles.reactionChip, selected && styles.reactionChipSelected]}>
                                    <Text style={styles.reactionEmoji}>{reaction.emoji}</Text>
                                  </Pressable>
                                );
                              })}
                            </AnimatedReactionBar>}
                            {ownMessage && message.id === lastOwnMessageId && (
                              <View style={styles.chatReadStatus}>
                                <Feather name={seenByCount ? 'check-circle' : 'check'} size={14} color={seenByCount ? colors.accent : colors.muted} />
                                <Text style={styles.chatReadStatusText}>{seenByCount ? 'Đã xem' : 'Đã gửi'}</Text>
                              </View>
                            )}
                            </View>
                          </View>
                        </View>
                      );
                    }}
                  />
                  </ChatGradientViewport.Provider>
                  {showChatMessages && !!typingUsers.length && <Text numberOfLines={1} style={styles.typingIndicator}>
                    {typingUsers.length === 1
                      ? `${typingUsers[0].nickname} đang nhập...`
                      : `${typingUsers[0].nickname} và ${typingUsers.length - 1} người đang nhập...`}
                  </Text>}
                  {showChatMessages && !hasDraft && quickMessagesOpen && !typingInChat && quickMessages.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
                      onTouchStart={(event) => event.stopPropagation()}
                      pointerEvents="box-none"
                      style={[styles.quickMessagesOverlay, { bottom: dockInset + (expanded ? 58 : 46) }]} contentContainerStyle={styles.quickMessagesContent}>
                        {quickMessages.map((message, index) => (
                          <AnimatedStaggeredItem key={message} index={index}>
                            <Pressable accessibilityRole="button" accessibilityLabel={`Gửi ${message}`}
                              disabled={!connected} onPress={() => sendQuickMessage(message)}
                              style={[styles.quickMessageChip, !connected && styles.quickMessageDisabled]}>
                              <Text style={styles.quickMessageText}>{message}</Text>
                            </Pressable>
                          </AnimatedStaggeredItem>
                        ))}
                    </ScrollView>
                  )}
                  {showChatMessages && <View style={styles.composer}>
                    <View style={styles.composerField}>
                    <TextInput
                      keyboardAppearance={mode}
                      accessibilityLabel="Tin nhắn"
                      value={draft}
                      onChangeText={(text) => {
                        const typing = Boolean(text.trim());
                        setDraft(text);
                        if (!text) setDraftContentHeight(0);
                        if (typing && quickMessagesOpen) setQuickMessagesOpen(false);
                        sendTyping(typing);
                      }}
                      onBlur={() => sendTyping(false)}
                      placeholder={'Nhắn tin'}
                      placeholderTextColor={colors.muted}
                      editable={connected}
                      maxLength={1000}
                      disableFullscreenUI
                      multiline
                      submitBehavior="newline"
                      onContentSizeChange={({ nativeEvent }) => setDraftContentHeight(Math.ceil(nativeEvent.contentSize.height))}
                      style={[styles.composerInput, {
                        height: composerInputHeight,
                        textAlignVertical: composerInputHeight > composerMinHeight ? 'top' : 'center',
                      }]}
                    />
                    <View style={[styles.composerActions, hasDraft && styles.composerSendAction]}>
                      {hasDraft ? (
                        <Animated.View style={{
                          opacity: sendButtonProgress,
                          transform: [
                            { rotate: sendButtonProgress.interpolate({ inputRange: [0, 0.8, 1], outputRange: ['-95deg', '0deg', '0deg'] }) },
                            { scale: sendButtonProgress.interpolate({ inputRange: [0, 0.78, 1], outputRange: [0.5, 1.08, 1] }) },
                          ],
                        }}>
                          <Pressable accessibilityRole="button" accessibilityLabel="Gửi tin nhắn"
                            style={[styles.chatSend, !connected && styles.chatSendDisabled]} disabled={!connected} onPress={sendDraft}>
                            <Image source={require('./assets/send-plane.svg')} style={styles.chatSendIcon}
                              tintColor={connected ? colors.chatOnSend : colors.muted} accessible={false} />
                          </Pressable>
                        </Animated.View>
                      ) : (
                        <>
                          <Pressable accessibilityRole="button" accessibilityLabel="Tìm GIF" style={styles.gifButton}
                            disabled={!connected} onPress={() => {
                              sendTyping(false);
                              setGifQuery('');
                              setGifCategory('trending');
                              setGifSearchOpen(false);
                              const cached = restoreGifResultsFromCache(gifResultsCacheKey(gifPlatform, true, ''));
                              setGifLoading(Boolean(account.session?.token && !cached));
                              setGifError('');
                              setGifPickerVisible(true);
                            }}>
                            <Text style={[styles.gifButtonText, !connected && styles.quickMessageDisabled]}>GIF</Text>
                          </Pressable>
                          <Pressable accessibilityRole="button"
                            accessibilityLabel={quickMessagesOpen ? 'Đóng tin nhắn nhanh' : 'Mở tin nhắn nhanh'}
                            accessibilityState={{ expanded: quickMessagesOpen }} style={styles.quickMessageToggle}
                            onTouchStart={(event) => event.stopPropagation()}
                            onPress={() => setQuickMessagesOpen((open) => !open)}>
                            {quickMessagesOpen ? (
                              <Image source={require('./assets/quick-message-selected.svg')} style={styles.quickMessageIcon}
                                tintColor={colors.actionAccent} accessible={false} />
                            ) : (
                              <Feather name="zap" size={17} color={colors.muted} />
                            )}
                          </Pressable>
                        </>
                      )}
                    </View>
                    </View>
                  </View>}
                  <Modal visible={showChatMessages && chatVisible && gifPickerVisible} transparent animationType="slide" onRequestClose={closeGifPicker}>
                    <View style={styles.gifModalBackdrop} onLayout={({ nativeEvent }) => {
                      if (!gifSearchOpen && !keyboardVisible && Math.abs(gifModalBaseHeight - nativeEvent.layout.height) > 1) {
                        setGifModalBaseHeight(nativeEvent.layout.height);
                      }
                    }}>
                      <Pressable accessibilityRole="button" accessibilityLabel="Đóng bảng GIF" style={StyleSheet.absoluteFill} onPress={closeGifPicker} />
                      <View style={[
                        styles.gifSheet,
                        expanded && styles.gifSheetLandscape,
                        {
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          top: (gifModalBaseHeight || screen.height) * (expanded ? 0.17 : 0.28),
                          bottom: undefined,
                          height: (gifModalBaseHeight || screen.height) * (expanded ? 0.83 : 0.72),
                        },
                        expanded && { paddingHorizontal: 10, paddingTop: insets.top + 12, paddingBottom: 0 },
                      ]}>
                        <View style={styles.gifCategoryRow}>
                          <Pressable accessibilityRole="button" accessibilityLabel={gifSearchOpen ? 'Danh mục GIF' : 'Tìm kiếm GIF'}
                            onPress={() => setGifSearchMode(!gifSearchOpen)} hitSlop={12} style={styles.gifSearchToggle}>
                            <Feather name={gifSearchOpen ? 'smile' : 'search'} size={22} color={gifSearchOpen ? colors.text : colors.actionAccent} />
                          </Pressable>
                          {gifSearchOpen ? (
                            <TextInput autoFocus keyboardAppearance={mode} value={gifQuery} onChangeText={(query) => {
                              setGifCategory(null);
                              const cached = restoreGifResultsFromCache(gifResultsCacheKey(gifPlatform, false, query));
                              setGifLoading(Boolean(account.session?.token && query.trim() && !cached));
                              setGifError('');
                              setGifQuery(query);
                            }} disableFullscreenUI returnKeyType="search"
                              placeholder="Tìm GIF" placeholderTextColor={colors.muted} style={styles.gifSearchInput} />
                          ) : (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gifCategoryScroll}
                              contentContainerStyle={styles.gifCategoryTabs}>
                          {gifCategories.map((category) => {
                            const selected = gifCategory === category.id;
                            return (
                              <Pressable key={category.id} accessibilityRole="button" accessibilityLabel={category.label} accessibilityState={{ selected }}
                                onPress={() => {
                                  setGifQuery('');
                                  setGifCategory(category.id);
                                  const cached = restoreGifResultsFromCache(gifResultsCacheKey(gifPlatform, category.id === 'trending', category.query));
                                  setGifLoading(Boolean(account.session?.token && !cached));
                                  setGifError('');
                                  setGifSearchOpen(false);
                                }}
                                style={styles.gifCategoryTab}>
                                {selected && <View pointerEvents="none" style={styles.gifCategoryIndicator} />}
                                {'materialIcon' in category
                                  ? <MaterialCommunityIcons name={category.materialIcon} size={22} color={selected ? colors.text : colors.muted} />
                                  : <Feather name={category.icon} size={22} color={selected ? colors.text : colors.muted} />}
                              </Pressable>
                            );
                          })}
                            </ScrollView>
                          )}
                          <Pressable accessibilityRole="button" accessibilityLabel="Đóng bảng GIF"
                            onPress={closeGifPicker}
                            style={[styles.gifPopupClose, styles.gifCloseBackground]}>
                            <Feather name="x" size={22} color={colors.muted} />
                          </Pressable>
                        </View>
                        {gifLoading && <LoadingIndicator style={styles.gifLoading} accessibilityLabel="Đang tải GIF" />}
                        {!!gifError && <Text style={styles.gifError}>{gifError}</Text>}
                        {!gifLoading && !gifError && !gifResults.length && (!gifSearchOpen || !!gifQuery.trim()) && <Text style={styles.gifEmpty}>Không tìm thấy GIF.</Text>}
                        <ScrollView style={styles.gifResultsScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
                          onLayout={({ nativeEvent }) => setGifResultsWidth(nativeEvent.layout.width)}
                          onScroll={({ nativeEvent }) => {
                            const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
                            if (contentSize.height - contentOffset.y - layoutMeasurement.height < 320) loadMoreGifs();
                          }} scrollEventThrottle={250}>
                          <View style={styles.gifRows}>
                            {gifRows.map((row, rowIndex) => (
                              <View key={rowIndex} style={styles.gifRow}>
                                {row.map(({ gif, width: itemWidth, height }) => (
                                  <Pressable key={gif.id} accessibilityRole="button" accessibilityLabel={`Gửi GIF ${gif.title}`}
                                    onPress={() => sendGifMessage(gif)} style={[styles.gifResult, { width: itemWidth, height }]}>
                                    <Image source={{ uri: gif.previewUrl }} contentFit="cover" autoplay style={styles.gifPreview} />
                                  </Pressable>
                                ))}
                              </View>
                            ))}
                          </View>
                        </ScrollView>
                        {gifLoadingMore && !gifLoading && <LoadingIndicator style={styles.gifLoading} accessibilityLabel="Đang tải thêm GIF" />}
                      </View>
                    </View>
                  </Modal>
                  {showChatMessages && chatVisible && reactionPicker && messagePositions.has(reactionPicker.messageId) && (
                    <AnimatedReactionBar style={[styles.reactionPicker, { left: reactionPicker.left, top: reactionPicker.top }]}>
                      {reactionOptions.map((emoji, index) => (
                        <AnimatedStaggeredItem key={emoji} index={index}>
                          <Pressable accessibilityRole="button" accessibilityLabel={`Thả ${emoji}`}
                            onPress={() => { sendReaction(reactionPicker.messageId, emoji); setReactionPicker(undefined); }}
                            style={styles.reactionOption}>
                            <Text style={styles.reactionOptionText}>{emoji}</Text>
                          </Pressable>
                        </AnimatedStaggeredItem>
                      ))}
                    </AnimatedReactionBar>
                  )}
                </ChatPane>
              )}
              </KeyboardAvoidingView>
          </View>
        </KeyboardAvoidingView>
      </View>

      {showDock && (
        <View style={[styles.dock, { bottom: insets.bottom + dockBottomGap, width: dockWidth }]}>
          <View style={styles.tabs}>
            <Animated.View pointerEvents="none" style={[
              styles.tabIndicator,
              { width: Math.max(0, tabWidth - dockIndicatorInset * 2), transform: [{ translateX: Animated.multiply(tabPosition, tabWidth) }] },
            ]} />
            {tabs.map((name) => (
              <Pressable
                key={name}
                accessibilityRole="tab"
                accessibilityLabel={tabLabels[name]}
                accessibilityState={{ selected: name === tab }}
                style={styles.tab}
                onPress={() => setTab(name)}
              >
                {name === 'Party' ? (
                  <Image source={require('./assets/watch-together.svg')} style={styles.dockIcon}
                    tintColor={name === tab ? colors.text : colors.muted} accessible={false} />
                ) : (
                  <Feather name={tabIcons[name]} size={dockIconSize} color={name === tab ? colors.text : colors.muted} />
                )}
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </SafeAreaView>
    </View>
  );
}

const vieFlixCacheKey = 'watch-party-vieflix-v1';

type CachedVieFlixConfig = VieFlixConfig & { resolvedDomain?: string };

function readVieFlixConfig(): CachedVieFlixConfig {
  try {
    const saved = JSON.parse(SecureStore.getItem(vieFlixCacheKey) ?? 'null');
    if (typeof saved?.domain === 'string' && /^[a-z0-9-]+(?:[.][a-z0-9-]+)+$/.test(saved.domain)
      && (saved.resolvedDomain === undefined || (typeof saved.resolvedDomain === 'string' && /^[a-z0-9-]+(?:[.][a-z0-9-]+)+$/.test(saved.resolvedDomain)))
      && Array.isArray(saved.previousDomains) && saved.previousDomains.every((item: unknown) => typeof item === 'string')
      && Number.isInteger(saved.revision)) return saved;
  } catch {
    // Storage may be unavailable on first launch.
  }
  return { domain: 'vieflix.my', previousDomains: ['vieflix.pro'], revision: -1 };
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider><PartyDialogProvider><WatchParty /></PartyDialogProvider></ThemeProvider>
    </SafeAreaProvider>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  appRoot: { flex: 1, backgroundColor: colors.screen },
  screen: { flex: 1, backgroundColor: colors.screen },
  browserWebView: { backgroundColor: colors.screen },
  browserLoadingIndicator: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1 },
  hidden: { display: 'none' },
  horizontal: { flexDirection: 'row' },
  video: { flex: 1, backgroundColor: '#000' },
  waitingPlayer: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.panel },
  waitingPlayerContent: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 20 },
  waitingPlayerTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  waitingPlayerHint: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  waitingPlayerAction: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 5, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.brand },
  waitingPlayerActionText: { color: colors.onBrand, fontSize: 13, fontWeight: '700' },
  chat: { zIndex: 1, flex: 1, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 12, backgroundColor: colors.screen },
  chatLandscape: { paddingBottom: 4 },
  chatTyping: { minHeight: 58, paddingVertical: 6 },
  chatTypingPortrait: { minHeight: 89, paddingBottom: 37 },
  chatHeader: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 3, marginBottom: 7 },
  chatRoomDetails: { flex: 1, minWidth: 0 },
  chatAction: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: 'transparent' },
  chatTabs: { position: 'relative', flexDirection: 'row', gap: 2, marginStart: 'auto', alignItems: 'center', padding: 3, borderRadius: 18, backgroundColor: colors.popup },
  chatTab: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 15 },
  chatTabSelected: { backgroundColor: 'transparent' },
  chatTabIndicator: { position: 'absolute', top: 3, bottom: 3, left: 3, width: 30, borderRadius: 15, backgroundColor: colors.panel },
  chatTabUnread: { position: 'absolute', top: 6, right: 6, width: 6, height: 6, borderRadius: 3, backgroundColor: colors.unread },
  chatSend: { alignSelf: 'flex-end', width: chatSendWidth, height: composerControlHeight, alignItems: 'center', justifyContent: 'center', borderRadius: composerControlHeight / 2, backgroundColor: colors.chatSendFill },
  chatSendDisabled: { backgroundColor: colors.surface },
  chatSendIcon: { width: 19, height: 19 },
  chatTitle: { color: colors.muted, fontSize: 14, fontWeight: '700' },
  chatStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  chatStatusDot: { width: 5, height: 5, borderRadius: 3 },
  chatStatusOnline: { backgroundColor: colors.success },
  chatStatusConnecting: { backgroundColor: colors.warning },
  chatStatusOffline: { backgroundColor: colors.danger },
  chatStatusText: { color: colors.muted, fontSize: 10, flexShrink: 1 },
  chatConnectionHint: { color: colors.muted, fontSize: 13, marginBottom: 8 },
  quickMessagesOverlay: { position: 'absolute', right: 0, maxWidth: '88%', height: 42, zIndex: 5, overflow: 'visible', alignSelf: 'flex-end' },
  quickMessagesContent: { flexGrow: 0, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 7, paddingHorizontal: 8, paddingBottom: 5, borderRadius: 21, backgroundColor: colors.popup },
  quickMessageChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: 'transparent' },
  quickMessageDisabled: { opacity: 0.45 },
  quickMessageText: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  gifButton: { minWidth: 34, height: 30, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 7, backgroundColor: colors.surface },
  gifButtonText: { color: colors.text, fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  gifModalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'transparent' },
  gifSheet: { position: 'absolute', zIndex: 10, padding: 10, paddingBottom: 0, borderRadius: 36, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, backgroundColor: colors.popup },
  gifSheetLandscape: { position: 'absolute', top: undefined, bottom: 0, left: 0, right: 0, height: '83%', borderTopLeftRadius: 36, borderTopRightRadius: 36, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  gifCategoryRow: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8, zIndex: 11 },
  gifSearchInput: { flex: 1, minWidth: 0, height: 40, paddingHorizontal: 15, paddingVertical: 0, borderRadius: 20, backgroundColor: colors.screen, color: colors.text, fontSize: 14, textAlignVertical: 'center', includeFontPadding: false },
  gifCategoryScroll: { flex: 1, minWidth: 0, height: 40 },
  gifCategoryTabs: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  gifCategoryTab: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: 'transparent' },
  gifSearchToggle: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: 'transparent', zIndex: 12 },
  gifPopupClose: { width: 32, height: 32, flex: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  gifCloseBackground: { backgroundColor: colors.surface },
  gifCategoryIndicator: { position: 'absolute', width: 36, height: 36, borderRadius: 18, backgroundColor: `${colors.actionAccent}26` },
  gifLoading: { marginVertical: 10 },
  gifError: { marginVertical: 8, color: colors.danger, fontSize: 12 },
  gifEmpty: { paddingVertical: 18, color: colors.muted, fontSize: 12, textAlign: 'center' },
  gifRows: { gap: 6, paddingBottom: 12 },
  gifRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  gifResultsScroll: { flex: 1, minHeight: 0, width: '100%' },
  gifResult: { overflow: 'hidden', borderRadius: 12, backgroundColor: colors.surface },
  gifPreview: { width: '100%', height: '100%' },
  heading: { color: colors.text, fontSize: 19, fontWeight: '600', marginBottom: 8 },
  hint: { color: colors.muted, fontSize: 14 },
  error: { ...StyleSheet.absoluteFill, backgroundColor: colors.panel, padding: 16, justifyContent: 'center' },
  playerLoading: { ...StyleSheet.absoluteFill, backgroundColor: colors.screen },
  playerPlaceholder: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' },
  playerPlaceholderIcon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: colors.panel },
  retry: { alignSelf: 'flex-start', marginTop: 12, padding: 10, borderRadius: 8, backgroundColor: colors.selected },
  messages: { flex: 1, minHeight: 0, marginRight: -6, marginBottom: 8 },
  gifPreloader: { position: 'absolute', top: 0, left: 0, width: 1, height: 1, opacity: 0 },
  gifPreloadImage: { width: 1, height: 1 },
  messagesContent: { paddingVertical: 4 },
  messagesEmptyContent: { flexGrow: 1, justifyContent: 'center' },
  chatEmpty: { alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  chatLoadingPlaceholder: { flex: 1, width: '100%', justifyContent: 'center', gap: 9, paddingHorizontal: 12 },
  chatLoadingBubble: { height: 34, borderRadius: 17, backgroundColor: colors.surface },
  chatLoadingBubbleOwn: { alignSelf: 'flex-end', height: 38, borderRadius: 19 },
  chatEmptyIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: colors.accentSurface },
  chatEmptyTitle: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  chatEmptyHint: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  chatMessageGroup: { gap: 4, marginBottom: 10 },
  chatMessageGroupContinued: { marginTop: -8 },
  chatMessageRow: { flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'flex-end', gap: 5 },
  chatMessageRowOwn: { justifyContent: 'flex-end' },
  chatMessageBody: { flexShrink: 1, maxWidth: '100%', alignItems: 'flex-start', gap: 3, position: 'relative' },
  chatMessageBodyOwn: { alignItems: 'flex-end' },
  chatBubble: { minWidth: 40, minHeight: 40, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 22, overflow: 'hidden' },
  chatBubbleOther: { backgroundColor: colors.chatOtherBubble },
  chatBubbleOwn: { backgroundColor: colors.chatOwnBubble },
  chatBubbleOtherGroupTop: { borderTopLeftRadius: 5 },
  chatBubbleOtherGroupBottom: { borderBottomLeftRadius: 5 },
  chatBubbleOwnGroupTop: { borderTopRightRadius: 5 },
  chatBubbleOwnGroupBottom: { borderBottomRightRadius: 5 },
  chatEmojiBubble: { minWidth: 0, minHeight: 0, paddingHorizontal: 0, paddingVertical: 0, backgroundColor: 'transparent', borderRadius: 0 },
  chatSender: { color: colors.muted, fontSize: 13, fontWeight: '500' },
  chatMessageLine: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, maxWidth: '100%' },
  chatMessageText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  chatOwnMessageText: { color: colors.chatOnOwnBubble },
  chatEmojiText: { fontSize: 32, lineHeight: 40 },
  reactionRow: { alignSelf: 'flex-end', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 3, marginTop: -7, marginRight: 5 },
  reactionRowOwn: { alignSelf: 'flex-start', marginRight: 0, marginLeft: 5 },
  reactionChip: { minHeight: 23, minWidth: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderRadius: 12, backgroundColor: colors.accentSurface },
  reactionChipSelected: { backgroundColor: colors.chatReactionSelected },
  reactionEmoji: { fontSize: 11 },
  reactionPicker: {
    position: 'absolute', zIndex: 20, width: reactionPickerWidth, height: reactionPickerHeight,
    flexDirection: 'row', alignItems: 'center', gap: reactionPickerGap, padding: reactionPickerPadding,
    borderRadius: reactionPickerHeight / 2, backgroundColor: colors.popup,
  },
  reactionOption: { width: reactionOptionWidth, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  reactionOptionText: { fontSize: 15 },
  chatReadStatus: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 3 },
  chatReadStatusText: { color: colors.muted, fontSize: 10 },
  gifMessage: { maxWidth: '100%', gap: 4 },
  gifMessageOwn: { alignItems: 'flex-end' },
  chatGif: { width: 210, borderRadius: 10 },
  chatTimestampDivider: { alignSelf: 'center', color: colors.muted, fontSize: 12, paddingVertical: 3 },
  typingIndicator: { minHeight: 18, paddingHorizontal: 4, paddingBottom: 3, color: colors.muted, fontSize: 11 },
  activityMessageRow: { flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: 7 },
  activityMessage: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 13, backgroundColor: colors.surface },
  activityMessageText: { flexShrink: 1, color: colors.muted, fontSize: 12, lineHeight: 18 },
  activitySender: { color: colors.accent, fontWeight: '700' },
  composer: { flexDirection: 'row', alignItems: 'center' },
  composerField: {
    flex: 1, minWidth: 0, minHeight: composerControlHeight + 2 * composerVerticalInset, flexDirection: 'row',
    alignItems: 'center', gap: 4, paddingVertical: composerVerticalInset, paddingHorizontal: composerVerticalInset,
    borderRadius: 24, overflow: 'hidden', backgroundColor: colors.chatOtherBubble,
  },
  composerActions: { width: 66, minHeight: composerControlHeight, flexDirection: 'row', gap: 2, alignItems: 'center', justifyContent: 'flex-end', alignSelf: 'flex-end' },
  composerSendAction: { width: chatSendWidth },
  quickMessageToggle: { width: 30, height: composerControlHeight, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  quickMessageIcon: { width: 17, height: 17 },
  composerInput: {
    flex: 1, minWidth: 0, paddingHorizontal: composerVerticalInset, paddingVertical: composerVerticalPadding,
    backgroundColor: 'transparent', color: colors.text, fontSize: 15, lineHeight: composerLineHeight,
    includeFontPadding: false,
  },
  dock: {
    position: 'absolute', alignSelf: 'center',
    borderRadius: 999, backgroundColor: colors.tabSurface,
  },
  tabs: {
    flexDirection: 'row', padding: dockPadding,
    borderRadius: 999,
    overflow: 'hidden',
  },
  tab: { flex: 1, height: dockTabHeight, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  dockIcon: { width: dockIconSize, height: dockIconSize },
  tabIndicator: { position: 'absolute', left: dockPadding + dockIndicatorInset, top: dockPadding + dockIndicatorInset, bottom: dockPadding + dockIndicatorInset, borderRadius: 999, backgroundColor: colors.surface },
  label: { color: colors.muted, fontSize: 11, fontWeight: '600' },
});

