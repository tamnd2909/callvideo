import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CallStatus,
  ChatMessage,
  PeerProfile,
  ServerMessage,
  ServerStats,
  TopicId,
} from '../types/rtc';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export interface UseVideoMatchOptions {
  displayName: string;
  topic: TopicId;
  autoRequeue: boolean;
}

export function useVideoMatch({ displayName, topic, autoRequeue }: UseVideoMatchOptions) {
  const [wsConnected, setWsConnected] = useState(false);
  const [clientId, setClientId] = useState<string | null>(null);
  const [stats, setStats] = useState<ServerStats>({
    onlineCount: 0,
    searchingCount: 0,
    inCallCount: 0,
  });

  const [callStatus, setCallStatus] = useState<CallStatus>('idle');
  const [partner, setPartner] = useState<PeerProfile | null>(null);
  const [partnerLeftReason, setPartnerLeftReason] = useState<'next' | 'hangup' | 'disconnected' | null>(null);
  const [callDuration, setCallDuration] = useState(0);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMicEnabled, setIsMicEnabled] = useState(true);
  const [isCameraEnabled, setIsCameraEnabled] = useState(true);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isRequestingMedia, setIsRequestingMedia] = useState(false);

  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState<string>('');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const roomIdRef = useRef<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const reconnectTimerRef = useRef<number | null>(null);
  const autoRequeueTimerRef = useRef<number | null>(null);
  const displayNameRef = useRef(displayName);
  const topicRef = useRef(topic);
  const autoRequeueRef = useRef(autoRequeue);

  displayNameRef.current = displayName;
  topicRef.current = topic;
  autoRequeueRef.current = autoRequeue;

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setVideoDevices(cams);
      if (cams.length > 0 && !selectedVideoDeviceId) {
        setSelectedVideoDeviceId(cams[0].deviceId);
      }
    } catch {
      // Ignore enumeration errors
    }
  }, [selectedVideoDeviceId]);

  const stopLocalMedia = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
  }, []);

  const initLocalMedia = useCallback(
    async (deviceId?: string) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Trình duyệt không hỗ trợ truy cập camera hoặc micro.');
        return null;
      }

      setIsRequestingMedia(true);
      setMediaError(null);

      try {
        const videoConstraint: MediaTrackConstraints | boolean = deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: { echoCancellation: true, noiseSuppression: true },
        });

        stopLocalMedia();
        localStreamRef.current = stream;
        setLocalStream(stream);
        setIsCameraEnabled(true);
        setIsMicEnabled(true);
        await refreshDevices();
        return stream;
      } catch {
        // Fallback: try audio-only if camera is missing/blocked
        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: { echoCancellation: true, noiseSuppression: true },
          });
          stopLocalMedia();
          localStreamRef.current = audioStream;
          setLocalStream(audioStream);
          setIsCameraEnabled(false);
          setIsMicEnabled(true);
          setMediaError('Không tìm thấy camera — đang dùng chế độ chỉ âm thanh.');
          return audioStream;
        } catch {
          setMediaError(
            'Chưa cấp quyền camera/micro. Bạn vẫn có thể kết nối để xem và nhắn tin.'
          );
          return null;
        }
      } finally {
        setIsRequestingMedia(false);
      }
    },
    [refreshDevices, stopLocalMedia]
  );

  const switchCamera = useCallback(
    async (deviceId: string) => {
      setSelectedVideoDeviceId(deviceId);
      const newStream = await initLocalMedia(deviceId);
      if (!newStream || !pcRef.current) return;

      const newVideoTrack = newStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const senders = pcRef.current.getSenders();
      const videoSender = senders.find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(newVideoTrack);
      }
    },
    [initLocalMedia]
  );

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return;
    const nextEnabled = !isMicEnabled;
    audioTracks.forEach((t) => {
      t.enabled = nextEnabled;
    });
    setIsMicEnabled(nextEnabled);
  }, [isMicEnabled]);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length === 0) return;
    const nextEnabled = !isCameraEnabled;
    videoTracks.forEach((t) => {
      t.enabled = nextEnabled;
    });
    setIsCameraEnabled(nextEnabled);
  }, [isCameraEnabled]);

  const cleanupPeerConnection = useCallback(() => {
    pendingCandidatesRef.current = [];
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    setRemoteStream(null);
  }, []);

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const createPeerConnection = useCallback(
    (roomId: string) => {
      cleanupPeerConnection();

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;

      const inboundStream = new MediaStream();
      setRemoteStream(inboundStream);

      const currentLocal = localStreamRef.current;
      const hasLocalVideo = Boolean(currentLocal && currentLocal.getVideoTracks().length > 0);
      const hasLocalAudio = Boolean(currentLocal && currentLocal.getAudioTracks().length > 0);

      if (currentLocal) {
        currentLocal.getTracks().forEach((track) => {
          pc.addTrack(track, currentLocal);
        });
      }

      if (!hasLocalVideo) {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }
      if (!hasLocalAudio) {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach((track) => {
            if (!inboundStream.getTracks().some((t) => t.id === track.id)) {
              inboundStream.addTrack(track);
            }
          });
        } else if (event.track) {
          if (!inboundStream.getTracks().some((t) => t.id === event.track.id)) {
            inboundStream.addTrack(event.track);
          }
        }
        // Trigger React update with a fresh MediaStream reference sharing the live tracks
        setRemoteStream(new MediaStream(inboundStream.getTracks()));
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && roomIdRef.current === roomId) {
          sendWs({
            type: 'signal:ice-candidate',
            roomId,
            payload: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (roomIdRef.current !== roomId) return;
        const state = pc.connectionState;
        if (state === 'connected') {
          setCallStatus('connected');
          setConnectionError(null);
        } else if (state === 'failed') {
          setConnectionError('Kết nối video gặp sự cố mạng. Bạn có thể bấm Tiếp theo để ghép người khác.');
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (roomIdRef.current !== roomId) return;
        const iceState = pc.iceConnectionState;
        if (iceState === 'connected' || iceState === 'completed') {
          setCallStatus('connected');
          setConnectionError(null);
        }
      };

      return pc;
    },
    [cleanupPeerConnection, sendWs]
  );

  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queued = [...pendingCandidatesRef.current];
    pendingCandidatesRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }, []);

  const clearAutoRequeue = useCallback(() => {
    if (autoRequeueTimerRef.current !== null) {
      window.clearTimeout(autoRequeueTimerRef.current);
      autoRequeueTimerRef.current = null;
    }
  }, []);

  const startSearch = useCallback(async () => {
    clearAutoRequeue();
    setConnectionError(null);
    setPartnerLeftReason(null);
    setPartner(null);
    setMessages([]);
    setCallDuration(0);
    cleanupPeerConnection();
    roomIdRef.current = null;

    if (!localStreamRef.current) {
      await initLocalMedia(selectedVideoDeviceId || undefined);
    }

    setCallStatus('searching');
    sendWs({
      type: 'join-queue',
      displayName: displayNameRef.current,
      topic: topicRef.current,
    });
  }, [
    cleanupPeerConnection,
    clearAutoRequeue,
    initLocalMedia,
    selectedVideoDeviceId,
    sendWs,
  ]);

  const nextPartner = useCallback(() => {
    clearAutoRequeue();
    setConnectionError(null);
    setPartnerLeftReason(null);
    setPartner(null);
    setMessages([]);
    setCallDuration(0);
    cleanupPeerConnection();
    roomIdRef.current = null;
    setCallStatus('searching');

    sendWs({
      type: 'next',
      displayName: displayNameRef.current,
      topic: topicRef.current,
    });
  }, [cleanupPeerConnection, clearAutoRequeue, sendWs]);

  const blockAndNext = useCallback(() => {
    clearAutoRequeue();
    setConnectionError(null);
    setPartnerLeftReason(null);
    setPartner(null);
    setMessages([]);
    setCallDuration(0);
    cleanupPeerConnection();
    roomIdRef.current = null;
    setCallStatus('searching');

    sendWs({
      type: 'block-and-next',
      displayName: displayNameRef.current,
      topic: topicRef.current,
    });
  }, [cleanupPeerConnection, clearAutoRequeue, sendWs]);

  const stopSearch = useCallback(() => {
    clearAutoRequeue();
    cleanupPeerConnection();
    roomIdRef.current = null;
    setPartner(null);
    setPartnerLeftReason(null);
    setMessages([]);
    setCallDuration(0);
    setCallStatus('idle');
    sendWs({ type: 'hangup' });
  }, [cleanupPeerConnection, clearAutoRequeue, sendWs]);

  const sendChatMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      const roomId = roomIdRef.current;
      if (!trimmed || !roomId) return false;
      return sendWs({
        type: 'chat:message',
        roomId,
        text: trimmed,
      });
    },
    [sendWs]
  );

  // Connect WebSocket signaling
  useEffect(() => {
    let disposed = false;
    let backoffMs = 1000;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        setConnectionError(null);
        backoffMs = 1000;
      };

      ws.onmessage = async (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'welcome': {
            setClientId(msg.clientId);
            setStats(msg.stats);
            break;
          }
          case 'stats': {
            setStats({
              onlineCount: msg.onlineCount,
              searchingCount: msg.searchingCount,
              inCallCount: msg.inCallCount,
            });
            break;
          }
          case 'queued': {
            setCallStatus('searching');
            break;
          }
          case 'matched': {
            clearAutoRequeue();
            roomIdRef.current = msg.roomId;
            setPartner(msg.partner);
            setPartnerLeftReason(null);
            setMessages([]);
            setCallDuration(0);
            setCallStatus('connecting');

            const pc = createPeerConnection(msg.roomId);
            if (msg.initiator) {
              try {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                sendWs({
                  type: 'signal:offer',
                  roomId: msg.roomId,
                  payload: pc.localDescription?.toJSON() ?? offer,
                });
              } catch {
                setConnectionError('Không thể khởi tạo phiên gọi video.');
              }
            }
            break;
          }
          case 'signal:offer': {
            if (roomIdRef.current !== msg.roomId || !pcRef.current) return;
            const pc = pcRef.current;
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
              await flushPendingCandidates(pc);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendWs({
                type: 'signal:answer',
                roomId: msg.roomId,
                payload: pc.localDescription?.toJSON() ?? answer,
              });
            } catch {
              setConnectionError('Lỗi đàm phán tín hiệu video.');
            }
            break;
          }
          case 'signal:answer': {
            if (roomIdRef.current !== msg.roomId || !pcRef.current) return;
            const pc = pcRef.current;
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
              await flushPendingCandidates(pc);
            } catch {
              // Ignore out-of-order answers
            }
            break;
          }
          case 'signal:ice-candidate': {
            if (roomIdRef.current !== msg.roomId || !pcRef.current) return;
            const pc = pcRef.current;
            if (pc.remoteDescription && pc.remoteDescription.type) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(msg.payload));
              } catch {
                // Ignore invalid candidates
              }
            } else {
              pendingCandidatesRef.current.push(msg.payload);
            }
            break;
          }
          case 'chat:message': {
            if (roomIdRef.current !== msg.message.roomId) return;
            setMessages((prev) => {
              if (prev.some((m) => m.id === msg.message.id)) return prev;
              return [...prev, msg.message];
            });
            break;
          }
          case 'partner-left': {
            if (roomIdRef.current !== msg.roomId) return;
            cleanupPeerConnection();
            roomIdRef.current = null;
            setPartnerLeftReason(msg.reason);
            setCallStatus('partner-left');

            if (autoRequeueRef.current) {
              clearAutoRequeue();
              autoRequeueTimerRef.current = window.setTimeout(() => {
                setPartnerLeftReason(null);
                setPartner(null);
                setMessages([]);
                setCallDuration(0);
                setCallStatus('searching');
                sendWs({
                  type: 'join-queue',
                  displayName: displayNameRef.current,
                  topic: topicRef.current,
                });
              }, 1600);
            }
            break;
          }
          case 'error': {
            setConnectionError(msg.message);
            break;
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
        if (!disposed) {
          reconnectTimerRef.current = window.setTimeout(() => {
            backoffMs = Math.min(backoffMs * 1.5, 6000);
            connect();
          }, backoffMs);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      clearAutoRequeue();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
      cleanupPeerConnection();
      stopLocalMedia();
    };
  }, [
    cleanupPeerConnection,
    clearAutoRequeue,
    createPeerConnection,
    flushPendingCandidates,
    sendWs,
    stopLocalMedia,
  ]);

  // Call timer
  useEffect(() => {
    if (callStatus !== 'connected' && callStatus !== 'connecting') {
      return;
    }
    if (callStatus === 'connecting') {
      setCallDuration(0);
      return;
    }
    const id = window.setInterval(() => {
      setCallDuration((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callStatus]);

  return {
    wsConnected,
    clientId,
    stats,
    callStatus,
    partner,
    partnerLeftReason,
    callDuration,
    localStream,
    remoteStream,
    isMicEnabled,
    isCameraEnabled,
    mediaError,
    isRequestingMedia,
    videoDevices,
    selectedVideoDeviceId,
    messages,
    connectionError,
    initLocalMedia,
    switchCamera,
    toggleMic,
    toggleCamera,
    startSearch,
    nextPartner,
    blockAndNext,
    stopSearch,
    sendChatMessage,
  };
}
