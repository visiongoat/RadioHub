interface AnimatedEqualizerProps {
  isPlaying: boolean;
  color?: string;
}

export default function AnimatedEqualizer({ isPlaying, color = '#FF4199' }: AnimatedEqualizerProps) {
  return (
    <svg width="19" height="20" viewBox="0 0 19 20" fill={color} aria-hidden="true"
      data-playing={isPlaying || undefined}>
      <rect x="0" y="0" width="5" height="20" rx="2.5" />
      <rect x="7" y="6" width="5" height="14" rx="2.5" />
      <rect x="14" y="3" width="5" height="17" rx="2.5" />
    </svg>
  );
}
