import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronsDown,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUp,
} from 'lucide-react';

export interface ScrollEdgeState {
  hasOverflow: boolean;
  atStart: boolean;
  atEnd: boolean;
}

export function useScrollEdgeState(
  scrollRef: React.RefObject<HTMLElement | null>,
  isVertical: boolean,
  deps: unknown[] = []
) {
  const [state, setState] = useState<ScrollEdgeState>({
    hasOverflow: false,
    atStart: true,
    atEnd: true,
  });

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (isVertical) {
      const max = el.scrollWidth - el.clientWidth;
      const hasOverflow = max > 8;
      const dist = Math.abs(el.scrollLeft);
      const atStart = !hasOverflow || dist <= 4;
      const atEnd = !hasOverflow || dist >= max - 4;
      setState((prev) =>
        prev.hasOverflow === hasOverflow &&
        prev.atStart === atStart &&
        prev.atEnd === atEnd
          ? prev
          : { hasOverflow, atStart, atEnd }
      );
    } else {
      const max = el.scrollHeight - el.clientHeight;
      const hasOverflow = max > 8;
      const top = el.scrollTop;
      const atStart = !hasOverflow || top <= 4;
      const atEnd = !hasOverflow || top >= max - 4;
      setState((prev) =>
        prev.hasOverflow === hasOverflow &&
        prev.atStart === atStart &&
        prev.atEnd === atEnd
          ? prev
          : { hasOverflow, atStart, atEnd }
      );
    }
  }, [scrollRef, isVertical]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const raf = requestAnimationFrame(measure);
    el.addEventListener('scroll', measure, { passive: true });
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(measure)
        : null;
    ro?.observe(el);
    if (el.firstElementChild) {
      ro?.observe(el.firstElementChild);
    }

    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('scroll', measure);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...deps]);

  const jumpToStart = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (isVertical) {
      el.scrollTo({ left: 0, behavior: 'smooth' });
    } else {
      el.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [scrollRef, isVertical]);

  const jumpToEnd = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (isVertical) {
      const max = Math.max(0, el.scrollWidth - el.clientWidth);
      el.scrollTo({ left: -max, behavior: 'smooth' });
    } else {
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTo({ top: max, behavior: 'smooth' });
    }
  }, [scrollRef, isVertical]);

  return { state, measure, jumpToStart, jumpToEnd };
}

interface ScrollJumpButtonsProps {
  isVertical: boolean;
  isWhiteboard: boolean;
  state: ScrollEdgeState;
  onJumpStart: () => void;
  onJumpEnd: () => void;
  startTitle: string;
  endTitle: string;
}

export const ScrollJumpButtons: React.FC<ScrollJumpButtonsProps> = ({
  isVertical,
  isWhiteboard,
  state,
  onJumpStart,
  onJumpEnd,
  startTitle,
  endTitle,
}) => {
  if (!state.hasOverflow) return null;

  const btnTone = isWhiteboard
    ? 'border border-[#111827]/15 bg-[#FFFFFF]/70 text-[#111827]/75 hover:border-[#111827]/40 hover:bg-[#111827]/12 hover:text-[#111827] backdrop-blur-[2px]'
    : 'border border-[var(--border-strong)]/60 bg-[var(--bg-panel)]/65 text-[var(--text-primary)]/75 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/95 hover:text-[var(--text-primary)] backdrop-blur-[2px]';

  if (isVertical) {
    return (
      <>
        <button
          type="button"
          disabled={state.atEnd}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onJumpEnd}
          title={endTitle}
          aria-label={endTitle}
          className={`no-print absolute left-2 top-1/2 z-10 flex h-16 w-7 -translate-y-1/2 items-center justify-center transition-opacity disabled:opacity-20 ${btnTone}`}
        >
          <ChevronsLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={state.atStart}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onJumpStart}
          title={startTitle}
          aria-label={startTitle}
          className={`no-print absolute right-2 top-1/2 z-10 flex h-16 w-7 -translate-y-1/2 items-center justify-center transition-opacity disabled:opacity-20 ${btnTone}`}
        >
          <ChevronsRight className="h-4 w-4" />
        </button>
      </>
    );
  }

  return (
    <div className="no-print absolute bottom-3 right-3 z-10 flex items-center gap-1">
      <button
        type="button"
        disabled={state.atStart}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onJumpStart}
        title={startTitle}
        aria-label={startTitle}
        className={`flex h-7 w-7 items-center justify-center transition-opacity disabled:opacity-20 ${btnTone}`}
      >
        <ChevronsUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={state.atEnd}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onJumpEnd}
        title={endTitle}
        aria-label={endTitle}
        className={`flex h-7 w-7 items-center justify-center transition-opacity disabled:opacity-20 ${btnTone}`}
      >
        <ChevronsDown className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
