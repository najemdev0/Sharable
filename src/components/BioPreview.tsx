'use client';

import { useState } from 'react';
import { MentionText } from '@/components/MentionText';

const PREVIEW_LENGTH = 115;

export function BioPreview({ text, emptyText }: { text?: string | null; emptyText: string }) {
  const [expanded, setExpanded] = useState(false);

  if (!text) return <span>{emptyText}</span>;

  const canExpand = text.length > PREVIEW_LENGTH;
  const visibleText = canExpand && !expanded ? `${text.slice(0, PREVIEW_LENGTH).trimEnd()}…` : text;

  return (
    <>
      <MentionText text={visibleText} />
      {canExpand && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="ml-1 font-semibold text-zinc-500 hover:text-foreground"
          aria-expanded={expanded}
        >
          {expanded ? 'See less' : 'See more'}
        </button>
      )}
    </>
  );
}
