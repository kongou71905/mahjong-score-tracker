import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Lock,
  Smartphone,
} from 'lucide-react';
import {
  ApiError,
  buildShareLink,
  testGasConnection,
  validateGasUrl,
  verifyPasscodeApi,
} from '../services/api';
import { AuthMode, StorageMode } from '../types/mahjong';
import { validateWritePasscode } from '../utils/mahjongCalc';

interface ConnectionViewProps {
  initialGasUrl: string;
  initialPasscode?: string;
  currentMode: StorageMode | null;
  currentAuthMode: AuthMode;
  hasBack: boolean;
  onBack: () => void;
  onSaveGas: (
    gasUrl: string,
    options: { authMode: AuthMode; passcode: string }
  ) => Promise<void>;
  onUseDemoMode: () => Promise<void>;
}

export const ConnectionView: React.FC<ConnectionViewProps> = ({
  initialGasUrl,
  initialPasscode = '',
  currentMode,
  currentAuthMode,
  hasBack,
  onBack,
  onSaveGas,
  onUseDemoMode,
}) => {
  const [url, setUrl] = useState(initialGasUrl);
  const [passcode, setPasscode] = useState(initialPasscode);
  const [passcodeOwnerUrl, setPasscodeOwnerUrl] = useState(
    initialPasscode ? initialGasUrl.trim() : ''
  );
  const [showPasscode, setShowPasscode] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const testRequestRef = useRef<number>(0);
  const testAbortRef = useRef<AbortController | null>(null);
  const urlRef = useRef<string>(initialGasUrl.trim());
  const copyTimerRef = useRef<number | null>(null);

  const clearCopyFeedback = () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopiedUrl(null);
  };

  useEffect(() => {
    urlRef.current = url.trim();
  }, [url]);

  useEffect(() => {
    const trimmed = initialGasUrl.trim();
    setUrl(initialGasUrl);
    urlRef.current = trimmed;
    setPasscode(initialPasscode);
    setPasscodeOwnerUrl(initialPasscode ? trimmed : '');
    clearCopyFeedback();
  }, [initialGasUrl, initialPasscode]);

  useEffect(() => {
    return () => {
      testRequestRef.current += 1;
      testAbortRef.current?.abort();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const cancelPendingTest = () => {
    testRequestRef.current += 1;
    testAbortRef.current?.abort();
    testAbortRef.current = null;
    setTesting(false);
  };

  const urlCheck = useMemo(() => {
    if (!url.trim()) return { valid: false, message: '' };
    return validateGasUrl(url);
  }, [url]);

  const handleTest = async () => {
    cancelPendingTest();
    const reqId = ++testRequestRef.current;
    const controller = new AbortController();
    testAbortRef.current = controller;
    setTestResult(null);

    const check = validateGasUrl(url);
    if (!check.valid) {
      setTestResult({
        ok: false,
        message: check.message ?? 'URL形式を確認してください。',
      });
      return;
    }

    setTesting(true);
    try {
      const res = await testGasConnection(url, controller.signal);
      if (testRequestRef.current !== reqId) return;
      const configLabel = res.writePasscodeConfigured
        ? '書き込み用パスコード: 設定済み'
        : '書き込み用パスコード: 未設定（シート側で設定してください）';
      setTestResult({
        ok: true,
        message: `接続テスト成功（APIバージョン: v${res.apiVersion} / ${configLabel}）`,
      });
    } catch (err) {
      if (testRequestRef.current !== reqId) return;
      if (err instanceof ApiError && err.isAborted) return;
      setTestResult({
        ok: false,
        message:
          err instanceof Error ? err.message : '接続テストに失敗しました。',
      });
    } finally {
      if (testRequestRef.current === reqId) {
        setTesting(false);
        testAbortRef.current = null;
      }
    }
  };

  const handleSaveGas = async () => {
    cancelPendingTest();
    const check = validateGasUrl(url);
    if (!check.valid) {
      setTestResult({
        ok: false,
        message: check.message ?? 'URL形式を確認してください。',
      });
      return;
    }

    const trimmedUrl = url.trim();
    const isPasscodeOwnedByCurrentUrl =
      passcode.length === 0 || passcodeOwnerUrl === trimmedUrl;
    if (!isPasscodeOwnedByCurrentUrl) {
      setPasscode('');
      setPasscodeOwnerUrl('');
      setTestResult({
        ok: false,
        message:
          '接続先URLが変更されたため、パスコードを再確認・再入力してください。',
      });
      return;
    }
    const trimmedPasscode = passcode;

    // パスコード入力ありの場合はクライアント形式チェック
    if (trimmedPasscode.length > 0) {
      const pcCheck = validateWritePasscode(trimmedPasscode);
      if (!pcCheck.valid) {
        setTestResult({
          ok: false,
          message:
            pcCheck.message ??
            '書き込み用パスコードは半角英数字のみ・8文字以上16文字以下で入力してください。',
        });
        return;
      }
    }

    setSaving(true);
    setTestResult(null);
    try {
      await testGasConnection(trimmedUrl);

      if (trimmedPasscode.length === 0) {
        // 空欄 → 閲覧専用モードで開始
        await onSaveGas(trimmedUrl, { authMode: 'readonly', passcode: '' });
      } else {
        // 送信直前にも URL 一致を確認（#7 案A）
        if (passcodeOwnerUrl !== trimmedUrl || urlRef.current !== trimmedUrl) {
          setTestResult({
            ok: false,
            message:
              '接続先URLが変更されたため処理を中断しました。パスコードを確認してください。',
          });
          return;
        }
        // 入力あり → GAS側で照合。不一致/未設定/ロック中は接続設定に留まる
        await verifyPasscodeApi(trimmedUrl, trimmedPasscode);
        await onSaveGas(trimmedUrl, {
          authMode: 'write',
          passcode: trimmedPasscode,
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : '接続先への保存・読み込みに失敗しました。',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLink = async () => {
    const check = validateGasUrl(url);
    if (!check.valid) return;
    const targetUrl = url.trim();
    const shareUrl = buildShareLink(targetUrl);
    clearCopyFeedback();
    try {
      await navigator.clipboard.writeText(shareUrl);
      if (urlRef.current !== targetUrl) return;
      setCopiedUrl(targetUrl);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedUrl((prev) => (prev === targetUrl ? null : prev));
      }, 2000);
    } catch {
      if (urlRef.current !== targetUrl) return;
      setTestResult({
        ok: false,
        message: `コピーに失敗しました。手動でコピーしてください: ${shareUrl}`,
      });
    }
  };

  const handleDemoStart = async () => {
    cancelPendingTest();
    setSaving(true);
    setTestResult(null);
    try {
      await onUseDemoMode();
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : '体験モードの初期化に失敗しました。',
      });
    } finally {
      setSaving(false);
    }
  };

  const currentModeLabel =
    currentMode === 'gas'
      ? currentAuthMode === 'write'
        ? 'GAS連携（書き込み可）'
        : 'GAS連携（閲覧専用）'
      : currentMode === 'demo'
        ? '体験モード（保存されません）'
        : '';

  return (
    <div className="flex flex-col gap-5">
      <div className="surface-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">接続設定</h2>
            <p
              className="mt-1 text-sm"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              データ保存先となる Google Apps Script（GAS）WebアプリのURLと、書き込み用パスコードを設定します。
            </p>
          </div>
          {currentModeLabel && (
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--color-text-muted)' }}
            >
              現在: {currentModeLabel}
            </span>
          )}
        </div>

        {/* GAS WebアプリURL */}
        <div className="mt-5">
          <label
            htmlFor="gas-url-input"
            className="block text-sm font-semibold mb-2"
          >
            GAS WebアプリURL
          </label>
          <input
            id="gas-url-input"
            type="url"
            inputMode="url"
            className="input-field"
            placeholder="https://script.google.com/macros/s/.../exec"
            value={url}
            disabled={saving}
            onChange={(e) => {
              const nextValue = e.target.value;
              const nextTrimmed = nextValue.trim();
              cancelPendingTest();
              clearCopyFeedback();
              setUrl(nextValue);
              urlRef.current = nextTrimmed;
              if (nextTrimmed !== passcodeOwnerUrl) {
                setPasscode('');
                setPasscodeOwnerUrl('');
              }
              setTestResult(null);
            }}
          />
          {url.trim() && !urlCheck.valid && urlCheck.message && (
            <p
              className="mt-2 text-xs font-medium"
              style={{ color: 'var(--color-danger)' }}
            >
              {urlCheck.message}
            </p>
          )}
        </div>

        {/* 書き込み用パスコード */}
        <div className="mt-5">
          <label
            htmlFor="write-passcode-input"
            className="flex items-center gap-1.5 text-sm font-semibold mb-2"
          >
            <Lock size={15} />
            <span>書き込み用パスコード（任意）</span>
          </label>
          <div className="relative flex items-center">
            <input
              id="write-passcode-input"
              type={showPasscode ? 'text' : 'password'}
              autoComplete="off"
              className="input-field pr-12 font-mono"
              placeholder="空欄のまま開始すると閲覧専用モード"
              value={passcode}
              disabled={saving}
              onChange={(e) => {
                const nextPasscode = e.target.value;
                setPasscode(nextPasscode);
                setPasscodeOwnerUrl(nextPasscode ? url.trim() : '');
                setTestResult(null);
              }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-icon absolute right-1"
              aria-label={
                showPasscode ? 'パスコードを隠す' : 'パスコードを表示'
              }
              onClick={() => setShowPasscode((prev) => !prev)}
            >
              {showPasscode ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          <p
            className="mt-1.5 text-xs leading-relaxed"
            style={{ color: 'var(--color-text-muted)' }}
          >
            半角英数字のみ・8〜16文字。空欄で「保存して開始」を押すと閲覧専用モードになります。一致した場合のみ登録・編集・削除が可能になります。
          </p>
        </div>

        {testResult && (
          <div
            className="mt-4 rounded-xl border p-3 text-sm font-medium"
            style={{
              backgroundColor: testResult.ok
                ? 'var(--color-accent-soft)'
                : 'var(--color-danger-soft)',
              borderColor: testResult.ok ? '#bbf7d0' : '#fecaca',
              color: testResult.ok
                ? 'var(--color-positive)'
                : 'var(--color-danger)',
            }}
          >
            {testResult.message}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={testing || saving || !url.trim()}
            onClick={handleTest}
          >
            {testing ? '確認中...' : '接続テスト'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={testing || saving || !urlCheck.valid}
            onClick={handleSaveGas}
          >
            {saving ? '接続中...' : '保存して開始'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!urlCheck.valid || saving}
            onClick={handleCopyLink}
          >
            {copiedUrl !== null && copiedUrl === url.trim() ? (
              <>
                <Check size={16} />
                <span>コピーしました</span>
              </>
            ) : (
              <>
                <Copy size={16} />
                <span>設定済みリンクをコピー</span>
              </>
            )}
          </button>
          {hasBack && (
            <button
              type="button"
              className="btn btn-ghost ml-auto"
              disabled={saving}
              onClick={() => {
                cancelPendingTest();
                onBack();
              }}
            >
              戻る
            </button>
          )}
        </div>
      </div>

      {/* 体験モード（メモリ限定・非永続） */}
      <div className="surface-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Link2 size={18} />
              <span>まずは画面や操作感を試してみたい場合</span>
            </h3>
            <p
              className="mt-1 text-sm"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              GASやスプレッドシートを用意せずに、サンプルデータで全機能を試せます。変更内容はブラウザにもシートにも保存されず、ページを閉じるとリセットされます。
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary shrink-0"
            disabled={saving}
            onClick={handleDemoStart}
          >
            体験モードで試す（保存されません）
          </button>
        </div>
      </div>

      {/* iPad Safari ホーム画面追加の運用案内 */}
      <div className="surface-card p-6">
        <h3 className="text-base font-bold flex items-center gap-2">
          <Smartphone size={18} />
          <span>iPad Safari でのご利用手順（ITP対策・ホーム画面追加）</span>
        </h3>
        <ol
          className="mt-3 list-decimal pl-5 space-y-1.5 text-sm leading-relaxed"
          style={{ color: 'var(--color-text-secondary)' }}
        >
          <li>
            通常のSafariと「ホーム画面に追加」したアプリでは保存領域（localStorage）が別々に管理されます。
          </li>
          <li>
            「保存して開始」を押すと、リロードなしでアドレスバーに{' '}
            <code className="font-mono text-xs">?gasUrl=...</code>{' '}
            が自動付与されます（セキュリティ上、書き込み用パスコードはURLに含めません）。通常のSafariでそのまま「ホーム画面に追加」を実行してください。
          </li>
          <li>
            7日間以上アプリを開かずSafariの保存情報が消去された場合も、設定済みリンクまたはホーム画面アイコンから接続先URLは自動復元されます。書き込み操作を行う場合はパスコードを再入力してください。
          </li>
        </ol>
      </div>
    </div>
  );
};
