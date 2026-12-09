import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { partyRequest, type Account, type RoomEvent, type RoomSummary } from './partyApi';
import { colors } from './theme';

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

function Button({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button, disabled && styles.disabled]}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

export function PartyProfile({ account, roomId, onLogout, onLeave, onJoin }: {
  account: ReturnType<typeof usePartyAccount>; roomId?: string; onLogout: () => void; onLeave: () => void; onJoin: (id: string) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [selected, setSelected] = useState<{ room: RoomSummary; events: RoomEvent[] }>();
  const token = account.session?.token;

  useEffect(() => {
    if (!token) return;
    let current = true;
    void partyRequest<RoomSummary[]>('/rooms', token)
      .then((result) => { if (current) setRooms(result); })
      .catch((failure) => { if (current) setError(failure.message); });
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
    setError('');
    try {
      const events = await partyRequest<RoomEvent[]>(`/rooms/${room.id}/history`, token);
      setSelected({ room, events });
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Profile</Text>
      {account.restoring ? <Text style={styles.text}>Đang kiểm tra phiên đăng nhập…</Text> : account.session ? (
        <>
          <Text style={styles.text}>{account.session.account.nickname}</Text>
          {roomId && <Button label="Rời phòng hiện tại" onPress={onLeave} />}
          <Button label="Đăng xuất" onPress={() => {
            void account.logout().then(() => { setRooms([]); setSelected(undefined); onLogout(); })
              .catch((failure) => setError(failure.message));
          }} />
          {selected ? (
            <>
              <Button label="Về danh sách phòng" onPress={() => setSelected(undefined)} />
              <Text style={styles.title}>Lịch sử · {selected.room.id}</Text>
              {!selected.events.length && <Text style={styles.muted}>Phòng chưa có tin nhắn hoặc hoạt động.</Text>}
              {selected.events.map((event) => (
                <Text key={event.id} style={styles.text}>{new Date(event.createdAt).toLocaleTimeString()} · {event.nickname} {event.content}</Text>
              ))}
            </>
          ) : (
            <>
              <Text style={styles.title}>Phòng của bạn</Text>
              {!rooms.length && <Text style={styles.muted}>Bạn chưa tạo hoặc tham gia phòng nào.</Text>}
              {rooms.map((room) => (
                <View key={room.id} style={styles.room}>
                  <Text style={styles.text}>{room.id} · {room.isOwner ? 'Đã tạo' : 'Đã tham gia'} · {room.closed ? 'Đã đóng' : 'Đang mở'}</Text>
                  <Button label="Xem lịch sử" onPress={() => void showHistory(room)} />
                  {!room.closed && <Button label="Vào phòng" onPress={() => onJoin(room.id)} />}
                </View>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <Text style={styles.muted}>Tài khoản Watch Party</Text>
          <TextInput style={styles.input} placeholder="Tên đăng nhập" placeholderTextColor={colors.muted} autoCapitalize="none" value={username} onChangeText={setUsername} />
          {registering && <TextInput style={styles.input} placeholder="Tên hiển thị" placeholderTextColor={colors.muted} value={nickname} onChangeText={setNickname} />}
          <TextInput style={styles.input} placeholder="Mật khẩu" placeholderTextColor={colors.muted} secureTextEntry value={password} onChangeText={setPassword} />
          <Button label={registering ? 'Tạo tài khoản' : 'Đăng nhập'} onPress={() => void submit()} disabled={busy} />
          <Button label={registering ? 'Đã có tài khoản' : 'Đăng ký'} onPress={() => { setRegistering(!registering); setError(''); }} disabled={busy} />
        </>
      )}
      {(error || account.error) && <Text style={styles.muted}>{error || account.error}</Text>}
    </ScrollView>
  );
}

export function PartyLobby({ token, roomId, connected, error, onJoin, onLeave, onBrowse, onProfile }: {
  token?: string; roomId?: string; connected: boolean; error: string; onJoin: (id: string) => void;
  onLeave: () => void; onBrowse: () => void; onProfile: () => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function create() {
    setBusy(true);
    setFailure('');
    try { onJoin((await partyRequest<{ id: string }>('/rooms', token, {})).id); }
    catch (problem) { setFailure((problem as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Party</Text>
      {!token ? <Button label="Đăng nhập để tạo hoặc vào phòng" onPress={onProfile} /> : roomId ? (
        <>
          <Text style={styles.text}>Mã phòng · {roomId}</Text>
          {connected && <Button label="Chia sẻ mã phòng" onPress={() => { void Share.share({ message: `Mã phòng Watch Party: ${roomId}` }); }} />}
          <Button label="Chọn phim trong Browser" onPress={onBrowse} disabled={!connected} />
          <Button label="Rời phòng" onPress={onLeave} />
          {!connected && <Text style={styles.muted}>{error || 'Đang kết nối phòng…'}</Text>}
        </>
      ) : (
        <>
          <Button label="Tạo phòng" onPress={() => void create()} disabled={busy} />
          <TextInput style={styles.input} placeholder="Mã phòng" placeholderTextColor={colors.muted} autoCapitalize="characters" value={code} onChangeText={setCode} />
          <Button label="Tham gia phòng" disabled={!/^[A-Fa-f0-9]{12}$/.test(code.trim()) || busy} onPress={() => onJoin(code.trim().toUpperCase())} />
        </>
      )}
      {failure && <Text style={styles.muted}>{failure}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 20, gap: 10 },
  title: { color: colors.text, fontSize: 20, fontWeight: '600' },
  text: { color: colors.text },
  muted: { color: colors.muted },
  button: { alignItems: 'center', padding: 11, borderRadius: 8, backgroundColor: colors.selected },
  disabled: { opacity: 0.5 },
  input: { color: colors.text, backgroundColor: colors.surface, padding: 12, borderRadius: 8 },
  room: { backgroundColor: colors.panel, borderRadius: 8, padding: 10, gap: 8 },
});
