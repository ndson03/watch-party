import * as SecureStore from 'expo-secure-store';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, BackHandler, Keyboard, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { partyRequest, roomCodePattern, type Account, type RoomEvent, type RoomPresence, type RoomSummary } from './partyApi';
import { isEmojiOnlyMessage } from './chatUtils';
import { useTheme, type ThemeColors } from './theme';

export function shareRoom(id: string) {
  return Share.share({ message: id });
}

function useKeyboardScroll() {
  const ref = useRef<ScrollView>(null);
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
          <Feather name={dark ? 'moon' : 'sun'} size={13} color={colors.onAccent} />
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

function Button({ label, onPress, disabled, icon, variant = 'secondary' }: {
  label: string; onPress: () => void; disabled?: boolean; icon: keyof typeof Feather.glyphMap;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[
      styles.partyButton,
      variant === 'primary' && styles.partyButtonPrimary,
      variant === 'danger' && styles.partyButtonDanger,
      disabled && styles.partyButtonDisabled,
    ]}>
      <Feather name={icon} size={16} color={variant === 'primary' ? colors.onAccent : variant === 'danger' ? colors.danger : colors.accent} />
      <Text style={[styles.partyButtonText, variant === 'primary' && styles.partyButtonTextPrimary, variant === 'danger' && styles.partyButtonTextDanger]}>{label}</Text>
    </Pressable>
  );
}

