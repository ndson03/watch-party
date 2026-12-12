import { StatusBar } from 'expo-status-bar';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { BlurTargetView, BlurView } from 'expo-blur';
import { lockAsync, OrientationLock, unlockAsync } from 'expo-screen-orientation';
import { Accelerometer } from 'expo-sensors';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, BackHandler, Dimensions, Easing, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, type StyleProp, StyleSheet, Text, TextInput, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Image } from 'expo-image';
import * as SecureStore from 'expo-secure-store';
import { playerPageScript } from './playerPage';
import { getPlaybackSource, vieFlix, vieFlixBrowserScript, vieFlixPageScript } from './videoSources';
import { ThemeProvider, useTheme, type ThemeColors } from './theme';
import { usePartyChat } from './usePartyChat';
import { PartyLobby, PartyProfile, shareRoom, usePartyAccount } from './PartyAccount';
import { partyRequest, roomCodePattern, type GifAttachment } from './partyApi';
import { isEmojiOnlyMessage } from './chatUtils';

const tabs = ['Profile', 'Browser', 'Party'] as const;
const defaultQuickMessages = [':)))', '😂', '👍'];
const previousDefaultQuickMessages = [':)))', 'haha', '😂', '❤️', '👍', '😮'];
const gifCategories = [
  { id: 'trending', label: 'Trending', icon: { family: 'Feather', name: 'trending-up' }, query: '' },
  { id: 'laugh', label: 'Cười', icon: { family: 'Feather', name: 'smile' }, query: 'funny' },
  { id: 'love', label: 'Tim', icon: { family: 'Feather', name: 'heart' }, query: 'love' },
  { id: 'sad', label: 'Buồn', icon: { family: 'Feather', name: 'frown' }, query: 'sad' },
  { id: 'hello', label: 'Chào', icon: { family: 'MaterialCommunityIcons', name: 'hand-peace' }, query: 'hello' },
  { id: 'angry', label: 'Giận', icon: { family: 'MaterialCommunityIcons', name: 'emoticon-angry-outline' }, query: 'angry' },
  { id: 'like', label: 'Like', icon: { family: 'Feather', name: 'thumbs-up' }, query: 'thumbs up' },
] as const;
type GifCategory = (typeof gifCategories)[number]['id'];
type GiphySearchResult = { gifs: GifAttachment[]; nextOffset: number; hasMore: boolean };
type CachedGifResults = GiphySearchResult & { cachedAt: number };
const dockClearance = 76;
type Tab = (typeof tabs)[number];
const tabIcons: Record<Tab, keyof typeof Feather.glyphMap> = { Profile: 'user', Browser: 'search', Party: 'play' };

function gifResultsCacheKey(platform: string, trending: boolean, query: string) {
  return trending ? `${platform}:trending` : query.trim() ? `${platform}:search:${query.trim().toLocaleLowerCase()}` : '';
}

