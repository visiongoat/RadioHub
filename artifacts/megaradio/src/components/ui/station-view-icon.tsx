export function StationViewIcon({ list = false }: { list?: boolean }) {
  return <span aria-hidden="true" className={`grid size-4 content-center justify-center gap-[1.33px] ${list ? 'grid-cols-[14.67px]' : 'grid-cols-[repeat(2,6.67px)]'}`}>
    {Array.from({ length: list ? 3 : 6 }, (_, index) => <span key={index} className="h-1 rounded-[.67px] bg-current" />)}
  </span>;
}
