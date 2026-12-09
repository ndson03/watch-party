import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { serverUrl, type RoomEvent } from './partyApi';

type ChatMessage = RoomEvent;

export type PlaybackState = { currentTime: number; isPlaying: boolean; episodeUrl: string };
type PlaybackEvent = PlaybackState & { type: 'PLAY' | 'PAUSE' | 'SEEK' | 'HEARTBEAT' };

export function usePartyChat(roomId: string | undefined, token: string | undefined, chatVisible: boolean) {
  const socket = useRef<Socket | null>(null);
  const visible = useRef(chatVisible);
  const leader = useRef(false);
  const [playback, setPlayback] = useState<(PlaybackState & { heartbeat: boolean })>();
  const [connected, setConnected] = useState(false);
  const [socketRoomId, setSocketRoomId] = useState<string>();
  const [error, setError] = useState('');
  const [selectedSource, setSelectedSource] = useState<string>();
  const [chat, setChat] = useState<{ messages: ChatMessage[]; unread: number; previews: (ChatMessage & { expiresAt: number })[] }>({ messages: [], unread: 0, previews: [] });
  const dismissPreview = useCallback((id: string) => {
    setChat((current) => ({ ...current, previews: current.previews.filter((message) => message.id !== id) }));
  }, []);

  useEffect(() => {
    visible.current = chatVisible;
    function markRead() {
      if (visible.current && AppState.currentState === 'active') {
        setChat((current) => current.unread ? { ...current, unread: 0, previews: [] } : current);
      }
    }
    markRead();
    const subscription = AppState.addEventListener('change', markRead);
    return () => subscription.remove();
  }, [chatVisible]);

  useEffect(() => {
    if (!token || !serverUrl || !roomId) return;
    const connection = io(serverUrl, { auth: { token } });
    let initialized = false;
    socket.current = connection;
    connection.on('connect', () => {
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
    connection.on('ROOM_HISTORY', (messages: ChatMessage[]) => setChat((current) => ({ ...current, messages })));
    function receive(state: PlaybackState & { playUrl?: string }, heartbeat = false) {
      if (state.playUrl) setSelectedSource(state.playUrl);
      if (state.episodeUrl && Number.isFinite(state.currentTime) && typeof state.isPlaying === 'boolean') {
        setPlayback({ ...state, heartbeat });
      } else if (!heartbeat) setPlayback(undefined);
    }
    connection.on('ROOM_STATE', (state: PlaybackState & { roomId: string; isLeader: boolean }) => {
      if (state.roomId !== roomId) return;
      leader.current = state.isLeader;
      setConnected(true);
      receive(state);
    });
    connection.on('LEADER_ASSIGNED', (state: { isLeader: boolean }) => { leader.current = state.isLeader; });
    connection.on('SYNC_COMMAND', (state: PlaybackState) => { leader.current = false; receive(state); });
    connection.on('SYNC_HEARTBEAT', (state: PlaybackState) => receive(state, true));
    connection.on('disconnect', () => { leader.current = false; setConnected(false); });
    connection.on('CHAT_MESSAGE', (message: ChatMessage) => {
      if (message.roomId !== roomId) return;
      const remoteEvent = message.senderId !== connection.id;
      const shouldPreview = remoteEvent && (!visible.current || AppState.currentState !== 'active');
      const receivedUnread = shouldPreview && message.kind === 'chat';
      const expiresAt = Date.now() + 5000;
      setChat((current) => {
        if (current.messages.some(({ id }) => id === message.id)) return current;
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

  function send(text: string) {
    const content = text.trim();
    if (!content || !connected || !socket.current?.connected) return false;
    socket.current.emit('CHAT_MESSAGE', { content });
    return true;
  }

  function sendPlayback(event: PlaybackEvent) {
    if (!connected || !socket.current?.connected) return;
    if (event.type === 'HEARTBEAT') {
      if (leader.current) socket.current.emit('HEARTBEAT', event);
    } else {
      leader.current = true;
      setPlayback(undefined);
      socket.current.emit('PLAYER_EVENT', event);
    }
  }

  function selectEpisode(playUrl: string) {
    if (!connected || !socket.current?.connected) return false;
    leader.current = true;
    setPlayback(undefined);
    setSelectedSource(playUrl);
    socket.current.emit('SELECT_EPISODE', { playUrl });
    return true;
  }

  const activeRoom = Boolean(roomId && socketRoomId === roomId);
  return { ...chat, connected: activeRoom && connected, error, selectedSource: activeRoom ? selectedSource : undefined, send, dismissPreview,
    playback: activeRoom ? playback : undefined, sendPlayback, selectEpisode };
}
