import { useId, useLayoutEffect, useRef, useState } from 'react';

interface StationArticleProps {
  text: string;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  moreLabel: string;
  lessLabel: string;
}

export function StationArticle({ text, expanded, onExpandedChange, moreLabel, lessLabel }: StationArticleProps) {
  const articleId = useId();
  const articleRef = useRef<HTMLParagraphElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [hasOverflow, setHasOverflow] = useState(false);

  useLayoutEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    const measure = () => {
      const style = getComputedStyle(article);
      const lineHeight = parseFloat(style.lineHeight);
      const previewLines = Number(style.getPropertyValue('--station-article-preview-lines').trim()) || 3;
      // Measure the collapsed height even when open, so a shorter API update
      // or a wider viewport does not leave an unnecessary collapse control.
      if (expanded && !Number.isFinite(lineHeight)) return;
      const collapsedHeight = expanded ? lineHeight * previewLines : article.clientHeight;
      // The label itself must not keep an otherwise short article overflowing.
      const reserved = article.style.getPropertyValue('--more-width');
      if (reserved) article.style.setProperty('--more-width', '0px');
      const overflow = article.scrollHeight > collapsedHeight + 1;
      if (reserved) article.style.setProperty('--more-width', reserved);
      setHasOverflow(overflow);
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
    observer?.observe(article);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [text, expanded]);

  // Reserve only the end of the last preview line, including translated labels.
  useLayoutEffect(() => {
    const toggle = toggleRef.current;
    const article = articleRef.current;
    if (!toggle || !article || expanded) return;
    const update = () => {
      const width = toggle.offsetWidth;
      article.style.setProperty('--more-width', `${width + 4}px`);
      // Follow the last visible word, not the right edge of the column. Keep
      // the original, selectable text intact even when the preview is clipped.
      const range = document.createRange();
      if (!range.getClientRects) return;
      range.selectNodeContents(article);
      const bounds = article.getBoundingClientRect();
      const style = getComputedStyle(article);
      const rtl = style.direction === 'rtl';
      const lastLine = bounds.bottom - parseFloat(style.lineHeight);
      let end = 0;
      for (const rect of Array.from(range.getClientRects())) {
        const center = (rect.top + rect.bottom) / 2;
        if (center < lastLine || center >= bounds.bottom) continue;
        end = Math.max(end, rtl ? bounds.right - rect.left : rect.right - bounds.left);
      }
      const start = Math.max(0, Math.min(end + 3, bounds.width - width));
      toggle.style.setProperty('--more-start', `${start}px`);
    };
    update();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(toggle);
    observer?.observe(toggle.parentElement!);
    window.addEventListener('resize', update);
    document.fonts?.addEventListener('loadingdone', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      document.fonts?.removeEventListener('loadingdone', update);
      article.style.removeProperty('--more-width');
      toggle.style.removeProperty('--more-start');
    };
  }, [hasOverflow, moreLabel, expanded, text]);

  return (
    <div className="station-article" data-overflow={hasOverflow || undefined}>
      <p id={articleId} ref={articleRef} className={expanded ? 'leading-normal' : 'leading-normal line-clamp-3 station-article-preview'}>{text}</p>
      {hasOverflow && (
        <button ref={toggleRef}
          type="button"
          aria-expanded={expanded}
          aria-controls={articleId}
          onClick={() => onExpandedChange(!expanded)}
          className="station-article__toggle rounded-sm hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 font-medium"
        >
          {expanded ? lessLabel : moreLabel}
        </button>
      )}
    </div>
  );
}
