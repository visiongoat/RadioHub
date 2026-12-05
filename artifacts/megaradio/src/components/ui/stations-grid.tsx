import StationCard from "./station-card";

interface StationsGridProps {
  stations: any[];
  playlistName?: string;
  onPlay?: (station: any, playlistName: string) => void;
  onStop?: () => void;
  loading?: boolean;
  showVotes?: boolean;
  columns?: 2 | 3 | 4;
  variant?: 'profile';
}

export default function StationsGrid({ stations, playlistName = "random", onPlay, onStop, loading, showVotes = false, columns = 3, variant }: StationsGridProps) {
  const gridCols = columns === 4 
    ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" 
    : columns === 2 
      ? "grid-cols-1 md:grid-cols-2" 
      : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3";
  
  const skeletonCount = columns === 4 ? 8 : 6;
  const gridGap = variant === 'profile' ? 'gap-4 md:gap-5' : 'gap-x-[21px] gap-y-[20px]';

  if (loading) {
    return (
      <div className={`grid ${gridCols} ${gridGap}`}>
        {[...Array(skeletonCount)].map((_, i) => (
          <div key={i} className={`${variant === 'profile' ? 'h-[102px] lg:h-[130px]' : 'h-[130px]'} w-full bg-[#2F2F2F] rounded-[10px] animate-pulse`} />
        ))}
      </div>
    );
  }

  return (
    <div className={`grid ${gridCols} ${gridGap}`}>
      {stations?.map((station, i) => (
        <StationCard 
          key={station._id || i} 
          station={station} 
          playlistName={playlistName}
          onPlay={onPlay}
          onStop={onStop}
          showVotes={showVotes}
          variant={variant}
        />
      ))}
    </div>
  );
}
