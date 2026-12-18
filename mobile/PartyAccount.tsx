import * as SecureStore from 'expo-secure-store';
import { Directory, File, Paths } from 'expo-file-system';
import { getContentUriAsync } from 'expo-file-system/legacy';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Animated, BackHandler, Keyboard, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { LoadingIndicator } from './LoadingIndicator';
import { PullRefreshIndicator, pullRefreshThreshold } from './PullRefreshIndicator';
import { partyRequest, roomCodePattern, type Account, type RoomEvent, type RoomPresence, type RoomSummary, type VieFlixConfig } from './partyApi';
import { isEmojiOnlyMessage } from './chatUtils';
import { useTheme, type ThemeColors } from './theme';
import type { useAppUpdate } from './useAppUpdate';

export function shareRoom(id: string) {
  return Share.share({ message: id });
}

function formatActivityDuration(seconds = 0) {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days) return `${days}n ${hours}g`;
  if (hours) return `${hours}g ${minutes}p`;
  if (minutes) return `${minutes}p`;
  return `${total}s`;
}

function useKeyboardScroll() {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const frame = useRef<number | undefined>(undefined);

  function revealFocusedInput() {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      const scroll = ref.current;
      const viewport = scroll?.getNativeScrollRef();
      const input = TextInput.State.currentlyFocusedInput();
      if (!scroll || !viewport || !input || !Keyboard.isVisible()) return;
      viewport.measureInWindow((_x, top, _width, height) => {
        input.measureInWindow((_inputX, inputTop, _inputWidth, inputHeight) => {
          if (input !== TextInput.State.currentlyFocusedInput() || ref.current !== scroll) return;
          const overflow = inputTop + inputHeight + 12 - (top + height);
          const underflow = inputTop - top - 8;
          const adjustment = overflow > 0 ? overflow : Math.min(0, underflow);
          if (adjustment) scroll.scrollTo({ y: Math.max(0, offset.current + adjustment), animated: true });
        });
      });
    });
  }

  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', revealFocusedInput);
    return () => {
      subscription.remove();
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    };
  }, []);

  return {
    revealFocusedInput,
    scrollProps: {
      ref,
      onLayout: revealFocusedInput,
      scrollEventThrottle: 16,
      onScroll: (event: import('react-native').NativeSyntheticEvent<import('react-native').NativeScrollEvent>) => {
        offset.current = event.nativeEvent.contentOffset.y;
      },
    },
  };
}

