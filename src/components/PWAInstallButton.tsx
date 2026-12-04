import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="安装护小记到手机桌面"
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
          compact
            ? 'px-3 py-2 text-xs bg-[#0E746D] text-white hover:bg-[#0B5E58]'
            : 'px-4 py-2 text-sm bg-[#0E746D] text-white hover:bg-[#0B5E58]'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{isInstallable ? '安装应用' : '添加到桌面'}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#151F24] p-6 shadow-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between gap-4">
              <h3
                id="pwa-guide-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {isIOS ? '添加到 iPhone 主屏幕' : '安装为手机桌面应用'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="关闭安装引导"
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num font-semibold text-[#0E746D] dark:text-[#4FD1C5]">1.</span>
                  <span>
                    使用 Safari 打开本页面，轻点底部工具栏的
                    <Share className="inline w-4 h-4 mx-1 -mt-0.5 text-[#0E746D] dark:text-[#4FD1C5]" />
                    <strong>分享</strong>按钮。
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num font-semibold text-[#0E746D] dark:text-[#4FD1C5]">2.</span>
                  <span>
                    向上滑动菜单，选择<strong>「添加到主屏幕」</strong>。
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num font-semibold text-[#0E746D] dark:text-[#4FD1C5]">3.</span>
                  <span>之后即可像原生 App 一样全屏打开，地铁离线也能刷闪卡。</span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num font-semibold text-[#0E746D] dark:text-[#4FD1C5]">1.</span>
                  <span>点击手机浏览器右上角或底部菜单（如 Chrome / Edge / 夸克）。</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num font-semibold text-[#0E746D] dark:text-[#4FD1C5]">2.</span>
                  <span>
                    选择<strong>「安装应用」</strong>或<strong>「添加到主屏幕」</strong>。
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-num font-semibold text-[#0E746D] dark:text-[#4FD1C5]">3.</span>
                  <span>添加到桌面后支持全屏无地址栏模式与离线复习本地闪卡。</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-xl bg-[#0E746D] text-white text-sm font-medium hover:bg-[#0B5E58] transition-colors"
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </>
  );
};
