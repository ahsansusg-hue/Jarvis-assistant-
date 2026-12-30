import { normalizeAppName } from "@/lib/targetParser";

export type LaunchStatus = "ok" | "denied" | "error";

export interface LaunchResult {
  status: LaunchStatus;
  detail: string;
  fallbackUrl?: string;
  fallbackLabel?: string;
  blocked?: boolean;
  toastText?: string;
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

interface MobileAppMapping {
  deepLink: string;
  intentUrl: string;
  fallbackUrl: string;
  label: string;
  browserBlockedMessage?: string;
}

const MOBILE_APP_LINKS: Record<string, MobileAppMapping> = {
  youtube: {
    deepLink: "vnd.youtube://",
    intentUrl:
      "intent://www.youtube.com/#Intent;scheme=https;package=com.google.android.youtube;end",
    fallbackUrl: "https://www.youtube.com",
    label: "OPEN YOUTUBE",
  },
  whatsapp: {
    deepLink: "whatsapp://send",
    intentUrl: "intent://#Intent;package=com.whatsapp;end",
    fallbackUrl: "intent://#Intent;package=com.whatsapp;end",
    label: "OPEN WHATSAPP",
  },
  chrome: {
    deepLink: "googlechrome://",
    intentUrl: "intent://#Intent;package=com.android.chrome;end",
    fallbackUrl: "intent://#Intent;package=com.android.chrome;end",
    label: "OPEN CHROME",
  },
  spotify: {
    deepLink: "spotify://",
    intentUrl: "intent://#Intent;package=com.spotify.music;end",
    fallbackUrl: "https://open.spotify.com",
    label: "OPEN SPOTIFY",
  },
  instagram: {
    deepLink: "instagram://app",
    intentUrl: "intent://#Intent;package=com.instagram.android;end",
    fallbackUrl: "https://www.instagram.com",
    label: "OPEN INSTAGRAM",
  },
  telegram: {
    deepLink: "tg://",
    intentUrl: "intent://#Intent;package=org.telegram.messenger;end",
    fallbackUrl: "https://web.telegram.org",
    label: "OPEN TELEGRAM",
  },
  maps: {
    deepLink: "geo:0,0",
    intentUrl: "intent://#Intent;package=com.google.android.apps.maps;end",
    fallbackUrl: "https://maps.google.com",
    label: "OPEN MAPS",
  },
  discord: {
    deepLink: "discord://",
    intentUrl: "intent://#Intent;package=com.discord;end",
    fallbackUrl: "https://discord.com/app",
    label: "OPEN DISCORD",
  },
  google: {
    deepLink: "googlechrome://",
    intentUrl: "https://www.google.com",
    fallbackUrl: "https://www.google.com",
    label: "OPEN GOOGLE",
  },
  github: {
    deepLink: "https://github.com",
    intentUrl: "https://github.com",
    fallbackUrl: "https://github.com",
    label: "OPEN GITHUB",
  },
  phone: {
    deepLink: "tel:",
    intentUrl: "tel:",
    fallbackUrl: "tel:",
    label: "OPEN DIALER",
  },
  dialer: {
    deepLink: "tel:",
    intentUrl: "tel:",
    fallbackUrl: "tel:",
    label: "OPEN DIALER",
  },
  calendar: {
    deepLink:
      "intent://calendar/#Intent;action=android.intent.action.MAIN;category=android.intent.category.APP_CALENDAR;end",
    intentUrl:
      "intent://calendar/#Intent;action=android.intent.action.MAIN;category=android.intent.category.APP_CALENDAR;end",
    fallbackUrl: "https://calendar.google.com",
    label: "OPEN CALENDAR",
  },
  camera: {
    deepLink: "intent://#Intent;action=android.media.action.STILL_IMAGE_CAMERA;end",
    intentUrl:
      "intent://#Intent;action=android.media.action.STILL_IMAGE_CAMERA;end",
    fallbackUrl: "",
    label: "OPEN CAMERA",
  },
  settings: {
    deepLink: "",
    intentUrl: "",
    fallbackUrl: "",
    label: "SETTINGS",
    browserBlockedMessage:
      "Browser sandbox blocks android.settings.SETTINGS until packaged in Tauri v2.",
  },
};

function isAndroidUserAgent(platform: string): boolean {
  if (/android/i.test(platform)) return true;
  if (typeof navigator !== "undefined" && /android/i.test(navigator.userAgent)) {
    return true;
  }
  return false;
}

/**
 * Browser-safe launch adapter with Android deep-links / intent:// URIs and
 * one-tap clickable fallbacks when browser sandboxing blocks silent launch.
 */
export const browserAppLaunchAdapter: AppLaunchAdapter = {
  launch({ app, role, platform, allowed, allowlistedTargets }): LaunchResult {
    const normalized = normalizeAppName(app);
    const upperName = normalized.toUpperCase();
    if (!normalized) {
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
      !allowlistedTargets.some((t) => normalizeAppName(t) === normalized)
    ) {
      return {
        status: "denied",
        detail: `Target '${normalized}' is not in desktop allowlist.`,
      };
    }

    const directUrl = /^https?:\/\/|^[a-z][a-z0-9+.-]*:\/\//i.test(app.trim())
      ? app.trim()
      : "";

    // Android Intent / deep-link fallback hook
    if (role === "mobile" || isAndroidUserAgent(platform)) {
      const mapping = MOBILE_APP_LINKS[normalized];
      if (mapping?.browserBlockedMessage) {
        return {
          status: "denied",
          detail: mapping.browserBlockedMessage,
          blocked: true,
          toastText: `${upperName} · REQUIRES NATIVE`,
        };
      }

      const deepLink = directUrl || mapping?.deepLink || "";
      const fallbackUrl =
        directUrl || mapping?.fallbackUrl || mapping?.intentUrl || "";
      const fallbackLabel = mapping?.label || `OPEN ${upperName}`;

      if (!deepLink && !fallbackUrl) {
        return {
          status: "error",
          detail: `No mobile intent or web URL mapped for '${normalized}'.`,
          toastText: `${upperName} · NOT MAPPED`,
        };
      }

      if (typeof window === "undefined") {
        return {
          status: "error",
          detail: `Browser context unavailable for '${normalized}'.`,
          fallbackUrl: fallbackUrl || undefined,
          fallbackLabel,
          blocked: true,
          toastText: `TAP TO LAUNCH ${upperName}`,
        };
      }

      const launchUri = isAndroidUserAgent(platform)
        ? mapping?.intentUrl || deepLink || fallbackUrl
        : deepLink || fallbackUrl;

      try {
        const opened = window.open(launchUri, "_blank", "noopener,noreferrer");
        if (!opened) {
          return {
            status: "ok",
            detail: `Tap to open ${normalized}.`,
            fallbackUrl: fallbackUrl || launchUri,
            fallbackLabel,
            blocked: true,
            toastText: `TAP TO LAUNCH ${upperName}`,
          };
        }
        return {
          status: "ok",
          detail: `${upperName} · OPENED`,
          fallbackUrl: fallbackUrl || undefined,
          fallbackLabel,
          toastText: `${upperName} · OPENED`,
        };
      } catch {
        return {
          status: "ok",
          detail: `Tap to open ${normalized}.`,
          fallbackUrl: fallbackUrl || launchUri,
          fallbackLabel,
          blocked: true,
          toastText: `TAP TO LAUNCH ${upperName}`,
        };
      }
    }

    // Desktop browser fallback for web URLs vs native apps
    const webFallback = directUrl || MOBILE_APP_LINKS[normalized]?.fallbackUrl;
    if (webFallback) {
      return {
        status: "ok",
        detail: `Tap to open ${normalized}.`,
        fallbackUrl: webFallback,
        fallbackLabel: MOBILE_APP_LINKS[normalized]?.label || `OPEN ${upperName}`,
        blocked: true,
        toastText: `TAP TO LAUNCH ${upperName}`,
      };
    }

    return {
      status: "error",
      detail: `Browser sandbox blocks silent desktop launch for '${normalized}'. Target the bridge host peer instead.`,
      toastText: `${upperName} · HOST REQUIRED`,
    };
  },
};
