import { useRef, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, queryClient } from '@/lib/queryClient';

const listKey = ['/api/admin/stations'];
type Row = { _id: string; name: string; availabilityCheckedAt?: string };
type Result = {
  stationId: string; isListVisible: boolean; availabilityStatus: 'working' | 'unavailable' | 'unverified';
  availabilityCheckedAt: string; availabilityOutcome: 'healthy' | 'failed' | 'inconclusive';
};

export function useAdminStreamCheck() {
  const { toast } = useToast();
  const active = useRef(new Set<string>());
  const [checking, setChecking] = useState(new Set<string>());
  const check = async ({ _id: id, name }: Row) => {
    if (active.current.has(id)) return;
    active.current.add(id);
    setChecking(new Set(active.current));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await apiRequest('POST', '/api/admin/stations/' + id + '/check-stream', { signal: controller.signal });
      const result: Result = await response.json();
      const { stationId, availabilityCheckedAt, availabilityOutcome, availabilityStatus, isListVisible } = result;
      if (stationId !== id || !Number.isFinite(Date.parse(availabilityCheckedAt)) ||
          !['working','unverified','unavailable'].includes(availabilityStatus) ||
          (availabilityStatus === 'working' && (availabilityOutcome !== 'healthy' || !isListVisible))) {
        throw new Error('Unconfirmed stream check');
      }
      // Update both table layouts immediately. Refetch for filter totals and sort order.
      queryClient.setQueriesData<{ stations?: Row[] }>({ queryKey: listKey }, page => {
        if (!Array.isArray(page?.stations)) return page;
        return { ...page, stations: page.stations.map(row =>
          row._id !== id || Date.parse(row.availabilityCheckedAt || '') > Date.parse(availabilityCheckedAt)
            ? row : { ...row, availabilityCheckedAt, availabilityOutcome, availabilityStatus, isListVisible }) };
      });
      if (availabilityStatus === 'unverified') {
        toast({ title: name, description: 'Playback could not be confirmed. See stream details.' });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const description = message.startsWith('429:') ? 'Check in progress or just completed. Retry in 10 seconds.'
        : message.startsWith('409:') ? 'Station changed or manually blocked. Review the current details.'
        : 'Stream check could not be completed. Please retry.';
      toast({ title: name, description, variant: 'destructive' });
    } finally {
      clearTimeout(timeout);
      active.current.delete(id);
      setChecking(new Set(active.current));
      void queryClient.invalidateQueries({ queryKey: listKey });
    }
  };
  return { check, checking };
}
