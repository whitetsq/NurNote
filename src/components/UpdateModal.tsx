import React from 'react';
import { ArrowUpCircle, ExternalLink, X } from 'lucide-react';
import type { ReleaseCheckInfo } from '../utils/appUpdate';
import { openExternalReleaseUrl } from '../utils/nativeBridge';

interface UpdateModalProps {
  currentVersion: string;
  release: ReleaseCheckInfo;
  onSkip: (version: string) => void;
  onClose: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  currentVersion,
  release,
  onSkip,
  onClose,
}) => {
  const handleDownload = () => {
    openExternalReleaseUrl(release.releaseUrl);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 modal-safe-backdrop"
    >
      <div className="w-full sm:max-w-md max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131C21] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 sheet-safe-bottom sm:pb-6 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EEF5F4] dark:bg-[#132629] text-[#0E746D] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
              <ArrowUpCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="update-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-50"
              >
                发现新版本 {release.tagName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                当前 v{currentVersion.replace(/^v/i, '')} → 最新 v{release.latestVersion}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭更新提示"
            className="min-h-[40px] min-w-[40px] -mr-1 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-slate-50 dark:bg-[#0E161A] border border-slate-200/70 dark:border-slate-800 p-4 space-y-1.5">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">更新说明</p>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line max-h-44 overflow-y-auto">
            {release.releaseNotes || '包含体验修复与稳定性提升，推荐升级至最新正式版。'}
          </p>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          点击下方按钮将打开官方 GitHub Release 页面供你手动下载安装包；下载完成后在系统通知栏或文件管理中点击覆盖安装即可，不会静默下载安装。
        </p>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleDownload}
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#0E746D] text-white text-sm font-semibold hover:bg-[#0B5E58] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span>前往官方页面下载</span>
            <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onSkip(release.latestVersion)}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            跳过此版本
          </button>
        </div>
      </div>
    </div>
  );
};
