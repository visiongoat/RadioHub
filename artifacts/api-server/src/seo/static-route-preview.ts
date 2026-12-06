const previewRoutes = new Set(['genres', 'regions', 'stations', 'search', 'users', 'trending', 'recommendations']);

export function getStaticRoutePreview(pageType: string, language: string) {
  if (!previewRoutes.has(pageType)) return { className: '', styles: '', header: '' };
  return {
    className: 'ssr-route-preview',
    header: `<header class="ssr-route-brand"><a href="/${encodeURIComponent(language)}" aria-label="MegaRadio"><img src="/logo-icon.webp" width="50" height="50" alt=""><span><strong>mega</strong>radio</span></a></header>`,
    styles: `<style>
      .ssr-route-preview { min-height: 100vh; background: #0e0e0e; color: #fff; }
      .ssr-route-brand { background: #000; }
      .ssr-route-preview > main, .ssr-route-preview > .breadcrumb, .ssr-route-brand > a {
        width: min(1206px, calc(100% - 40px)); margin-inline: auto;
      }
      .ssr-route-brand > a { display: flex; align-items: center; gap: 11px; min-height: 70px; }
      .ssr-route-brand img { width: 35px; height: auto; border-radius: 9px; }
      .ssr-route-brand span { display: none; font-size: 20px; }
      .ssr-route-preview > main { padding-block: 12px 40px; }
      .ssr-route-preview > .breadcrumb ol { display: flex; flex-wrap: wrap; gap: 8px; padding-block: 12px 0; color: #b4b4bf; }
      .ssr-route-preview > .breadcrumb li + li::before { content: '›'; padding-inline-end: 8px; }
      .ssr-route-preview h1 { font-size: clamp(20px, 3.2vw, 36px); font-weight: 700; line-height: 1.15; }
      .ssr-route-preview h2 { font-size: 20px; font-weight: 700; }
      .ssr-route-preview main :is(h2, p, ul) { margin-block: 12px; }
      .ssr-route-preview main p { max-width: 70ch; color: #c9c9d0; }
      .ssr-route-preview :is(.genre-directory, .country-directory, .popular-stations-list) {
        display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 0; list-style: none;
      }
      .ssr-route-preview :is(.genre-directory, .country-directory, .popular-stations-list) a {
        display: flex; align-items: center; gap: 14px; min-height: 78px; height: 100%; padding: 14px;
        border-radius: 10px; background: #2f2f2f; color: inherit; font-weight: 500; overflow-wrap: anywhere;
      }
      .ssr-route-preview :is(.genre-directory, .country-directory, .popular-stations-list) img {
        flex: 0 0 auto; width: 52px; height: 52px; object-fit: contain; border-radius: 6px;
      }
      .ssr-route-preview main nav ul { display: flex; flex-wrap: wrap; gap: 6px 12px; }
      .ssr-route-preview a:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
      @media (min-width: 768px) {
        .ssr-route-brand > a { min-height: 80px; }
        .ssr-route-preview :is(.genre-directory, .country-directory, .popular-stations-list) { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
      }
      @media (min-width: 1024px) {
        .ssr-route-brand > a { min-height: 90px; }
        .ssr-route-preview :is(.genre-directory, .country-directory, .popular-stations-list) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .ssr-route-preview .genre-directory a { min-height: 130px; padding-inline: 20px; font-size: 24px; }
      }
      @media (min-width: 1280px) {
        .ssr-route-brand > a { min-height: 105px; }
        .ssr-route-brand img { width: 50px; box-shadow: 4px 7px 14px rgb(206 65 255 / 61%); }
        .ssr-route-brand span { display: inline; }
      }
    </style>`,
  };
}
