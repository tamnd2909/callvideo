import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  FlipHorizontal,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  ShieldBan,
  SkipForward,
  Video,
  VideoOff,
} from 'lucide-react';
import { ChatPanel } from './components/ChatPanel';
import { VideoTile } from './components/VideoTile';
import { useVideoMatch } from './hooks/useVideoMatch';
import { TOPICS, type TopicId } from './types/rtc';

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function App() {
  const [displayName, setDisplayName] = useState('');
  const [topic, setTopic] = useState<TopicId>('all');
  const [autoRequeue, setAutoRequeue] = useState(true);
  const [mirroredSelf, setMirroredSelf] = useState(true);
  const [isChatOpen, setIsChatOpen] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);

  const {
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
  } = useVideoMatch({
    displayName,
    topic,
    autoRequeue,
  });

  // Request camera & microphone preview when opening lobby
  useEffect(() => {
    void initLocalMedia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track unread messages when chat drawer is collapsed
  useEffect(() => {
    if (isChatOpen) {
      setUnreadCount(0);
    } else if (messages.length > 0) {
      const latest = messages[messages.length - 1];
      if (latest.senderId !== clientId) {
        setUnreadCount((c) => c + 1);
      }
    }
  }, [messages, isChatOpen, clientId]);

  // Keyboard shortcut: Alt + N to switch to next conversation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (callStatus === 'idle') return;
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        nextPartner();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [callStatus, nextPartner]);

  const activeTopicLabel = useMemo(
    () => TOPICS.find((t) => t.id === topic)?.label ?? 'Tất cả chủ đề',
    [topic]
  );

  const partnerTopicLabel = useMemo(() => {
    if (!partner) return '';
    return TOPICS.find((t) => t.id === partner.topic)?.label ?? 'Trò chuyện';
  }, [partner]);

  const localDisplayLabel = useMemo(() => {
    const trimmed = displayName.trim();
    if (trimmed) return trimmed;
    return clientId ? `Bạn (${clientId.slice(0, 4).toUpperCase()})` : 'Bạn';
  }, [displayName, clientId]);

  const inCallWorkspace = callStatus !== 'idle';

  const handleCopyInviteLink = () => {
    if (!navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(window.location.href).then(() => {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#090B10] text-slate-100">
      {/* Three-zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-16 border-b border-white/10 bg-[#090B10]/95 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#lobby"
            onClick={(e) => {
              if (inCallWorkspace) {
                e.preventDefault();
                stopSearch();
              }
            }}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            GặpNgay
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <a
              href="#lobby"
              onClick={(e) => {
                if (inCallWorkspace) {
                  e.preventDefault();
                  stopSearch();
                }
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Phòng chờ
            </a>
            <a
              href="#how-it-works"
              onClick={(e) => {
                if (inCallWorkspace) {
                  e.preventDefault();
                  stopSearch();
                }
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Cách hoạt động
            </a>
            <a
              href="#safety"
              onClick={(e) => {
                if (inCallWorkspace) {
                  e.preventDefault();
                  stopSearch();
                }
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Quy tắc an toàn
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            {inCallWorkspace ? (
              <button
                type="button"
                onClick={stopSearch}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                Rời phòng
              </button>
            ) : (
              <button
                type="button"
                onClick={() => startSearch()}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                Bắt đầu gọi
              </button>
            )}
          </div>
        </div>
      </header>

      {!inCallWorkspace ? (
        <main id="lobby" className="flex-1">
          {/* Hero / Pre-call Studio Split */}
          <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 lg:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              {/* Left: Live Local Camera Preview */}
              <div className="lg:col-span-7 flex flex-col justify-between gap-4">
                <div className="relative flex-1 min-h-[280px] sm:min-h-[380px] rounded-xl overflow-hidden bg-[#11151E] border border-white/10">
                  <VideoTile
                    stream={localStream}
                    muted
                    mirrored={mirroredSelf}
                    isCameraActive={isCameraEnabled}
                    isMicActive={isMicEnabled}
                    label={localDisplayLabel}
                    sublabel={activeTopicLabel}
                    className="w-full h-full min-h-[280px] sm:min-h-[380px]"
                  />

                  {!localStream && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#11151E]/90 p-6 text-center">
                      <Camera className="w-10 h-10 text-slate-400 mb-3" />
                      <p className="text-sm text-slate-300 max-w-sm">
                        {mediaError ||
                          'Cho phép truy cập camera và micro để người đối diện có thể nhìn thấy và nghe bạn.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void initLocalMedia()}
                        disabled={isRequestingMedia}
                        className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap"
                      >
                        {isRequestingMedia ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <RefreshCw className="w-4 h-4" />
                        )}
                        <span>Bật camera & micro</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Device Test Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#11151E] border border-white/10">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleMic}
                      disabled={!localStream}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                        isMicEnabled
                          ? 'bg-[#1A202D] text-slate-100 hover:bg-[#222A3A]'
                          : 'bg-rose-600/20 text-rose-300 border border-rose-500/30 hover:bg-rose-600/30'
                      } disabled:opacity-40`}
                    >
                      {isMicEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                      <span>{isMicEnabled ? 'Mic đang bật' : 'Mic đang tắt'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleCamera}
                      disabled={!localStream}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                        isCameraEnabled
                          ? 'bg-[#1A202D] text-slate-100 hover:bg-[#222A3A]'
                          : 'bg-rose-600/20 text-rose-300 border border-rose-500/30 hover:bg-rose-600/30'
                      } disabled:opacity-40`}
                    >
                      {isCameraEnabled ? (
                        <Video className="w-4 h-4" />
                      ) : (
                        <VideoOff className="w-4 h-4" />
                      )}
                      <span>{isCameraEnabled ? 'Cam đang bật' : 'Cam đang tắt'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMirroredSelf((m) => !m)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                        mirroredSelf
                          ? 'bg-[#1A202D] text-slate-100 hover:bg-[#222A3A]'
                          : 'bg-transparent text-slate-400 hover:text-white border border-white/10'
                      }`}
                    >
                      <FlipHorizontal className="w-4 h-4" />
                      <span>Đảo gương</span>
                    </button>
                  </div>

                  {videoDevices.length > 1 && (
                    <select
                      aria-label="Chọn camera"
                      value={selectedVideoDeviceId}
                      onChange={(e) => void switchCamera(e.target.value)}
                      className="bg-[#090B10] border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500 max-w-[200px]"
                    >
                      {videoDevices.map((device, idx) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label || `Camera ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Right: Matchmaking Setup Panel */}
              <div className="lg:col-span-5 bg-[#11151E] border border-white/10 rounded-xl p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-3 font-mono tabular-nums">
                    <span>{wsConnected ? 'Máy chủ sẵn sàng' : 'Đang kết nối máy chủ...'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{stats.onlineCount} trực tuyến</span>
                    <span aria-hidden="true">·</span>
                    <span>{stats.searchingCount} đang tìm</span>
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
                    Gọi video ngẫu nhiên với người đang trực tuyến
                  </h1>
                  <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                    Ghép đôi trực tiếp qua WebRTC với những người cùng truy cập ứng dụng. Bấm
                    Tiếp theo bất kỳ lúc nào để chuyển sang cuộc trò chuyện mới.
                  </p>

                  {mediaError && localStream && (
                    <p className="mt-3 text-xs text-amber-300">{mediaError}</p>
                  )}

                  <div className="mt-6 space-y-5">
                    <div>
                      <label
                        htmlFor="display-name"
                        className="block text-sm font-medium text-slate-200 mb-1.5"
                      >
                        Tên hiển thị
                      </label>
                      <input
                        id="display-name"
                        type="text"
                        maxLength={28}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Ví dụ: Minh Anh (bỏ trống để ẩn danh)"
                        className="w-full bg-[#090B10] border border-white/10 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <span className="block text-sm font-medium text-slate-200 mb-2">
                        Chủ đề ưu tiên
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {TOPICS.map((item) => {
                          const selected = topic === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setTopic(item.id)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                selected
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-[#19202E] text-slate-300 hover:bg-[#222B3D] hover:text-white'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <label className="flex items-start gap-3 cursor-pointer select-none pt-1">
                      <input
                        type="checkbox"
                        checked={autoRequeue}
                        onChange={(e) => setAutoRequeue(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-white/20 bg-[#090B10] text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-xs text-slate-300 leading-relaxed">
                        Tự động tìm người mới khi đối phương kết thúc hoặc chuyển cuộc trò chuyện
                      </span>
                    </label>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/10 space-y-3">
                  <button
                    type="button"
                    onClick={() => startSearch()}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Video className="w-4 h-4" />
                    <span>Tìm người ngẫu nhiên</span>
                  </button>
                  <p className="text-xs text-slate-400 text-center">
                    Mẹo: mở thêm một cửa sổ hoặc tab khác để tự thử nghiệm gọi và bấm Tiếp theo.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* How It Works */}
          <section
            id="how-it-works"
            className="border-t border-white/10 max-w-[1200px] mx-auto px-4 sm:px-6 py-12"
          >
            <h2 className="text-xl font-bold text-white mb-6">Cách hoạt động</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div>
                <p className="font-mono text-xs text-blue-400 mb-1.5">01. Kiểm tra thiết bị</p>
                <h3 className="text-base font-semibold text-white">
                  Xem trước camera và micro
                </h3>
                <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                  Kiểm tra góc quay, âm thanh và chọn chủ đề bạn muốn trao đổi trước khi bước vào
                  hàng chờ trực tuyến.
                </p>
              </div>
              <div>
                <p className="font-mono text-xs text-blue-400 mb-1.5">02. Ghép đôi ngẫu nhiên</p>
                <h3 className="text-base font-semibold text-white">
                  Kết nối video trực tiếp P2P
                </h3>
                <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                  Hệ thống tự động ghép bạn với một người khác đang trực tuyến và thiết lập luồng
                  video/âm thanh WebRTC độ trễ thấp.
                </p>
              </div>
              <div>
                <p className="font-mono text-xs text-blue-400 mb-1.5">03. Chuyển cuộc trò chuyện</p>
                <h3 className="text-base font-semibold text-white">
                  Bấm Tiếp theo bất cứ lúc nào
                </h3>
                <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                  Nhấn nút Tiếp theo (hoặc Alt + N) để ngắt phiên hiện tại ngay lập tức và chuyển
                  sang một người mới.
                </p>
              </div>
            </div>
          </section>

          {/* Safety Rules */}
          <section
            id="safety"
            className="border-t border-white/10 max-w-[1200px] mx-auto px-4 sm:px-6 py-12"
          >
            <h2 className="text-xl font-bold text-white mb-4">Quy tắc an toàn & riêng tư</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm text-slate-300 leading-relaxed">
              <p>
                Video và âm thanh được truyền trực tiếp giữa hai trình duyệt qua WebRTC, không ghi
                hình và không lưu trữ nội dung trò chuyện trên máy chủ sau khi kết thúc.
              </p>
              <p>
                Tôn trọng người đối diện khi trò chuyện. Nếu gặp hành vi không phù hợp, hãy bấm nút
                Chặn & Tiếp theo để bỏ qua người đó trong suốt phiên truy cập của bạn.
              </p>
            </div>
          </section>
        </main>
      ) : (
        /* Active Video Call & Searching Studio Workspace */
        <main className="flex-1 min-h-0 max-w-[1440px] w-full mx-auto p-3 sm:p-5 flex flex-col lg:flex-row gap-4">
          {/* Primary Video Stage */}
          <section className="flex-1 min-w-0 min-h-[440px] lg:min-h-[calc(100vh-105px)] flex flex-col rounded-xl overflow-hidden bg-[#11151E] border border-white/10">
            <div className="relative flex-1 min-h-0 bg-[#0C0F16]">
              {/* Remote Video */}
              <VideoTile
                stream={remoteStream}
                isCameraActive={
                  Boolean(remoteStream && remoteStream.getVideoTracks().length > 0) &&
                  partnerMediaState.cameraEnabled
                }
                isMicActive={partnerMediaState.micEnabled}
                label={partner?.displayName || 'Đang tìm đối phương'}
                sublabel={partner ? partnerTopicLabel : undefined}
                timerText={callStatus === 'connected' ? formatDuration(callDuration) : undefined}
                className="w-full h-full border-0"
              />

              {/* Searching / Connecting / Partner-left State Overlays */}
              {callStatus === 'searching' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0E15]/90 px-6 text-center">
                  <Loader2 className="w-10 h-10 text-blue-500 animate-spin mb-4" />
                  <h2 className="text-xl font-bold text-white">
                    {wsConnected
                      ? 'Đang tìm người ngẫu nhiên...'
                      : 'Đang kết nối máy chủ tìm kiếm...'}
                  </h2>
                  <p className="mt-2 text-sm text-slate-300 max-w-md">
                    Chủ đề: {activeTopicLabel} ·{' '}
                    <span className="font-mono tabular-nums text-white">
                      {stats.onlineCount}
                    </span>{' '}
                    trực tuyến ·{' '}
                    <span className="font-mono tabular-nums text-white">
                      {stats.searchingCount}
                    </span>{' '}
                    đang tìm
                  </p>
                  {stats.onlineCount <= 1 ? (
                    <p className="mt-3 text-xs text-slate-400 max-w-md">
                      Hiện tại chỉ có một mình bạn trực tuyến. Bạn có thể mở thêm một tab trình
                      duyệt khác hoặc chia sẻ liên kết bên dưới để gọi thử ngay.
                    </p>
                  ) : stats.searchingCount <= 1 ? (
                    <p className="mt-3 text-xs text-amber-200/90 max-w-md">
                      Đang có {stats.onlineCount} người trực tuyến, nhưng người kia vẫn đang ở phòng
                      chờ chưa bấm Tìm người ngẫu nhiên.
                    </p>
                  ) : topic !== 'all' ? (
                    <p className="mt-3 text-xs text-amber-200/90 max-w-md">
                      Có người khác đang tìm ở chủ đề khác. Bấm mở rộng sang Tất cả chủ đề để ghép
                      ngay.
                    </p>
                  ) : null}
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    {topic !== 'all' && (
                      <button
                        type="button"
                        onClick={() => {
                          setTopic('all');
                          startSearch('all');
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors whitespace-nowrap"
                      >
                        <span>Tìm tất cả chủ đề</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      {copiedLink ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>{copiedLink ? 'Đã sao chép liên kết' : 'Sao chép liên kết'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopSearch}
                      className="px-4 py-2 rounded-lg bg-[#1A202D] hover:bg-[#232B3C] text-slate-200 text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      Hủy tìm kiếm
                    </button>
                  </div>
                </div>
              )}

              {callStatus === 'connecting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0E15]/80 px-6 text-center">
                  <Loader2 className="w-9 h-9 text-blue-500 animate-spin mb-3" />
                  <h2 className="text-lg font-semibold text-white">
                    Đã ghép với {partner?.displayName}
                  </h2>
                  <p className="mt-1 text-sm text-slate-300">
                    Đang thiết lập kết nối video trực tiếp...
                  </p>
                </div>
              )}

              {callStatus === 'partner-left' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0E15]/85 px-6 text-center">
                  <h2 className="text-xl font-bold text-white">
                    {partnerLeftReason === 'next'
                      ? 'Đối phương đã chuyển sang cuộc trò chuyện mới'
                      : 'Cuộc trò chuyện đã kết thúc'}
                  </h2>
                  <p className="mt-2 text-sm text-slate-300">
                    {autoRequeue
                      ? 'Đang tự động tìm người tiếp theo cho bạn...'
                      : 'Bấm Tiếp theo để gặp một người mới ngay.'}
                  </p>
                  <div className="mt-5 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={nextPartner}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      <SkipForward className="w-4 h-4" />
                      <span>Tìm người mới ngay</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopSearch}
                      className="px-4 py-2.5 rounded-lg bg-[#1A202D] hover:bg-[#232B3C] text-slate-200 text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      Về phòng chờ
                    </button>
                  </div>
                </div>
              )}

              {connectionError && (
                <div className="absolute top-4 left-4 right-4 sm:right-auto max-w-md px-4 py-3 rounded-lg bg-rose-950/95 border border-rose-500/40 text-xs text-rose-100 z-20 flex flex-col gap-2">
                  <p>{connectionError}</p>
                  {partner && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={retryConnection}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-medium transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Thử kết nối lại</span>
                      </button>
                      <button
                        type="button"
                        onClick={nextPartner}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1A202D] hover:bg-[#252E40] text-slate-100 font-medium transition-colors"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                        <span>Người khác</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Picture-in-Picture Local Preview */}
              <div className="absolute bottom-4 right-4 w-32 sm:w-48 aspect-video rounded-lg overflow-hidden shadow-xl z-10">
                <VideoTile
                  stream={localStream}
                  muted
                  mirrored={mirroredSelf}
                  isCameraActive={isCameraEnabled}
                  isMicActive={isMicEnabled}
                  label="Bạn"
                  compact
                  className="w-full h-full rounded-lg"
                />
              </div>
            </div>

            {/* Bottom Call Control Dock */}
            <div className="px-4 py-3 bg-[#090B10] border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                <span>
                  {callStatus === 'connected'
                    ? `Đã kết nối · ${formatDuration(callDuration)}`
                    : callStatus === 'connecting'
                      ? 'Đang kết nối...'
                      : callStatus === 'searching'
                        ? 'Đang tìm kiếm...'
                        : 'Đã ngắt kết nối'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{stats.onlineCount} trực tuyến</span>
              </div>

              <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={toggleMic}
                  disabled={isRequestingMedia}
                  title={
                    !localStream || localStream.getAudioTracks().length === 0
                      ? 'Cấp quyền và bật micro'
                      : isMicEnabled
                        ? 'Tắt micro'
                        : 'Bật micro'
                  }
                  className={`inline-flex items-center justify-center w-10 h-10 rounded-lg transition-colors ${
                    isMicEnabled && localStream && localStream.getAudioTracks().length > 0
                      ? 'bg-[#19202E] text-slate-100 hover:bg-[#232D40]'
                      : 'bg-rose-600/20 text-rose-300 border border-rose-500/30 hover:bg-rose-600/30'
                  } disabled:opacity-40`}
                >
                  {isMicEnabled && localStream && localStream.getAudioTracks().length > 0 ? (
                    <Mic className="w-4 h-4" />
                  ) : (
                    <MicOff className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={toggleCamera}
                  disabled={isRequestingMedia}
                  title={
                    !localStream || localStream.getVideoTracks().length === 0
                      ? 'Cấp quyền và bật camera'
                      : isCameraEnabled
                        ? 'Tắt camera'
                        : 'Bật camera'
                  }
                  className={`inline-flex items-center justify-center w-10 h-10 rounded-lg transition-colors ${
                    isCameraEnabled && localStream && localStream.getVideoTracks().length > 0
                      ? 'bg-[#19202E] text-slate-100 hover:bg-[#232D40]'
                      : 'bg-rose-600/20 text-rose-300 border border-rose-500/30 hover:bg-rose-600/30'
                  } disabled:opacity-40`}
                >
                  {isCameraEnabled && localStream && localStream.getVideoTracks().length > 0 ? (
                    <Video className="w-4 h-4" />
                  ) : (
                    <VideoOff className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsChatOpen((v) => !v)}
                  title="Bật/tắt khung nhắn tin"
                  className={`inline-flex items-center gap-1.5 h-10 px-3 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isChatOpen
                      ? 'bg-[#222B3D] text-white'
                      : 'bg-[#19202E] text-slate-300 hover:bg-[#232D40]'
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                  <span className="hidden sm:inline">Tin nhắn</span>
                  {unreadCount > 0 && (
                    <span className="font-mono tabular-nums text-xs text-blue-400">
                      ({unreadCount})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={blockAndNext}
                  disabled={!partner}
                  title="Chặn người này và chuyển cuộc trò chuyện mới"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-[#19202E] text-slate-300 hover:text-amber-300 hover:bg-[#232D40] disabled:opacity-40 transition-colors"
                >
                  <ShieldBan className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={nextPartner}
                  title="Chuyển sang người mới (Alt + N)"
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <SkipForward className="w-4 h-4" />
                  <span>Tiếp theo</span>
                </button>

                <button
                  type="button"
                  onClick={stopSearch}
                  title="Kết thúc và quay về phòng chờ"
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span className="hidden sm:inline">Dừng</span>
                </button>
              </div>
            </div>
          </section>

          {/* Collapsible Real-Time Chat Drawer */}
          {isChatOpen && (
            <div className="w-full lg:w-88 xl:w-96 h-72 lg:h-[calc(100vh-105px)] shrink-0">
              <ChatPanel
                messages={messages}
                selfId={clientId}
                partnerName={partner?.displayName ?? null}
                disabled={!partner || callStatus === 'partner-left'}
                onSend={sendChatMessage}
                onClose={() => setIsChatOpen(false)}
              />
            </div>
          )}
        </main>
      )}
    </div>
  );
}
