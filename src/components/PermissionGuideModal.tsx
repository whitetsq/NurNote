import React from 'react';
import { Bell, Camera, FolderOpen, ShieldCheck, X } from 'lucide-react';

export const PERMISSION_GUIDE_SEEN_KEY = 'nurnote_permission_guide_seen_v1';

export function hasSeenPermissionGuide(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(PERMISSION_GUIDE_SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

export function markPermissionGuideSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PERMISSION_GUIDE_SEEN_KEY, '1');
  } catch {
    // Ignore storage error gracefully
  }
}

interface PermissionGuideModalProps {
  isFirstRun?: boolean;
  onClose: () => void;
}

const PERMISSION_ITEMS = [
  {
    icon: Camera,
    title: '拍照识题',
    usage: '仅在点击「拍照识题」后打开系统相机或选择器。安卓安装版无需向护小记授予相机权限。',
  },
  {
    icon: FolderOpen,
    title: '照片与文件选择',
    usage: '选择已有题目截图、讲义图片或笔记文档。直接调用系统相册与文件选择器，无需申请全部存储空间权限。',
  },
  {
    icon: Bell,
    title: '通知权限（可选）',
    usage: '仅在设置中点击「允许通知」时申请。应用内版本提示不需要通知授权，目前不会发送定时提醒。',
  },
];

export const PermissionGuideModal: React.FC<PermissionGuideModalProps> = ({
  isFirstRun = false,
  onClose,
}) => {
  const handleDismiss = () => {
    markPermissionGuideSeen();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="permission-guide-title"
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 modal-safe-backdrop"
    >
      <div className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 sheet-safe-bottom sm:pb-6 space-y-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EEF5F4] dark:bg-[#132629] text-[#0E746D] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="permission-guide-title"
                className="text-base font-bold text-slate-900 dark:text-slate-50"
              >
                护小记使用权限说明
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                仅说明用途，不会在此直接申请系统权限
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="关闭权限说明"
            className="min-h-[40px] min-w-[40px] -mr-1 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {PERMISSION_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl bg-[#F6F9F9] dark:bg-[#0E161A] border border-slate-200/70 dark:border-slate-800 p-3.5 flex items-start gap-3"
              >
                <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#131C21] text-[#0E746D] dark:text-[#5EEAD4] border border-slate-200/70 dark:border-slate-800 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.usage}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          所有权限均按实际功能需要再弹出系统授权，拒绝后不会反复打扰，你可以随时在「设置」中重新查看或管理。
        </p>

        <div className="flex items-center gap-2.5 pt-1">
          {isFirstRun && (
            <button
              type="button"
              onClick={handleDismiss}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              跳过
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58]"
          >
            {isFirstRun ? '我知道了，开始备考' : '我知道了'}
          </button>
        </div>
      </div>
    </div>
  );
};