function ChatPane({ children, style, visible, animatedProgress, onTouchStart }: {
  children: ReactNode;
  style: StyleProp<ViewStyle>;
  visible: boolean;
  animatedProgress?: Animated.Value;
  onTouchStart?: () => void;
}) {
  return (
    <Animated.View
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

function WatchParty() {
  const { colors, mode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const browserView = useRef<WebView<unknown>>(null);
  const [browserHomeLoaded, setBrowserHomeLoaded] = useState(false);
  const partyView = useRef<WebView<unknown>>(null);
  const requestedPartyUrl = useRef<string | undefined>(undefined);
  const browserCanGoBack = useRef(false);
  const chatList = useRef<ComponentRef<typeof ScrollView>>(null);
  const chatAtBottom = useRef(true);
  const [dockBackdrop, setDockBackdrop] = useState<ComponentRef<typeof View> | null>(null);
  const contentBounds = useRef<ComponentRef<typeof View>>(null);
  const blurTarget = useMemo(() => ({ current: dockBackdrop }), [dockBackdrop]);
  const { tab: requestedTab, room: invitedRoom } = useLocalSearchParams<{ tab?: string; room?: string }>();
  const tab = tabs.find((name) => name === requestedTab) ?? 'Browser';
  const tabIndex = tabs.indexOf(tab);
  const tabPosition = useRef(new Animated.Value(tabIndex)).current;
  const account = usePartyAccount();
  const [quickMessages, setQuickMessages] = useState(defaultQuickMessages);
  const [loadedQuickMessageKey, setLoadedQuickMessageKey] = useState<string>();
  const quickMessageStorageKey = account.session ? `watch-party-quick-messages-${account.session.account.id}` : undefined;
  const [roomId, setRoomId] = useState<string>();
  const [pendingPlayUrl, setPendingPlayUrl] = useState<string>();
  const pendingPlayUserAction = useRef(false);
  const [draft, setDraft] = useState('');
  const hasDraft = Boolean(draft.trim());
  const [sendButtonProgress] = useState(() => new Animated.Value(0));
  const [quickMessagesOpen, setQuickMessagesOpen] = useState(false);
  const [gifPickerVisible, setGifPickerVisible] = useState(false);
  const [gifSheetDragY] = useState(() => new Animated.Value(0));
  const gifSheetPanResponder = useMemo(() => PanResponder.create({
    // Let taps on the search/close control pass through; claim only a vertical drag.
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > 4 && gesture.dy > Math.abs(gesture.dx),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_event, gesture) => gifSheetDragY.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dy > 90 || gesture.vy > 0.85) {
        Animated.timing(gifSheetDragY, {
          toValue: Dimensions.get('window').height,
          duration: 180,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) {
            setGifPickerVisible(false);
          }
        });
      } else {
        Animated.spring(gifSheetDragY, { toValue: 0, tension: 120, friction: 16, useNativeDriver: true }).start();
      }
    },
    onPanResponderTerminate: () => {
      Animated.spring(gifSheetDragY, { toValue: 0, tension: 120, friction: 16, useNativeDriver: true }).start();
    },
  }), [gifSheetDragY]);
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
  const [showActivityLogs, setShowActivityLogs] = useState(true);
  const [reactionPickerMessageId, setReactionPickerMessageId] = useState<string>();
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
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const screen = Dimensions.get('screen');
  const landscape = screen.width > screen.height;
  const party = tab === 'Party';
  const { messages, unread, previews, readReceipts, typingUsers, presence, connected, error: roomError, send, sendGif, sendReaction, sendTyping, dismissPreview, playback, sourceVersion, sendPlayback, selectedSource, selectEpisode, leaveRoom } = usePartyChat(roomId, account.session?.token, party && playerReady && (!landscape || chatOpen), account.session?.account.id, account.session?.account.nickname);
  const messagePositions = useMemo(() => new Map(messages.map((message, index) => [message.id, index])), [messages]);
  const lastOwnMessageId = useMemo(() => [...messages].reverse().find((message) => message.kind === 'chat' && message.accountId === account.session?.account.id)?.id,
    [messages, account.session?.account.id]);
  const playbackSource = selectedSource ? getPlaybackSource(selectedSource) : undefined;
  const partyUrl = playbackSource ? selectedSource : undefined;
  const inPlayback = party && Boolean(partyUrl);
  const expanded = inPlayback && landscape;
  const chatVisible = inPlayback && (!expanded || chatOpen);
  const chatPaneVisible = chatVisible || (expanded && landscapeChat === 'closing');
  const typingInChat = chatPaneVisible && keyboardVisible;
  const keepLandscapePlayerFrame = expanded && gifPickerVisible && gifSearchOpen && keyboardVisible && stableContentHeight.current > 0;
  const showDock = !expanded && !keyboardVisible && (tab !== 'Browser' || browserHomeLoaded);
  const dockTint = Platform.OS === 'android'
    ? mode === 'dark' ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'
    : mode;
  const dockInset = showDock ? dockClearance : 0;
  const landscapeChatWidth = Math.max(220, width * 0.35);
  const dockWidth = Math.max(0, Math.min(320, width - insets.left - insets.right - 64));
  const tabWidth = (dockWidth - 12) / tabs.length;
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
  const pageScript = playerPageScript(partyUrl, expanded, expanded && chatOpen, unread, previews, gifPickerVisible);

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
    if (!playbackSource || getPlaybackSource(url) !== playbackSource || url === partyUrl || url === requestedPartyUrl.current) return;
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
    if (!typingInChat) return;
    const frame = requestAnimationFrame(() => chatList.current?.scrollToEnd({ animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [typingInChat]);

  useEffect(() => {
    if (!messages.length || !chatAtBottom.current) return;
    const frame = requestAnimationFrame(() => chatList.current?.scrollToEnd({ animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [messages.length]);

  useEffect(() => {
    const animation = Animated.timing(sendButtonProgress, {
      toValue: hasDraft ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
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
    if (tab !== 'Browser') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!browserCanGoBack.current) return false;
      browserView.current?.goBack();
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
      Alert.alert('Không đổi được hướng màn hình', 'Hãy bật tự động xoay rồi thử lại.');
    } finally {
      changingOrientation.current = false;
    }
  }, [inPlayback, landscape]);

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
    if (tab !== 'Browser' || getPlaybackSource(url) !== vieFlix) return;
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
    }
    if (id) setTab('Party');
  }

  function sendDraft() {
    if (!send(draft)) return;
    sendTyping(false);
    setDraft('');
    chatList.current?.scrollToEnd({ animated: true });
  }

  function sendQuickMessage(message: string) {
    if (!send(message)) return;
    sendTyping(false);
    setQuickMessagesOpen(false);
    chatList.current?.scrollToEnd({ animated: true });
  }

  function sendGifMessage(gif: GifAttachment) {
    if (!sendGif(gif)) return;
    setGifPickerVisible(false);
    chatList.current?.scrollToEnd({ animated: true });
  }

  function confirmLeaveRoom() {
    if (!roomId) return;
    Alert.alert('Thoát phòng?', 'Bạn sẽ rời phiên xem chung hiện tại.', [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Thoát phòng', style: 'destructive', onPress: async () => { await leaveRoom(); switchRoom(); } },
    ]);
  }

  function renderPageError(code: number, description: string, retry: () => void) {
    return (
      <View style={styles.error}>
        <Text style={styles.heading}>Không tải được trang</Text>
        <Text style={styles.hint}>{code} · {description}</Text>
        <Pressable accessibilityRole="button" style={styles.retry} onPress={retry}>
          <Text style={styles.label}>Thử lại</Text>
        </Pressable>
      </View>
    );
  }

  function reloadBrowserHome() {
    setBrowserHomeLoaded(false);
    browserView.current?.reload();
  }

  return (
    <View style={styles.appRoot}>
    <SafeAreaView style={styles.screen} edges={expanded ? [] : keyboardVisible ? ['top', 'left', 'right'] : undefined}>
      <Stack.Screen options={{ navigationBarHidden: expanded }} />
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} hidden={expanded} />
      <View ref={contentBounds} collapsable={false}
        style={[styles.content, keepLandscapePlayerFrame && { flex: 0, flexShrink: 0, height: stableContentHeight.current }]}
        onTouchStart={() => {
          if (reactionPickerMessageId) setReactionPickerMessageId(undefined);
          if (quickMessagesOpen) setQuickMessagesOpen(false);
        }}
        onLayout={({ nativeEvent }) => {
          setContentHeight(nativeEvent.layout.height);
          if (!(expanded && gifPickerVisible && gifSearchOpen)) stableContentHeight.current = nativeEvent.layout.height;
        }}>
        <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === 'ios' && !chatPaneVisible}
          style={[styles.content, !chatPaneVisible && keyboardVisible && keyboardOverlap > 0 && { paddingBottom: keyboardOverlap }]}>
          <BlurTargetView ref={setDockBackdrop} style={styles.content}>
            <View
              collapsable={false}
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.screen }]}
            />
            {tab === 'Profile' && (
              <PartyProfile account={account} roomId={roomId} connected={connected} bottomInset={dockInset} quickMessages={quickMessages} onQuickMessagesChange={setQuickMessages} onLogout={() => switchRoom()} onLeave={confirmLeaveRoom} onJoin={switchRoom} onBack={() => setTab('Browser')} />
            )}

            <View style={[styles.content, tab !== 'Browser' && styles.hidden]}>
              <WebView<unknown>
                ref={browserView}
                source={{ uri: vieFlix.home }}
                originWhitelist={['https://*']}
                sharedCookiesEnabled
                injectedJavaScriptBeforeContentLoaded={vieFlixPageScript}
                injectedJavaScript={vieFlixBrowserScript}
                onLoadEnd={() => setBrowserHomeLoaded(true)}
                onError={() => setBrowserHomeLoaded(true)}
                onNavigationStateChange={({ canGoBack }) => { browserCanGoBack.current = canGoBack; }}
                onShouldStartLoadWithRequest={({ isTopFrame, url }) => {
                  if (!isTopFrame) return true;
                  const nextUrl = url.split('#')[0];
                  if (getPlaybackSource(nextUrl) !== vieFlix) return true;
                  openPlaybackPage(nextUrl, false);
                  return false;
                }}
                onMessage={({ nativeEvent }) => {
                  if (!vieFlix.siteUrlPattern.test(nativeEvent.url)) return;
                  try {
                    const selection = JSON.parse(nativeEvent.data);
                    if (typeof selection?.url === 'string') openPlaybackPage(selection.url, selection.userAction === true);
                  } catch {
                    openPlaybackPage(nativeEvent.data, false);
                  }
                }}
                renderError={(_domain, code, description) => renderPageError(code, description, reloadBrowserHome)}
              />
            </View>
              <KeyboardAvoidingView
                behavior="padding"
                enabled={chatPaneVisible && !gifPickerVisible}
                style={[styles.content, expanded && styles.horizontal, !party && styles.hidden]}
            >
              {party && !partyUrl && <PartyLobby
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
                    if (isTopFrame && getPlaybackSource(nextUrl) === playbackSource && nextUrl !== partyUrl) {
                      selectPartyUrl(nextUrl, false);
                      return false;
                    }
                    return true;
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
                  renderError={(_domain, code, description) => renderPageError(code, description, () => partyView.current?.reload())}
                  onMessage={({ nativeEvent }) => {
                    if (!playbackSource?.siteUrlPattern.test(nativeEvent.url)) return;
                    if (nativeEvent.data.startsWith('party-episode:') && inPlayback) {
                      const payload = nativeEvent.data.slice('party-episode:'.length);
                      try {
                        const episode = JSON.parse(payload);
                        if (typeof episode?.url === 'string') selectPartyUrl(episode.url, episode.userAction === true);
                      } catch {
                        selectPartyUrl(payload, false);
                      }
                    }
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
                      <>
                        <ActivityIndicator color={colors.accent} size="large" />
                      </>
                    )}
                  </View>
                )}
              </View>}

              {chatPaneVisible && (
                <ChatPane visible={chatVisible} animatedProgress={expanded ? chatTransitionProgress : undefined} style={[
                  styles.chat,
                  expanded && { flex: 0, width: landscapeChatWidth, alignSelf: 'flex-start' },
                  typingInChat && styles.chatTyping,
                  typingInChat && !expanded && styles.chatTypingPortrait,
                  !!dockInset && { paddingBottom: dockInset },
                  expanded && styles.chatLandscape,
                ]} onTouchStart={() => {
                  if (reactionPickerMessageId) setReactionPickerMessageId(undefined);
                  if (quickMessagesOpen) setQuickMessagesOpen(false);
                }}>
                  {!expanded && !typingInChat && (
                    <View style={styles.chatHeader}>
                      <View style={styles.chatHeadingGroup}>
                        <View style={styles.chatRoomDetails}>
                          {(connected || roomError) && <Text numberOfLines={1} style={styles.chatTitle}>{presence?.name || roomId}</Text>}
                          <View style={styles.chatStatusRow}>
                            {connected || roomError
                              ? <View style={[styles.chatStatusDot, connected ? styles.chatStatusOnline : styles.chatStatusOffline]} />
                              : <ActivityIndicator size="small" color={colors.warning} />}
                            <Text style={styles.chatStatusText}>{presence ? presence.memberCount + ' \u0111ang xem' : connected ? '\u0110\u00e3 k\u1ebft n\u1ed1i' : roomError ? 'M\u1ea5t k\u1ebft n\u1ed1i' : '\u0110ang k\u1ebft n\u1ed1i'}</Text>
                          </View>
                        </View>
                      </View>
                      {!!roomId && (
                        <>
                          <Pressable accessibilityRole="button"
                            accessibilityLabel={showActivityLogs ? 'Chỉ hiển thị tin nhắn' : 'Hiển thị cả nhật ký hoạt động'}
                            style={[styles.chatFilter, !showActivityLogs && styles.chatFilterActive]}
                            onPress={() => setShowActivityLogs((show) => !show)}>
                            <Feather name={showActivityLogs ? 'list' : 'message-circle'} size={17} color={showActivityLogs ? colors.muted : colors.accent} />
                          </Pressable>
                          <Pressable accessibilityRole="button" accessibilityLabel="Chia sẻ mã phòng" style={styles.chatAction} onPress={() => { void shareRoom(roomId); }}>
                            <Feather name="share-2" size={17} color={colors.muted} />
                          </Pressable>
                          <Pressable accessibilityRole="button" accessibilityLabel="Thoát phòng" style={styles.chatAction} onPress={confirmLeaveRoom}>
                            <Feather name="log-out" size={17} color={colors.muted} />
                          </Pressable>
                        </>
                      )}
                    </View>
                  )}
                  {!connected && !!roomError && <Text style={styles.chatConnectionHint}>{roomError}</Text>}
                  <ScrollView
                    ref={chatList}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    style={styles.messages}
                    contentContainerStyle={[styles.messagesContent, !messages.length && styles.messagesEmptyContent]}
                    onLayout={typingInChat ? () => chatList.current?.scrollToEnd({ animated: false }) : undefined}
                    onScroll={({ nativeEvent }) => {
                      const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
                      chatAtBottom.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 48;
                    }}
                    scrollEventThrottle={100}
                    onContentSizeChange={() => {
                      if (chatAtBottom.current) chatList.current?.scrollToEnd({ animated: false });
                    }}
                  >
                    {!messages.length ? (
                      <View style={styles.chatEmpty}>
                        <View style={styles.chatEmptyIcon}><Feather name="message-square" size={20} color={colors.accent} /></View>
                        <Text style={styles.chatEmptyTitle}>Bắt đầu cuộc trò chuyện</Text>
                        <Text style={styles.chatEmptyHint}>Tin nhắn và hoạt động xem phim sẽ hiện ở đây.</Text>
                      </View>
                    ) : messages.filter((message) => showActivityLogs || message.kind !== 'activity').map((message, index, visibleMessages) => {
                      const activity = message.kind === 'activity';
                      const ownMessage = !activity && message.accountId === account.session?.account.id;
                      const timestamp = new Date(message.createdAt);
                      const previousMessage = index > 0 ? visibleMessages[index - 1] : undefined;
                      const previousTimestamp = index > 0 ? new Date(visibleMessages[index - 1].createdAt) : undefined;
                      const nextMessage = index + 1 < visibleMessages.length ? visibleMessages[index + 1] : undefined;
                      const nextTimestamp = index + 1 < visibleMessages.length ? new Date(visibleMessages[index + 1].createdAt) : undefined;
                      const sameSenderGroup = !activity && previousMessage?.kind === 'chat' && previousMessage.accountId === message.accountId &&
                        !!previousTimestamp && timestamp.getTime() - previousTimestamp.getTime() <= 2 * 60 * 1000;
                      const nextSameSenderGroup = !activity && nextMessage?.kind === 'chat' && nextMessage.accountId === message.accountId &&
                        !!nextTimestamp && nextTimestamp.getTime() - timestamp.getTime() <= 2 * 60 * 1000;
                      const showTime = !previousTimestamp ||
                        timestamp.getFullYear() !== previousTimestamp.getFullYear() ||
                        timestamp.getMonth() !== previousTimestamp.getMonth() ||
                        timestamp.getDate() !== previousTimestamp.getDate() ||
                        timestamp.getHours() !== previousTimestamp.getHours() ||
                        timestamp.getMinutes() !== previousTimestamp.getMinutes();
                      const time = timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                      if (activity) {
                        return (
                          <View key={message.id} style={styles.chatMessageGroup}>
                            {showTime && <Text style={styles.chatTimestampDivider}>{time}</Text>}
                            <View style={styles.activityMessageRow}>
                              <View style={styles.activityMessage}>
                                <Feather name="activity" size={13} color={colors.accent} />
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
                      const groupedBubbleStyle = sameSenderGroup
                        ? ownMessage
                          ? nextSameSenderGroup ? styles.chatBubbleOwnGroupMiddle : styles.chatBubbleOwnGroupEnd
                          : nextSameSenderGroup ? styles.chatBubbleOtherGroupMiddle : styles.chatBubbleOtherGroupEnd
                        : nextSameSenderGroup
                          ? ownMessage ? styles.chatBubbleOwnGroupStart : styles.chatBubbleOtherGroupStart
                          : undefined;
                      const messagePosition = messagePositions.get(message.id) ?? -1;
                      const seenByCount = readReceipts.filter((receipt) => receipt.accountId !== message.accountId &&
                        (messagePositions.get(receipt.lastReadEventId) ?? -1) >= messagePosition).length;
                      return (
                        <View key={message.id} style={[styles.chatMessageGroup, sameSenderGroup && !showTime && styles.chatMessageGroupContinued]}>
                          {showTime && <Text style={styles.chatTimestampDivider}>{time}</Text>}
                          <View style={[styles.chatMessageRow, ownMessage && styles.chatMessageRowOwn, reactionPickerMessageId === message.id && styles.chatMessageRowActive]}>
                            <View style={[styles.chatMessageBody, ownMessage && styles.chatMessageBodyOwn]}>
                              {!ownMessage && !sameSenderGroup && <Text style={styles.chatSender}>{message.nickname}</Text>}
                              <View style={styles.chatMessageLine}>
                              {gifMessage ? (
                                <Pressable accessibilityRole="button" accessibilityLabel="Nhấn giữ để thả cảm xúc" delayLongPress={300}
                                  onLongPress={() => setReactionPickerMessageId((current) => current === message.id ? undefined : message.id)}
                                  style={[styles.gifMessage, ownMessage && styles.gifMessageOwn]}>
                                  <Image source={{ uri: message.attachment!.url }} contentFit="contain" autoplay
                                    style={[styles.chatGif, { width: chatGifWidth, height: chatGifWidth / gifAspectRatio }]}
                                    accessibilityLabel={message.attachment!.title || 'GIF'} />
                                </Pressable>
                              ) : (
                                <Pressable accessibilityRole="button" accessibilityLabel="Nhấn giữ để thả cảm xúc" delayLongPress={300}
                                  onLongPress={() => setReactionPickerMessageId((current) => current === message.id ? undefined : message.id)}
                                  style={[styles.chatBubble, ownMessage ? styles.chatBubbleOwn : styles.chatBubbleOther, groupedBubbleStyle, emojiMessage && styles.chatEmojiBubble]}>
                                  <Text style={[styles.chatMessageText, emojiMessage && styles.chatEmojiText]}>{message.content}</Text>
                                </Pressable>
                              )}
                              </View>
                            {!!message.reactions?.length && <AnimatedReactionBar style={[styles.reactionRow, ownMessage && styles.reactionRowOwn]}>
                              {(message.reactions ?? []).map((reaction) => (
                                <Pressable key={reaction.emoji} accessibilityRole="button" accessibilityLabel={`Cảm xúc ${reaction.emoji}`}
                                  onPress={() => sendReaction(message.id, reaction.emoji)}
                                  style={[styles.reactionChip, reaction.accountIds.includes(account.session?.account.id ?? '') && styles.reactionChipSelected]}>
                                  <Text style={styles.reactionEmoji}>{reaction.emoji}</Text>
                                </Pressable>
                              ))}
                            </AnimatedReactionBar>}
                            {reactionPickerMessageId === message.id && (
                              <AnimatedReactionBar style={[styles.reactionPicker, ownMessage && styles.reactionPickerOwn]}>
                                {['👍', '👌', '🤣', '😮', '😢', '🔥'].map((emoji, index) => (
                                  <AnimatedStaggeredItem key={emoji} index={index}>
                                    <Pressable accessibilityRole="button" accessibilityLabel={`Thả ${emoji}`}
                                      onPress={() => { sendReaction(message.id, emoji); setReactionPickerMessageId(undefined); }}
                                      style={styles.reactionOption}>
                                      <Text style={styles.reactionOptionText}>{emoji}</Text>
                                    </Pressable>
                                  </AnimatedStaggeredItem>
                                ))}
                              </AnimatedReactionBar>
                            )}
                            {ownMessage && message.id === lastOwnMessageId && (
                              <View style={styles.chatReadStatus}>
                                <Feather name={seenByCount ? 'check-circle' : 'check'} size={12} color={seenByCount ? colors.accent : colors.muted} />
                                <Text style={styles.chatReadStatusText}>{seenByCount ? 'Đã xem' : 'Đã gửi'}</Text>
                              </View>
                            )}
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </ScrollView>
                  {!!typingUsers.length && <Text numberOfLines={1} style={styles.typingIndicator}>
                    {typingUsers.length === 1
                      ? `${typingUsers[0].nickname} đang nhập...`
                      : `${typingUsers[0].nickname} và ${typingUsers.length - 1} người đang nhập...`}
                  </Text>}
                  {quickMessagesOpen && !typingInChat && quickMessages.length > 0 && (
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
                  <View style={styles.composer}>
                    <View style={styles.composerField}>
                    <TextInput
                      keyboardAppearance={mode}
                      accessibilityLabel="Tin nhắn"
                      value={draft}
                      onChangeText={(text) => { setDraft(text); sendTyping(Boolean(text.trim())); }}
                      onBlur={() => sendTyping(false)}
                      placeholder={'Nhắn tin'}
                      placeholderTextColor={colors.muted}
                      editable={connected}
                      maxLength={1000}
                      disableFullscreenUI
                      submitBehavior="submit"
                      onSubmitEditing={sendDraft}
                      style={styles.composerInput}
                    />
                    <Pressable accessibilityRole="button" accessibilityLabel="Tìm GIF" style={styles.gifButton}
                      disabled={!connected} onPress={() => {
                        sendTyping(false);
                        gifSheetDragY.setValue(0);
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
                      accessibilityState={{ expanded: quickMessagesOpen }}
                        style={styles.quickMessageToggle}
                      onTouchStart={(event) => event.stopPropagation()}
                      onPress={() => setQuickMessagesOpen((open) => !open)}>
                        <MaterialCommunityIcons name="party-popper" size={19} color={quickMessagesOpen ? '#ef4444' : colors.muted} />
                    </Pressable>
                    <Animated.View
                      pointerEvents={hasDraft ? 'auto' : 'none'}
                      accessibilityElementsHidden={!hasDraft}
                      importantForAccessibility={hasDraft ? 'auto' : 'no-hide-descendants'}
                      style={{
                        width: sendButtonProgress.interpolate({ inputRange: [0, 1], outputRange: [0, 36] }),
                        opacity: sendButtonProgress,
                        overflow: 'hidden',
                        transform: [{ translateX: sendButtonProgress.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
                      }}
                    >
                      <Pressable accessibilityRole="button" accessibilityLabel="Gửi tin nhắn" style={styles.chatSend}
                        disabled={!connected || !hasDraft} onPress={sendDraft}>
                        <Feather name="send" size={17} style={styles.chatSendIcon} color={connected && hasDraft ? '#ef4444' : colors.muted} />
                      </Pressable>
                    </Animated.View>
                    </View>
                  </View>
                  <Modal visible={chatVisible && gifPickerVisible} transparent animationType="slide" onRequestClose={() => setGifPickerVisible(false)}>
                    <View style={styles.gifModalBackdrop} onLayout={({ nativeEvent }) => {
                      if (!gifSearchOpen && !keyboardVisible && Math.abs(gifModalBaseHeight - nativeEvent.layout.height) > 1) {
                        setGifModalBaseHeight(nativeEvent.layout.height);
                      }
                    }}>
                      <Pressable accessibilityRole="button" accessibilityLabel="Đóng tìm GIF" style={StyleSheet.absoluteFill} onPress={() => setGifPickerVisible(false)} />
                      <Animated.View style={[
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
                        { transform: [{ translateY: gifSheetDragY }] },
                      ]}>
                        <View collapsable={false} accessible accessibilityRole="button" accessibilityLabel="Kéo xuống để đóng GIF" {...gifSheetPanResponder.panHandlers} style={styles.gifDragHandleArea}>
                          <View style={[styles.gifDragHandle, { backgroundColor: colors.text }]} />
                        </View>
                        <View style={styles.gifCategoryRow}>
                          <Pressable accessibilityRole="button" accessibilityLabel={gifSearchOpen ? 'Đóng tìm kiếm' : 'Tìm kiếm GIF'}
                            onPress={() => {
                              Keyboard.dismiss();
                              const returnToTrending = gifSearchOpen;
                              setGifQuery('');
                              setGifCategory(returnToTrending ? 'trending' : null);
                              const cached = restoreGifResultsFromCache(returnToTrending ? gifResultsCacheKey(gifPlatform, true, '') : '');
                              setGifLoading(Boolean(account.session?.token && returnToTrending && !cached));
                              setGifError('');
                              setGifSearchOpen((open) => !open);
                          }} hitSlop={12} style={styles.gifSearchToggle}>
                            <Feather name={gifSearchOpen ? 'x' : 'search'} size={18} color={gifSearchOpen ? colors.muted : '#ef4444'} />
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
                                style={[styles.gifCategoryTab, selected && styles.gifCategoryTabSelected]}>
                                {category.icon.family === 'Feather'
                                  ? <Feather name={category.icon.name} size={18} color={selected ? colors.accent : colors.muted} />
                                  : <MaterialCommunityIcons name={category.icon.name} size={21} color={selected ? colors.accent : colors.muted} />}
                              </Pressable>
                            );
                          })}
                            </ScrollView>
                          )}
                        </View>
                        {gifLoading && <ActivityIndicator color={colors.accent} style={styles.gifLoading} />}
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
                        {gifLoadingMore && !gifLoading && <ActivityIndicator color={colors.accent} style={styles.gifLoading} />}
                      </Animated.View>
                    </View>
                  </Modal>
                </ChatPane>
              )}
              </KeyboardAvoidingView>
          </BlurTargetView>
        </KeyboardAvoidingView>
      </View>

      {showDock && (
        <View style={[styles.dock, { bottom: insets.bottom + 4, width: dockWidth }]}>
          <View style={styles.tabs}>
            {dockBackdrop && <BlurView blurTarget={blurTarget} intensity={36} tint={dockTint} blurMethod="dimezisBlurViewSdk31Plus" pointerEvents="none" style={StyleSheet.absoluteFill} />}
            <Animated.View pointerEvents="none" style={[
              styles.tabIndicator,
              { width: tabWidth, transform: [{ translateX: Animated.multiply(tabPosition, tabWidth) }] },
            ]} />
            {tabs.map((name) => (
              <Pressable
                key={name}
                accessibilityRole="tab"
                accessibilityState={{ selected: name === tab }}
                style={styles.tab}
                onPress={() => setTab(name)}
              >
                <Feather name={tabIcons[name]} size={17} color={name === tab ? colors.text : colors.muted} />
                <Text style={[styles.label, name === tab && styles.selectedLabel]}>{name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </SafeAreaView>
      <Modal
        visible={tab === 'Browser' && !browserHomeLoaded}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <View style={[styles.browserLoading, { backgroundColor: mode === 'dark' ? 'rgba(0, 0, 0, 0.28)' : 'rgba(255, 255, 255, 0.42)' }]}>
          <ActivityIndicator color={colors.accent} size="large" />
        </View>
      </Modal>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider><WatchParty /></ThemeProvider>
    </SafeAreaProvider>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  appRoot: { flex: 1, backgroundColor: colors.screen },
  screen: { flex: 1, backgroundColor: colors.screen },
  browserLoading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1 },
  hidden: { display: 'none' },
  horizontal: { flexDirection: 'row' },
  video: { flex: 1, backgroundColor: '#000' },
  chat: { flex: 1, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 12, backgroundColor: colors.panel },
  chatLandscape: { paddingBottom: 4 },
  chatTyping: { minHeight: 58, paddingVertical: 6 },
  chatTypingPortrait: { minHeight: 89, paddingBottom: 37 },
  chatHeader: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3, marginBottom: 7 },
  chatHeadingGroup: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  chatRoomDetails: { flex: 1, minWidth: 0 },
  chatAction: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: 'transparent' },
  chatFilter: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: 'transparent' },
  chatFilterActive: { backgroundColor: 'transparent' },
  chatSend: { width: 36, height: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  chatSendIcon: { transform: [{ rotate: '45deg' }] },
  chatTitle: { color: colors.muted, fontSize: 14, fontWeight: '700' },
  chatStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  chatStatusDot: { width: 5, height: 5, borderRadius: 3 },
  chatStatusOnline: { backgroundColor: colors.success },
  chatStatusConnecting: { backgroundColor: colors.warning },
  chatStatusOffline: { backgroundColor: colors.danger },
  chatStatusText: { color: colors.muted, fontSize: 10 },
  chatConnectionHint: { color: colors.muted, fontSize: 13, marginBottom: 8 },
  quickMessagesOverlay: { position: 'absolute', right: 12, maxWidth: '88%', height: 42, zIndex: 5, overflow: 'visible', alignSelf: 'flex-end' },
  quickMessagesContent: { flexGrow: 0, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 7, paddingHorizontal: 8, borderRadius: 21, backgroundColor: colors.popup },
  quickMessageChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: 'transparent' },
  quickMessageDisabled: { opacity: 0.45 },
  quickMessageText: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  gifButton: { minWidth: 34, height: 30, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 7, backgroundColor: colors.surface },
  gifButtonText: { color: colors.accent, fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  gifModalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'transparent' },
  gifSheet: { position: 'absolute', zIndex: 10, elevation: 10, padding: 10, paddingBottom: 0, borderRadius: 36, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, backgroundColor: colors.popup },
  gifSheetLandscape: { position: 'absolute', top: undefined, bottom: 0, left: 0, right: 0, height: '83%', borderTopLeftRadius: 36, borderTopRightRadius: 36, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  gifDragHandleArea: { position: 'absolute', top: -7, left: 0, right: 0, height: 16, alignItems: 'center', justifyContent: 'center', zIndex: 20 },
  gifDragHandle: { width: 80, height: 4, borderRadius: 2, opacity: 0.82 },
  gifCategoryRow: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8, zIndex: 11 },
  gifSearchInput: { flex: 1, minWidth: 0, height: 40, paddingHorizontal: 15, paddingVertical: 0, borderRadius: 20, backgroundColor: colors.screen, color: colors.text, fontSize: 14, textAlignVertical: 'center', includeFontPadding: false },
  gifCategoryScroll: { flex: 1, minWidth: 0, height: 40 },
  gifCategoryTabs: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  gifCategoryTab: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: 'transparent' },
  gifSearchToggle: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: 'transparent', zIndex: 12 },
  gifCategoryTabSelected: { backgroundColor: colors.accentSurface },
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
  playerLoading: { ...StyleSheet.absoluteFill, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center', gap: 10 },
  retry: { alignSelf: 'flex-start', marginTop: 12, padding: 10, borderRadius: 8, backgroundColor: colors.selected },
  messages: { flex: 1, minHeight: 0, marginBottom: 8 },
  messagesContent: { gap: 10, paddingVertical: 4 },
  messagesEmptyContent: { flexGrow: 1, justifyContent: 'center' },
  chatEmpty: { alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  chatEmptyIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: colors.accentSurface },
  chatEmptyTitle: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  chatEmptyHint: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  chatMessageGroup: { gap: 4 },
  chatMessageGroupContinued: { marginTop: -8 },
  chatMessageRow: { flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'flex-end', gap: 5 },
  chatMessageRowOwn: { justifyContent: 'flex-end' },
  chatMessageRowActive: { zIndex: 20 },
  chatMessageBody: { flexShrink: 1, maxWidth: '100%', alignItems: 'flex-start', gap: 3, position: 'relative' },
  chatMessageBodyOwn: { alignItems: 'flex-end' },
  chatBubble: { maxWidth: '100%', paddingHorizontal: 13, paddingTop: 10, paddingBottom: 8, borderRadius: 16, gap: 4 },
  chatBubbleOther: { backgroundColor: colors.surface, borderBottomLeftRadius: 5 },
  chatBubbleOwn: { backgroundColor: colors.selected, borderBottomRightRadius: 5 },
  chatBubbleOtherGroupStart: { borderBottomLeftRadius: 6 },
  chatBubbleOtherGroupMiddle: { borderTopLeftRadius: 6, borderBottomLeftRadius: 6 },
  chatBubbleOtherGroupEnd: { borderTopLeftRadius: 6, borderBottomLeftRadius: 16 },
  chatBubbleOwnGroupStart: { borderBottomRightRadius: 6 },
  chatBubbleOwnGroupMiddle: { borderTopRightRadius: 6, borderBottomRightRadius: 6 },
  chatBubbleOwnGroupEnd: { borderTopRightRadius: 6, borderBottomRightRadius: 16 },
  chatEmojiBubble: { padding: 0, backgroundColor: 'transparent', borderRadius: 0 },
  chatSender: { color: colors.muted, fontSize: 13, fontWeight: '500' },
  chatMessageLine: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, maxWidth: '100%' },
  chatMessageText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  chatEmojiText: { fontSize: 32, lineHeight: 40 },
  reactionRow: { minHeight: 24, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  reactionRowOwn: { justifyContent: 'flex-end' },
  reactionChip: { minHeight: 24, minWidth: 28, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7, borderRadius: 12, backgroundColor: colors.surface },
  reactionChipSelected: { backgroundColor: colors.accentSurface },
  reactionEmoji: { fontSize: 12 },
  reactionPicker: { position: 'absolute', top: -40, left: 0, zIndex: 30, flexDirection: 'row', gap: 5, padding: 5, borderRadius: 17, backgroundColor: colors.popup },
  reactionPickerOwn: { left: undefined, right: 0 },
  reactionOption: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: 'transparent' },
  reactionOptionText: { fontSize: 17 },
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
  composer: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  composerField: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 7, borderRadius: 24, backgroundColor: colors.screen },
  quickMessageToggle: { width: 30, height: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  composerInput: { flex: 1, minWidth: 0, minHeight: 40, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'transparent', color: colors.text, fontSize: 15 },
  dock: {
    position: 'absolute', alignSelf: 'center',
    borderRadius: 999, backgroundColor: colors.tabSurface, elevation: 8,
    shadowColor: '#000', shadowOpacity: 0.23, shadowRadius: 14, shadowOffset: { width: 0, height: 6 },
  },
  tabs: {
    flexDirection: 'row', padding: 5,
    borderRadius: 999,
    overflow: 'hidden',
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 8, borderRadius: 999 },
  tabIndicator: { position: 'absolute', left: 5, top: 5, bottom: 5, borderRadius: 999, backgroundColor: colors.selected },
  label: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  selectedLabel: { color: colors.accent },
});

