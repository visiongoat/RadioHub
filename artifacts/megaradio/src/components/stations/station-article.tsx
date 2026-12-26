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
      setHasOverflow(article.scrollHeight > collapsedHeight + 1);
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
    const update = () => article.style.setProperty('--more-width', `${toggle.offsetWidth + 4}px`);
    update();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(toggle);
    return () => observer?.disconnect();
  }, [hasOverflow, moreLabel, expanded]);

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
