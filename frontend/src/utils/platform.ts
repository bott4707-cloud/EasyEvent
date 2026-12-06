export type MobileRuntimePlatform =
  | "android-native"
  | "ios-native"
  | "android-pwa"
  | "ios-pwa"
  | "android-web"
  | "ios-web"
  | "desktop-web";

const DEFAULT_PRODUCTION_API_URL = "https://easyevent-h4tx.onrender.com";

/**
 * Detects whether the frontend is executing inside a native mobile container
 * such as Capacitor (Android https://localhost / iOS capacitor://localhost) or WebView.
 */
export function isNativeMobileContainer(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as Window & {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  if (win.Capacitor?.isNativePlatform?.()) {
    return true;
  }
  const proto = window.location?.protocol || "";
  if (proto === "capacitor:" || proto === "ionic:" || proto === "app:" || proto === "file:") {
    return true;
  }
  // Capacitor Android defaults to https://localhost (without a Vite dev port)
  return (
    window.location?.hostname === "localhost" &&
    proto === "https:" &&
    !window.location?.port
  );
}

/**
 * Classifies Android, iOS, PWA standalone, and desktop runtime environments.
 */
export function detectRuntimePlatform(): MobileRuntimePlatform {
  if (typeof window === "undefined") return "desktop-web";
  const ua = window.navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);

  const win = window as Window & {
    Capacitor?: { getPlatform?: () => string };
  };
  const capPlatform = win.Capacitor?.getPlatform?.();
  if (capPlatform === "ios") return "ios-native";
  if (capPlatform === "android") return "android-native";

  if (isNativeMobileContainer()) {
    return isIos ? "ios-native" : "android-native";
  }

  const standalone =
    Boolean(window.matchMedia?.("(display-mode: standalone)").matches) ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

  if (isIos) return standalone ? "ios-pwa" : "ios-web";
  if (isAndroid) return standalone ? "android-pwa" : "android-web";
  return "desktop-web";
}

/**
 * Resolves the active backend API base URL cleanly across Web, PWA, Android APK, and iOS IPA.
 */
export function resolveApiBaseUrl(configuredViteApiUrl?: string): string {
  const configured = configuredViteApiUrl?.trim().replace(/\/$/, "");
  if (configured) return configured;

  if (isNativeMobileContainer()) {
    return DEFAULT_PRODUCTION_API_URL;
  }

  return "";
}
