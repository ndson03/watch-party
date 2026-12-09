import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';

const serverUrl = process.env.EXPO_PUBLIC_PARTY_SERVER_URL;
const roomId = process.env.EXPO_PUBLIC_PARTY_ROOM_ID?.trim();

type ChatMessage = {
  id: string;
  roomId: string;
  senderId?: string;
  nickname: string;
  content: string;
};

export function usePartyChat(inParty: boolean, chatVisible: boolean, nickname: string) {
  const socket = useRef<Socket | null>(null);
  const visible = useRef(chatVisible);
  const [connected, setConnected] = useState(false);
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
    if (!inParty || !serverUrl || !roomId) return;
    const connection = io(serverUrl);
    socket.current = connection;
    connection.on('connect', () => connection.emit('JOIN_ROOM', { roomId, nickname }));
    connection.on('ROOM_STATE', (state: { roomId: string }) => setConnected(state.roomId === roomId));
    connection.on('disconnect', () => setConnected(false));
    connection.on('CHAT_MESSAGE', (message: ChatMessage) => {
      if (message.roomId !== roomId) return;
      const receivedUnread = message.senderId !== connection.id && (!visible.current || AppState.currentState !== 'active');
      const expiresAt = Date.now() + 5000;
      setChat((current) => {
        if (current.messages.some(({ id }) => id === message.id)) return current;
        return {
          messages: [...current.messages.slice(-199), message],
          unread: current.unread + Number(receivedUnread),
          previews: receivedUnread ? [...current.previews.slice(-2), { ...message, expiresAt }] : current.previews,
        };
      });
    });
    return () => {
      socket.current = null;
      connection.removeAllListeners();
      connection.disconnect();
      setConnected(false);
    };
  }, [inParty, nickname]);

  function send(text: string) {
    const content = text.trim();
    if (!content || !connected || !socket.current?.connected) return false;
    socket.current.emit('CHAT_MESSAGE', { content });
    return true;
  }

  return { ...chat, connected, roomId: serverUrl ? roomId : undefined, send, dismissPreview };
}
