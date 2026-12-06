import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send, X } from 'lucide-react';
import type { ChatMessage } from '../types/rtc';

interface ChatPanelProps {
  messages: ChatMessage[];
  selfId: string | null;
  partnerName: string | null;
  disabled: boolean;
  onSend: (text: string) => boolean;
  onClose?: () => void;
}

export function ChatPanel({
  messages,
  selfId,
  partnerName,
  disabled,
  onSend,
  onClose,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || disabled) return;
    const sent = onSend(draft);
    if (sent) {
      setDraft('');
    }
  };

  const formatTime = (ts: number) => {
    const d = new Date(ts);
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <aside className="flex flex-col h-full bg-[#11151E] border border-white/10 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white truncate">
            Trò chuyện trực tiếp
          </h2>
          <p className="text-xs text-slate-400 truncate">
            {partnerName ? `Đang nhắn với ${partnerName}` : 'Chưa kết nối đối phương'}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng khung chat"
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/5 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8">
            <p className="text-sm text-slate-400">
              {disabled
                ? 'Tin nhắn sẽ khả dụng khi bạn kết nối với một người.'
                : 'Hãy gửi lời chào để bắt đầu cuộc trò chuyện.'}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isSelf = msg.senderId === selfId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 text-[11px] text-slate-400 mb-1">
                  <span>{isSelf ? 'Bạn' : msg.senderName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatTime(msg.timestamp)}</span>
                </div>
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2 text-sm leading-relaxed break-words ${
                    isSelf
                      ? 'bg-blue-600 text-white'
                      : 'bg-[#19202E] text-slate-100 border border-white/10'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-white/10 flex items-center gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={disabled}
          maxLength={500}
          placeholder={disabled ? 'Đang chờ kết nối...' : 'Nhập tin nhắn...'}
          className="flex-1 min-w-0 bg-[#090B10] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={disabled || !draft.trim()}
          aria-label="Gửi tin nhắn"
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40 disabled:hover:bg-blue-600 transition-colors shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
}
