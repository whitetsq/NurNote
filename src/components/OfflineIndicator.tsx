import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-[calc(3.75rem+var(--safe-top))] left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl bg-amber-700 text-white px-4 py-2 text-xs font-medium shadow-lg whitespace-nowrap"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>当前离线 · 本地闪卡、错题与离线朗读仍可正常使用</span>
    </div>
  );
};
