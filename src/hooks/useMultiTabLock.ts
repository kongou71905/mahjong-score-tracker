import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';

const LS_ACTIVE_TAB_LOCK = 'mj_active_tab_lock';
const CHANNEL_NAME = 'mj_mahjong_tab_lock';

interface LockRecord {
  tabId: string;
  updatedAt: number;
}

type LockMessage =
  | { type: 'heartbeat'; tabId: string; updatedAt: number }
  | { type: 'takeover'; tabId: string; updatedAt: number }
  | { type: 'release'; tabId: string };

function generateTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readLockRecord(): LockRecord | null {
  try {
    const raw = localStorage.getItem(LS_ACTIVE_TAB_LOCK);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LockRecord>;
    if (
      typeof parsed.tabId === 'string' &&
      parsed.tabId.trim() !== '' &&
      typeof parsed.updatedAt === 'number' &&
      Number.isFinite(parsed.updatedAt)
    ) {
      return { tabId: parsed.tabId, updatedAt: parsed.updatedAt };
    }
    return null;
  } catch {
    return null;
  }
}

function writeLockRecord(record: LockRecord): void {
  try {
    localStorage.setItem(LS_ACTIVE_TAB_LOCK, JSON.stringify(record));
  } catch {
    // Ignore storage errors (fail open so app remains usable)
  }
}

function isOtherLockActive(record: LockRecord | null, myTabId: string): boolean {
  if (!record || record.tabId === myTabId) return false;
  return Date.now() - record.updatedAt < APP_CONFIG.tabLockStaleMs;
}

/**
 * 同一ブラウザ内の複数タブ同時起動を検知・排他するフック。
 * BroadcastChannel + localStorage ハートビート（2秒間隔 / 6秒で失効判定）を使用。
 */
export function useMultiTabLock(): {
  isLocked: boolean;
  takeOver: () => void;
} {
  const tabIdRef = useRef<string>(generateTabId());
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [isLocked, setIsLocked] = useState<boolean>(false);

  const claimLock = useCallback((notifyTakeover: boolean) => {
    const now = Date.now();
    const myTabId = tabIdRef.current;
    writeLockRecord({ tabId: myTabId, updatedAt: now });
    setIsLocked(false);
    try {
      channelRef.current?.postMessage({
        type: notifyTakeover ? 'takeover' : 'heartbeat',
        tabId: myTabId,
        updatedAt: now,
      } satisfies LockMessage);
    } catch {
      // Ignore closed channel
    }
  }, []);

  const takeOver = useCallback(() => {
    claimLock(true);
  }, [claimLock]);

  useEffect(() => {
    const myTabId = tabIdRef.current;
    let locked = false;

    const existing = readLockRecord();
    if (isOtherLockActive(existing, myTabId)) {
      locked = true;
      setIsLocked(true);
    } else {
      locked = false;
      claimLock(false);
    }

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channelRef.current = channel;
        channel.onmessage = (event: MessageEvent<LockMessage>) => {
          const msg = event.data;
          if (!msg || typeof msg !== 'object' || msg.tabId === myTabId) {
            return;
          }
          if (msg.type === 'takeover') {
            locked = true;
            setIsLocked(true);
          } else if (msg.type === 'heartbeat') {
            if (!locked) {
              // 既にこちらがアクティブなら既存レコードを確認して新しい方・先行側を尊重
              const rec = readLockRecord();
              if (rec && rec.tabId === msg.tabId) {
                locked = true;
                setIsLocked(true);
              }
            }
          } else if (msg.type === 'release') {
            const rec = readLockRecord();
            if (!rec || rec.tabId === msg.tabId || !isOtherLockActive(rec, myTabId)) {
              // 自動奪取は行わず、次回ハートビートまたは操作時に委ねる
              setIsLocked(false);
              locked = false;
              claimLock(false);
            }
          }
        };
      } catch {
        channelRef.current = null;
      }
    }

    const heartbeatTimer = window.setInterval(() => {
      const rec = readLockRecord();
      if (locked) {
        if (!isOtherLockActive(rec, myTabId)) {
          // 別タブが閉じられてロック失効 → 自動的に復帰
          locked = false;
          claimLock(false);
        }
        return;
      }
      if (isOtherLockActive(rec, myTabId)) {
        locked = true;
        setIsLocked(true);
        return;
      }
      claimLock(false);
    }, APP_CONFIG.tabLockHeartbeatMs);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== LS_ACTIVE_TAB_LOCK) return;
      const rec = readLockRecord();
      if (isOtherLockActive(rec, myTabId)) {
        locked = true;
        setIsLocked(true);
      } else if (!rec && locked) {
        locked = false;
        claimLock(false);
      }
    };

    const releaseIfOwner = () => {
      const rec = readLockRecord();
      if (rec && rec.tabId === myTabId) {
        try {
          localStorage.removeItem(LS_ACTIVE_TAB_LOCK);
        } catch {
          // Ignore cleanup errors
        }
        try {
          channelRef.current?.postMessage({
            type: 'release',
            tabId: myTabId,
          } satisfies LockMessage);
        } catch {
          // Ignore closed channel
        }
      }
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('pagehide', releaseIfOwner);
    window.addEventListener('beforeunload', releaseIfOwner);

    return () => {
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pagehide', releaseIfOwner);
      window.removeEventListener('beforeunload', releaseIfOwner);
      releaseIfOwner();
      try {
        channel?.close();
      } catch {
        // Ignore close errors
      }
      channelRef.current = null;
    };
  }, [claimLock]);

  return { isLocked, takeOver };
}
