import React from 'react';
import { ExternalLink } from 'lucide-react';
import { UiDictionary } from '../lib/i18n';
import { parseYouTubeStartSeconds } from '../lib/markdown';

interface YouTubeEmbedCardProps {
  videoId: string;
  url: string;
  alt?: string;
  startSeconds?: number;
  whiteboardMode: boolean;
  dict: UiDictionary;
  className?: string;
}

export const YouTubeEmbedCard: React.FC<YouTubeEmbedCardProps> = ({
  videoId,
  url,
  alt,
  startSeconds,
  whiteboardMode,
  dict,
  className = '',
}) => {
  const frameBorder = whiteboardMode
    ? 'border-[#CBD5E1] bg-[#F8FAFC]'
    : 'border-[var(--border-main)] bg-[var(--bg-surface)]';
  const captionText = whiteboardMode
    ? 'text-[#475569]'
    : 'text-[var(--text-secondary)]';
  const borderSep = whiteboardMode
    ? 'border-[#CBD5E1]'
    : 'border-[var(--border-main)]';

  const resolvedStart = startSeconds ?? parseYouTubeStartSeconds(url);
  const embedSrc = `https://www.youtube.com/embed/${videoId}?rel=0${
    resolvedStart ? `&start=${resolvedStart}` : ''
  }`;

  return (
    <figure
      data-tts-ignore="true"
      style={{ writingMode: 'horizontal-tb' }}
      onClick={(e) => e.stopPropagation()}
      className={`my-2.5 max-w-full overflow-hidden border ${frameBorder} ${className}`}
    >
      <div className="relative aspect-video w-full bg-black">
        <iframe
          src={embedSrc}
          title={alt || `YouTube (${videoId})`}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          className="h-full w-full border-0"
        />
      </div>
      <figcaption
        className={`flex items-center justify-between gap-2 border-t ${borderSep} px-3 py-1.5 text-[11px] ${captionText}`}
      >
        <span className="min-w-0 flex-1 truncate font-mono-tabular">
          {alt || url}
        </span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 font-medium text-[#D97706] hover:text-[#F59E0B] whitespace-nowrap"
        >
          <span>{dict.openExternalUrl}</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      </figcaption>
    </figure>
  );
};
