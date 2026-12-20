import { useEffect, useRef, useState } from 'react';
import { createColorFlowMeter } from './colorFlowUsage';

export function useVisualMeter(key: string, premium: boolean, active: boolean) {
  const meter = useRef<Awaited<ReturnType<typeof createColorFlowMeter>> | null>(null);
  const [access, setAccess] = useState<'pending' | 'locked' | 'free'>('pending');
  useEffect(() => {
    if (premium) return;
    let disposed = false;
    const update = (locked: boolean) => {
      if (!disposed) setAccess(locked ? 'locked' : 'free');
    };
    void createColorFlowMeter(key, update).then(counter => {
      if (disposed) { counter.close(); return; }
      meter.current = counter;
      update(counter.locked());
    });
    return () => {
      disposed = true;
      meter.current?.close();
      meter.current = null;
    };
  }, [key, premium]);

  useEffect(() => {
    const sync = () => meter.current?.setActive(active && !document.hidden && access === 'free');
    const pause = () => meter.current?.setActive(false);
    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', pause);
      window.removeEventListener('pageshow', sync);
    };
  }, [active, access, premium]);
  return premium ? 'free' : access;
}
