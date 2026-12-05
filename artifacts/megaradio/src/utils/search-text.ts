/** Match user-facing names with or without accents or Turkish dotless i. */
export function foldForSearch(value: string) {
  return value.toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
