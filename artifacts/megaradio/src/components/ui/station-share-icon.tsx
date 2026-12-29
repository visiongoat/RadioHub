/** The 26px disc and centered arrow are identical in both Figma layouts. */
export function StationShareIcon({ size = 26 }: { size?: number }) {
  return (
    <span aria-hidden="true" className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <img src="/icons/playing-section/share-circle-mobile.svg" alt="" width={size} height={size} />
      <img className="absolute" src="/icons/playing-section/share-arrow-mobile.svg" alt="" width={size * 14 / 26} height={size * 14 / 26} />
    </span>
  );
}
