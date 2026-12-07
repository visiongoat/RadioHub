import { useId, useRef } from 'react';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { Link } from 'wouter';
import { apiRequest } from '@/lib/queryClient';
import type { InboxMessagePreview } from '@/hooks/useUnreadMessageCount';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { useChatDock } from './web-chat-dock';

const rowClass = 'flex min-h-[53px] w-full items-center gap-[13px] px-[14px] py-1 text-start hover:bg-white/[.07] focus-visible:bg-white/[.07] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#bfc4ce]';

function previewText(message: InboxMessagePreview, tr: boolean) {
  if (message.text) return message.senderName ? `${message.senderName}: ${message.text}` : message.text;
  switch (message.messageType) {
    case 'image': return tr ? 'Fotoğraf' : 'Photo';
    case 'audio': return tr ? 'Sesli mesaj' : 'Voice message';
    case 'station': return tr ? 'Paylaşılan radyo' : 'Shared station';
    case 'gif': return 'GIF';
    default: return tr ? 'Mesaj' : 'Message';
  }
}

export function MessagePreviewTrigger({ desktop, count, label, open, onClick }: {
  desktop?: boolean; count: number; label: string; open: boolean; onClick: (button: HTMLButtonElement) => void;
}) {
  const hint = useId();
  return <button type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-describedby={count > 0 ? hint : undefined}
    data-message-trigger data-testid={desktop ? 'button-desktop-messages' : 'button-mobile-messages'}
    onClick={event => onClick(event.currentTarget)}
    className={`relative size-[34px] shrink-0 items-center justify-center rounded-[5px] bg-[#1d1d1d] hover:bg-[#2a2a2a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${desktop ? 'hidden xl:flex xl:size-[38px]' : 'flex'}`}>
    <img src="/icons/header/messages.svg" width={24} height={24} alt="" />
    {count > 0 && <>
      <span className="absolute bottom-1.5 end-1.5 size-2 rounded-full bg-[#f45f5f]" aria-hidden="true" data-testid="messages-unread-indicator" />
      <span id={hint} className="sr-only">{label} ({count})</span>
    </>}
  </button>;
}

export default function MessagePreviewPanel({ owner, trigger, onClose }: {
  owner: string; trigger: HTMLButtonElement; onClose: (restoreFocus?: boolean) => void;
}) {
  const { t, language } = useTranslation();
  const tr = language === 'tr';
  const client = useQueryClient();
  const { getLocalizedUrl } = useSeoRouting();
  const dock = useChatDock();
  const started = useRef(false);
  const messagesHref = getLocalizedUrl('/profile/messages');
  const label = t('messages', tr ? 'Mesajlar' : 'Messages');
  const width = Math.min(window.innerWidth - 24, 253);
  const rect = trigger.getBoundingClientRect();
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
  const top = (trigger.closest('nav')?.getBoundingClientRect().bottom ?? rect.bottom) + 4;

  const inbox = useMutation({
    mutationFn: async (): Promise<{ messages: InboxMessagePreview[] }> =>
      (await apiRequest('POST', '/api/messages/inbox-preview', { body: {} })).json(),
    onSuccess: async () => {
      const unread = { queryKey: ['/api/messages/unread-count', owner], exact: true };
      await client.cancelQueries(unread);
      void client.invalidateQueries(unread);
      void client.invalidateQueries({ queryKey: ['/api/user/notifications', owner] });
      void client.invalidateQueries({ queryKey: ['/api/messages/conversations', owner] });
    },
  });
  const bind = (element: HTMLDivElement | null) => {
    if (element && !started.current) {
      started.current = true;
      element.focus({ preventScroll: true });
      inbox.mutate();
    }
  };

  function openDock(event: React.MouseEvent<HTMLAnchorElement>, message: InboxMessagePreview) {
    if (!dock || window.innerWidth < 1280 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dock.open(message);
    onClose();
  }

  return <div ref={bind} role="dialog" aria-label={label} tabIndex={-1} data-message-preview data-testid="message-preview"
    className="fixed z-50 overflow-y-auto overscroll-contain rounded-[8px] bg-[#151515] font-ubuntu text-white shadow-xl outline-none"
    style={{ width, left, top, maxHeight: `calc(100dvh - ${top + 12}px)` }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(true); }
    }}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger) onClose(); }}>
    {inbox.isPending && <p className="px-[14px] py-4 text-sm text-[#b8b8b8]" role="status">{t('loading', tr ? 'Yükleniyor…' : 'Loading…')}</p>}
    {inbox.isError && <p className="px-[14px] py-2 text-sm text-[#f29ab1]" role="alert">{t('messages_load_failed', tr ? 'Mesajlar yüklenemedi. Tekrar deneyin.' : 'Messages could not be loaded. Please try again.')}</p>}
    {inbox.data?.messages.length ? <ul className="divide-y divide-[#292929]">
      {inbox.data.messages.map(message => {
        const content = <>
          <PublicProfileAvatar profile={{ avatar: message.avatar ?? undefined, profileImageUrl: message.profileImageUrl ?? undefined }} name="" size={20} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-1">
              <span className="truncate text-xs font-medium text-[#a2a2a2]">{message.name}</span>
              <time dateTime={message.createdAt} className="shrink-0 text-[10px] text-[#949494]">
                {new Date(message.createdAt).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}
              </time>
            </span>
            <span className={`mt-[3px] block truncate text-sm font-medium leading-4 ${message.unread ? 'text-white' : 'text-[#a2a2a2]'}`} dir="auto">
              {previewText(message, tr)}
            </span>
          </span>
        </>;
        const parameter = message.kind === 'group' ? 'group' : 'partner';
        return <li key={message.id}>
          <Link href={`${messagesHref}?${parameter}=${encodeURIComponent(message.targetId)}`} className={rowClass}
            onClick={event => openDock(event, message)}>{content}</Link>
        </li>;
      })}
    </ul> : !inbox.isPending && <Link href={messagesHref} className="block px-[14px] py-2 text-sm hover:underline" onClick={() => onClose()}>
      {t('messages_view_all', tr ? 'Mesajlara git' : 'Open messages')}
    </Link>}
  </div>;
}
