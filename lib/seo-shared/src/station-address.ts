/** English detail destinations must not become A-Z directories or new paths. */
export function isSafeStationDetailSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && slug.length > 0 && slug === slug.trim()
    && !/[\\/?#%\s\u0000-\u001f\u007f-\u009f]/u.test(slug)
    && slug !== '.' && slug !== '..' && !/^(?:[a-z]|0-9)$/.test(slug);
}

// A few imported slugs identify A–Z directory pages. Use the existing
// ID route for those records, without changing either URL namespace.
export function stationAddress(slug: string | null | undefined, id?: string | null): string {
  return isSafeStationDetailSlug(slug) ? slug : id || '';
}
