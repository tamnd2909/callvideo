export type TopicId = 'all' | 'chat' | 'tech' | 'music' | 'language' | 'gaming';

export interface TopicOption {
  id: TopicId;
  label: string;
}

export const TOPICS: TopicOption[] = [
  { id: 'all', label: 'Tất cả chủ đề' },
  { id: 'chat', label: 'Trò chuyện' },
  { id: 'tech', label: 'Công nghệ' },
  { id: 'music', label: 'Âm nhạc' },
  { id: 'language', label: 'Ngoại ngữ' },
  { id: 'gaming', label: 'Giải trí & Game' },
];

export type CallStatus =
  | 'idle'
  | 'searching'
  | 'connecting'
  | 'connected'
  | 'partner-left';

export interface PeerProfile {
  id: string;
  displayName: string;
  topic: TopicId;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface ServerStats {
  onlineCount: number;
  searchingCount: number;
  inCallCount: number;
}

export interface PartnerMediaState {
  micEnabled: boolean;
  cameraEnabled: boolean;
}

export type ServerMessage =
  | { type: 'welcome'; clientId: string; stats: ServerStats }
  | { type: 'stats'; onlineCount: number; searchingCount: number; inCallCount: number }
  | { type: 'queued'; topic: TopicId }
  | { type: 'matched'; roomId: string; initiator: boolean; partner: PeerProfile }
  | { type: 'partner-left'; roomId: string; reason: 'next' | 'hangup' | 'disconnected' }
  | { type: 'signal:offer'; roomId: string; payload: RTCSessionDescriptionInit }
  | { type: 'signal:answer'; roomId: string; payload: RTCSessionDescriptionInit }
  | { type: 'signal:ice-candidate'; roomId: string; payload: RTCIceCandidateInit }
  | { type: 'media:state'; roomId: string; micEnabled: boolean; cameraEnabled: boolean }
  | { type: 'chat:message'; message: ChatMessage }
  | { type: 'error'; message: string };
