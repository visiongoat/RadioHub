-- Fail on duplicate addresses. Never select a winner or rewrite existing links.
CREATE UNIQUE INDEX IF NOT EXISTS stations_canonical_slug_uq ON stations(slug)
  WHERE slug IS NOT NULL AND slug <> '';
CREATE INDEX IF NOT EXISTS stations_alias_lookup_idx ON stations USING gin (slug_aliases);
CREATE INDEX IF NOT EXISTS stations_redirect_lookup_idx ON stations(redirect_to_slug)
  WHERE redirect_to_slug IS NOT NULL;
