/** Browser choosers need a direct user gesture and have no portable dismiss API. */
export function waitForDevicePicker(choice: Promise<unknown>, signal: AbortSignal, timeout: number) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => finish(new DOMException('Device selection timed out', 'TimeoutError')), timeout);
    const cancel = () => finish(signal.reason);
    function finish(error?: unknown) {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve();
    }
    signal.addEventListener('abort', cancel, { once: true });
    choice.then(() => finish(), error => finish(error || new Error('No selection')));
    if (signal.aborted) cancel();
  });
}