export function PartyProfile({ account, roomId, connected, bottomInset, quickMessages, onQuickMessagesChange, onLogout, onLeave, onJoin, onBack }: {
  account: ReturnType<typeof usePartyAccount>; roomId?: string; onLogout: () => void; onLeave: () => void; onJoin: (id: string) => void;
  quickMessages: string[]; onQuickMessagesChange: (messages: string[]) => void;
  bottomInset: number;
  connected: boolean;
  onBack: () => void;
}) {
  const { colors, mode } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { revealFocusedInput, scrollProps } = useKeyboardScroll();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [nickname, setNickname] = useState('');
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [selected, setSelected] = useState<{ room: RoomSummary; events: RoomEvent[]; loading: boolean }>();
  const historyRequest = useRef(0);
  const [quickMessageDraft, setQuickMessageDraft] = useState('');
  const token = account.session?.token;

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selected) closeHistory();
      else if (!token && registering) {
        setRegistering(false);
        setError('');
      } else onBack();
      return true;
    });
    return () => subscription.remove();
  }, [selected, token, registering, onBack]);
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
      .finally(() => { if (current) setLoadingRooms(false); });
    return () => { current = false; };
  }, [token, roomId]);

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

  return (
    <View style={[styles.screen, account.restoring ? styles.accountRestoring : styles.profileContent]}>
      {account.restoring ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator accessibilityLabel="Đang tải tài khoản" size="large" color={colors.accent} />
        </View>
      ) : account.session ? (
        <>
          <View style={styles.profileHeader}>
            <View style={styles.profileAvatar}><Feather name="user" size={25} color={colors.accent} /></View>
            <View style={styles.profileIdentity}>
              <Text numberOfLines={1} style={styles.profileName}>{account.session.account.nickname}</Text>
              <Text numberOfLines={1} style={styles.handle}>@{account.session.account.username}</Text>
            </View>
            <ThemeToggle />
            <Pressable accessibilityRole="button" accessibilityLabel="Đăng xuất" onPress={() => {
              Alert.alert('Đăng xuất?', roomId ? 'Bạn cũng sẽ rời phòng xem chung hiện tại.' : 'Bạn sẽ cần đăng nhập lại để sử dụng Party.', [
                { text: 'Hủy', style: 'cancel' },
                {
                  text: 'Đăng xuất',
                  style: 'destructive',
                  onPress: () => {
                    void account.logout().then(() => { setRooms([]); setSelected(undefined); onLogout(); })
                      .catch((failure) => Alert.alert('Không thể đăng xuất', failure.message));
                  },
                },
              ]);
            }} style={styles.iconButton}>
              <Feather name="log-out" size={18} color={colors.muted} />
            </Pressable>
          </View>

          {selected ? (
            <View key={selected.room.id} style={styles.section}>
              <Pressable accessibilityRole="button" onPress={closeHistory} style={styles.backAction}>
                <Feather name="arrow-left" size={17} color={colors.accent} />
                <Text style={styles.backText}>Tất cả phòng</Text>
              </Pressable>
              <View style={styles.sectionHeading}>
                <View>
                  <Text style={styles.sectionTitle}>Lịch sử phòng</Text>
                  <Text style={styles.sectionSubtitle}>Mã phòng · {selected.room.id}</Text>
                  <Text style={styles.sectionSubtitle}>Ngày tạo · {new Date(selected.room.createdAt).toLocaleDateString('vi-VN')}</Text>
                </View>
              </View>
              <ScrollView style={styles.profileList} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.historyMessages, { paddingBottom: bottomInset + 12 }]}>
                {selected.loading ? (
                  <View style={styles.historyLoading}><ActivityIndicator size="large" color={colors.accent} /></View>
                ) : error ? null : !selected.events.length ? (
                  <View style={styles.emptyCard}>
                    <Feather name="message-circle" size={22} color={colors.muted} />
                    <Text style={styles.muted}>Phòng chưa có tin nhắn.</Text>
                  </View>
                ) : selected.events.map((event, index, events) => {
                  const ownMessage = event.accountId === account.session?.account.id;
                  const timestamp = new Date(event.createdAt);
                  const previousEvent = index > 0 ? events[index - 1] : undefined;
                  const nextEvent = index + 1 < events.length ? events[index + 1] : undefined;
                  const previousTimestamp = previousEvent ? new Date(previousEvent.createdAt) : undefined;
                  const nextTimestamp = nextEvent ? new Date(nextEvent.createdAt) : undefined;
                  const sameSenderGroup = !!previousEvent && previousEvent.accountId === event.accountId &&
                    timestamp.getTime() - previousTimestamp!.getTime() <= 2 * 60 * 1000;
                  const nextSameSenderGroup = !!nextEvent && nextEvent.accountId === event.accountId &&
                    nextTimestamp!.getTime() - timestamp.getTime() <= 2 * 60 * 1000;
                  const showTime = !previousTimestamp || timestamp.getFullYear() !== previousTimestamp.getFullYear() ||
                    timestamp.getMonth() !== previousTimestamp.getMonth() || timestamp.getDate() !== previousTimestamp.getDate() ||
                    timestamp.getHours() !== previousTimestamp.getHours() || timestamp.getMinutes() !== previousTimestamp.getMinutes();
                  const time = timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                  const gif = event.attachment?.type === 'gif' ? event.attachment : undefined;
                  const aspect = gif && gif.width > 0 && gif.height > 0 ? Math.max(0.5, Math.min(2.5, gif.width / gif.height)) : 1.5;
                  const gifWidth = Math.min(160, 140 * aspect);
                  const emojiMessage = !gif && isEmojiOnlyMessage(event.content);
                  const groupedBubbleStyle = sameSenderGroup
                    ? ownMessage
                      ? nextSameSenderGroup ? styles.historyBubbleOwnMiddle : styles.historyBubbleOwnEnd
                      : nextSameSenderGroup ? styles.historyBubbleOtherMiddle : styles.historyBubbleOtherEnd
                    : nextSameSenderGroup
                      ? ownMessage ? styles.historyBubbleOwnStart : styles.historyBubbleOtherStart
                      : undefined;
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
                            <View style={[styles.historyBubble, ownMessage ? styles.historyBubbleOwn : styles.historyBubbleOther, groupedBubbleStyle, emojiMessage && styles.historyEmojiBubble]}>
                              <Text style={[styles.historyMessageText, emojiMessage && styles.historyEmojiText]}>{event.content}</Text>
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
              <View style={styles.quickSettingsCard}>
                <View style={styles.quickSettingsHeading}>
                  <Feather name="message-circle" size={17} color={colors.accent} />
                  <View style={styles.profileIdentity}>
                    <Text style={styles.quickSettingsTitle}>Tin nhắn nhanh</Text>
                  </View>
                </View>
                <View style={styles.quickSettingsInputRow}>
                  <TextInput keyboardAppearance={mode} accessibilityLabel="Tin nhắn nhanh mới" value={quickMessageDraft}
                    onChangeText={setQuickMessageDraft} onSubmitEditing={addQuickMessage} returnKeyType="done"
                    maxLength={80} placeholder="Nhập câu hoặc emoji" placeholderTextColor={colors.muted}
                    style={styles.quickSettingsInput} />
                  <Pressable accessibilityRole="button" accessibilityLabel="Thêm tin nhắn nhanh"
                    disabled={!quickMessageDraft.trim() || quickMessages.includes(quickMessageDraft.trim())}
                    onPress={addQuickMessage} style={[styles.quickSettingsAdd, (!quickMessageDraft.trim() || quickMessages.includes(quickMessageDraft.trim())) && styles.partyButtonDisabled]}>
                    <Feather name="plus" size={17} color={colors.onAccent} />
                  </Pressable>
                </View>
                <View style={styles.quickSettingsList}>
                  {quickMessages.map((message) => (
                    <View key={message} style={styles.quickSettingsChip}>
                      <Text style={styles.quickSettingsChipText}>{message}</Text>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Xóa ${message} khỏi tin nhắn nhanh`}
                        hitSlop={6} onPress={() => onQuickMessagesChange(quickMessages.filter((item) => item !== message))}>
                        <Feather name="x" size={13} color={colors.muted} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              </View>
              <View style={styles.sectionHeading}>
                <View>
                  <Text style={styles.sectionTitle}>Phòng của bạn</Text>
                </View>
                <View style={styles.countBadge}><Text style={styles.countText}>{rooms.length}</Text></View>
              </View>
              <ScrollView style={styles.profileList} showsVerticalScrollIndicator={false} contentContainerStyle={[styles.profileListContent, { paddingBottom: bottomInset + 12 }]}>
                {loadingRooms ? (
                  <View style={styles.emptyCard}><ActivityIndicator size="small" color={colors.accent} /><Text style={styles.muted}>Đang tải danh sách phòng…</Text></View>
                ) : !rooms.length ? (
                  <View style={styles.emptyCard}>
                    <View style={styles.emptyIcon}><Feather name="users" size={22} color={colors.accent} /></View>
                    <Text style={styles.emptyTitle}>Chưa có phòng nào</Text>
                    <Text style={styles.muted}>Tạo phòng hoặc tham gia cùng bạn bè. Phòng của bạn sẽ xuất hiện ở đây.</Text>
                  </View>
                ) : rooms.map((room) => {
                  const active = connected && room.id === roomId;
                  const closed = room.closed && !active;
                  return (
                    <View key={room.id} style={styles.roomCard}>
                      <View style={styles.roomTop}>
                        <View style={styles.roomAvatar}><Feather name="users" size={17} color={colors.accent} /></View>
                        <View style={styles.roomIdentity}>
                          <Text style={styles.roomCode}>{room.name || room.id}</Text>
                          {!!room.name && <Text style={styles.roomRole}>{room.id}</Text>}
                          <Text style={styles.roomRole}>{room.isOwner ? 'Bạn đã tạo' : 'Bạn đã tham gia'}</Text>
                          <Text style={styles.roomRole}>Ngày tạo · {new Date(room.createdAt).toLocaleDateString('vi-VN')}</Text>
                        </View>
                        <View style={[styles.statusPill, active ? styles.joinedPill : closed ? styles.closedPill : styles.openPill]}>
                          <View style={[styles.statusDot, active ? styles.joinedDot : closed ? styles.closedDot : styles.openDot]} />
                          <Text style={[styles.statusText, active ? styles.joinedText : closed ? styles.closedText : styles.openText]}>{active ? 'Đang tham gia' : closed ? 'Đã đóng' : 'Đang mở'}</Text>
                        </View>
                      </View>
                      <View style={styles.roomActions}>
                        <Pressable accessibilityRole="button" onPress={() => void showHistory(room)} style={styles.secondaryAction}>
                          <Feather name="clock" size={15} color={colors.accent} />
                          <Text style={styles.secondaryActionText}>Lịch sử</Text>
                        </Pressable>
                        {active ? (
                          <Pressable accessibilityRole="button" onPress={onLeave} style={styles.secondaryAction}>
                            <Feather name="log-out" size={15} color={colors.danger} />
                            <Text style={styles.secondaryActionText}>Rời phòng</Text>
                          </Pressable>
                        ) : !closed && (
                          <Pressable accessibilityRole="button" onPress={() => onJoin(room.id)} style={styles.primaryAction}>
                            <Text style={styles.primaryActionText}>Vào phòng</Text>
                            <Feather name="arrow-up-right" size={15} color={colors.onAccent} />
                          </Pressable>
                        )}
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          )}
        </>
      ) : (
        <ScrollView {...scrollProps} style={styles.profileList} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: bottomInset + 12 }} keyboardShouldPersistTaps="handled">
          <View style={styles.authCard}>
            <View style={styles.authHeader}>
              <View style={styles.authIcon}><Feather name="user" size={24} color={colors.accent} /></View>
              <ThemeToggle />
            </View>
            <Text style={styles.authTitle}>{registering ? 'Tạo tài khoản' : 'Chào mừng trở lại'}</Text>
            <View style={styles.authSwitch}>
              <Pressable accessibilityRole="tab" accessibilityState={{ selected: !registering }} onPress={() => { setRegistering(false); setError(''); }} style={[styles.authSwitchItem, !registering && styles.authSwitchSelected]}>
                <Text style={[styles.authSwitchText, !registering && styles.authSwitchTextSelected]}>Đăng nhập</Text>
              </Pressable>
              <Pressable accessibilityRole="tab" accessibilityState={{ selected: registering }} onPress={() => { setRegistering(true); setError(''); }} style={[styles.authSwitchItem, registering && styles.authSwitchSelected]}>
                <Text style={[styles.authSwitchText, registering && styles.authSwitchTextSelected]}>Đăng ký</Text>
              </Pressable>
            </View>
            <Text style={styles.fieldLabel}>Tên đăng nhập</Text>
            <View style={styles.inputWrap}><Feather name="user" size={16} color={colors.muted} /><TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} style={styles.authInput} placeholder="Nhập tên đăng nhập" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} returnKeyType="next" /></View>
            {registering && <>
              <Text style={styles.fieldLabel}>Tên hiển thị</Text>
              <View style={styles.inputWrap}><Feather name="smile" size={16} color={colors.muted} /><TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} style={styles.authInput} placeholder="Bạn bè sẽ thấy tên này" placeholderTextColor={colors.muted} value={nickname} onChangeText={setNickname} returnKeyType="next" /></View>
            </>}
            <Text style={styles.fieldLabel}>Mật khẩu</Text>
            <View style={styles.inputWrap}>
              <Feather name="lock" size={16} color={colors.muted} />
              <TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} style={styles.authInput} placeholder="Nhập mật khẩu" placeholderTextColor={colors.muted} secureTextEntry={!passwordVisible} value={password} onChangeText={setPassword} maxLength={128} onSubmitEditing={() => void submit()} returnKeyType="go" />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={passwordVisible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                accessibilityState={{ selected: passwordVisible }}
                hitSlop={8}
                onPress={() => setPasswordVisible((visible) => !visible)}
                style={styles.passwordVisibilityButton}
              >
                <Feather name={passwordVisible ? 'eye-off' : 'eye'} size={18} color={colors.muted} />
              </Pressable>
            </View>
            {passwordTooShort && <Text style={styles.passwordHint}>Mật khẩu cần ít nhất 6 ký tự.</Text>}
            <Pressable accessibilityRole="button" disabled={submitDisabled} onPress={() => void submit()} style={[styles.submitAction, submitDisabled && styles.submitDisabled]}>
              {busy && <ActivityIndicator size="small" color={colors.onAccent} />}
              <Text style={styles.submitText}>{busy ? 'Đang xử lý…' : registering ? 'Tạo tài khoản' : 'Đăng nhập'}</Text>
              {!busy && <Feather name="arrow-right" size={17} color={colors.onAccent} />}
            </Pressable>
          </View>
        </ScrollView>
      )}
      {(error || account.error) && <View style={[styles.errorNotice, { marginBottom: bottomInset }]}><Feather name="alert-circle" size={16} color={colors.danger} /><Text style={styles.errorText}>{error || account.error}</Text></View>}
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
      <View style={styles.partyHeader}>
        <View style={styles.partyHeaderIcon}><Feather name="film" size={23} color={colors.accent} /></View>
        <View style={styles.partyHeaderCopy}>
          <Text style={styles.partyEyebrow}>WATCH TOGETHER</Text>
          <Text style={styles.sectionSubtitle}>Xem phim và trò chuyện</Text>
        </View>
      </View>

      {!token ? (
        <View style={styles.loginGate}>
          <View style={styles.emptyIcon}><Feather name="lock" size={21} color={colors.accent} /></View>
          <Text style={styles.emptyTitle}>Đăng nhập để bắt đầu</Text>
          <Text style={styles.muted}>Tài khoản giúp lưu phòng bạn tạo, đã tham gia và lịch sử trò chuyện.</Text>
          <Button label="Đến trang tài khoản" icon="user" variant="primary" onPress={onProfile} />
        </View>
      ) : roomId ? (
        <View style={styles.activePartyCard}>
          <View style={styles.activePartyTop}>
            <View style={styles.roomAvatar}><Feather name="users" size={18} color={colors.accent} /></View>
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
          <View style={styles.partyDivider} />
          <Text style={styles.activeRoomHint}>Chia sẻ mã này để bạn bè vào cùng phòng. Phòng sẽ tự đóng sau khi mọi người rời đi 10 phút.</Text>
          <Button label="Chia sẻ mã phòng" icon="share-2" onPress={() => { void shareRoom(roomId); }} />
          <Button label="Chọn phim trong Browser" icon="search" variant="primary" onPress={onBrowse} disabled={!connected} />
          {!connected && !!error && <Text style={styles.connectionHint}>{error}</Text>}
          <Pressable accessibilityRole="button" onPress={onLeave} style={styles.leaveRoomAction}>
            <Feather name="log-out" size={15} color={colors.muted} />
            <Text style={styles.leaveRoomText}>Rời phòng</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.createRoomCard}>
            <View style={styles.roomActionHeading}>
              <View style={styles.roomActionIcon}><Feather name="plus" size={17} color={colors.accent} /></View>
              <View style={styles.roomIdentity}>
                <Text style={styles.roomActionTitle}>Tạo phòng mới</Text>
                <Text style={styles.sectionSubtitle}>Mở phòng riêng và mời bạn bè</Text>
              </View>
            </View>
            <View style={styles.codeInputWrap}>
              <TextInput onFocus={revealFocusedInput} keyboardAppearance={mode} accessibilityLabel="Tên phòng" placeholder="Tên phòng" placeholderTextColor={mode === 'dark' ? '#888888' : '#888888'}
                style={styles.codeInput} value={name} onChangeText={setName} maxLength={60} editable={!busy} />
            </View>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void create()} style={[styles.createRoomButton, busy && styles.partyButtonDisabled]}>
              {busy ? <ActivityIndicator size="small" color={colors.onAccent} /> : <Feather name="plus" size={17} color={colors.onAccent} />}
              <Text style={styles.createRoomButtonText}>{busy ? 'Đang tạo phòng…' : 'Tạo phòng'}</Text>
            </Pressable>
          </View>

          <View style={styles.joinRoomCard}>
            <View style={styles.roomActionHeading}>
              <View style={styles.roomActionIcon}><Feather name="log-in" size={17} color={colors.accent} /></View>
              <View style={styles.roomIdentity}>
                <Text style={styles.roomActionTitle}>Tham gia phòng</Text>
                <Text style={styles.sectionSubtitle}>Nhập mã phòng gồm 6 chữ số</Text>
              </View>
            </View>
            <View style={styles.codeInputWrap}>
              <Feather name="hash" size={17} color={colors.muted} />
              <TextInput onFocus={revealFocusedInput} keyboardAppearance={mode}
                accessibilityLabel="Mã phòng"
                keyboardType="number-pad"
                style={styles.codeInput}
                placeholder="Mã phòng"
                placeholderTextColor="#888888"
                autoCorrect={false}
                maxLength={6}
                value={code}
                onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
                returnKeyType="go"
                onSubmitEditing={() => { if (validCode) onJoin(code); }}
              />
              {!!code && <Pressable accessibilityRole="button" accessibilityLabel="Xóa mã phòng" onPress={() => setCode('')}><Feather name="x-circle" size={17} color={colors.muted} /></Pressable>}
            </View>
            {validCode && <Text style={styles.codeHint}>Mã hợp lệ, bạn có thể vào phòng.</Text>}
            <Button label="Tham gia phòng" icon="arrow-right" variant="primary" disabled={!validCode} onPress={() => onJoin(code)} />
          </View>
        </>
      )}
      {failure && <View style={styles.errorNotice}><Feather name="alert-circle" size={16} color={colors.danger} /><Text style={styles.errorText}>{failure}</Text></View>}
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  themeToggle: { width: 52, height: 32, justifyContent: 'center', paddingLeft: 3, borderRadius: 16, backgroundColor: colors.surface },
  themeThumb: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  authHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  screen: { flex: 1 },
  accountRestoring: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  partyContent: { paddingHorizontal: 16, paddingTop: 22, paddingBottom: 32, gap: 16 },
  profileContent: { paddingHorizontal: 16, paddingTop: 22, gap: 18 },
  profileList: { flex: 1, minHeight: 0 },
  profileListContent: { gap: 12 },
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
  historyBubble: { maxWidth: '100%', paddingHorizontal: 13, paddingTop: 10, paddingBottom: 8, borderRadius: 16 },
  historyBubbleOther: { backgroundColor: colors.surface, borderBottomLeftRadius: 5 },
  historyBubbleOwn: { backgroundColor: colors.selected, borderBottomRightRadius: 5 },
  historyBubbleOtherStart: { borderBottomLeftRadius: 6 },
  historyBubbleOtherMiddle: { borderTopLeftRadius: 6, borderBottomLeftRadius: 6 },
  historyBubbleOtherEnd: { borderTopLeftRadius: 6, borderBottomLeftRadius: 16 },
  historyBubbleOwnStart: { borderBottomRightRadius: 6 },
  historyBubbleOwnMiddle: { borderTopRightRadius: 6, borderBottomRightRadius: 6 },
  historyBubbleOwnEnd: { borderTopRightRadius: 6, borderBottomRightRadius: 16 },
  historyEmojiBubble: { padding: 0, backgroundColor: 'transparent', borderRadius: 0 },
  historyMessageText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  historyEmojiText: { fontSize: 32, lineHeight: 40 },
  historyGif: { maxWidth: '100%', borderRadius: 12, backgroundColor: colors.surface },
  historyReactionRow: { minHeight: 24, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  historyReactionRowOwn: { justifyContent: 'flex-end' },
  historyReactionChip: { minHeight: 24, minWidth: 28, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7, borderRadius: 12, backgroundColor: colors.surface },
  historyReactionSelected: { backgroundColor: colors.accentSurface },
  historyReactionEmoji: { fontSize: 12 },
  quickSettingsCard: { padding: 14, gap: 11, borderRadius: 16, backgroundColor: colors.panel },
  quickSettingsHeading: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  quickSettingsTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  quickSettingsInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  quickSettingsInput: { flex: 1, minHeight: 42, paddingHorizontal: 11, borderRadius: 11, backgroundColor: colors.screen, color: colors.text, fontSize: 13 },
  quickSettingsAdd: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.accent },
  quickSettingsList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  quickSettingsChip: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, backgroundColor: colors.accentSurface },
  quickSettingsChipText: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  muted: { color: colors.muted },
  partyHeader: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 2, paddingBottom: 2 },
  partyHeaderIcon: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: colors.accentSurface },
  partyHeaderCopy: { flex: 1, gap: 3 },
  partyTitle: { color: colors.text, fontSize: 21, fontWeight: '700' },
  loginGate: { alignItems: 'center', gap: 12, padding: 22, borderRadius: 20, backgroundColor: colors.panel },
  partyButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 14, borderRadius: 13, backgroundColor: colors.surface },
  partyButtonPrimary: { backgroundColor: colors.accent },
  partyButtonDanger: { backgroundColor: colors.dangerSurface },
  partyButtonDisabled: { opacity: 0.48 },
  partyButtonText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  partyButtonTextPrimary: { color: colors.onAccent, fontWeight: '700' },
  partyButtonTextDanger: { color: colors.danger },
  activePartyCard: { padding: 16, gap: 13, borderRadius: 20, backgroundColor: colors.panel },
  activePartyTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  activeRoomCode: { color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: 1.5, marginTop: 3 },
  partyDivider: { height: 0 },
  activeRoomHint: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  connectionHint: { color: colors.muted, fontSize: 11, textAlign: 'center' },
  leaveRoomAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 4 },
  leaveRoomText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  createRoomCard: { padding: 17, gap: 10, borderRadius: 20, backgroundColor: colors.panel },
  roomActionTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  createRoomButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 3, borderRadius: 13, backgroundColor: colors.accent },
  createRoomButtonText: { color: colors.onAccent, fontSize: 13, fontWeight: '700' },
  joinRoomCard: { padding: 17, gap: 12, borderRadius: 20, backgroundColor: colors.panel },
  roomActionHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  roomActionIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.accentSurface },
  codeInputWrap: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, borderRadius: 13, backgroundColor: colors.screen },
  codeInput: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '700', letterSpacing: 1.1, paddingVertical: 10 },
  codeHint: { color: colors.muted, fontSize: 11, marginTop: -5 },
  loadingCard: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  profileHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 13, padding: 18, borderRadius: 20,
    backgroundColor: colors.panel,
  },
  profileAvatar: {
    width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 18,
    backgroundColor: colors.accentSurface,
  },
  profileIdentity: { flex: 1, minWidth: 0, gap: 3 },
  eyebrow: { color: colors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.1 },
  partyEyebrow: { color: colors.text, fontSize: 17, fontWeight: '700', letterSpacing: 0.2 },
  profileName: { color: colors.text, fontSize: 19, fontWeight: '700' },
  handle: { color: colors.muted, fontSize: 13 },
  iconButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surface },
  section: { flex: 1, minHeight: 0, gap: 12 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  sectionSubtitle: { color: colors.muted, fontSize: 12, marginTop: 3 },
  countBadge: { minWidth: 30, height: 28, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.surface },
  countText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  emptyCard: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 22, paddingVertical: 26, borderRadius: 18, backgroundColor: colors.panel },
  emptyIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.accentSurface },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  roomCard: { padding: 14, gap: 14, borderRadius: 18, backgroundColor: colors.panel },
  roomTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  roomAvatar: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.accentSurface },
  roomIdentity: { flex: 1, gap: 3 },
  roomCode: { color: colors.text, fontSize: 14, fontWeight: '700', letterSpacing: 1 },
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
  roomActions: { flexDirection: 'row', gap: 9 },
  secondaryAction: { minHeight: 40, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 12, backgroundColor: colors.surface },
  secondaryActionText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  primaryAction: { minHeight: 40, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 12, backgroundColor: colors.accent },
  primaryActionText: { color: colors.onAccent, fontSize: 12, fontWeight: '700' },
  backAction: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, paddingVertical: 3 },
  backText: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  authCard: { padding: 20, gap: 12, borderRadius: 22, backgroundColor: colors.panel },
  authIcon: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: colors.accentSurface },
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
  submitAction: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, marginTop: 5, borderRadius: 14, backgroundColor: colors.accent },
  submitDisabled: { opacity: 0.48 },
  submitText: { color: colors.onAccent, fontSize: 14, fontWeight: '700' },
  errorNotice: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, padding: 12, borderRadius: 12, backgroundColor: colors.dangerSurface },
  errorText: { flex: 1, color: colors.danger, fontSize: 12, lineHeight: 17 },
});
