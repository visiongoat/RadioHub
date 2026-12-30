import { useEffect } from 'react';
import { SeoMetaTags, truncateAtWordBoundary, normalizeSeoTitle } from '@workspace/seo-shared/seo-config';
import { applyServerStructuredData, type ServerStructuredData } from '@/utils/server-structured-data';
import { updateOgImageDimensions } from '@/utils/og-image-dimensions';

interface SeoHeadProps {
  seoData: SeoMetaTags;
  structuredData?: ServerStructuredData;
  clearCanonical?: boolean;
}

export function SeoHead({ seoData, structuredData, clearCanonical = false }: SeoHeadProps) {
  useEffect(() => {
    // Update document title
    if (seoData.title) {
      document.title = normalizeSeoTitle(seoData.title);
    }
    
    // Update meta tags
    const updateMetaTag = (name: string, content: string, property?: string) => {
      if (!content) return;
      
      const selector = property ? `meta[property="${property}"]` : `meta[name="${name}"]`;
      let meta = document.querySelector(selector) as HTMLMetaElement;
      
      if (!meta) {
        meta = document.createElement('meta');
        if (property) {
          meta.setAttribute('property', property);
        } else {
          meta.setAttribute('name', name);
        }
        document.head.appendChild(meta);
      }
      
      meta.setAttribute('content', content);
    };
    
    // Update link tags
    const updateLinkTag = (rel: string, href: string, hreflang?: string) => {
      if (!href) return;
      
      const selector = hreflang 
        ? `link[rel="${rel}"][hreflang="${hreflang}"]`
        : `link[rel="${rel}"]`;
      
      let link = document.querySelector(selector) as HTMLLinkElement;
      
      if (!link) {
        link = document.createElement('link');
        link.setAttribute('rel', rel);
        if (hreflang) {
          link.setAttribute('hreflang', hreflang);
        }
        document.head.appendChild(link);
      }
      
      link.setAttribute('href', href);
    };
    
    // Basic meta tags — cap at <=160 chars to match the SSR head's truncation
    // (Ahrefs "Meta description too long"); word-boundary safe.
    const cappedDescription = truncateAtWordBoundary(seoData.description || '', 160);
    updateMetaTag('description', cappedDescription);
    if (seoData.robots) updateMetaTag('robots', seoData.robots);

    // Open Graph tags - ALL 4 REQUIRED properties
    updateMetaTag('', normalizeSeoTitle(seoData.ogTitle || seoData.title), 'og:title');
    updateMetaTag('', truncateAtWordBoundary(seoData.ogDescription || seoData.description || '', 160), 'og:description');
    
    // og:url - REQUIRED (fallback to canonical or current URL)
    const ogUrl = seoData.ogUrl || seoData.canonical || window.location.href;
    updateMetaTag('', ogUrl, 'og:url');
    
    // og:image - REQUIRED (with fallback to default logo, ensure absolute URL)
    const ogImageRaw = seoData.ogImage || '/images/logo-icon.webp';
    const ogImage = ogImageRaw.startsWith('http') 
      ? ogImageRaw 
      : `${window.location.origin}${ogImageRaw.startsWith('/') ? '' : '/'}${ogImageRaw}`;
    updateMetaTag('', ogImage, 'og:image');
    updateOgImageDimensions(ogImage, window.location.origin);
    
    // og:type - REQUIRED
    updateMetaTag('', seoData.ogType || 'website', 'og:type');
    
    // Optional but recommended Open Graph tags
    updateMetaTag('', seoData.ogSiteName || 'Mega Radio', 'og:site_name');
    updateMetaTag('', seoData.ogLocale || 'en_US', 'og:locale');
    // Each station has its own eligible locales. A client-side navigation
    // must not carry the preceding page's social alternates forward.
    document.head.querySelectorAll('meta[property="og:locale:alternate"]').forEach(meta => meta.remove());
    for (const locale of new Set(seoData.ogLocaleAlternates ?? [])) {
      const alternate = document.createElement('meta');
      alternate.setAttribute('property', 'og:locale:alternate');
      alternate.content = locale;
      document.head.appendChild(alternate);
    }
    
    // Twitter Card tags - ALL REQUIRED for validation
    updateMetaTag('twitter:card', 'summary_large_image');
    updateMetaTag('twitter:site', '@megaradio');
    updateMetaTag('twitter:creator', '@megaradio');
    updateMetaTag('twitter:title', normalizeSeoTitle(seoData.twitterTitle || seoData.title));
    updateMetaTag('twitter:description', seoData.twitterDescription || seoData.description);
    
    // Ensure Twitter image is absolute URL (required by Twitter)
    const twitterImage = seoData.twitterImage || ogImage;
    const absoluteTwitterImage = twitterImage.startsWith('http') 
      ? twitterImage 
      : `${window.location.origin}${twitterImage.startsWith('/') ? '' : '/'}${twitterImage}`;
    updateMetaTag('twitter:image', absoluteTwitterImage);

    for (const [property, content] of [
      ['og:image:alt', seoData.ogImageAlt],
      ['article:published_time', seoData.ogType === 'article' ? seoData.articlePublishedTime : undefined],
      ['article:modified_time', seoData.ogType === 'article' ? seoData.articleModifiedTime : undefined],
    ]) {
      if (content) updateMetaTag('', content, property);
      else document.querySelectorAll(`meta[property="${property}"]`).forEach(meta => meta.remove());
    }
    if (seoData.twitterImageAlt) updateMetaTag('twitter:image:alt', seoData.twitterImageAlt);
    else document.querySelectorAll('meta[name="twitter:image:alt"]').forEach(meta => meta.remove());
    
    // Canonical URL
    if (clearCanonical) {
      document.querySelectorAll('link[rel="canonical"]').forEach(link => link.remove());
    } else if (seoData.canonical) {
      updateLinkTag('canonical', seoData.canonical);
    }
    
    // Hreflang tags
    if (seoData.hreflangs) {
      // Remove existing hreflang tags first
      const existingHreflangs = document.querySelectorAll('link[rel="alternate"][hreflang]');
      existingHreflangs.forEach(link => link.remove());
      
      // Add new hreflang tags (x-default is already included in the array)
      seoData.hreflangs.forEach(({ url, hreflang }) => {
        updateLinkTag('alternate', url, hreflang);
      });
    }
    
    if (structuredData) applyServerStructuredData(structuredData);
  }, [seoData, structuredData, clearCanonical]);

  return null; // This component doesn't render anything visible
}
