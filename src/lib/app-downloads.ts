export type DevicePlatform = "windows" | "android" | "ios" | "macos" | "other";

export interface AppDownloadConfig {
  windowsExeUrl: string;
  androidApkUrl: string;
  iosTestFlightUrl: string;
  releasesPageUrl: string;
}

const DEFAULT_GITHUB_REPO = "lionels-kayden/kayden-base";

export function detectDevicePlatform(): DevicePlatform {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return "other";
  }

  const ua = navigator.userAgent || "";
  const isIPadOS =
    /Macintosh/i.test(ua) &&
    typeof navigator.maxTouchPoints === "number" &&
    navigator.maxTouchPoints > 1;

  if (/iPhone|iPad|iPod/i.test(ua) || isIPadOS) {
    return "ios";
  }
  if (/Android/i.test(ua)) {
    return "android";
  }
  if (/Windows/i.test(ua)) {
    return "windows";
  }
  if (/Macintosh|Mac OS X/i.test(ua)) {
    return "macos";
  }
  return "other";
}

export function getAppDownloadConfig(): AppDownloadConfig {
  return {
    windowsExeUrl:
      process.env.NEXT_PUBLIC_WINDOWS_EXE_URL?.trim() ||
      `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/Kayden-Base-Windows-Setup.exe`,
    androidApkUrl:
      process.env.NEXT_PUBLIC_ANDROID_APK_URL?.trim() ||
      `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/Kayden-Base-Android.apk`,
    iosTestFlightUrl: process.env.NEXT_PUBLIC_IOS_TESTFLIGHT_URL?.trim() || "",
    releasesPageUrl: `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest`,
  };
}
