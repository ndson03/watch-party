import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { serverUrl, type ChatReaction, type ChatReadReceipt, type GifAttachment, type RoomEvent, type RoomPresence } from './partyApi';

type ChatMessage = RoomEvent;

export type PlaybackState = { currentTime: number; isPlaying: boolean; episodeUrl: string; selectionVersion?: number; updatedAt?: number; receivedAt?: number };
type PlaybackEvent = PlaybackState & ({ type: 'HEARTBEAT' } | { type: 'PLAY' | 'PAUSE' | 'SEEK'; userAction: true });

function clientMessageId() {
  return `c${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function optimisticReactions(reactions: ChatReaction[] = [], accountId: string, emoji: string) {
  const alreadySelected = reactions.some((reaction) => reaction.emoji === emoji && reaction.accountIds.includes(accountId));
  const next = reactions.map((reaction) => {
    const accountIds = reaction.accountIds.filter((id) => id !== accountId);
    return { ...reaction, accountIds, count: accountIds.length };
  }).filter((reaction) => reaction.count > 0);
  if (alreadySelected) return next;
  const selected = next.find((reaction) => reaction.emoji === emoji);
  if (selected) {
    selected.accountIds.push(accountId);
    selected.count = selected.accountIds.length;
  } else next.push({ emoji, count: 1, accountIds: [accountId] });
  return next;
}

export function usePartyChat(roomId: string | undefined, token: string | undefined, chatVisible: boolean, accountId?: string, nickname?: string) {
  const socket = useRef<Socket | null>(null);
  const visible = useRef(chatVisible);
  const leader = useRef(false);
  const pendingEpisode = useRef<{ playUrl: string; userAction: boolean } | undefined>(undefined);
  const [playback, setPlayback] = useState<(PlaybackState & { heartbeat: boolean })>();
  const [connected, setConnected] = useState(false);
  const [presence, setPresence] = useState<RoomPresence>();
  const [socketRoomId, setSocketRoomId] = useState<string>();
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [error, setError] = useState('');
  const [selectedSource, setSelectedSource] = useState<string>();
  const [sourceVersion, setSourceVersion] = useState(0);
  const [chat, setChat] = useState<{ messages: ChatMessage[]; unread: number; previews: (ChatMessage & { expiresAt: number })[] }>({ messages: [], unread: 0, previews: [] });
  const [readReceipts, setReadReceipts] = useState<ChatReadReceipt[]>([]);
  const [typingUsers, setTypingUsers] = useState<{ accountId: string; nickname: string }[]>([]);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const lastReadSent = useRef<string | undefined>(undefined);
  const lastTypingSentAt = useRef(0);
  const pendingMessages = useRef(new Set<string>());
  const reactionVersions = useRef(new Map<string, number>());
  const dismissPreview = useCallback((id: string) => {
    setChat((current) => ({ ...current, previews: current.previews.filter((message) => message.id !== id) }));
  }, []);

  useEffect(() => {
    visible.current = chatVisible;
    function markRead() {
      setAppActive(AppState.currentState === 'active');
      if (visible.current && AppState.currentState === 'active') {
        setChat((current) => current.unread ? { ...current, unread: 0, previews: [] } : current);
      }
    }
    markRead();
    const subscription = AppState.addEventListener('change', markRead);
    return () => subscription.remove();
  }, [chatVisible]);

  const latestReadMessageId = [...chat.messages].reverse().find((message) => message.kind === 'chat')?.id;
  useEffect(() => {
    if (!chatVisible || !appActive || !connected || !latestReadMessageId || lastReadSent.current === latestReadMessageId) return;
    socket.current?.emit('CHAT_READ', { messageId: latestReadMessageId });
    lastReadSent.current = latestReadMessageId;
  }, [chatVisible, appActive, connected, latestReadMessageId]);

  useEffect(() => {
    if (!token || !serverUrl || !roomId) return;
    // A newly selected room must never inherit the previous room's visible state.
    setSocketRoomId(undefined);
    setHistoryLoaded(false);
    setConnected(false);
    setPresence(undefined);
    setPlayback(undefined);
    setSelectedSource(undefined);
    setChat({ messages: [], unread: 0, previews: [] });
    setReadReceipts([]);
    setTypingUsers([]);
    const connection = io(serverUrl, { auth: { token } });
    let initialized = false;
    socket.current = connection;
    lastReadSent.current = undefined;
    lastTypingSentAt.current = 0;
    pendingEpisode.current = undefined;
    connection.on('connect', () => {
      setPresence(undefined);
      setReadReceipts([]);
      setTypingUsers([]);
      if (!initialized) {
        setChat({ messages: [], unread: 0, previews: [] });
        setSelectedSource(undefined);
        setSocketRoomId(roomId);
        initialized = true;
      }
      setError('');
      connection.emit('JOIN_ROOM', { roomId });
    });
    connection.on('connect_error', (failure) => setError(failure.message));
    connection.on('ROOM_ERROR', setError);
    connection.on('ROOM_PRESENCE', setPresence);
    connection.on('ROOM_HISTORY', (messages: ChatMessage[]) => {
      if (socket.current !== connection) return;
      setChat((current) => ({ ...current, messages }));
      setHistoryLoaded(true);
    });
    connection.on('CHAT_READ_RECEIPTS', (receipts: ChatReadReceipt[]) => setReadReceipts(receipts));
    connection.on('CHAT_TYPING', ({ accountId, nickname, isTyping }: { accountId: string; nickname: string; isTyping: boolean }) => {
      setTypingUsers((current) => isTyping
        ? [...current.filter((user) => user.accountId !== accountId), { accountId, nickname }]
        : current.filter((user) => user.accountId !== accountId));
    });
    connection.on('CHAT_REACTIONS', ({ messageId, reactions }: { messageId: string; reactions: NonNullable<ChatMessage['reactions']> }) => {
      setChat((current) => ({ ...current, messages: current.messages.map((message) => message.id === messageId ? { ...message, reactions } : message) }));
    });
    function receive(state: PlaybackState & { playUrl?: string }, heartbeat = false) {
      if (state.playUrl) {
        setSelectedSource(state.playUrl);
        setSourceVersion(typeof state.selectionVersion === 'number' ? state.selectionVersion : (current) => current + 1);
      }
      if (state.episodeUrl && Number.isFinite(state.currentTime) && typeof state.isPlaying === 'boolean') {
        setPlayback({ ...state, heartbeat, receivedAt: Date.now() });
      } else if (!heartbeat) setPlayback(undefined);
    }
    connection.on('ROOM_STATE', (state: PlaybackState & { roomId: string; isLeader: boolean }) => {
      if (socket.current !== connection || state.roomId !== roomId) return;
      leader.current = state.isLeader;
      setConnected(true);
      receive(state);
      const pending = pendingEpisode.current;
      if (pending) {
        pendingEpisode.current = undefined;
        connection.emit('SELECT_EPISODE', pending);
      }
    });
    connection.on('LEADER_ASSIGNED', (state: { isLeader: boolean }) => { leader.current = state.isLeader; });
    connection.on('SYNC_COMMAND', (state: PlaybackState & { isLeader: boolean; playUrl?: string }) => {
      if (socket.current !== connection) return;
      leader.current = state.isLeader;
      receive(state);
    });
    connection.on('SYNC_HEARTBEAT', (state: PlaybackState) => {
      if (socket.current === connection) receive(state, true);
    });
    connection.on('disconnect', () => {
      leader.current = false;
      setConnected(false);
      setTypingUsers([]);
      const pending = pendingMessages.current;
      if (pending.size) {
        setChat((current) => ({ ...current, messages: current.messages.filter((message) => !pending.has(message.id)) }));
        pending.clear();
      }
    });
    connection.on('CHAT_MESSAGE', (message: ChatMessage) => {
      if (socket.current !== connection || message.roomId !== roomId) return;
      const remoteEvent = message.senderId !== connection.id;
      const shouldPreview = remoteEvent && (!visible.current || AppState.currentState !== 'active');
      const receivedUnread = shouldPreview && message.kind === 'chat';
      const expiresAt = Date.now() + 5000;
      setChat((current) => {
        if (current.messages.some(({ id }) => id === message.id)) return current;
        const optimisticIndex = message.clientMessageId
          ? current.messages.findIndex(({ id }) => id === message.clientMessageId)
          : current.messages.findIndex((item) => pendingMessages.current.has(item.id) && item.senderId === message.senderId &&
            item.content === message.content && item.attachment?.id === message.attachment?.id);
        if (optimisticIndex >= 0) {
          pendingMessages.current.delete(current.messages[optimisticIndex].id);
          const messages = [...current.messages];
          messages[optimisticIndex] = message;
          return { ...current, messages };
        }
        return {
          messages: [...current.messages, message],
          unread: current.unread + Number(receivedUnread),
          previews: shouldPreview
            ? [...current.previews.slice(-2), {
              ...message,
              content: message.kind === 'activity' ? `${message.nickname} ${message.content}` : message.content,
              expiresAt,
            }]
            : current.previews,
        };
      });
    });
    return () => {
      socket.current = null;
      leader.current = false;
      connection.removeAllListeners();
      connection.disconnect();
      setConnected(false);
      setSocketRoomId(undefined);
      setPlayback(undefined);
    };
  }, [roomId, token]);

  function settleOptimisticMessage(id: string, message?: ChatMessage) {
    pendingMessages.current.delete(id);
    setChat((current) => {
      const withoutOptimistic = current.messages.filter((item) => item.id !== id);
      if (!message || withoutOptimistic.some((item) => item.id === message.id)) return { ...current, messages: withoutOptimistic };
      const originalIndex = current.messages.findIndex((item) => item.id === id);
      const messages = [...withoutOptimistic];
      messages.splice(Math.max(0, Math.min(originalIndex, messages.length)), 0, message);
      return { ...current, messages };
    });
  }

  function send(text: string) {
    const content = text.trim();
    if (!content || !connected || !socket.current?.connected) return false;
    const connection = socket.current;
    const id = clientMessageId();
    const optimistic: ChatMessage = { id, clientMessageId: id, roomId: roomId!, senderId: connection.id, accountId: accountId ?? '', nickname: nickname ?? '', content, kind: 'chat', createdAt: new Date().toISOString() };
    pendingMessages.current.add(id);
    setChat((current) => ({ ...current, messages: [...current.messages, optimistic] }));
    connection.timeout(5000).emit('CHAT_MESSAGE', { content, clientMessageId: id }, (error: Error | null, response: { ok?: boolean; message?: ChatMessage }) => {
      if (error || !response?.ok || !response.message) settleOptimisticMessage(id);
      else settleOptimisticMessage(id, response.message);
    });
    return true;
  }

  function sendGif(gif: GifAttachment) {
    if (!connected || !socket.current?.connected) return false;
    const connection = socket.current;
    const id = clientMessageId();
    connection.timeout(5000).emit('CHAT_GIF', { ...gif, clientMessageId: id }, (error: Error | null, response: { ok?: boolean; message?: ChatMessage }) => {
      if (error || !response?.ok || !response.message) return;
      setChat((current) => current.messages.some((message) => message.id === response.message!.id)
        ? current
        : { ...current, messages: [...current.messages, response.message!] });
    });
    return true;
  }

  function sendReaction(messageId: string, emoji: string) {
    if (!connected || !socket.current?.connected) return false;
    if (!accountId) return false;
    const original = chat.messages.find((message) => message.id === messageId);
    if (!original) return false;
    const previousReactions = original.reactions ?? [];
    const version = (reactionVersions.current.get(messageId) ?? 0) + 1;
    reactionVersions.current.set(messageId, version);
    setChat((current) => ({ ...current, messages: current.messages.map((message) => message.id === messageId
      ? { ...message, reactions: optimisticReactions(message.reactions, accountId, emoji) } : message) }));
    socket.current.timeout(5000).emit('CHAT_REACTION', { messageId, emoji }, (error: Error | null, response: { ok?: boolean; reactions?: ChatReaction[] }) => {
      if (reactionVersions.current.get(messageId) !== version) return;
      if (error || !response?.ok) {
        setChat((current) => ({ ...current, messages: current.messages.map((message) => message.id === messageId
          ? { ...message, reactions: previousReactions } : message) }));
      } else if (response.reactions) {
        setChat((current) => ({ ...current, messages: current.messages.map((message) => message.id === messageId
          ? { ...message, reactions: response.reactions } : message) }));
      }
    });
    return true;
  }

  function sendTyping(isTyping: boolean) {
    if (!connected || !socket.current?.connected) return;
    const now = Date.now();
    if (isTyping) {
      if (now - lastTypingSentAt.current < 700) return;
      lastTypingSentAt.current = now;
    } else {
      if (!lastTypingSentAt.current) return;
      lastTypingSentAt.current = 0;
    }
    socket.current.emit('CHAT_TYPING', { isTyping });
  }

  function sendPlayback(event: PlaybackEvent) {
    if (!connected || !socket.current?.connected) return;
    if (event.type === 'HEARTBEAT') {
      if (leader.current) socket.current.emit('HEARTBEAT', event);
    } else {
      if (event.userAction !== true) return;
      leader.current = true;
      setPlayback(undefined);
      socket.current.emit('PLAYER_EVENT', event);
    }
  }

  function selectEpisode(playUrl: string, userAction = true) {
    pendingEpisode.current = { playUrl, userAction };
    setSelectedSource(playUrl);
    setSourceVersion((current) => current + 1);
    if (!connected || !socket.current?.connected) return true;
    leader.current = true;
    setPlayback(undefined);
    socket.current.emit('SELECT_EPISODE', { playUrl, userAction });
    pendingEpisode.current = undefined;
    return true;
  }

  function leaveRoom() {
    const connection = socket.current;
    if (!roomId || !connection?.connected) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 1000);
      connection.emit('LEAVE_ROOM', {}, () => {
        clearTimeout(timeout);
        resolve();
      });
    });
  }

  function retryJoinRoom() {
    const connection = socket.current;
    if (!roomId || !connection || connected) return;
    setError('');
    if (connection.connected) connection.emit('JOIN_ROOM', { roomId });
    else connection.connect();
  }

  const activeRoom = Boolean(roomId && socketRoomId === roomId);
  return { ...(activeRoom ? chat : { messages: [], unread: 0, previews: [] }), historyLoaded: activeRoom && historyLoaded, readReceipts: activeRoom ? readReceipts : [], typingUsers: activeRoom ? typingUsers : [], presence: activeRoom && connected ? presence : undefined, connected: activeRoom && connected, error, selectedSource: activeRoom ? selectedSource : undefined, send, sendGif, sendReaction, sendTyping, dismissPreview,
    playback: activeRoom ? playback : undefined, sourceVersion: activeRoom ? sourceVersion : 0, sendPlayback, selectEpisode, leaveRoom, retryJoinRoom };
}
