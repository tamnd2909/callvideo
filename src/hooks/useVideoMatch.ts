import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CallStatus,
  ChatMessage,
  PartnerMediaState,
  PeerProfile,
  ServerMessage,
  ServerStats,
  TopicId,
} from '../types/rtc';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface UseVideoMatchOptions {
  displayName: string;
  topic: TopicId;
  autoRequeue: boolean;
}

function getUserMediaWithTimeout(
  constraints: MediaStreamConstraints,
  timeoutMs = 8000
): Promise<MediaStream> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new DOMException('Camera or microphone request timed out', 'TimeoutError'));
      }
    }, timeoutMs);

    navigator.mediaDevices
      .getUserMedia(constraints)
      .then((stream) => {
        if (settled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        resolve(stream);
      })
      .catch((err) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(err);
      });
  });
}

function describeMediaError(err: unknown, mode: 'audio-only' | 'none'): string {
  const name = err instanceof DOMException ? err.name : '';
  if (mode === 'audio-only') {
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Camera đang được tab hoặc ứng dụng khác sử dụng — đang dùng chế độ chỉ âm thanh.';
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Quyền camera bị từ chối — đang dùng chế độ chỉ âm thanh.';
    }
    if (name === 'TimeoutError') {
      return 'Camera phản hồi quá lâu — đang dùng chế độ chỉ âm thanh.';
    }
    return 'Không tìm thấy camera khả dụng — đang dùng chế độ chỉ âm thanh.';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Trình duyệt chưa được cấp quyền camera/micro. Hãy cho phép trong thanh địa chỉ rồi thử lại.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera và micro đang được tab hoặc ứng dụng khác sử dụng.';
  }
  if (name === 'TimeoutError') {
    return 'Thiết bị camera/micro phản hồi quá lâu. Bạn vẫn có thể kết nối để xem và nhắn tin.';
  }
  return 'Chưa tìm thấy camera/micro. Bạn vẫn có thể kết nối để xem và nhắn tin.';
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
  const [partnerMediaState, setPartnerMediaState] = useState<PartnerMediaState>({
    micEnabled: true,
    cameraEnabled: true,
  });
  const [partnerLeftReason, setPartnerLeftReason] = useState<
    'next' | 'hangup' | 'disconnected' | null
  >(null);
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
  const sseRef = useRef<EventSource | null>(null);
  const clientIdRef = useRef<string | null>(null);
  const transportModeRef = useRef<'ws' | 'sse'>('ws');
  const postQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const roomIdRef = useRef<string | null>(null);
  const callStatusRef = useRef<CallStatus>('idle');
  const isInitiatorRef = useRef(false);
  const politeRef = useRef(true);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const suppressNegotiationRef = useRef(false);
  const needsNegotiationRef = useRef(false);
  const iceRestartAttemptedRef = useRef(false);
  const connectWatchdogRef = useRef<number | null>(null);
  const iceRestartTimerRef = useRef<number | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const mediaInitPromiseRef = useRef<Promise<MediaStream | null> | null>(null);
  const isMicEnabledRef = useRef(true);
  const isCameraEnabledRef = useRef(true);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const signalChainRef = useRef<Promise<void>>(Promise.resolve());
  const reconnectTimerRef = useRef<number | null>(null);
  const autoRequeueTimerRef = useRef<number | null>(null);

  const displayNameRef = useRef(displayName);
  const topicRef = useRef(topic);
  const autoRequeueRef = useRef(autoRequeue);
  const selectedVideoDeviceIdRef = useRef(selectedVideoDeviceId);

  displayNameRef.current = displayName;
  topicRef.current = topic;
  autoRequeueRef.current = autoRequeue;
  selectedVideoDeviceIdRef.current = selectedVideoDeviceId;
  callStatusRef.current = callStatus;
  isMicEnabledRef.current = isMicEnabled;
  isCameraEnabledRef.current = isCameraEnabled;

  // Fetch ICE servers (STUN + optional server-configured TURN)
  useEffect(() => {
    let active = true;
    fetch('/api/ice-servers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers;
        }
      })
      .catch(() => {
        // Keep default STUN servers
      });
    return () => {
      active = false;
    };
  }, []);

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }

    if (
      transportModeRef.current === 'sse' &&
      sseRef.current &&
      sseRef.current.readyState !== EventSource.CLOSED &&
      clientIdRef.current
    ) {
      const targetClientId = clientIdRef.current;
      postQueueRef.current = postQueueRef.current
        .then(async () => {
          const res = await fetch('/api/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              clientId: targetClientId,
              ...(payload as Record<string, unknown>),
            }),
          });
          if (res.status === 404) {
            setWsConnected(false);
          }
        })
        .catch(() => {
          // Ignore transient network errors; SSE reconnect handles recovery
        });
      return true;
    }

    return false;
  }, []);

  const sendMediaState = useCallback(
    (micEnabled: boolean, cameraEnabled: boolean) => {
      const roomId = roomIdRef.current;
      if (!roomId) return;
      sendWs({
        type: 'media:state',
        roomId,
        micEnabled,
        cameraEnabled,
      });
    },
    [sendWs]
  );

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setVideoDevices(cams);
      if (cams.length > 0 && !selectedVideoDeviceIdRef.current) {
        setSelectedVideoDeviceId(cams[0].deviceId);
      }
    } catch {
      // Ignore enumeration errors
    }
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
  }, []);

  const attachStreamToPeerConnection = useCallback(
    async (stream: MediaStream) => {
      const pc = pcRef.current;
      const roomId = roomIdRef.current;
      if (!pc || !roomId || pc.signalingState === 'closed') return;

      let shouldRenegotiate = false;

      for (const kind of ['audio', 'video'] as const) {
        const track = kind === 'audio' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
        if (!track) continue;

        const senders = pc.getSenders();
        const transceivers = pc.getTransceivers();

        const existingSender =
          senders.find((s) => s.track?.kind === kind) ??
          transceivers.find((t) => t.receiver.track?.kind === kind)?.sender;

        if (existingSender) {
          await existingSender.replaceTrack(track);
          const matchedTransceiver = transceivers.find((t) => t.sender === existingSender);
          if (matchedTransceiver && matchedTransceiver.direction === 'recvonly') {
            matchedTransceiver.direction = 'sendrecv';
            shouldRenegotiate = true;
          }
        } else {
          pc.addTrack(track, stream);
          shouldRenegotiate = true;
        }
      }

      if (shouldRenegotiate && pcRef.current === pc && roomIdRef.current === roomId) {
        if (pc.signalingState === 'stable') {
          try {
            makingOfferRef.current = true;
            const offer = await pc.createOffer();
            if (roomIdRef.current !== roomId || pcRef.current !== pc) return;
            await pc.setLocalDescription(offer);
            sendWs({
              type: 'signal:offer',
              roomId,
              payload: pc.localDescription?.toJSON() ?? offer,
            });
          } catch {
            // Will retry on next stable state if needed
          } finally {
            makingOfferRef.current = false;
          }
        } else {
          needsNegotiationRef.current = true;
        }
      }
    },
    [sendWs]
  );

  const initLocalMedia = useCallback(
    async (deviceId?: string, forceRestart = false): Promise<MediaStream | null> => {
      if (!forceRestart && mediaInitPromiseRef.current) {
        return mediaInitPromiseRef.current;
      }

      const run = async (): Promise<MediaStream | null> => {
        if (!navigator.mediaDevices?.getUserMedia) {
          setMediaError('Trình duyệt không hỗ trợ truy cập camera hoặc micro.');
          return null;
        }

        setIsRequestingMedia(true);
        setMediaError(null);

        try {
          const primaryVideo: MediaTrackConstraints = deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' };

          let stream: MediaStream | null = null;
          let lastErr: unknown = null;

          // 1) Try preferred HD video + audio
          try {
            stream = await getUserMediaWithTimeout({
              video: primaryVideo,
              audio: { echoCancellation: true, noiseSuppression: true },
            });
          } catch (err) {
            lastErr = err;
            // 2) Retry relaxed generic video + audio (handles OverconstrainedError / facingMode issues)
            const errName = err instanceof DOMException ? err.name : '';
            if (errName !== 'NotAllowedError' && errName !== 'PermissionDeniedError') {
              try {
                stream = await getUserMediaWithTimeout({
                  video: deviceId ? { deviceId: { ideal: deviceId } } : true,
                  audio: true,
                });
              } catch (err2) {
                lastErr = err2;
              }
            }
          }

          if (stream) {
            stopLocalMedia();
            localStreamRef.current = stream;
            setLocalStream(stream);
            const hasCam = stream.getVideoTracks().length > 0;
            const hasMic = stream.getAudioTracks().length > 0;
            setIsCameraEnabled(hasCam);
            setIsMicEnabled(hasMic);
            isCameraEnabledRef.current = hasCam;
            isMicEnabledRef.current = hasMic;
            await refreshDevices();
            await attachStreamToPeerConnection(stream);
            sendMediaState(hasMic, hasCam);
            return stream;
          }

          // 3) Fallback: audio-only (common when another tab holds the webcam)
          try {
            const audioStream = await getUserMediaWithTimeout({
              video: false,
              audio: { echoCancellation: true, noiseSuppression: true },
            });
            stopLocalMedia();
            localStreamRef.current = audioStream;
            setLocalStream(audioStream);
            setIsCameraEnabled(false);
            setIsMicEnabled(true);
            isCameraEnabledRef.current = false;
            isMicEnabledRef.current = true;
            setMediaError(describeMediaError(lastErr, 'audio-only'));
            await attachStreamToPeerConnection(audioStream);
            sendMediaState(true, false);
            return audioStream;
          } catch (audioErr) {
            // 4) Fallback: video-only if mic failed/missing
            try {
              const videoOnlyStream = await getUserMediaWithTimeout({
                video: true,
                audio: false,
              });
              stopLocalMedia();
              localStreamRef.current = videoOnlyStream;
              setLocalStream(videoOnlyStream);
              setIsCameraEnabled(true);
              setIsMicEnabled(false);
              isCameraEnabledRef.current = true;
              isMicEnabledRef.current = false;
              setMediaError('Không tìm thấy micro — đang dùng chế độ chỉ hình ảnh.');
              await attachStreamToPeerConnection(videoOnlyStream);
              sendMediaState(false, true);
              return videoOnlyStream;
            } catch {
              setMediaError(describeMediaError(audioErr, 'none'));
              return null;
            }
          }
        } finally {
          setIsRequestingMedia(false);
          mediaInitPromiseRef.current = null;
        }
      };

      const promise = run();
      mediaInitPromiseRef.current = promise;
      return promise;
    },
    [attachStreamToPeerConnection, refreshDevices, sendMediaState, stopLocalMedia]
  );

  const switchCamera = useCallback(
    async (deviceId: string) => {
      setSelectedVideoDeviceId(deviceId);
      await initLocalMedia(deviceId, true);
    },
    [initLocalMedia]
  );

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || stream.getAudioTracks().length === 0) {
      void initLocalMedia(selectedVideoDeviceIdRef.current || undefined, true);
      return;
    }
    const audioTracks = stream.getAudioTracks();
    const nextEnabled = !isMicEnabledRef.current;
    audioTracks.forEach((t) => {
      t.enabled = nextEnabled;
    });
    isMicEnabledRef.current = nextEnabled;
    setIsMicEnabled(nextEnabled);
    sendMediaState(nextEnabled, isCameraEnabledRef.current);
  }, [initLocalMedia, sendMediaState]);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || stream.getVideoTracks().length === 0) {
      void initLocalMedia(selectedVideoDeviceIdRef.current || undefined, true);
      return;
    }
    const videoTracks = stream.getVideoTracks();
    const nextEnabled = !isCameraEnabledRef.current;
    videoTracks.forEach((t) => {
      t.enabled = nextEnabled;
    });
    isCameraEnabledRef.current = nextEnabled;
    setIsCameraEnabled(nextEnabled);
    sendMediaState(isMicEnabledRef.current, nextEnabled);
  }, [initLocalMedia, sendMediaState]);

  const clearConnectionWatchdogs = useCallback(() => {
    if (connectWatchdogRef.current !== null) {
      window.clearTimeout(connectWatchdogRef.current);
      connectWatchdogRef.current = null;
    }
    if (iceRestartTimerRef.current !== null) {
      window.clearTimeout(iceRestartTimerRef.current);
      iceRestartTimerRef.current = null;
    }
  }, []);

  const cleanupPeerConnection = useCallback(() => {
    clearConnectionWatchdogs();
    pendingCandidatesRef.current = [];
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    suppressNegotiationRef.current = false;
    needsNegotiationRef.current = false;
    iceRestartAttemptedRef.current = false;

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onnegotiationneeded = null;
      pcRef.current.onsignalingstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    setRemoteStream(null);
  }, [clearConnectionWatchdogs]);

  const triggerIceRestart = useCallback(
    async (roomId: string) => {
      const pc = pcRef.current;
      if (!pc || roomIdRef.current !== roomId || pc.signalingState === 'closed') return;
      if (!isInitiatorRef.current || iceRestartAttemptedRef.current) return;

      iceRestartAttemptedRef.current = true;
      try {
        makingOfferRef.current = true;
        if (typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
        const offer = await pc.createOffer({ iceRestart: true });
        if (roomIdRef.current !== roomId || pcRef.current !== pc) return;
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'signal:offer',
          roomId,
          payload: pc.localDescription?.toJSON() ?? offer,
        });
      } catch {
        // Ignore restart failures; watchdog will show user action
      } finally {
        makingOfferRef.current = false;
      }
    },
    [sendWs]
  );

  const createPeerConnection = useCallback(
    (roomId: string, isInitiator: boolean) => {
      cleanupPeerConnection();

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 2,
      });
      pcRef.current = pc;

      const inboundStream = new MediaStream();
      setRemoteStream(inboundStream);

      const currentLocal = localStreamRef.current;
      const hasLocalVideo = Boolean(currentLocal && currentLocal.getVideoTracks().length > 0);
      const hasLocalAudio = Boolean(currentLocal && currentLocal.getAudioTracks().length > 0);

      suppressNegotiationRef.current = true;

      if (currentLocal) {
        currentLocal.getTracks().forEach((track) => {
          pc.addTrack(track, currentLocal);
        });
      }

      // Only the offerer pre-creates recvonly transceivers for missing local media.
      // The answerer lets setRemoteDescription(offer) create transceivers in exact m-line order.
      if (isInitiator) {
        if (!hasLocalAudio) {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        }
        if (!hasLocalVideo) {
          pc.addTransceiver('video', { direction: 'recvonly' });
        }
      }

      queueMicrotask(() => {
        if (pcRef.current === pc) {
          suppressNegotiationRef.current = false;
        }
      });

      pc.ontrack = (event) => {
        if (roomIdRef.current !== roomId) return;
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

      const runNegotiation = async () => {
        if (suppressNegotiationRef.current || roomIdRef.current !== roomId || pcRef.current !== pc) {
          return;
        }
        if (pc.signalingState !== 'stable') {
          needsNegotiationRef.current = true;
          return;
        }
        needsNegotiationRef.current = false;
        try {
          makingOfferRef.current = true;
          const offer = await pc.createOffer();
          if (roomIdRef.current !== roomId || pcRef.current !== pc) return;
          await pc.setLocalDescription(offer);
          sendWs({
            type: 'signal:offer',
            roomId,
            payload: pc.localDescription?.toJSON() ?? offer,
          });
        } catch {
          // Ignore negotiation collisions; Perfect Negotiation handles retries
        } finally {
          makingOfferRef.current = false;
        }
      };

      pc.onnegotiationneeded = () => {
        void runNegotiation();
      };

      pc.onsignalingstatechange = () => {
        if (pc.signalingState === 'stable' && needsNegotiationRef.current) {
          void runNegotiation();
        }
      };

      const markConnected = () => {
        clearConnectionWatchdogs();
        setCallStatus('connected');
        setConnectionError(null);
      };

      pc.onconnectionstatechange = () => {
        if (roomIdRef.current !== roomId) return;
        const state = pc.connectionState;
        if (state === 'connected') {
          markConnected();
        } else if (state === 'failed') {
          if (isInitiatorRef.current && !iceRestartAttemptedRef.current) {
            void triggerIceRestart(roomId);
          } else {
            setConnectionError(
              'Kết nối video P2P bị gián đoạn do mạng hoặc tường lửa. Bấm Thử lại hoặc Tiếp theo.'
            );
          }
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (roomIdRef.current !== roomId) return;
        const iceState = pc.iceConnectionState;
        if (iceState === 'connected' || iceState === 'completed') {
          markConnected();
        } else if (iceState === 'failed') {
          if (isInitiatorRef.current && !iceRestartAttemptedRef.current) {
            void triggerIceRestart(roomId);
          } else {
            setConnectionError(
              'Không thể thiết lập đường truyền P2P (NAT/Firewall). Hãy thử lại hoặc chuyển người khác.'
            );
          }
        }
      };

      // Watchdogs: attempt ICE restart at 6s, report timeout at 15s if still connecting
      iceRestartTimerRef.current = window.setTimeout(() => {
        if (roomIdRef.current === roomId && callStatusRef.current === 'connecting') {
          void triggerIceRestart(roomId);
        }
      }, 6000);

      connectWatchdogRef.current = window.setTimeout(() => {
        if (roomIdRef.current === roomId && callStatusRef.current === 'connecting') {
          setConnectionError(
            'Kết nối video mất nhiều thời gian hơn bình thường (có thể do mạng chặn P2P). Bạn có thể thử kết nối lại hoặc bấm Tiếp theo.'
          );
        }
      }, 15000);

      return pc;
    },
    [cleanupPeerConnection, clearConnectionWatchdogs, sendWs, triggerIceRestart]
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

  const startSearch = useCallback(
    (overrideTopic?: TopicId) => {
      clearAutoRequeue();
      setConnectionError(null);
      setPartnerLeftReason(null);
      setPartner(null);
      setPartnerMediaState({ micEnabled: true, cameraEnabled: true });
      setMessages([]);
      setCallDuration(0);
      cleanupPeerConnection();
      roomIdRef.current = null;

      const activeTopic =
        typeof overrideTopic === 'string' ? overrideTopic : topicRef.current;
      topicRef.current = activeTopic;

      // Immediately transition UI & enter matchmaking queue without blocking on camera permission
      callStatusRef.current = 'searching';
      setCallStatus('searching');

      sendWs({
        type: 'join-queue',
        displayName: displayNameRef.current,
        topic: activeTopic,
      });

      if (!localStreamRef.current) {
        void initLocalMedia(selectedVideoDeviceIdRef.current || undefined);
      }
    },
    [cleanupPeerConnection, clearAutoRequeue, initLocalMedia, sendWs]
  );

  const nextPartner = useCallback(() => {
    clearAutoRequeue();
    setConnectionError(null);
    setPartnerLeftReason(null);
    setPartner(null);
    setPartnerMediaState({ micEnabled: true, cameraEnabled: true });
    setMessages([]);
    setCallDuration(0);
    cleanupPeerConnection();
    roomIdRef.current = null;
    callStatusRef.current = 'searching';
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
    setPartnerMediaState({ micEnabled: true, cameraEnabled: true });
    setMessages([]);
    setCallDuration(0);
    cleanupPeerConnection();
    roomIdRef.current = null;
    callStatusRef.current = 'searching';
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
    setPartnerMediaState({ micEnabled: true, cameraEnabled: true });
    setPartnerLeftReason(null);
    setMessages([]);
    setCallDuration(0);
    setConnectionError(null);
    callStatusRef.current = 'idle';
    setCallStatus('idle');
    sendWs({ type: 'hangup' });
  }, [cleanupPeerConnection, clearAutoRequeue, sendWs]);

  const retryConnection = useCallback(() => {
    const roomId = roomIdRef.current;
    if (!roomId) return;
    setConnectionError(null);
    iceRestartAttemptedRef.current = false;
    if (isInitiatorRef.current) {
      void triggerIceRestart(roomId);
    } else if (pcRef.current) {
      // Trigger negotiation from answerer side if needed
      void (async () => {
        const pc = pcRef.current;
        if (!pc || pc.signalingState !== 'stable') return;
        try {
          makingOfferRef.current = true;
          if (typeof pc.restartIce === 'function') {
            pc.restartIce();
          }
          const offer = await pc.createOffer({ iceRestart: true });
          if (roomIdRef.current !== roomId) return;
          await pc.setLocalDescription(offer);
          sendWs({
            type: 'signal:offer',
            roomId,
            payload: pc.localDescription?.toJSON() ?? offer,
          });
        } catch {
          // Ignore
        } finally {
          makingOfferRef.current = false;
        }
      })();
    }
  }, [sendWs, triggerIceRestart]);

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

  // Connect signaling (WebSocket primary with automatic HTTP SSE + POST fallback)
  useEffect(() => {
    let disposed = false;
    let backoffMs = 1000;
    let handshakeTimer: number | null = null;

    const clearHandshakeTimer = () => {
      if (handshakeTimer !== null) {
        window.clearTimeout(handshakeTimer);
        handshakeTimer = null;
      }
    };

    const enqueueSignal = (task: () => Promise<void>) => {
      signalChainRef.current = signalChainRef.current.then(task).catch(() => {
        // Prevent uncaught error from stalling future signaling tasks
      });
    };

    const handleServerMessage = (rawData: string) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(rawData) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'welcome': {
          clientIdRef.current = msg.clientId;
          setClientId(msg.clientId);
          setStats(msg.stats);
          setWsConnected(true);
          setConnectionError(null);
          backoffMs = 1000;

          if (callStatusRef.current === 'searching') {
            sendWs({
              type: 'join-queue',
              displayName: displayNameRef.current,
              topic: topicRef.current,
            });
          }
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
          enqueueSignal(async () => {
            clearAutoRequeue();
            roomIdRef.current = msg.roomId;
            isInitiatorRef.current = msg.initiator;
            politeRef.current = !msg.initiator;
            setPartner(msg.partner);
            setPartnerMediaState({ micEnabled: true, cameraEnabled: true });
            setPartnerLeftReason(null);
            setConnectionError(null);
            setMessages([]);
            setCallDuration(0);
            setCallStatus('connecting');

            const pc = createPeerConnection(msg.roomId, msg.initiator);

            const stream = localStreamRef.current;
            const hasMic = Boolean(
              stream && stream.getAudioTracks().length > 0 && isMicEnabledRef.current
            );
            const hasCam = Boolean(
              stream && stream.getVideoTracks().length > 0 && isCameraEnabledRef.current
            );
            sendWs({
              type: 'media:state',
              roomId: msg.roomId,
              micEnabled: hasMic,
              cameraEnabled: hasCam,
            });

            if (msg.initiator) {
              try {
                makingOfferRef.current = true;
                const offer = await pc.createOffer();
                if (roomIdRef.current !== msg.roomId || pc.signalingState === 'closed') return;
                await pc.setLocalDescription(offer);
                sendWs({
                  type: 'signal:offer',
                  roomId: msg.roomId,
                  payload: pc.localDescription?.toJSON() ?? offer,
                });
              } catch {
                setConnectionError('Không thể khởi tạo phiên gọi video.');
              } finally {
                makingOfferRef.current = false;
              }
            }
          });
          break;
        }
        case 'signal:offer': {
          enqueueSignal(async () => {
            if (roomIdRef.current !== msg.roomId || !pcRef.current) return;
            const pc = pcRef.current;
            try {
              const offerCollision =
                makingOfferRef.current || pc.signalingState !== 'stable';
              ignoreOfferRef.current = !politeRef.current && offerCollision;
              if (ignoreOfferRef.current) {
                return;
              }

              await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
              await flushPendingCandidates(pc);

              if (roomIdRef.current !== msg.roomId || pc.signalingState === 'closed') return;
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
          });
          break;
        }
        case 'signal:answer': {
          enqueueSignal(async () => {
            if (roomIdRef.current !== msg.roomId || !pcRef.current) return;
            const pc = pcRef.current;
            try {
              if (pc.signalingState === 'have-local-offer') {
                await pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
                await flushPendingCandidates(pc);
              }
            } catch {
              // Ignore out-of-order answers
            }
          });
          break;
        }
        case 'signal:ice-candidate': {
          enqueueSignal(async () => {
            if (roomIdRef.current !== msg.roomId || !pcRef.current) return;
            const pc = pcRef.current;
            if (pc.remoteDescription && pc.remoteDescription.type) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(msg.payload));
              } catch {
                if (!ignoreOfferRef.current) {
                  // Ignore late/invalid candidates
                }
              }
            } else {
              pendingCandidatesRef.current.push(msg.payload);
            }
          });
          break;
        }
        case 'media:state': {
          if (roomIdRef.current !== msg.roomId) return;
          setPartnerMediaState({
            micEnabled: msg.micEnabled,
            cameraEnabled: msg.cameraEnabled,
          });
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
              setPartnerMediaState({ micEnabled: true, cameraEnabled: true });
              setMessages([]);
              setCallDuration(0);
              callStatusRef.current = 'searching';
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

    const closeSse = () => {
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
    };

    const closeWs = () => {
      clearHandshakeTimer();
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        if (
          wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING
        ) {
          wsRef.current.close();
        }
        wsRef.current = null;
      }
    };

    const connectSse = () => {
      if (disposed) return;
      closeWs();
      closeSse();
      transportModeRef.current = 'sse';

      const es = new EventSource('/api/events');
      sseRef.current = es;

      es.onmessage = (event) => {
        handleServerMessage(event.data as string);
      };

      es.onerror = () => {
        if (disposed) return;
        if (es.readyState === EventSource.CLOSED) {
          setWsConnected(false);
          closeSse();
          reconnectTimerRef.current = window.setTimeout(() => {
            backoffMs = Math.min(backoffMs * 1.5, 6000);
            connectSse();
          }, backoffMs);
        }
      };
    };

    const connectWs = () => {
      if (disposed) return;
      closeSse();
      closeWs();
      transportModeRef.current = 'ws';

      let wsOpened = false;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      } catch {
        connectSse();
        return;
      }
      wsRef.current = ws;

      // If WebSocket upgrade is blocked/stalled by a proxy, fall back to HTTP SSE within 2.5s
      handshakeTimer = window.setTimeout(() => {
        if (!disposed && !wsOpened) {
          connectSse();
        }
      }, 2500);

      ws.onopen = () => {
        wsOpened = true;
        clearHandshakeTimer();
        setWsConnected(true);
        setConnectionError(null);
        backoffMs = 1000;
      };

      ws.onmessage = (event) => {
        handleServerMessage(event.data as string);
      };

      ws.onerror = () => {
        if (!disposed && !wsOpened) {
          connectSse();
        }
      };

      ws.onclose = () => {
        clearHandshakeTimer();
        wsRef.current = null;
        if (disposed) return;
        setWsConnected(false);

        if (!wsOpened) {
          connectSse();
          return;
        }

        reconnectTimerRef.current = window.setTimeout(() => {
          backoffMs = Math.min(backoffMs * 1.5, 6000);
          connectWs();
        }, backoffMs);
      };
    };

    connectWs();

    return () => {
      disposed = true;
      clearHandshakeTimer();
      clearAutoRequeue();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      closeWs();
      closeSse();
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
    partnerMediaState,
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
    retryConnection,
    sendChatMessage,
  };
}
