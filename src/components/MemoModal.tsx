import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { getMemoHalfWidthLength, validateMemo } from '../utils/mahjongCalc';

interface MemoModalProps {
  open: boolean;
  value: string;
  readOnly?: boolean;
  onSave: (nextMemo: string) => void;
  onClose: () => void;
}

export const MemoModal: React.FC<MemoModalProps> = ({
  open,
  value,
  readOnly = false,
  onSave,
  onClose,
}) => {
  const [text, setText] = useState<string>(value);
  const [error, setError] = useState<string>('');
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setText(value);
      setError('');
    }
  }, [open, value]);

  useDialogFocusTrap(open, dialogRef, onClose);

  if (!open) return null;

  const halfLen = getMemoHalfWidthLength(text);
  const isOverLimit = halfLen > APP_CONFIG.memoMaxHalfWidth;

  const handleOk = () => {
    const validationErr = validateMemo(text);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    onSave(text);
  };

  const handleClear = () => {
    setText('');
    setError('');
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(26, 27, 25, 0.5)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="memo-modal-title"
      onClick={onClose}
    >
      <div
        className="surface-card w-full max-w-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <div>
            <h3 id="memo-modal-title" className="text-lg font-bold">
              メモ
            </h3>
            <p
              className="text-xs mt-0.5"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              チョンボや役満などの記録用
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="閉じる"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-5">
          {readOnly ? (
            <div
              className="rounded-xl border p-4 min-h-[120px] text-sm leading-relaxed whitespace-pre-wrap break-words"
              style={{
                backgroundColor: 'var(--color-surface-subtle)',
                borderColor: 'var(--color-border)',
                color: value.trim()
                  ? 'var(--color-text)'
                  : 'var(--color-text-muted)',
              }}
            >
              {value.trim() ? value : 'メモはありません。'}
            </div>
          ) : (
            <div>
              <textarea
                className="input-field leading-relaxed resize-y"
                rows={5}
                value={text}
                placeholder="チョンボや役満などの記録を入力"
                aria-label="セッションメモ"
                onChange={(e) => {
                  setText(e.target.value);
                  if (error) setError('');
                }}
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span style={{ color: 'var(--color-text-muted)' }}>
                  全角100文字／半角200文字以内（改行は半角2文字換算）
                </span>
                <span
                  className="font-semibold tabular-nums"
                  style={{
                    color: isOverLimit
                      ? 'var(--color-danger)'
                      : 'var(--color-text-secondary)',
                  }}
                >
                  半角換算 {halfLen} / {APP_CONFIG.memoMaxHalfWidth}
                </span>
              </div>
              {error && (
                <p
                  className="mt-2 text-xs font-medium"
                  style={{ color: 'var(--color-danger)' }}
                >
                  {error}
                </p>
              )}
            </div>
          )}
        </div>

        <div
          className="px-5 py-3.5 border-t flex flex-wrap items-center justify-end gap-2.5"
          style={{ borderColor: 'var(--color-border)' }}
        >
          {readOnly ? (
            <button type="button" className="btn btn-primary" onClick={onClose}>
              閉じる
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary mr-auto"
                onClick={handleClear}
              >
                クリア
              </button>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                キャンセル
              </button>
              <button type="button" className="btn btn-primary" onClick={handleOk}>
                OK
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
