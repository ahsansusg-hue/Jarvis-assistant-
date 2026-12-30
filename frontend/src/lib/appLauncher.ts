export type LaunchStatus = "ok" | "denied" | "error";

export interface LaunchResult {
  status: LaunchStatus;
  detail: string;
}

export interface AppLaunchRequest {
  app: string;
  role: "desktop" | "mobile" | "other";
  platform: string;
  allowed: boolean;
  allowlistedTargets?: string[];
}

export interface AppLaunchAdapter {
  launch(request: AppLaunchRequest): LaunchResult;
}

const ANDROID_INTENT_SCHEMES: Record<string, string> = {
  youtube: "intent://www.youtube.com/#Intent;scheme=https;package=com.google.android.youtube;end",
  spotify: "intent://open.spotify.com/#Intent;scheme=https;package=com.spotify.music;end",
  chrome: "intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.APP_BROWSER;end",
  maps: "intent://maps.google.com/#Intent;scheme=https;package=com.google.android.apps.maps;end",
  calendar: "intent://calendar/#Intent;action=android.intent.action.MAIN;category=android.intent.category.APP_CALENDAR;end",
  camera: "intent://#Intent;action=android.media.action.STILL_IMAGE_CAMERA;end",
  settings: "intent://#Intent;action=android.settings.SETTINGS;end",
  github: "https://github.com",
};

function isAndroidUserAgent(platform: string): boolean {
  if (/android/i.test(platform)) return true;
  if (typeof navigator !== "undefined" && /android/i.test(navigator.userAgent)) {
    return true;
  }
  return false;
}

/**
 * Browser-safe launch adapter with explicit error ACKs when browser sandboxing
 * prevents silent launching. Desktop host launches execute on the Python bridge;
 * mobile browsers attempt Android Intent / deep-link fallback only when mapped.
 */
export const browserAppLaunchAdapter: AppLaunchAdapter = {
  launch({ app, role, platform, allowed, allowlistedTargets }): LaunchResult {
    const clean = app.trim();
    if (!clean) {
      return { status: "error", detail: "Empty application target." };
    }
    if (!allowed) {
      return {
        status: "denied",
        detail: "Action 'open_app' is disabled in this device's allowlist.",
      };
    }

    if (
      Array.isArray(allowlistedTargets) &&
      allowlistedTargets.length > 0 &&
      !allowlistedTargets.some((t) => t.toLowerCase() === clean.toLowerCase())
    ) {
      return {
        status: "denied",
        detail: `Target '${clean}' is not in desktop allowlist.`,
      };
    }

    // Android Intent / deep-link fallback hook
    if (role === "mobile" || isAndroidUserAgent(platform)) {
      const key = clean.toLowerCase();
      const deepLink = /^https?:\/\/|^[a-z][a-z0-9+.-]*:\/\//i.test(clean)
        ? clean
        : ANDROID_INTENT_SCHEMES[key];

      if (!deepLink) {
        return {
          status: "error",
          detail: `No Android intent/deep-link mapped for '${clean}'; browser sandbox blocks silent launch.`,
        };
      }

      if (typeof window === "undefined") {
        return {
          status: "error",
          detail: "Browser context unavailable for deep-link launch.",
        };
      }

      try {
        const opened = window.open(deepLink, "_blank", "noopener,noreferrer");
        if (!opened) {
          return {
            status: "error",
            detail: `Browser sandbox blocked popup/intent launch for '${clean}'. Tap locally or allow popups.`,
          };
        }
        return {
          status: "ok",
          detail: `Triggered deep-link/intent handoff for '${clean}' (OS confirmation may be required).`,
        };
      } catch (err) {
        return {
          status: "error",
          detail: `Intent launch failed for '${clean}': ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    // Desktop browser cannot silently spawn local executables outside the bridge host.
    return {
      status: "error",
      detail: `Browser sandbox blocks silent desktop launch for '${clean}'. Target the bridge host peer instead.`,
    };
  },
};
