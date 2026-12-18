export const serverUrl = process.env.EXPO_PUBLIC_PARTY_SERVER_URL?.replace(/\/$/, '');

export type Account = { id: string; username: string; nickname: string };
export type VieFlixConfig = { domain: string; previousDomains: string[]; revision: number };
export type RoomSummary = { id: string; name?: string | null; isOwner: boolean; closed: boolean; createdAt: string; watchCount?: number; activeSeconds?: number };
export type RoomPresence = { name: string | null; memberCount: number };
export const roomCodePattern = /^\d{6}$/;
export type GifAttachment = { type: 'gif'; id: string; title: string; url: string; previewUrl: string; width: number; height: number; previewWidth?: number; previewHeight?: number };
export type ChatReaction = { emoji: string; count: number; accountIds: string[] };
export type ChatReadReceipt = { accountId: string; lastReadEventId: string };
export type RoomEvent = { id: string; roomId: string; senderId?: string; clientMessageId?: string; accountId: string; nickname: string; content: string; kind: 'chat' | 'activity'; attachment?: GifAttachment | null; reactions?: ChatReaction[]; episodeUrl?: string | null; position?: number | null; createdAt: string };

export async function partyRequest<T>(path: string, token?: string, body?: object, method?: 'GET' | 'POST' | 'DELETE'): Promise<T> {
  if (!serverUrl) throw new Error('Chưa cấu hình địa chỉ server Watch Party.');
  const response = await fetch(serverUrl + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok || (response.status !== 204 && result === undefined)) {
    throw new Error(result?.error ?? 'Không kết nối được server Watch Party.');
  }
  return result as T;
}
