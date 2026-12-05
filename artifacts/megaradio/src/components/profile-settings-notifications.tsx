import { useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import type { ProfileSettingsCopy } from '@/lib/profile-settings-copy';
import { getProfileSettingsNotificationMessages } from '@/lib/profile-settings-notification-copy';
import { useTranslation } from '@/hooks/useTranslation';
import { profileAccountCopy } from '@/lib/profile-account-copy';
import { apiRequest } from '@/lib/queryClient';
import { authQueryOptions } from '@/lib/auth-query';

const endpoint = '/api/user/notification-settings';

async function readPushPreference(response: Response) {
  const { notificationSettings } = await response.json();
  if (typeof notificationSettings?.pushEnabled !== 'boolean') throw new Error('Invalid push preference');
  return notificationSettings.pushEnabled as boolean;
}

/** Subscription actions are immediate browser actions, independent of profile save. */
export function ProfileSettingsNotifications({ copy, owner, initialPushEnabled }: {
  copy: ProfileSettingsCopy; owner?: string; initialPushEnabled?: boolean;
}) {
  const { language, localeTranslations } = useTranslation();
  const accountCopy = profileAccountCopy(language);
  const client = useQueryClient();
  const key = [endpoint, owner] as const;
  const preference = useQuery({
    queryKey: key, enabled: Boolean(owner), initialData: initialPushEnabled,
    queryFn: async ({ signal }) => readPushPreference(await apiRequest('GET', endpoint, { signal })),
    staleTime: 30_000, retry: false,
  });
  const messages = useMemo(() => getProfileSettingsNotificationMessages(language, localeTranslations), [language, localeTranslations]);
  const { isSupported, isSubscribed, permission, isLoading, subscribe, unsubscribe } = usePushNotifications(messages);
  const actionPending = useRef(false);
  const [pending, setPending] = useState(false);
  const [preferenceError, setPreferenceError] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    if (actionPending.current) return;
    actionPending.current = true;
    setPending(true);
    try { await action(); } finally { actionPending.current = false; setPending(false); }
  };
  const busy = isLoading || pending;
  const paused = preference.data === false;
  async function savePreference(enabled: boolean) {
    setPreferenceError(false);
    try {
      const saved = await readPushPreference(await apiRequest('PATCH', endpoint, { body: { pushEnabled: enabled } }));
      if (saved !== enabled) throw new Error('Push preference not saved');
      client.setQueryData(key, saved);
      client.setQueryData(authQueryOptions.queryKey, previous => previous?.user && previous.user._id === owner ? {
        ...previous, user: { ...previous.user, notificationSettings: {
          ...(previous.user.notificationSettings as Record<string, unknown> | undefined), pushEnabled: saved,
        } },
      } : previous);
    } catch { setPreferenceError(true); }
  }
  return <section aria-labelledby="profile-notifications-title" className="rounded-[10px] bg-[#151515] p-5 sm:p-[30px]">
    <h2 id="profile-notifications-title" className="text-base font-bold text-white">{copy.notifications}</h2>
    <div className="mt-5 flex items-start justify-between gap-5">
      <div>
        <label htmlFor="profile-push-master" className="text-sm font-bold">{accountCopy.accountPush}</label>
        <p id="profile-push-master-hint" className="mt-1 text-sm text-[#a3a3a3]">{accountCopy.accountPushHint}</p>
      </div>
      <Switch id="profile-push-master" aria-describedby="profile-push-master-hint" checked={preference.data === true}
        disabled={busy || preference.data === undefined} onCheckedChange={enabled => void run(() => savePreference(enabled))}
        className="data-[state=checked]:bg-[#FF4199] data-[state=unchecked]:bg-[#383838] [&>span]:bg-white" />
    </div>
    {preferenceError && <p role="alert" className="mt-3 text-sm text-[#ff91aa]">{copy.saveFailed}</p>}
    {preference.isError && <div className="mt-3 text-sm" role="alert">
      <p>{copy.saveFailed}</p>
      <Button type="button" variant="link" onClick={() => void preference.refetch()}>{accountCopy.retry}</Button>
    </div>}
    <div className="mt-5 border-t border-white/[0.08] pt-5">
      <h3 className="text-sm font-bold">{accountCopy.browserPush}</h3>
      <p className="mt-1 text-sm text-[#a3a3a3]">{isSupported ? copy.notificationsHint : copy.unsupported}</p>
      {isSupported && <>
      <div className="my-4 flex items-center gap-2 text-sm text-[#c4c4c4]" role="status">
        <span className={`h-2 w-2 rounded-full ${isSubscribed && !paused ? 'bg-[#FF4199]' : 'bg-[#666]'}`} />
        {paused ? accountCopy.pushPaused : permission === 'denied' ? copy.blocked : isSubscribed ? copy.enabled : copy.disabled}
      </div>
      {permission === 'denied' && <p className="mb-4 text-sm leading-relaxed text-[#a3a3a3]">{copy.notificationBlockedHint}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal rounded-lg border-[#656565] bg-transparent px-4 py-2 text-white hover:bg-white/5" disabled={busy || (!isSubscribed && (preference.data !== true || permission === 'denied'))} onClick={() => void run(isSubscribed ? unsubscribe : subscribe)}>
          {busy && <Loader2 className="me-2 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />}
          {isSubscribed ? copy.disableNotifications : copy.enableNotifications}
        </Button>
      </div>
      </>}
    </div>
  </section>;
}