function ThemeToggle() {
  const { colors, mode, setMode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const scale = useRef(new Animated.Value(1)).current;
  const transition = useRef(new Animated.Value(mode === 'dark' ? 1 : 0)).current;
  const dark = mode === 'dark';

  useEffect(() => {
    const animation = Animated.timing(transition, {
      toValue: dark ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [dark, transition]);

  function animatePress(value: number) {
    Animated.spring(scale, { toValue: value, speed: 28, bounciness: 4, useNativeDriver: true }).start();
  }

  return (
    <Pressable accessibilityRole="switch" accessibilityLabel="Giao diện tối" accessibilityState={{ checked: dark }}
      hitSlop={6} onPressIn={() => animatePress(0.9)} onPressOut={() => animatePress(1)} onPress={() => setMode(dark ? 'light' : 'dark')}>
      <Animated.View style={[styles.themeToggle, { transform: [{ scale }] }]}>
        <Animated.View style={[styles.themeThumb, { transform: [{ translateX: transition.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] }]}>
          <Feather name={dark ? 'moon' : 'sun'} size={15} color={colors.onAccent} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const sessionKey = 'watch-party-session';
type Session = { account: Account; token: string };

export function usePartyAccount() {
  const [session, setSession] = useState<Session>();
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function restore() {
      const token = await SecureStore.getItemAsync(sessionKey);
      if (!token) return;
      const account = await partyRequest<Account>('/auth/me', token);
      if (active) setSession({ token, account });
    }
    void restore().catch((failure) => { if (active) setError(failure.message); })
      .finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, []);
  async function authenticate(action: 'login' | 'register', username: string, password: string, nickname: string) {
    const result = await partyRequest<Session>(`/auth/${action}`, undefined, { username, password, nickname });
    await SecureStore.setItemAsync(sessionKey, result.token);
    setError('');
    setSession(result);
  }
  async function logout() {
    if (!session) return;
    await partyRequest('/auth/logout', session.token, {});
    await SecureStore.deleteItemAsync(sessionKey);
    setSession(undefined);
  }
  return { session, restoring, error, authenticate, logout };
}

function Button({ label, onPress, disabled, busy, icon, variant = 'secondary' }: {
  label: string; onPress: () => void; disabled?: boolean; busy?: boolean; icon: keyof typeof Feather.glyphMap;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const iconColor = variant === 'primary' ? colors.onBrand : variant === 'danger' ? colors.danger : colors.accent;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled }} disabled={disabled} onPress={onPress} style={[
      styles.partyButton,
      variant === 'primary' && styles.partyButtonPrimary,
      variant === 'danger' && styles.partyButtonDanger,
      disabled && styles.partyButtonDisabled,
    ]}>
      {busy ? <ActivityIndicator color={iconColor} size={18} style={styles.partyButtonSpinner} /> : <Feather name={icon} size={18} color={iconColor} />}
      <Text style={[styles.partyButtonText, variant === 'primary' && styles.partyButtonTextPrimary, variant === 'danger' && styles.partyButtonTextDanger]}>{label}</Text>
    </Pressable>
  );
}

type DialogAction = {
  text: string;
  style?: 'cancel' | 'destructive';
  icon?: keyof typeof Feather.glyphMap;
  onPress?: () => void;
};

type DialogRequest = { title: string; message: string; actions: DialogAction[] };
type ShowDialog = (title: string, message: string, actions?: DialogAction[]) => void;

const PartyDialogContext = createContext<{ showDialog: ShowDialog; dialogOpen: boolean } | null>(null);

export function usePartyDialog() {
  const context = useContext(PartyDialogContext);
  if (!context) throw new Error('PartyDialogProvider is required');
  return context;
}

function PartyDialog({ title, subtitle, children, actions, onClose }: {
  title: string; subtitle?: string; children: ReactNode; actions: ReactNode; onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Modal visible transparent animationType="fade" supportedOrientations={['portrait', 'landscape']} onRequestClose={onClose}>
      <View style={styles.dialogBackdrop}>
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <View>
            <Text accessibilityRole="header" style={styles.profileName}>{title}</Text>
            {subtitle && <Text style={styles.muted}>{subtitle}</Text>}
          </View>
          {children}
          <View style={styles.dialogActions}>{actions}</View>
        </View>
      </View>
    </Modal>
  );
}

export function PartyDialogProvider({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [dialog, setDialog] = useState<DialogRequest>();
  const showDialog = useCallback<ShowDialog>((title, message, actions = [{ text: 'Đóng' }]) => {
    setDialog({ title, message, actions });
  }, []);
  const dialogOpen = Boolean(dialog);
  const context = useMemo(() => ({ showDialog, dialogOpen }), [showDialog, dialogOpen]);

  return (
    <PartyDialogContext.Provider value={context}>
      {children}
      {dialog && (
        <PartyDialog title={dialog.title} onClose={() => setDialog(undefined)} actions={dialog.actions.map((action) => (
          <Button key={action.text} label={action.text}
            icon={action.icon ?? (action.style === 'cancel' ? 'x' : 'check')}
            variant={action.style === 'destructive' ? 'danger' : action.style === 'cancel' ? 'secondary' : 'primary'}
            onPress={() => {
              setDialog(undefined);
              action.onPress?.();
            }} />
        ))}>
          <ScrollView style={styles.dialogBody}>
            <Text style={styles.dialogText}>{dialog.message}</Text>
          </ScrollView>
        </PartyDialog>
      )}
    </PartyDialogContext.Provider>
  );
}

const downloadMegabytes = new Intl.NumberFormat('vi-VN', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function AppUpdateDialog({ update, onClose }: {
  update: ReturnType<typeof useAppUpdate>['prompt'];
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { showDialog, dialogOpen } = usePartyDialog();
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; downloadedMB: number; totalMB?: number }>();
  const [downloadedUrl, setDownloadedUrl] = useState<string>();
  if (!update || dialogOpen) return null;
  const downloaded = downloadedUrl === update.apkUrl;

  async function install(apk: NonNullable<typeof update>) {
    if (installing) return;
    setInstalling(true);
    const directory = new Directory(Paths.cache, 'app-update');
    const destination = new File(directory, 'update.apk');
    try {
      if (!downloaded || !destination.exists) {
        setDownloadedUrl(undefined);
        setProgress({ percent: 0, downloadedMB: 0 });
        try {
          directory.create({ idempotent: true });
          await File.downloadFileAsync(apk.apkUrl, destination, {
            idempotent: true,
            onProgress: ({ bytesWritten, totalBytes }) => {
              const downloadedMB = Math.round(bytesWritten / 100_000) / 10;
              const totalMB = totalBytes > 0 ? totalBytes / 1_000_000 : undefined;
              const percent = totalBytes > 0 ? Math.min(99, Math.floor(bytesWritten * 100 / totalBytes)) : 0;
              setProgress((current) => current?.percent === percent && current.downloadedMB === downloadedMB &&
                current.totalMB === totalMB ? current : { percent, downloadedMB, totalMB });
            },
          });
        } catch {
          if (destination.exists) {
            try { destination.delete(); } catch { /* Android can clear or lock the cache. */ }
          }
          setProgress(undefined);
          showDialog('Không tải được bản cập nhật', 'Vui lòng thử lại sau.');
          return;
        }
        setDownloadedUrl(apk.apkUrl);
        const totalMB = destination.size / 1_000_000;
        setProgress({ percent: 100, downloadedMB: totalMB, totalMB });
      }
      const { startActivityAsync } = await import('expo-intent-launcher');
      await startActivityAsync('android.intent.action.VIEW', {
        data: await getContentUriAsync(destination.uri),
        type: 'application/vnd.android.package-archive',
        flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
      });
    } catch {
      showDialog('Không mở được trình cài đặt', __DEV__
        ? 'APK đã tải xong. Hãy thử bước cài đặt trên bản Watch Party Android.'
        : 'APK đã tải xong. Hãy cho phép Watch Party cài ứng dụng từ nguồn này rồi thử lại.');
    } finally {
      setInstalling(false);
    }
  }

  return (
    <PartyDialog title="Cập nhật ứng dụng" subtitle={`Phiên bản ${update.version}`}
      onClose={() => { if (!installing) onClose(); }} actions={
        <>
          <Button label="Để sau" icon="x" disabled={installing} onPress={onClose} />
          <Button label="Cài đặt" icon="download" variant="primary" busy={installing}
            disabled={installing} onPress={() => void install(update)} />
        </>
      }>
      <ScrollView style={styles.dialogBody}>
        <Text selectable style={styles.dialogText}>{update.notes || 'Bản phát hành này chưa có mô tả.'}</Text>
      </ScrollView>
      {progress !== undefined && (
        <View style={styles.updateProgress}>
          <Text style={styles.muted}>
            {downloaded ? 'Đã tải xong' : 'Đang tải'} · {progress.totalMB === undefined ? '—' : `${progress.percent}%`}
            {' · '}{downloadMegabytes.format(progress.downloadedMB)} / {progress.totalMB === undefined ? '—' : downloadMegabytes.format(progress.totalMB)} MB
          </Text>
          <View accessible accessibilityRole="progressbar"
            accessibilityLabel="Tiến trình tải bản cập nhật" accessibilityValue={progress.totalMB === undefined
              ? { text: `Đã tải ${downloadMegabytes.format(progress.downloadedMB)} MB` }
              : { min: 0, max: 100, now: progress.percent }}
            style={styles.updateProgressTrack}>
            <View style={[styles.updateProgressFill, { width: `${progress.percent}%` }]} />
          </View>
        </View>
      )}
    </PartyDialog>
  );
}

export function PartyProfile({ account, roomId, connected, bottomInset, quickMessages, onQuickMessagesChange, vieFlixDomain, onVieFlixConfigChange, appUpdate, onLogout, onLeave, onJoin, onBack, visible }: {
  account: ReturnType<typeof usePartyAccount>; roomId?: string; onLogout: () => void; onLeave: () => void; onJoin: (id?: string) => void;
  quickMessages: string[]; onQuickMessagesChange: (messages: string[]) => void;
  vieFlixDomain: string;
  onVieFlixConfigChange: (config: VieFlixConfig) => void;
  appUpdate: ReturnType<typeof useAppUpdate>;
  bottomInset: number;
  connected: boolean;
  onBack: () => void;
  visible: boolean;
}) {
  const { colors, mode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { showDialog } = usePartyDialog();
  const { revealFocusedInput, scrollProps } = useKeyboardScroll();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [nickname, setNickname] = useState('');
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomRefresh, setRoomRefresh] = useState(0);
  const [refreshingRooms, setRefreshingRooms] = useState(false);
  const [roomPull] = useState(() => new Animated.Value(0));
  const roomListOffset = useRef(0);
  const roomPullStartsAtTop = useRef(false);
  const [reopeningRoomId, setReopeningRoomId] = useState<string>();
  const [deletingRoomId, setDeletingRoomId] = useState<string>();
  const profileMounted = useRef(false);
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [selected, setSelected] = useState<{ room: RoomSummary; events: RoomEvent[]; loading: boolean }>();
  const historyRequest = useRef(0);
  const historyScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const historyScrollRoomRef = useRef<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(true);
  const [updateSettingsOpen, setUpdateSettingsOpen] = useState(true);
  const [quickMessageDraft, setQuickMessageDraft] = useState('');
  const [domainDraft, setDomainDraft] = useState<string>();
  const [savingDomain, setSavingDomain] = useState(false);
  const token = account.session?.token;
  const isAdmin = account.session?.account.username === 'ndson';
  const canSaveDomain = Boolean(domainDraft?.trim() && domainDraft.trim() !== vieFlixDomain && !savingDomain);

  async function saveVieFlixDomain() {
    if (!token || !isAdmin || !canSaveDomain) return;
    setSavingDomain(true);
    setError('');
    try {
      const config = await partyRequest<VieFlixConfig>('/config/vieflix', token, { domain: domainDraft });
      onVieFlixConfigChange(config);
      setDomainDraft(undefined);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSavingDomain(false);
    }
  }

  useEffect(() => {
    roomListOffset.current = 0;
    roomPull.setValue(0);
  }, [selected?.room.id, token, roomPull]);

  useEffect(() => {
    profileMounted.current = true;
    return () => { profileMounted.current = false; };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (settingsOpen) setSettingsOpen(false);
      else if (selected) closeHistory();
      else if (!token && registering) {
        setRegistering(false);
        setError('');
      } else onBack();
      return true;
    });
    return () => subscription.remove();
  }, [visible, settingsOpen, selected, token, registering, onBack]);
  const passwordTooShort = password.length > 0 && password.length < 6;
  const submitDisabled = busy || !username.trim() || password.length < 6 || (registering && !nickname.trim());

  function addQuickMessage() {
    const message = quickMessageDraft.trim();
    if (!message || quickMessages.includes(message)) return;
    onQuickMessagesChange([...quickMessages, message]);
    setQuickMessageDraft('');
  }

  useEffect(() => {
    if (!token) return;
    let current = true;
    setLoadingRooms(true);
    void partyRequest<RoomSummary[]>('/rooms', token)
      .then((result) => { if (current) setRooms(result); })
      .catch((failure) => { if (current) setError(failure.message); })
      .finally(() => {
        if (current) {
          setLoadingRooms(false);
          setRefreshingRooms(false);
        }
      });
    return () => { current = false; };
  }, [token, roomId, roomRefresh]);

  useEffect(() => {
    if (!visible || !token || selected) return;
    const interval = setInterval(() => setRoomRefresh((current) => current + 1), 60_000);
    return () => clearInterval(interval);
  }, [visible, selected, token]);

  const refreshRooms = useCallback(() => {
    if (!token || loadingRooms || refreshingRooms) return;
    setError('');
    setRefreshingRooms(true);
    setRoomRefresh((current) => current + 1);
  }, [token, loadingRooms, refreshingRooms]);

  const roomScrollGesture = useMemo(() => Gesture.Native(), []);
  const roomPullGesture = useMemo(() => Gesture.Pan()
    .runOnJS(true)
    .enabled(!loadingRooms && !refreshingRooms)
    .activeOffsetY(6)
    .failOffsetY(-6)
    .failOffsetX([-16, 16])
    .maxPointers(1)
    .simultaneousWithExternalGesture(roomScrollGesture)
    .onBegin(() => {
      roomPullStartsAtTop.current = roomListOffset.current <= 1;
    })
    .onUpdate(({ translationX, translationY }) => {
      if (roomPullStartsAtTop.current) {
        roomPull.setValue(translationY > Math.abs(translationX) * 1.3 ? translationY : 0);
      }
    })
    .onEnd(({ translationX, translationY }, success) => {
      if (success && roomPullStartsAtTop.current && translationY >= pullRefreshThreshold &&
        translationY > Math.abs(translationX) * 1.3) refreshRooms();
    })
    .onFinalize(() => roomPull.setValue(0)),
  [loadingRooms, refreshingRooms, refreshRooms, roomPull, roomScrollGesture]);

  async function reopenRoom(id: string) {
    if (!token || reopeningRoomId) return;
    setReopeningRoomId(id);
    setError('');
    try {
      await partyRequest<{ id: string }>(`/rooms/${id}/reopen`, token, {});
      if (profileMounted.current) onJoin(id);
    } catch (failure) {
      if (profileMounted.current) setError((failure as Error).message);
    } finally {
      if (profileMounted.current) setReopeningRoomId(undefined);
    }
  }

  async function removeRoomFromList(room: RoomSummary) {
    if (!token || deletingRoomId || reopeningRoomId) return;
    setDeletingRoomId(room.id);
    setError('');
    try {
      await partyRequest<void>(`/rooms/${room.id}`, token, undefined, 'DELETE');
      if (!profileMounted.current) return;
      setRooms((current) => current.filter((item) => item.id !== room.id));
      if (room.id === roomId) onJoin(undefined);
    } catch (failure) {
      if (profileMounted.current) showDialog('Không thể xóa phòng', (failure as Error).message);
    } finally {
      if (profileMounted.current) setDeletingRoomId(undefined);
    }
  }

  function confirmRemoveRoom(room: RoomSummary) {
    showDialog(
      'Xóa khỏi danh sách của bạn?',
      'Phòng và lịch sử vẫn được giữ trên máy chủ. Thao tác này không ảnh hưởng đến danh sách của những người khác.',
      [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Xóa', style: 'destructive', icon: 'trash-2', onPress: () => { void removeRoomFromList(room); } },
      ],
    );
  }

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await account.authenticate(registering ? 'register' : 'login', username, password, nickname);
      setPassword('');
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function showHistory(room: RoomSummary) {
    const request = ++historyRequest.current;
    historyScrollRoomRef.current = undefined;
    setError('');
    setSelected({ room, events: [], loading: true });
    try {
      const events = await partyRequest<RoomEvent[]>(`/rooms/${room.id}/history`, token);
      if (request === historyRequest.current) {
        setSelected({ room, events: events.filter((event) => event.kind === 'chat'), loading: false });
      }
    } catch (failure) {
      if (request === historyRequest.current) {
        setSelected((current) => current ? { ...current, loading: false } : current);
        setError((failure as Error).message);
      }
    }
  }

  function closeHistory() {
    historyRequest.current += 1;
    setSelected(undefined);
    setError('');
  }

  const versionSettings = appUpdate.installedVersion && (
        <View style={styles.quickSettingsCard}>
          <Pressable disabled={!appUpdate.available}
            accessibilityRole={appUpdate.available ? 'button' : undefined}
            accessibilityState={appUpdate.available ? { expanded: updateSettingsOpen } : undefined}
            style={styles.quickSettingsHeading} onPress={() => setUpdateSettingsOpen((open) => !open)}>
            <Feather name="info" size={19} color={colors.accent} />
            <Text style={[styles.quickSettingsTitle, styles.profileIdentity]}>Phiên bản ứng dụng</Text>
            <Text style={styles.muted}>
              {appUpdate.installedVersion}{appUpdate.installedBuild ? ` (${appUpdate.installedBuild})` : ''}
            </Text>
            {appUpdate.available && <Feather name={updateSettingsOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} />}
          </Pressable>
          {appUpdate.available && updateSettingsOpen && (
            <>
              <Text accessibilityLiveRegion="polite" style={[styles.muted, styles.updateStatus]}>
                {appUpdate.message || (appUpdate.update
                  ? `Có bản cập nhật ${appUpdate.update.version}`
                  : '')}
              </Text>
              <View style={[styles.quickSettingsInputRow, styles.updateActions]}>
                <Button label="Kiểm tra" icon="refresh-cw" busy={appUpdate.checking}
                  disabled={appUpdate.checking} onPress={() => void appUpdate.check(true)} />
                {appUpdate.update && (
                  <Button label="Chi tiết" icon="info" onPress={() => appUpdate.openPrompt(appUpdate.update)} />
                )}
              </View>
            </>
          )}
        </View>
  );

  const settingsButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="Cài đặt"
      onPress={() => { Keyboard.dismiss(); setSettingsOpen(true); }} style={styles.iconButton}>
      <Feather name="settings" size={20} color={colors.muted} />
    </Pressable>
  );

  return (
    <View style={[styles.screen, account.restoring ? styles.accountRestoring : styles.profileContent]}>
      {account.restoring ? (
        <View style={styles.loadingCard}>
          <LoadingIndicator accessibilityLabel="Đang tải tài khoản" size="large" />
        </View>
      ) : settingsOpen ? (
        <>
          <View style={styles.profileHeader}>
            <Pressable accessibilityRole="button" accessibilityLabel="Quay lại hồ sơ"
              onPress={() => setSettingsOpen(false)} style={styles.iconButton}>
              <Feather name="arrow-left" size={20} color={colors.text} />
            </Pressable>
            <Text style={[styles.profileName, styles.profileIdentity]}>Cài đặt</Text>
          </View>
          <ScrollView {...scrollProps} style={styles.profileList} showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.profileListContent, { paddingBottom: bottomInset + 12 }]}
            keyboardShouldPersistTaps="handled">
            {account.session && (
              <View style={styles.quickSettingsCard}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: quickSettingsOpen }}
                  onPress={() => setQuickSettingsOpen((open) => !open)} style={styles.quickSettingsHeading}>
                  <Feather name="message-circle" size={19} color={colors.accent} />
                  <Text style={[styles.quickSettingsTitle, styles.profileIdentity]}>Tin nhắn nhanh</Text>
                  <Feather name={quickSettingsOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} />
                </Pressable>
                {quickSettingsOpen && (
                  <>
                    <View style={styles.quickSettingsInputRow}>
                      <TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} accessibilityLabel="Tin nhắn nhanh mới" value={quickMessageDraft}
                        onChangeText={setQuickMessageDraft} onSubmitEditing={addQuickMessage} returnKeyType="done"
                        maxLength={80} placeholder="Nhập câu hoặc emoji" placeholderTextColor={colors.muted}
                        style={styles.quickSettingsInput} />
                      <Pressable accessibilityRole="button" accessibilityLabel="Thêm tin nhắn nhanh"
                        disabled={!quickMessageDraft.trim() || quickMessages.includes(quickMessageDraft.trim())}
                        onPress={addQuickMessage} style={[styles.quickSettingsAdd, (!quickMessageDraft.trim() || quickMessages.includes(quickMessageDraft.trim())) && styles.partyButtonDisabled]}>
                        <Feather name="plus" size={19} color={colors.onBrand} />
                      </Pressable>
                    </View>
                    <View style={styles.quickSettingsList}>
                      {quickMessages.map((message) => (
                        <View key={message} style={styles.quickSettingsChip}>
                          <Text style={styles.quickSettingsChipText}>{message}</Text>
                          <Pressable accessibilityRole="button" accessibilityLabel={`Xóa ${message} khỏi tin nhắn nhanh`}
                            hitSlop={6} onPress={() => onQuickMessagesChange(quickMessages.filter((item) => item !== message))}>
                            <Feather name="x" size={15} color={colors.muted} />
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  </>
                )}
              </View>
            )}
            {versionSettings}
            {isAdmin && (
              <View style={styles.quickSettingsCard}>
                <View style={styles.quickSettingsHeading}>
                  <Feather name="globe" size={19} color={colors.accent} />
                  <Text style={styles.quickSettingsTitle}>Tên miền Vieflix</Text>
                </View>
                <View style={styles.quickSettingsInputRow}>
                  <TextInput onFocus={revealFocusedInput} accessibilityLabel="Tên miền Vieflix" keyboardAppearance={mode}
                    value={domainDraft ?? vieFlixDomain} onChangeText={setDomainDraft}
                    onSubmitEditing={() => void saveVieFlixDomain()} editable={!savingDomain}
                    autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="done"
                    maxLength={257} placeholder="vieflix.mom" placeholderTextColor={colors.muted}
                    style={styles.quickSettingsInput} />
                  <Button label="Lưu" icon="save" variant="primary" busy={savingDomain}
                    disabled={!canSaveDomain} onPress={() => void saveVieFlixDomain()} />
                </View>
              </View>
            )}
          </ScrollView>
        </>
      ) : account.session ? (
        <>
          {!selected && <View style={styles.profileHeader}>
            <View style={styles.profileAvatar}><Feather name="user" size={27} color={colors.brand} /></View>
            <View style={styles.profileIdentity}>
              <Text numberOfLines={1} style={styles.profileName}>{account.session.account.nickname}</Text>
              <Text numberOfLines={1} style={styles.handle}>@{account.session.account.username}</Text>
            </View>
            <ThemeToggle />
            {settingsButton}
            <Pressable accessibilityRole="button" accessibilityLabel="Đăng xuất" disabled={!!reopeningRoomId} onPress={() => {
              showDialog('Đăng xuất?', roomId ? 'Bạn cũng sẽ rời phòng xem chung hiện tại.' : 'Bạn sẽ cần đăng nhập lại để sử dụng Party.', [
                { text: 'Hủy', style: 'cancel' },
                {
                  text: 'Đăng xuất',
                  style: 'destructive',
                  icon: 'log-out',
                  onPress: () => {
                    void account.logout().then(() => { setRooms([]); setSelected(undefined); setDomainDraft(undefined); onLogout(); })
                      .catch((failure) => showDialog('Không thể đăng xuất', failure.message));
                  },
                },
              ]);
            }} style={styles.iconButton}>
              <Feather name="log-out" size={20} color={colors.muted} />
            </Pressable>
          </View>}

          {selected ? (
            <View key={selected.room.id} style={styles.section}>
              <Pressable accessibilityRole="button" onPress={closeHistory} style={styles.backAction}>
                <Feather name="arrow-left" size={19} color={colors.accent} />
                <Text style={styles.backText}>Danh sách phòng</Text>
              </Pressable>
              <View style={styles.roomDetailHeading}>
                <View style={styles.roomDetailIcon}><Feather name="users" size={22} color={colors.accent} /></View>
                <View style={styles.roomDetailIdentity}>
                  <Text numberOfLines={1} style={styles.sectionTitle}>{selected.room.name || 'Phòng xem chung'}</Text>
                  <Text style={styles.sectionSubtitle}>Mã phòng · {selected.room.id}</Text>
                </View>
                {(() => {
                  const active = connected && selected.room.id === roomId;
                  const closed = selected.room.closed && !active;
                  return (
                    <View style={[styles.statusPill, active ? styles.joinedPill : closed ? styles.closedPill : styles.openPill]}>
                      <View style={[styles.statusDot, active ? styles.joinedDot : closed ? styles.closedDot : styles.openDot]} />
                      <Text style={[styles.statusText, active ? styles.joinedText : closed ? styles.closedText : styles.openText]}>{active ? 'Đang xem' : closed ? 'Đã đóng' : 'Đang mở'}</Text>
                    </View>
                  );
                })()}
              </View>
              <View style={styles.roomDetailMeta}>
                <View style={styles.roomDetailMetaItem}>
                  <Feather name={selected.room.isOwner ? 'star' : 'user'} size={15} color={colors.muted} />
                  <Text style={styles.roomDetailMetaText}>{selected.room.isOwner ? 'Bạn là chủ phòng' : 'Bạn đã tham gia'}</Text>
                </View>
                <View style={styles.roomDetailMetaItem}>
                  <Feather name="calendar" size={15} color={colors.muted} />
                  <Text style={styles.roomDetailMetaText}>Tạo ngày {new Date(selected.room.createdAt).toLocaleDateString('vi-VN')}</Text>
                </View>
              </View>
              <View style={styles.historyHeading}>
                <Text style={styles.sectionTitle}>Lịch sử</Text>
                {!selected.loading && <Text style={styles.sectionSubtitle}>{selected.events.length} tin nhắn</Text>}
              </View>
              <ScrollView
                ref={historyScrollRef}
                style={styles.profileList}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[styles.historyMessages, { paddingBottom: bottomInset + 12 }]}
                onContentSizeChange={() => {
                  if (selected.loading || !selected.events.length || historyScrollRoomRef.current === selected.room.id) return;
                  historyScrollRoomRef.current = selected.room.id;
                  requestAnimationFrame(() => historyScrollRef.current?.scrollToEnd({ animated: false }));
                }}
              >
                {selected.loading ? (
                  <View style={styles.historyLoading}><LoadingIndicator accessibilityLabel="Đang tải lịch sử phòng" size="large" /></View>
                ) : error ? null : !selected.events.length ? (
                  <View style={styles.emptyCard}>
                    <Feather name="message-circle" size={24} color={colors.muted} />
                    <Text style={styles.muted}>Phòng chưa có tin nhắn.</Text>
                  </View>
                ) : selected.events.map((event, index, events) => {
                  const ownMessage = event.accountId === account.session?.account.id;
                  const timestamp = new Date(event.createdAt);
                  const previousEvent = index > 0 ? events[index - 1] : undefined;
                  const previousTimestamp = previousEvent ? new Date(previousEvent.createdAt) : undefined;
                  const nextEvent = events[index + 1];
                  const minute = Math.floor(timestamp.getTime() / 60_000);
                  const sameSenderGroup = event.kind === 'chat' && previousEvent?.kind === 'chat' &&
                    previousEvent.accountId === event.accountId && previousTimestamp !== undefined &&
                    Math.floor(previousTimestamp.getTime() / 60_000) === minute;
                  const nextSameSenderGroup = event.kind === 'chat' && nextEvent?.kind === 'chat' &&
                    nextEvent.accountId === event.accountId && Math.floor(Date.parse(nextEvent.createdAt) / 60_000) === minute;
                  const showTime = !previousTimestamp || timestamp.getFullYear() !== previousTimestamp.getFullYear() ||
                    timestamp.getMonth() !== previousTimestamp.getMonth() || timestamp.getDate() !== previousTimestamp.getDate() ||
                    timestamp.getHours() !== previousTimestamp.getHours() || timestamp.getMinutes() !== previousTimestamp.getMinutes();
                  const time = timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  const gif = event.attachment?.type === 'gif' ? event.attachment : undefined;
                  const aspect = gif && gif.width > 0 && gif.height > 0 ? Math.max(0.5, Math.min(2.5, gif.width / gif.height)) : 1.5;
                  const gifWidth = Math.min(160, 140 * aspect);
                  const emojiMessage = !gif && isEmojiOnlyMessage(event.content);
                  return (
                    <View key={event.id} style={[styles.historyMessageGroup, sameSenderGroup && !showTime && styles.historyMessageGroupContinued]}>
                      {showTime && <Text style={styles.historyTimestamp}>{time}</Text>}
                      <View style={[styles.historyMessageRow, ownMessage && styles.historyMessageRowOwn]}>
                        <View style={[styles.historyMessageBody, ownMessage && styles.historyMessageBodyOwn]}>
                          {!ownMessage && !sameSenderGroup && <Text style={styles.historySender}>{event.nickname}</Text>}
                          {gif ? (
                            <Image source={{ uri: gif.url }} contentFit="contain" autoplay
                              style={[styles.historyGif, { width: gifWidth, height: gifWidth / aspect }]}
                              accessibilityLabel={gif.title || 'GIF'} />
                          ) : (
                            <View style={[
                              styles.historyBubble,
                              ownMessage ? styles.historyBubbleOwn : styles.historyBubbleOther,
                              !emojiMessage && sameSenderGroup && (ownMessage ? styles.historyBubbleOwnGroupTop : styles.historyBubbleOtherGroupTop),
                              !emojiMessage && nextSameSenderGroup && (ownMessage ? styles.historyBubbleOwnGroupBottom : styles.historyBubbleOtherGroupBottom),
                              emojiMessage && styles.historyEmojiBubble,
                            ]}>
                              <Text style={[styles.historyMessageText, ownMessage && !emojiMessage && styles.historyOwnMessageText, emojiMessage && styles.historyEmojiText]}>{event.content}</Text>
                            </View>
                          )}
                          {!!event.reactions?.length && <View style={[styles.historyReactionRow, ownMessage && styles.historyReactionRowOwn]}>
                            {event.reactions.map((reaction) => (
                              <View key={reaction.emoji} style={[styles.historyReactionChip, reaction.accountIds.includes(account.session?.account.id ?? '') && styles.historyReactionSelected]}>
                                <Text style={styles.historyReactionEmoji}>{reaction.emoji}</Text>
                              </View>
                            ))}
                          </View>}
                        </View>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          ) : (
            <View key="room-list" style={styles.section}>
              <GestureHandlerRootView style={styles.profileList}>
                <GestureDetector gesture={roomPullGesture}>
                  <View collapsable={false} style={styles.roomListSection}>
                    <View style={styles.sectionHeading}>
                      <Text style={styles.sectionTitle}>Phòng của bạn</Text>
                    </View>
                    <View style={styles.roomListFrame}>
                      <GestureDetector gesture={roomScrollGesture}>
                        <ScrollView style={styles.profileList} showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never"
                          onScroll={({ nativeEvent }) => { roomListOffset.current = nativeEvent.contentOffset.y; }}
                          scrollEventThrottle={16} contentContainerStyle={[styles.profileListContent, { paddingBottom: bottomInset + 12 }]}>
                          {loadingRooms && !rooms.length && !refreshingRooms ? (
                            <View style={styles.emptyCard}><LoadingIndicator /><Text style={styles.muted}>Đang tải danh sách phòng…</Text></View>
                          ) : !rooms.length ? (
                            <View style={styles.emptyCard}>
                              <View style={styles.emptyIcon}><Feather name="users" size={24} color={colors.accent} /></View>
                              <Text style={styles.emptyTitle}>Chưa có phòng nào</Text>
                              <Text style={styles.muted}>Tạo phòng hoặc tham gia cùng bạn bè. Phòng của bạn sẽ xuất hiện ở đây.</Text>
                            </View>
                          ) : rooms.map((room) => {
                            const active = connected && room.id === roomId;
                            const closed = room.closed && !active;
                            return (
                              <View key={room.id} style={styles.roomCard}>
                                <Pressable accessibilityRole="button"
                                  accessibilityLabel={`Xem chi tiết ${room.name || `phòng ${room.id}`}`}
                                  onPress={() => void showHistory(room)} style={styles.roomTop}>
                                  <View style={styles.roomAvatar}><Feather name="users" size={19} color={colors.accent} /></View>
                                  <View style={styles.roomIdentity}>
                                    <Text numberOfLines={1} style={styles.roomCode}>{room.name || `Phòng ${room.id}`}</Text>
                                    {!!room.name && <Text style={styles.roomRole}>{room.id}</Text>}
                                  </View>
                                  <View style={[styles.statusPill, active ? styles.joinedPill : closed ? styles.closedPill : styles.openPill]}>
                                    <View style={[styles.statusDot, active ? styles.joinedDot : closed ? styles.closedDot : styles.openDot]} />
                                    <Text style={[styles.statusText, active ? styles.joinedText : closed ? styles.closedText : styles.openText]}>{active ? 'Đang xem' : closed ? 'Đã đóng' : 'Đang mở'}</Text>
                                  </View>
                                  <Feather name="chevron-right" size={18} color={colors.muted} />
                                </Pressable>
                                <View style={styles.roomStats}>
                                  <View style={styles.roomStat}>
                                    <Feather name="calendar" size={13} color={colors.muted} />
                                    <Text numberOfLines={1} style={styles.roomStatText}>{new Date(room.createdAt).toLocaleDateString('vi-VN')}</Text>
                                  </View>
                                  <View style={styles.roomStatDivider} />
                                  <View style={styles.roomStat}>
                                    <Feather name="film" size={13} color={colors.muted} />
                                    <Text numberOfLines={1} style={styles.roomStatText}>{room.watchCount ?? 0} phim/tập</Text>
                                  </View>
                                  <View style={styles.roomStatDivider} />
                                  <View style={styles.roomStat}>
                                    <Feather name="clock" size={13} color={colors.muted} />
                                    <Text numberOfLines={1} style={styles.roomStatText}>{formatActivityDuration(room.activeSeconds)}</Text>
                                  </View>
                                </View>
                                <View style={styles.roomActions}>
                                  {active ? (
                                    <Pressable accessibilityRole="button" onPress={onLeave} style={styles.secondaryAction}>
                                      <Text style={styles.secondaryActionText}>Rời phòng</Text>
                                      <Feather name="log-out" size={16} color={colors.danger} />
                                    </Pressable>
                                  ) : (!closed || room.isOwner) ? (
                                    <Pressable accessibilityRole="button" disabled={!!reopeningRoomId}
                                      accessibilityState={{ disabled: !!reopeningRoomId, busy: reopeningRoomId === room.id }}
                                      onPress={() => { if (closed) void reopenRoom(room.id); else onJoin(room.id); }}
                                      style={[styles.primaryAction, !!reopeningRoomId && styles.partyButtonDisabled]}>
                                      <Text style={styles.primaryActionText}>{closed ? 'Mở lại phòng' : 'Vào phòng'}</Text>
                                      {reopeningRoomId === room.id
                                        ? <LoadingIndicator color={closed ? colors.success : colors.info} />
                                        : <Feather name={closed ? 'rotate-ccw' : 'log-in'} size={16} color={closed ? colors.success : colors.info} />}
                                    </Pressable>
                                  ) : (
                                    <View style={[styles.secondaryAction, styles.closedRoomAction]}>
                                      <Text style={styles.closedText}>Phòng đã đóng</Text>
                                    </View>
                                  )}
                                  <Pressable accessibilityRole="button" accessibilityLabel="Xóa phòng khỏi danh sách của bạn"
                                    disabled={!!deletingRoomId || !!reopeningRoomId}
                                    onPress={() => confirmRemoveRoom(room)}
                                    style={[styles.removeRoomAction, (!!deletingRoomId || !!reopeningRoomId) && styles.partyButtonDisabled]}>
                                    {deletingRoomId === room.id
                                      ? <LoadingIndicator color={colors.danger} />
                                      : <Feather name="trash-2" size={17} color={colors.danger} />}
                                  </Pressable>
                                </View>
                              </View>
                            );
                          })}
                        </ScrollView>
                      </GestureDetector>
                      <PullRefreshIndicator pull={roomPull} refreshing={refreshingRooms} label="Đang làm mới danh sách phòng" />
                    </View>
                  </View>
                </GestureDetector>
              </GestureHandlerRootView>
            </View>
          )}
        </>
      ) : (
        <ScrollView {...scrollProps} style={styles.profileList} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: bottomInset + 12 }} keyboardShouldPersistTaps="handled">
          <View style={styles.authCard}>
            <View style={styles.authHeader}>
              <Text style={[styles.authTitle, styles.profileIdentity]}>{registering ? 'Tạo tài khoản' : 'Đăng nhập'}</Text>
              <ThemeToggle />
              {settingsButton}
            </View>
            <View style={styles.authSwitch}>
              <Pressable accessibilityRole="tab" accessibilityState={{ selected: !registering }} onPress={() => { setRegistering(false); setError(''); }} style={[styles.authSwitchItem, !registering && styles.authSwitchSelected]}>
                <Text style={[styles.authSwitchText, !registering && styles.authSwitchTextSelected]}>Đăng nhập</Text>
              </Pressable>
              <Pressable accessibilityRole="tab" accessibilityState={{ selected: registering }} onPress={() => { setRegistering(true); setError(''); }} style={[styles.authSwitchItem, registering && styles.authSwitchSelected]}>
                <Text style={[styles.authSwitchText, registering && styles.authSwitchTextSelected]}>Đăng ký</Text>
              </Pressable>
            </View>
            <Text style={styles.fieldLabel}>Tên đăng nhập</Text>
            <View style={styles.inputWrap}><Feather name="user" size={18} color={colors.muted} /><TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} style={styles.authInput} placeholder="Nhập tên đăng nhập" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} returnKeyType="next" /></View>
            {registering && <>
              <Text style={styles.fieldLabel}>Tên hiển thị</Text>
              <View style={styles.inputWrap}><Feather name="smile" size={18} color={colors.muted} /><TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} style={styles.authInput} placeholder="Bạn bè sẽ thấy tên này" placeholderTextColor={colors.muted} value={nickname} onChangeText={setNickname} returnKeyType="next" /></View>
            </>}
            <Text style={styles.fieldLabel}>Mật khẩu</Text>
            <View style={styles.inputWrap}>
              <Feather name="lock" size={18} color={colors.muted} />
              <TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} style={styles.authInput} placeholder="Nhập mật khẩu" placeholderTextColor={colors.muted} secureTextEntry={!passwordVisible} value={password} onChangeText={setPassword} maxLength={128} onSubmitEditing={() => void submit()} returnKeyType="go" />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={passwordVisible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                accessibilityState={{ selected: passwordVisible }}
                hitSlop={8}
                onPress={() => setPasswordVisible((visible) => !visible)}
                style={styles.passwordVisibilityButton}
              >
                <Feather name={passwordVisible ? 'eye-off' : 'eye'} size={20} color={colors.muted} />
              </Pressable>
            </View>
            {passwordTooShort && <Text style={styles.passwordHint}>Mật khẩu cần ít nhất 6 ký tự.</Text>}
            <Pressable accessibilityRole="button" disabled={submitDisabled} onPress={() => void submit()} style={[styles.submitAction, submitDisabled && styles.submitDisabled]}>
              {busy && <LoadingIndicator color={colors.onBrand} />}
              <Text style={styles.submitText}>{busy ? 'Đang xử lý…' : registering ? 'Tạo tài khoản' : 'Đăng nhập'}</Text>
              {!busy && <Feather name="arrow-right" size={19} color={colors.onBrand} />}
            </Pressable>
          </View>
        </ScrollView>
      )}
      {(error || account.error) && <View style={[styles.errorNotice, { marginBottom: bottomInset }]}><Feather name="alert-circle" size={18} color={colors.danger} /><Text style={styles.errorText}>{error || account.error}</Text></View>}
    </View>
  );
}

