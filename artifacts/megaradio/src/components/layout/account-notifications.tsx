import { useState } from 'react';
import { Bell, Check, MessageCircle, Radio, Settings, UserRound } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { StationLogo } from '@/components/ui/station-logo';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useTranslation } from '@/hooks/useTranslation';
import { toast } from '@/hooks/use-toast';
import {
  isNotificationUnread, useAccountNotifications, useReadAccountNotification,
  type AccountNotification, type AccountNotificationFilter,
} from '@/hooks/useAccountNotifications';
import { notificationTarget } from '@/lib/notification-target';

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#bfc4ce]';
const control = `inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-[4px] px-2.5 text-[13px] leading-tight ${focus}`;

function relativeTime(value: string, language: string) {
  const elapsed = Math.floor((Date.now() - Date.parse(value)) / 60_000);
  if (!Number.isFinite(elapsed)) return '';
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto', style: 'short' });
  if (elapsed >= 1440) return format.format(-Math.floor(elapsed / 1440), 'day');
  if (elapsed >= 60) return format.format(-Math.floor(elapsed / 60), 'hour');
  return elapsed > 0 ? format.format(-elapsed, 'minute') : format.format(0, 'second');
}

export function AccountNotifications({ owner, onNavigate }: { owner: string; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const { currentLanguage, getLocalizedUrl } = useSeoRouting();
  const [, navigate] = useLocation();
  const [filter, setFilter] = useState<AccountNotificationFilter>('desktop');
  const [page, setPage] = useState(1);
  const inbox = useAccountNotifications(owner);
  const activePage = useAccountNotifications(owner, filter, page, false, onNavigate ? 10 : 20);
  const pageCount = activePage.data?.pagination?.totalPages ?? activePage.data?.pagination?.pages ?? 0;
  const read = useReadAccountNotification(owner);
  const unreadCount = inbox.data?.unreadCount ?? 0;
  const Heading = onNavigate ? 'h2' : 'h1';
  const filters: AccountNotificationFilter[] = onNavigate ? ['desktop', 'messages', 'mentions'] : ['desktop', 'social', 'messages', 'mentions', 'system'];
  const copy = (key: string, en: string, tr: string, de: string) =>
    t(key, currentLanguage === 'tr' ? tr : currentLanguage === 'de' ? de : en);
  const labels = {
    desktop: copy('notifications_filter_all', 'All', 'Tümü', 'Alle'),
    social: copy('notifications_social', 'Social', 'Sosyal', 'Sozial'),
    messages: copy('notifications_filter_messages', 'Messages', 'Mesajlar', 'Nachrichten'),
    mentions: copy('notifications_filter_mentions', 'Mentions', 'Bahsetmeler', 'Erwähnungen'),
    system: copy('notifications_system', 'System', 'Sistem', 'System'),
  };

  function markRead(id: string | null) {
    read.mutate(id, { onError: () => toast({ variant: 'destructive', title: copy('notification_update_failed',
      'Could not mark notifications as read. Try again.', 'Bildirimler okundu olarak işaretlenemedi. Tekrar dene.',
      'Benachrichtigungen konnten nicht als gelesen markiert werden. Bitte erneut versuchen.') }) });
  }

  function open(item: AccountNotification) {
    const destination = notificationTarget({ ...item, fromUserId: item.fromUserId || item.fromUser }, currentLanguage);
    if (isNotificationUnread(item)) markRead(item._id);
    if (destination) {
      onNavigate?.();
      navigate(destination);
    } else if (item.data?.screen === 'group-chat') {
      toast({ title: copy('notifications_open_group_on_mobile', 'Open this group chat in the MegaRadio mobile app.',
        'Bu grup sohbetini MegaRadio mobil uygulamasında açabilirsin.', 'Öffne diesen Gruppenchat in der MegaRadio-App.') });
    }
  }

  return <>
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-1 gap-y-0.5 px-[18px] pb-1 pt-2">
      <Heading className="text-[14px] font-medium leading-4 text-white">{copy('notifications_title', 'Notifications', 'Bildirimler', 'Benachrichtigungen')}</Heading>
      <button type="button" className={`${control} text-[#c5c6ca] hover:bg-white/10 disabled:opacity-45 disabled:hover:bg-transparent`}
        disabled={!unreadCount || read.isPending} onClick={() => markRead(null)}>
        <Check aria-hidden="true" size={15} />
        {copy('notifications_mark_all_read', 'Mark all as read', 'Tümünü okundu işaretle', 'Alle als gelesen markieren')}
      </button>
    </div>
    <div className="flex shrink-0 flex-wrap gap-1.5 px-[18px] pb-2">
      {filters.map(key => {
        const count = activePage.data?.categoryCounts?.[key];
        return <button key={key} type="button" aria-pressed={filter === key}
        className={`${control} border border-transparent text-[#c5c6ca] hover:bg-white/10 aria-pressed:border-[#57585f] aria-pressed:bg-[#28292c] aria-pressed:text-white`}
        onClick={() => { setFilter(key); setPage(1); }}>{labels[key]}{!onNavigate && Boolean(count) && <span className="text-xs tabular-nums">{count}</span>}</button>;
      })}
    </div>
    <div className={onNavigate ? 'min-h-0 overflow-y-auto overscroll-contain' : 'min-h-0'}>
      {activePage.isLoading ? <p role="status" className="p-4 text-sm text-white/65">{copy('loading', 'Loading…', 'Yükleniyor…', 'Wird geladen…')}</p>
        : activePage.isError ? <div role="alert" className="flex flex-wrap items-center gap-2 p-4 text-sm text-white/75">
          {copy('notifications_load_failed', 'Notifications could not be loaded.', 'Bildirimler yüklenemedi.', 'Benachrichtigungen konnten nicht geladen werden.')}
          <button type="button" className={`${control} underline`} onClick={() => void activePage.refetch()}>{copy('retry', 'Try again', 'Tekrar dene', 'Erneut versuchen')}</button>
        </div>
        : !activePage.data?.notifications.length ? <div className="grid justify-items-center gap-2 px-4 py-8 text-center text-sm text-white/60">
          <Bell size={20} aria-hidden="true" />
          {filter === 'messages' ? copy('notifications_no_messages', 'No message notifications', 'Mesaj bildirimi yok', 'Keine Nachrichtenbenachrichtigungen')
            : filter === 'mentions' ? copy('notifications_no_mentions', 'No mentions', 'Bahsetme yok', 'Keine Erwähnungen')
              : copy('notifications_empty', 'No notifications yet', 'Henüz bildirim yok', 'Noch keine Benachrichtigungen')}
        </div>
        : <ul>
          {activePage.data.notifications.map((item, index) => {
            const sender = typeof item.fromUserId === 'object' ? item.fromUserId : item.fromUser;
            const name = sender?.fullName || item.data?.userName || item.data?.followerName;
            const directMessage = item.type === 'new_message' && item.data?.screen !== 'group-chat';
            const follow = item.type === 'follow';
            const unread = isNotificationUnread(item);
            const ActivityIcon = follow ? UserRound : MessageCircle;
            const NoticeIcon = item.type === 'system' ? Settings : item.type === 'new_station' ? Radio : Bell;
            const showAvatar = Boolean(sender || item.data?.userAvatar || directMessage || follow);
            const stationLogo = item.data?.stationLogo || item.data?.stationFavicon;
            const title = follow && name ? `${name} ${copy('started_following_you', 'started following you', 'seni takip etmeye başladı', 'folgt dir jetzt')}`
              : directMessage && name ? `${name} ${copy('notification_message_received', 'sent you a message', 'sana mesaj gönderdi', 'hat dir eine Nachricht gesendet')}`
                : item.title || item.message || copy('notifications_new_station', 'New notification', 'Yeni bildirim', 'Neue Benachrichtigung');
            const time = relativeTime(item.createdAt, currentLanguage);
            return <li key={item._id}>
              <button type="button" data-testid={`notification-item-${index}`} onClick={() => open(item)}
                className={`flex min-h-[50px] w-full cursor-pointer items-start gap-[11px] px-[18px] py-[9px] text-start hover:bg-white/[.08] ${focus}`}>
                <span className="relative block size-8 shrink-0 overflow-hidden rounded-full" aria-hidden={onNavigate ? true : undefined}>
                  {showAvatar ? <PublicProfileAvatar profile={sender ?? { avatar: item.data?.userAvatar }}
                    name={onNavigate ? '' : `${name || 'User'} avatar`} size={32} className="size-8" />
                    : stationLogo ? <StationLogo station={{ name: item.data?.stationName || title, favicon: stationLogo }} size="sm" alt="" />
                      : <span className="grid size-8 place-items-center rounded-full bg-white/10 text-white/70"><NoticeIcon size={16} aria-hidden="true" /></span>}
                  {!onNavigate && (directMessage || follow) && <span className="absolute bottom-0 end-0 grid size-4 place-items-center rounded-full bg-[#4d4e54] text-white"><ActivityIcon size={9} /></span>}
                </span>
                <span className="min-w-0 flex-1 break-words text-sm leading-[18px]">
                  <span className={`line-clamp-2 font-medium ${unread ? 'text-white' : 'text-[#a5a6aa]'}`}>{title}</span>
                  {!follow && item.message && item.message !== title && <span className="line-clamp-2 text-[#a5a6aa]">{item.message}</span>}
                  {time && <time className="block text-xs leading-[14px] text-[#949598]" dateTime={item.createdAt}>{time}</time>}
                  {unread && <span className="sr-only">{copy('chat_filter_unread', 'Unread', 'Okunmadı', 'Ungelesen')}</span>}
                </span>
              </button>
            </li>;
          })}
        </ul>}
    </div>
    {onNavigate ? <div className="shrink-0 border-t border-white/10 px-[18px] py-1 text-center">
      <Link href={getLocalizedUrl('/profile/notifications')} onClick={onNavigate} className={`${control} text-white/80 hover:bg-white/10 hover:text-white`}>
        {copy('notifications_view_all', 'View all notifications', 'Tüm bildirimleri gör', 'Alle Benachrichtigungen ansehen')}
      </Link>
    </div> : pageCount > 1 && <div className="flex justify-center gap-4 border-t border-white/10 p-3">
      <button type="button" className={`${control} bg-white/10 disabled:opacity-40`} disabled={page === 1} onClick={() => setPage(page - 1)}>{copy('previous', 'Previous', 'Önceki', 'Zurück')}</button>
      <button type="button" className={`${control} bg-white/10 disabled:opacity-40`} disabled={page >= pageCount} onClick={() => setPage(page + 1)}>{copy('next', 'Next', 'Sonraki', 'Weiter')}</button>
    </div>}
  </>;
}
