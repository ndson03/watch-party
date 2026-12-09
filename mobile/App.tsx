import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { lockAsync, OrientationLock, unlockAsync } from 'expo-screen-orientation';
import { Accelerometer } from 'expo-sensors';
import { router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Dimensions, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { browserPlaybackScript, playerPageScript, playUrlPattern, SITE, siteUrlPattern } from './playerPage';
import { colors } from './theme';
import { usePartyChat } from './usePartyChat';
import { PartyLobby, PartyProfile, usePartyAccount } from './PartyAccount';

const tabs = ['Profile', 'Browser', 'Party'] as const;
type Tab = (typeof tabs)[number];
const tabIcons: Record<Tab, keyof typeof Feather.glyphMap> = { Profile: 'user', Browser: 'globe', Party: 'users' };

function WatchParty() {
  const browserView = useRef<WebView<unknown>>(null);
  const partyView = useRef<WebView<unknown>>(null);
  const browserCanGoBack = useRef(false);
  const chatList = useRef<ComponentRef<typeof ScrollView>>(null);
  const { tab: requestedTab } = useLocalSearchParams<{ tab?: string }>();
  const tab = tabs.find((name) => name === requestedTab) ?? 'Browser';
  const account = usePartyAccount();
  const [roomId, setRoomId] = useState<string>();
  const [draft, setDraft] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  const [playerReady, setPlayerReady] = useState(false);
  const [loadingPage, setLoadingPage] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [requestedLandscape, setRequestedLandscape] = useState<boolean>();
  const changingOrientation = useRef(false);
  const { width } = useWindowDimensions();
  const screen = Dimensions.get('screen');
  const landscape = screen.width > screen.height;
  const party = tab === 'Party';
  const { messages, unread, previews, connected, error: roomError, send, dismissPreview, playback, sendPlayback, selectedSource, selectEpisode } = usePartyChat(roomId, account.session?.token, party && playerReady && (!landscape || chatOpen));
  const partyUrl = selectedSource && playUrlPattern.test(selectedSource) ? selectedSource : undefined;
  const inPlayback = party && Boolean(partyUrl);
  const expanded = inPlayback && landscape;
  const chatVisible = inPlayback && (!expanded || chatOpen);
  const typingInChat = chatVisible && keyboardVisible;
  const pageScript = playerPageScript(expanded, expanded && chatOpen, unread, previews);

  useEffect(() => {
    if (playerReady && playback) {
      partyView.current?.injectJavaScript(`window.watchPartyApplyPlayback?.(${JSON.stringify(playback)}); true;`);
    }
  }, [playback, playerReady]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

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
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setRequestedLandscape(undefined);
      router.setParams({ tab: 'Browser' });
      return true;
    });
    return () => {
      subscription.remove();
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

  async function changeOrientation(nextLandscape: boolean) {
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
  }

  function openPlaybackPage(url: string) {
    if (tab !== 'Browser' || !playUrlPattern.test(url)) return;
    if (roomId) selectEpisode(url);
    setTab('Party');
  }

  function switchRoom(id?: string) {
    if (id !== roomId) {
      setPlayerReady(false);
      setLoadFailed(false);
      setLoadingPage(false);
      setDraft('');
      setRoomId(id);
    }
    if (id) setTab('Party');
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

  return (
    <SafeAreaView style={styles.screen} edges={typingInChat ? ['top', 'left', 'right'] : undefined}>
      <StatusBar style="light" />
      {tab === 'Profile' && (
        <PartyProfile account={account} roomId={roomId} onLogout={() => switchRoom()} onLeave={() => switchRoom()} onJoin={switchRoom} />
      )}

      <View style={[styles.content, tab !== 'Browser' && styles.hidden]}>
        <WebView<unknown>
          ref={browserView}
          source={{ uri: SITE }}
          originWhitelist={['https://*']}
          sharedCookiesEnabled
          injectedJavaScript={browserPlaybackScript}
          onNavigationStateChange={({ canGoBack }) => { browserCanGoBack.current = canGoBack; }}
          onShouldStartLoadWithRequest={({ isTopFrame, url }) => {
            if (!isTopFrame || !playUrlPattern.test(url)) return true;
            openPlaybackPage(url);
            return false;
          }}
          onMessage={({ nativeEvent }) => {
            if (siteUrlPattern.test(nativeEvent.url)) openPlaybackPage(nativeEvent.data);
          }}
          renderError={(_domain, code, description) => renderPageError(code, description, () => browserView.current?.reload())}
        />
      </View>

      <KeyboardAvoidingView
        behavior="padding"
        enabled={chatVisible}
        style={[styles.content, expanded && styles.horizontal, !party && styles.hidden]}
      >
        {party && !partyUrl && <PartyLobby
          token={account.session?.token}
          roomId={roomId}
          connected={connected}
          error={roomError}
          onJoin={switchRoom}
          onLeave={() => switchRoom()}
          onBrowse={() => setTab('Browser')}
          onProfile={() => setTab('Profile')}
        />}
        {partyUrl && <View style={[styles.video, inPlayback && !expanded && { flex: 0, flexShrink: 1, height: width * 9 / 16 }]}>
          {partyUrl && <WebView<unknown>
            ref={partyView}
            source={{ uri: partyUrl }}
            originWhitelist={['https://*']}
            sharedCookiesEnabled
            allowsFullscreenVideo
            injectedJavaScript={pageScript}
            mediaPlaybackRequiresUserAction={false}
            onLoadStart={() => {
              setPlayerReady(false);
              setLoadFailed(false);
              setLoadingPage(true);
            }}
            onLoadEnd={() => setLoadingPage(false)}
            onError={({ nativeEvent: { code, description, url } }) => {
              setLoadFailed(true);
              console.warn('WebView load failed', { code, description, url });
            }}
            renderError={(_domain, code, description) => renderPageError(code, description, () => partyView.current?.reload())}
            onMessage={({ nativeEvent }) => {
              if (!siteUrlPattern.test(nativeEvent.url)) return;
              if (nativeEvent.data.startsWith('party-playback:') && inPlayback) {
                try {
                  const event = JSON.parse(nativeEvent.data.slice('party-playback:'.length));
                  if (['PLAY', 'PAUSE', 'SEEK', 'HEARTBEAT'].includes(event?.type) &&
                    Number.isFinite(event.currentTime) && event.currentTime >= 0 &&
                    typeof event.isPlaying === 'boolean' && typeof event.episodeUrl === 'string') {
                    sendPlayback(event);
                  }
                } catch (error) {
                  console.warn('Invalid player event', error);
                }
              }
              if (nativeEvent.data.startsWith('party-preview-ended:')) dismissPreview(nativeEvent.data.slice('party-preview-ended:'.length));
              if (nativeEvent.data === 'party-player-ready') setPlayerReady(true);
              if (nativeEvent.data === 'party-player-missing') setPlayerReady(false);
              if (nativeEvent.data === 'party-toggle-chat' && expanded) setChatOpen((open) => !open);
              if (nativeEvent.data === 'party-expand') void changeOrientation(true);
              if (nativeEvent.data === 'party-collapse') void changeOrientation(false);
            }}
          />}
          {!playerReady && !loadFailed && (
            <View style={styles.error}>
              <Text style={styles.heading}>{loadingPage ? 'Đang mở trình phát…' : partyUrl ? 'Chưa tìm thấy trình phát' : 'Chưa chọn phim'}</Text>
              {!loadingPage && <Text style={styles.hint}>Dùng nút Quay lại của Android để chọn phim trong Browser.</Text>}
            </View>
          )}
        </View>}

        {chatVisible && (
          <View style={[styles.chat, expanded && { flex: 0, width: Math.max(200, width * 0.3) }, typingInChat && styles.chatTyping]}>
            {!typingInChat && <Text style={styles.heading}>Chat</Text>}
            {!connected && (
              <Text style={styles.hint}>{roomError || 'Đang kết nối phòng…'}</Text>
            )}
            <ScrollView
              ref={chatList}
              style={styles.messages}
              onContentSizeChange={() => chatList.current?.scrollToEnd({ animated: false })}
            >
              {messages.map((message) => (
                <Text key={message.id} style={styles.message}>
                  <Text style={styles.sender}>{message.nickname} </Text>{message.content}
                </Text>
              ))}
            </ScrollView>
            <TextInput
              accessibilityLabel="Tin nhắn"
              value={draft}
              onChangeText={setDraft}
              placeholder="Nhập tin nhắn…"
              placeholderTextColor="#a0a6b7"
              editable={connected}
              maxLength={1000}
              disableFullscreenUI
              submitBehavior="submit"
              onSubmitEditing={() => { if (send(draft)) setDraft(''); }}
              style={styles.input}
            />
          </View>
        )}
      </KeyboardAvoidingView>

      {!expanded && !keyboardVisible && (
        <View style={styles.tabs}>
          <BlurView intensity={55} tint="dark" blurMethod="dimezisBlurViewSdk31Plus" pointerEvents="none" style={StyleSheet.absoluteFill} />
          {tabs.map((name) => (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: name === tab }}
              style={[styles.tab, name === tab && styles.selected]}
              onPress={() => setTab(name)}
            >
              <Feather name={tabIcons[name]} size={19} color={name === tab ? colors.accent : colors.muted} />
              <Text style={[styles.label, name === tab && styles.selectedLabel]}>{name}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <WatchParty />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  content: { flex: 1 },
  hidden: { display: 'none' },
  horizontal: { flexDirection: 'row' },
  video: { flex: 1, backgroundColor: '#000' },
  chat: { flex: 1, padding: 14, backgroundColor: colors.panel },
  chatTyping: { minHeight: 60, paddingVertical: 8 },
  heading: { color: colors.text, fontSize: 19, fontWeight: '600', marginBottom: 8 },
  hint: { color: colors.muted, fontSize: 14 },
  error: { ...StyleSheet.absoluteFill, backgroundColor: colors.panel, padding: 16, justifyContent: 'center' },
  retry: { alignSelf: 'flex-start', marginTop: 12, padding: 10, borderRadius: 8, backgroundColor: colors.selected },
  input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 8, padding: 12 },
  messages: { flex: 1, marginBottom: 8 },
  message: { color: colors.text, paddingVertical: 3 },
  sender: { color: colors.accent, fontWeight: '600' },
  tabs: {
    flexDirection: 'row', marginHorizontal: 14, marginBottom: 8, padding: 5, gap: 5,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', borderRadius: 20,
    overflow: 'hidden', backgroundColor: 'rgba(20,24,36,0.5)',
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8, borderRadius: 15 },
  selected: { backgroundColor: 'rgba(174,186,255,0.16)' },
  label: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  selectedLabel: { color: colors.accent },
});

