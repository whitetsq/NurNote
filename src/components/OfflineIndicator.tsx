import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(4.75rem+var(--safe-bottom))] lg:bottom-5 left-1/2 -translate-x-1/2 z-40 pointer-events-none flex items-center gap-2 rounded-xl bg-amber-800/95 text-white px-3.5 py-2 text-xs font-medium shadow-lg max-w-[calc(100vw-2rem)]"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">当前离线 · 本地闪卡、错题与反馈导出可正常使用</span>
    </div>
  );
};
