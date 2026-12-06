import { useEffect, useRef } from 'react';
import { MicOff, User, VideoOff } from 'lucide-react';

interface VideoTileProps {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  isCameraActive?: boolean;
  isMicActive?: boolean;
  label: string;
  sublabel?: string;
  timerText?: string;
  compact?: boolean;
  className?: string;
}

export function VideoTile({
  stream,
  muted = false,
  mirrored = false,
  isCameraActive = true,
  isMicActive = true,
  label,
  sublabel,
  timerText,
  compact = false,
  className = '',
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const hasLiveVideoTrack =
    Boolean(stream && stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)) &&
    isCameraActive;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      el.play().catch(() => {
        // Autoplay may require interaction on some browsers if unmuted
      });
    }
  }, [stream]);

  const initials = label
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div
      className={`relative overflow-hidden bg-[#11151E] border border-white/10 ${className}`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        className={`w-full h-full object-cover transition-opacity duration-200 ${
          mirrored ? 'scale-x-[-1]' : ''
        } ${hasLiveVideoTrack ? 'opacity-100' : 'opacity-0'}`}
      />

      {!hasLiveVideoTrack && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#11151E] text-slate-300 px-4 text-center">
          <div
            className={`flex items-center justify-center rounded-full bg-[#1B2230] border border-white/10 font-semibold text-slate-100 ${
              compact ? 'w-10 h-10 text-sm' : 'w-20 h-20 text-2xl'
            }`}
          >
            {initials || <User className={compact ? 'w-5 h-5' : 'w-8 h-8'} />}
          </div>
          {!compact && (
            <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-400">
              <VideoOff className="w-3.5 h-3.5" />
              <span>Camera đang tắt</span>
            </div>
          )}
        </div>
      )}

      {/* Measured contrast scrim at bottom */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />

      <div
        className={`absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 ${
          compact ? 'p-2' : 'p-4'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`font-medium text-white truncate ${
                compact ? 'text-xs' : 'text-sm sm:text-base'
              }`}
            >
              {label}
            </span>
            {!isMicActive && (
              <span
                className="inline-flex items-center text-rose-400 shrink-0"
                title="Mic đang tắt"
              >
                <MicOff className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
              </span>
            )}
          </div>
          {!compact && sublabel && (
            <p className="text-xs text-slate-300 truncate mt-0.5">{sublabel}</p>
          )}
        </div>

        {!compact && timerText && (
          <span className="font-mono tabular-nums text-xs sm:text-sm text-slate-200 shrink-0">
            {timerText}
          </span>
        )}
      </div>
    </div>
  );
}
