type ProfileNavIconName = 'favorites' | 'discover' | 'profile' | 'messages' | 'feedback' | 'logout';

export function ProfileNavIcon({ name, compact = false }: { name: ProfileNavIconName; compact?: boolean }) {
  const asset = `url("${import.meta.env.BASE_URL}icons/profile/${name}.svg")`;

  return (
    <span
      aria-hidden="true"
      className={`inline-block h-6 w-6 shrink-0 bg-current text-white group-aria-[current=page]:text-[#FF4199] ${compact ? '' : 'mr-4'}`}
      style={{ maskImage: asset, WebkitMaskImage: asset, maskRepeat: 'no-repeat', maskPosition: 'center' }}
    />
  );
}
