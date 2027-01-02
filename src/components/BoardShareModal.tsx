import { useEffect, useState } from 'react';
import { Check, Copy, Download, RefreshCw, Share2, X } from 'lucide-react';
import type { PublicBoardResponse } from '../shared/types.ts';
import {
  generateShareableBoardImage,
  type GeneratedBoardImage,
} from '../lib/boardImageGenerator.ts';

interface BoardShareModalProps {
  board: PublicBoardResponse;
  open: boolean;
  onClose: () => void;
}

export function BoardShareModal({ board, open, onClose }: BoardShareModalProps) {
  const [generated, setGenerated] = useState<GeneratedBoardImage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [regenTick, setRegenTick] = useState(0);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setLoading(true);
    setError(null);
    setCopied(false);
    setShareNote(null);

    generateShareableBoardImage(board)
      .then((result) => {
        if (!cancelled) {
          setGenerated(result);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not generate board image.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, board, regenTick]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const canNativeShare = (() => {
    if (!generated || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      return false;
    }
    if (typeof navigator.canShare === 'function' && typeof File !== 'undefined') {
      try {
        const testFile = new File([generated.blob], generated.filename, { type: 'image/png' });
        return navigator.canShare({ files: [testFile] });
      } catch {
        return false;
      }
    }
    return false;
  })();

  const canCopyImage =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.clipboard?.write) &&
    typeof ClipboardItem !== 'undefined';

  async function handleNativeShare() {
    if (!generated) return;
    setShareNote(null);
    try {
      const file = new File([generated.blob], generated.filename, { type: 'image/png' });
      await navigator.share({
        title: `${board.config.orgName} Super Bowl Squares`,
        text: `${board.stats.squaresRemaining} of 100 squares open · Venmo ${board.config.venmoHandle}`,
        files: [file],
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setShareNote('Use Download PNG below to save and share this image.');
    }
  }

  async function handleCopyImage() {
    if (!generated || !canCopyImage) return;
    setShareNote(null);
    try {
      const item = new ClipboardItem({ 'image/png': generated.blob });
      await navigator.clipboard.write([item]);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setShareNote('Clipboard copy is blocked here — tap Download PNG instead.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-board-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[92vh] rounded-2xl bg-surface border border-hairline shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-hairline flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="share-board-modal-title"
              className="font-display text-base sm:text-lg font-bold text-ink truncate"
            >
              Shareable Board Image
            </h2>
            <p className="text-xs text-ink-muted">
              Includes all {board.stats.squaresSold} recorded squares, payouts, Venmo {board.config.venmoHandle}, and QR code.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[38px] min-w-[38px] rounded-lg border border-hairline bg-chalk hover:bg-surface-alt text-ink-muted hover:text-ink inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Preview Area */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-chalk/70 flex flex-col items-center justify-center">
          {loading ? (
            <div className="w-full max-w-md aspect-[1200/1520] rounded-xl bg-surface border border-hairline animate-pulse flex flex-col items-center justify-center gap-2 text-xs text-ink-muted">
              <RefreshCw className="w-5 h-5 animate-spin text-field-800 dark:text-field-300" aria-hidden="true" />
              <span>Rendering board image…</span>
            </div>
          ) : error ? (
            <div className="w-full max-w-md rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-4 text-center space-y-3">
              <p className="text-sm text-red-900 dark:text-red-200">{error}</p>
              <button
                type="button"
                onClick={() => setRegenTick((t) => t + 1)}
                className="min-h-[40px] px-4 rounded-lg bg-field-800 text-white text-xs font-semibold hover:bg-field-900 cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          ) : generated ? (
            <img
              src={generated.dataUrl}
              alt={`${board.config.orgName} Super Bowl Squares board with recorded supporter names and Venmo QR code`}
              className="w-full max-w-md h-auto rounded-xl shadow-lg border border-hairline"
            />
          ) : null}

          {shareNote && (
            <p className="mt-3 text-xs text-ink-muted text-center">{shareNote}</p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3 border-t border-hairline bg-surface flex flex-wrap items-center justify-end gap-2 shrink-0">
          {canNativeShare && generated && (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="min-h-[44px] flex-1 sm:flex-none px-4 rounded-xl bg-field-800 hover:bg-field-900 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Share2 className="w-4 h-4" aria-hidden="true" />
              <span>Share Image</span>
            </button>
          )}

          {generated && (
            <a
              href={generated.dataUrl}
              download={generated.filename}
              className={`min-h-[44px] flex-1 sm:flex-none px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                canNativeShare
                  ? 'border border-hairline bg-chalk hover:bg-surface-alt text-ink'
                  : 'bg-field-800 hover:bg-field-900 text-white'
              }`}
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Download PNG</span>
            </a>
          )}

          {canCopyImage && generated && (
            <button
              type="button"
              onClick={() => void handleCopyImage()}
              className="min-h-[44px] px-4 rounded-xl border border-hairline bg-chalk hover:bg-surface-alt text-ink text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-field-800 dark:text-field-300" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>Copy Image</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
