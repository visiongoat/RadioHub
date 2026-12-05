import { AccountNotifications } from '@/components/layout/account-notifications';
import { useAuth } from '@/hooks/useAuth';

export default function NotificationsView() {
  const { user } = useAuth();
  const owner = user?._id || (user as { id?: string } | null)?.id;
  if (!owner) return null;

  return <section className="overflow-hidden rounded-lg border border-[#333] bg-[#141414]">
    <AccountNotifications key={owner} owner={owner} />
  </section>;
}
