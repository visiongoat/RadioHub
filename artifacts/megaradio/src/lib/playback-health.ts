// Driven only by ListeningClock's credited media time, including guests.
// Never persist/replay playback hints and never send a source URL.
export class PlaybackHealth {
  private id = '';
  private seconds = 0;
  private threshold = 10;

  constructor(private readonly notify: (id: string, seconds: number) => void) {}

  reset() {
    this.id = '';
    this.seconds = 0;
    this.threshold = 10;
  }

  progress(id: string, delta: number) {
    if (!id || !Number.isFinite(delta) || delta <= 0) return;
    if (id !== this.id) { this.reset(); this.id = id; }
    this.seconds += delta;
    if (this.seconds < this.threshold) return;
    this.notify(id, Math.min(86400, Math.floor(this.seconds)));
    this.seconds = 0;
    this.threshold = 3600;
  }
}