export function PartyLobby({ token, roomId, presence, bottomInset, connected, error, onJoin, onLeave, onBrowse, onProfile }: {
  presence?: RoomPresence;
  bottomInset: number;
  token?: string; roomId?: string; connected: boolean; error: string; onJoin: (id: string) => void;
  onLeave: () => void; onBrowse: () => void; onProfile: () => void;
}) {
  const { colors, mode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { revealFocusedInput, scrollProps } = useKeyboardScroll();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const validCode = roomCodePattern.test(code);
  async function create() {
    setBusy(true);
    setFailure('');
    try {
      onJoin((await partyRequest<{ id: string }>('/rooms', token, { name: name.trim() })).id);
      setName('');
    }
    catch (problem) { setFailure((problem as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <ScrollView {...scrollProps} style={styles.screen} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.partyContent, { paddingBottom: bottomInset + 16 }]} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.partyTitle}>Xem chung</Text>

      {!token ? (
        <View style={styles.loginGate}>
          <Text style={styles.muted}>Đăng nhập để tạo phòng hoặc tham gia cùng bạn bè.</Text>
          <Button label="Đăng nhập" icon="user" variant="primary" onPress={onProfile} />
        </View>
      ) : roomId ? (
        <View style={styles.activePartyCard}>
          <View style={styles.activePartyTop}>
            <View style={styles.roomAvatar}><Feather name="users" size={20} color={colors.accent} /></View>
            <View style={styles.roomIdentity}>
              <Text style={styles.eyebrow}>PHÒNG HIỆN TẠI</Text>
              <Text style={styles.activeRoomCode}>{roomId}</Text>
              {!!presence?.name && <Text style={styles.roomActionTitle}>{presence.name}</Text>}
              {presence && <Text style={styles.sectionSubtitle}>{presence.memberCount} người đang kết nối</Text>}
            </View>
            <View style={[styles.statusPill, connected ? styles.openPill : error ? styles.closedPill : styles.connectingPill]}>
              {connected || error
                ? <View style={[styles.statusDot, connected ? styles.openDot : styles.closedDot]} />
                : <ActivityIndicator size="small" color={colors.warning} />}
              <Text style={[styles.statusText, connected ? styles.openText : error ? styles.closedText : styles.connectingText]}>
                {connected ? 'Đã kết nối' : error ? 'Mất kết nối' : 'Đang kết nối'}
              </Text>
            </View>
          </View>
          <Text style={styles.activeRoomHint}>Chia sẻ mã này để bạn bè vào cùng phòng. Phòng sẽ tự đóng sau khi mọi người rời đi 10 phút.</Text>
          <Button label="Chia sẻ mã phòng" icon="share-2" onPress={() => { void shareRoom(roomId); }} />
          <Button label="Chọn phim" icon="search" variant="primary" onPress={onBrowse} disabled={!connected} />
          {!connected && !!error && <Text style={styles.connectionHint}>{error}</Text>}
          <Pressable accessibilityRole="button" onPress={onLeave} style={styles.leaveRoomAction}>
            <Feather name="log-out" size={17} color={colors.muted} />
            <Text style={styles.leaveRoomText}>Rời phòng</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.partySection}>
            <Text accessibilityRole="header" style={styles.roomActionTitle}>Tham gia phòng</Text>
            <View style={styles.codeInputWrap}>
              <Feather name="hash" size={19} color={colors.muted} />
              <TextInput onFocus={revealFocusedInput} keyboardAppearance={mode}
                accessibilityLabel="Mã phòng"
                keyboardType="number-pad"
                style={styles.codeInput}
                placeholder="Mã phòng 6 chữ số"
                placeholderTextColor={colors.muted}
                autoCorrect={false}
                maxLength={6}
                value={code}
                onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
                returnKeyType="go"
                onSubmitEditing={() => { if (validCode) onJoin(code); }}
              />
              {!!code && <Pressable accessibilityRole="button" accessibilityLabel="Xóa mã phòng" onPress={() => setCode('')}><Feather name="x-circle" size={19} color={colors.muted} /></Pressable>}
            </View>
            <Button label="Vào phòng" icon="arrow-right" variant="primary" disabled={!validCode} onPress={() => onJoin(code)} />
          </View>
          <View style={styles.partySection}>
            <Text accessibilityRole="header" style={styles.roomActionTitle}>Tạo phòng</Text>
            <View style={styles.codeInputWrap}>
              <TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} accessibilityLabel="Tên phòng"
                placeholder="Tên phòng (không bắt buộc)" placeholderTextColor={colors.muted}
                style={styles.codeInput} value={name} onChangeText={setName} maxLength={60} editable={!busy} />
            </View>
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy, busy }} disabled={busy}
              onPress={() => void create()} style={[styles.partyButton, styles.partyButtonPrimary, busy && styles.partyButtonDisabled]}>
              {busy ? <LoadingIndicator color={colors.onBrand} /> : <Feather name="plus" size={18} color={colors.onBrand} />}
              <Text style={[styles.partyButtonText, styles.partyButtonTextPrimary]}>{busy ? 'Đang tạo phòng…' : 'Tạo phòng'}</Text>
            </Pressable>
          </View>
        </>
      )}
      {failure && <View style={styles.errorNotice}><Feather name="alert-circle" size={18} color={colors.danger} /><Text style={styles.errorText}>{failure}</Text></View>}
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  themeToggle: { width: 52, height: 32, justifyContent: 'center', paddingLeft: 3, borderRadius: 16, backgroundColor: colors.surface },
  themeThumb: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  authHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  screen: { flex: 1 },
  accountRestoring: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  partyContent: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 32, gap: 20 },
  profileContent: { paddingHorizontal: 20, paddingTop: 22, gap: 18 },
  profileList: { flex: 1, minHeight: 0 },
  profileListContent: { gap: 10 },
  roomListFrame: { flex: 1, minHeight: 0, overflow: 'hidden' },
  roomListSection: { flex: 1, minHeight: 0, gap: 12 },
  historyMessages: { flexGrow: 1, gap: 6, paddingTop: 4 },
  historyLoading: { flex: 1, minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  historyMessageGroup: { gap: 4 },
  historyMessageGroupContinued: { marginTop: -5 },
  historyTimestamp: { alignSelf: 'center', color: colors.muted, fontSize: 12, fontWeight: '600', marginVertical: 7 },
  historyMessageRow: { flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'flex-end' },
  historyMessageRowOwn: { justifyContent: 'flex-end' },
  historyMessageBody: { flexShrink: 1, maxWidth: '86%', alignItems: 'flex-start', gap: 3 },
  historyMessageBodyOwn: { alignItems: 'flex-end' },
  historySender: { color: colors.muted, fontSize: 13, fontWeight: '500' },
  historyBubble: { minWidth: 40, minHeight: 40, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 22 },
  historyBubbleOther: { backgroundColor: colors.chatOtherBubble },
  historyBubbleOwn: { backgroundColor: colors.chatOwnBubble },
  historyBubbleOtherGroupTop: { borderTopLeftRadius: 5 },
  historyBubbleOtherGroupBottom: { borderBottomLeftRadius: 5 },
  historyBubbleOwnGroupTop: { borderTopRightRadius: 5 },
  historyBubbleOwnGroupBottom: { borderBottomRightRadius: 5 },
  historyEmojiBubble: { minWidth: 0, minHeight: 0, paddingHorizontal: 0, paddingVertical: 0, backgroundColor: 'transparent', borderRadius: 0 },
  historyMessageText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  historyOwnMessageText: { color: colors.chatOnOwnBubble },
  historyEmojiText: { fontSize: 32, lineHeight: 40 },
  historyGif: { maxWidth: '100%', borderRadius: 12, backgroundColor: colors.surface },
  historyReactionRow: { alignSelf: 'flex-end', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 3, marginTop: -7, marginRight: 5 },
  historyReactionRowOwn: { alignSelf: 'flex-start', marginRight: 0, marginLeft: 5 },
  historyReactionChip: { minHeight: 23, minWidth: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderRadius: 12, backgroundColor: colors.accentSurface },
  historyReactionSelected: { backgroundColor: colors.chatReactionSelected },
  historyReactionEmoji: { fontSize: 11 },
  quickSettingsCard: { gap: 2, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  quickSettingsHeading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  quickSettingsTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  quickSettingsInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  quickSettingsInput: { flex: 1, minHeight: 42, paddingHorizontal: 11, borderRadius: 11, backgroundColor: colors.surface, color: colors.text, fontSize: 13 },
  quickSettingsAdd: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.brand },
  quickSettingsList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 6 },
  quickSettingsChip: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, backgroundColor: colors.accentSurface },
  quickSettingsChipText: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  muted: { color: colors.muted },
  partyTitle: { color: colors.text, fontSize: 28, fontWeight: '700' },
  loginGate: { gap: 16, paddingTop: 4 },
  partyButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 14, borderRadius: 13, backgroundColor: colors.surface },
  partyButtonPrimary: { backgroundColor: colors.brand },
  partyButtonDanger: { backgroundColor: colors.dangerSurface },
  partyButtonDisabled: { opacity: 0.48 },
  partyButtonSpinner: { width: 18, height: 18 },
  updateStatus: { minHeight: 40, lineHeight: 20 },
  updateActions: { flexWrap: 'wrap' },
  dialogBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.55)' },
  dialogCard: { width: '100%', maxWidth: 460, maxHeight: '85%', gap: 14, borderRadius: 20, padding: 20, backgroundColor: colors.screen },
  dialogBody: { flexGrow: 0, flexShrink: 1 },
  dialogText: { color: colors.text, lineHeight: 22 },
  updateProgress: { gap: 6 },
  updateProgressTrack: { height: 5, borderRadius: 3, backgroundColor: colors.surface, overflow: 'hidden' },
  updateProgressFill: { height: '100%', backgroundColor: colors.brand },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  partyButtonText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  partyButtonTextPrimary: { color: colors.onBrand, fontWeight: '700' },
  partyButtonTextDanger: { color: colors.danger },
  activePartyCard: { paddingVertical: 12, gap: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  activePartyTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  activeRoomCode: { color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: 1.5, marginTop: 3 },
  activeRoomHint: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  connectionHint: { color: colors.muted, fontSize: 11, textAlign: 'center' },
  leaveRoomAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 4 },
  leaveRoomText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  partySection: { paddingTop: 16, gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  roomActionTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  codeInputWrap: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, borderRadius: 12, backgroundColor: colors.popup },
  codeInput: { flex: 1, minWidth: 0, color: colors.text, fontSize: 15, paddingVertical: 10 },
  loadingCard: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  profileHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 8,
  },
  profileAvatar: {
    width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 27,
    backgroundColor: colors.accentSurface,
  },
  profileIdentity: { flex: 1, minWidth: 0, gap: 3 },
  eyebrow: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.1 },
  profileName: { color: colors.text, fontSize: 19, fontWeight: '700' },
  handle: { color: colors.muted, fontSize: 13 },
  iconButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surface },
  section: { flex: 1, minHeight: 0, gap: 12 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  sectionSubtitle: { color: colors.muted, fontSize: 12, marginTop: 3 },
  emptyCard: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 22, paddingVertical: 26, borderRadius: 18, backgroundColor: colors.panel },
  emptyIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.accentSurface },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  roomCard: { gap: 11, padding: 13, borderRadius: 17, backgroundColor: colors.panel },
  roomTop: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 10 },
  roomAvatar: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.accentSurface },
  roomIdentity: { flex: 1, gap: 3 },
  roomCode: { color: colors.text, fontSize: 15, fontWeight: '700' },
  roomStats: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 },
  roomStat: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 },
  roomStatText: { flexShrink: 1, color: colors.muted, fontSize: 10 },
  roomStatDivider: { width: StyleSheet.hairlineWidth, height: 16, backgroundColor: colors.border },
  roomDetailHeading: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  roomDetailIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.accentSurface },
  roomDetailIdentity: { flex: 1, minWidth: 0, gap: 3 },
  roomDetailMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.surface },
  roomDetailMetaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  roomDetailMetaText: { color: colors.muted, fontSize: 11 },
  historyHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 2 },
  roomRole: { color: colors.muted, fontSize: 12 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 20 },
  openPill: { backgroundColor: colors.successSurface },
  joinedPill: { backgroundColor: colors.infoSurface },
  closedPill: { backgroundColor: colors.dangerSurface },
  connectingPill: { backgroundColor: colors.warningSurface },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  openDot: { backgroundColor: colors.success },
  joinedDot: { backgroundColor: colors.info },
  closedDot: { backgroundColor: colors.danger },
  statusText: { fontSize: 10, fontWeight: '700' },
  openText: { color: colors.success },
  joinedText: { color: colors.info },
  closedText: { color: colors.danger },
  connectingText: { color: colors.warning },
  roomActions: { flexDirection: 'row', gap: 8 },
  secondaryAction: { minHeight: 40, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 12, backgroundColor: colors.surface },
  secondaryActionText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  closedRoomAction: { backgroundColor: colors.dangerSurface },
  removeRoomAction: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: colors.dangerSurface },
  primaryAction: { minHeight: 40, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 12, backgroundColor: colors.accentSurface },
  primaryActionText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  backAction: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, paddingVertical: 3 },
  backText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  authCard: { paddingVertical: 8, gap: 12 },
  authTitle: { color: colors.text, fontSize: 22, fontWeight: '700', marginTop: 3 },
  authSubtitle: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 2 },
  authSwitch: { flexDirection: 'row', padding: 4, borderRadius: 13, backgroundColor: colors.screen, marginTop: 4 },
  authSwitchItem: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10 },
  authSwitchSelected: { backgroundColor: colors.surface },
  authSwitchText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  authSwitchTextSelected: { color: colors.text },
  fieldLabel: { color: colors.text, fontSize: 12, fontWeight: '600', marginTop: 3 },
  inputWrap: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, borderRadius: 13, backgroundColor: colors.screen },
  authInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 10 },
  passwordVisibilityButton: { minWidth: 32, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  passwordHint: { color: colors.danger, fontSize: 11, marginTop: -4 },
  submitAction: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, marginTop: 5, borderRadius: 14, backgroundColor: colors.brand },
  submitDisabled: { opacity: 0.48 },
  submitText: { color: colors.onBrand, fontSize: 14, fontWeight: '700' },
  errorNotice: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, padding: 12, borderRadius: 12, backgroundColor: colors.dangerSurface },
  errorText: { flex: 1, color: colors.danger, fontSize: 12, lineHeight: 17 },
});
