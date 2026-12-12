export interface SafeAreaInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface NurNoteNativeInterface {
  saveJson?: (filename: string, json: string) => void;
  getInsetsJson?: () => string;
  setDarkTheme?: (isDark: boolean) => void;
  getAppVersion?: () => string;
  openExternalUrl?: (url: string) => void;
  requestNotificationPermission?: () => void;
  getNotificationPermissionState?: () => string;
}

interface CapacitorStatusBarPlugin {
  setOverlaysWebView?: (opts: { overlay: boolean }) => Promise<void>;
  setStyle?: (opts: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }) => Promise<void>;
  setBackgroundColor?: (opts: { color: string }) => Promise<void>;
}

interface CapacitorWindow extends Window {
  NurNoteNative?: NurNoteNativeInterface;
  __NURNOTE_INSETS__?: SafeAreaInsets;
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      StatusBar?: CapacitorStatusBarPlugin;
    };
  };
}

function getWin(): CapacitorWindow | null {
  return typeof window !== 'undefined' ? (window as CapacitorWindow) : null;
}

export function isNativeAndroidApp(): boolean {
  const win = getWin();
  if (!win) return false;
  if (win.NurNoteNative) return true;
  const cap = win.Capacitor;
  if (cap?.isNativePlatform?.()) {
    return (cap.getPlatform?.() ?? '').toLowerCase() === 'android';
  }
  return false;
}

export function getCurrentAppVersion(): string {
  const win = getWin();
  const nativeVer = win?.NurNoteNative?.getAppVersion?.();
  if (nativeVer && nativeVer.trim()) {
    return nativeVer.trim();
  }
  const envVer =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_APP_VERSION as string | undefined)
      : undefined;
  return (envVer && envVer.trim()) || '2.0.0';
}

export function applyNativeSafeAreaInsets(insets: Partial<SafeAreaInsets>): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const clamp = (val: unknown) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0 || n > 160) return 0;
    return Math.round(n * 100) / 100;
  };
  root.style.setProperty('--native-safe-top', `${clamp(insets.top)}px`);
  root.style.setProperty('--native-safe-bottom', `${clamp(insets.bottom)}px`);
  root.style.setProperty('--native-safe-left', `${clamp(insets.left)}px`);
  root.style.setProperty('--native-safe-right', `${clamp(insets.right)}px`);
}

export function initNativeSafeArea(): () => void {
  const win = getWin();
  if (!win) return () => {};

  const applyCurrent = () => {
    if (win.__NURNOTE_INSETS__) {
      applyNativeSafeAreaInsets(win.__NURNOTE_INSETS__);
      return;
    }
    const raw = win.NurNoteNative?.getInsetsJson?.();
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<SafeAreaInsets>;
        applyNativeSafeAreaInsets(parsed);
      } catch {
        // Ignore malformed bridge JSON
      }
    }
  };

  applyCurrent();

  const onNativeInsets = (ev: Event) => {
    const detail = (ev as CustomEvent<Partial<SafeAreaInsets>>).detail;
    if (detail) {
      applyNativeSafeAreaInsets(detail);
    } else {
      applyCurrent();
    }
  };

  win.addEventListener('nurnote:insets', onNativeInsets);
  return () => {
    win.removeEventListener('nurnote:insets', onNativeInsets);
  };
}

export function syncSystemBarsTheme(isDark: boolean): void {
  const win = getWin();
  if (!win) return;

  // 1. Update Web/PWA browser theme-color
  const themeMeta = document.getElementById('theme-color-meta') as HTMLMetaElement | null;
  if (themeMeta) {
    themeMeta.content = isDark ? '#111A1F' : '#FFFFFF';
  }

  // 2. Native Android WindowInsetsControllerCompat bridge (Android 10-15+)
  try {
    win.NurNoteNative?.setDarkTheme?.(isDark);
  } catch {
    // Non-native fallback
  }

  // 3. Capacitor StatusBar plugin (when present in native shell)
  const statusBar = win.Capacitor?.Plugins?.StatusBar;
  if (statusBar) {
    statusBar.setOverlaysWebView?.({ overlay: true }).catch(() => {});
    // In Capacitor StatusBar: Style.Dark = light icons for dark backgrounds; Style.Light = dark icons for light backgrounds
    statusBar.setStyle?.({ style: isDark ? 'DARK' : 'LIGHT' }).catch(() => {});
  }
}

const trialMode = import.meta.env?.MODE === 'private';
const folderId = import.meta.env?.VITE_TRIAL_FOLDER_ID;
export const trialFolderUrl = trialMode && folderId && /^[a-zA-Z0-9_-]{10,100}$/.test(folderId)
  ? 'https://drive.google.com/drive/folders/' + folderId : '';

export function openExternalReleaseUrl(url: string): boolean {
  if (trialMode ? !trialFolderUrl || url !== trialFolderUrl : !url.startsWith('https://github.com/')) {
    return false;
  }
  const win = getWin();
  if (!win) return false;
  if (win.NurNoteNative?.openExternalUrl) {
    try {
      win.NurNoteNative.openExternalUrl(url);
      return true;
    } catch {
      // Fallback below
    }
  }
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}

export type NotificationPermStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

export function getNotificationPermissionStatus(): NotificationPermStatus {
  const win = getWin();
  if (!win) return 'unsupported';
  const nativeState = win.NurNoteNative?.getNotificationPermissionState?.();
  if (nativeState === 'granted' || nativeState === 'denied' || nativeState === 'prompt') {
    return nativeState;
  }
  if (typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'prompt';
}

export async function requestNotificationPermissionOnDemand(): Promise<NotificationPermStatus> {
  const win = getWin();
  if (!win) return 'unsupported';

  if (win.NurNoteNative?.requestNotificationPermission) {
    return new Promise<NotificationPermStatus>((resolve) => {
      const onResult = (ev: Event) => {
        win.removeEventListener('nurnote:notification-permission', onResult);
        const state = (ev as CustomEvent<{ state?: NotificationPermStatus }>).detail?.state;
        resolve(state ?? getNotificationPermissionStatus());
      };
      win.addEventListener('nurnote:notification-permission', onResult);
      win.NurNoteNative?.requestNotificationPermission?.();
      setTimeout(() => {
        win.removeEventListener('nurnote:notification-permission', onResult);
        resolve(getNotificationPermissionStatus());
      }, 15000);
    });
  }

  if (typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'prompt';
  } catch {
    return 'denied';
  }
}

let savingJson = false;

export async function saveJsonDocument(json: string, filename: string): Promise<string> {
  const bridge = getWin()?.NurNoteNative;
  if (isNativeAndroidApp()) {
    if (!bridge?.saveJson || savingJson) throw new Error('文件保存暂不可用');
    savingJson = true;
    try {
      return await new Promise<string>((resolve, reject) => {
        const done = (event: Event) => {
          const status = (event as CustomEvent).detail;
          if (status === 'saved') resolve('文件已保存到所选位置。');
          else if (status === 'cancelled') resolve('已取消保存。');
          else reject(new Error('保存失败'));
        };
        window.addEventListener('nurnote:json-save', done, { once: true });
        try {
          bridge.saveJson!(filename, json);
        } catch (error) {
          window.removeEventListener('nurnote:json-save', done);
          reject(error);
        }
      });
    } finally {
      savingJson = false;
    }
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    return '已请求下载，请在浏览器下载记录中确认。';
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
