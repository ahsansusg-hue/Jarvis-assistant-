import type { DeviceAction, RegisteredDevice } from "@/types/jarvis";

export type ParsedTargetKind =
  | "auto"
  | "local"
  | "desktop"
  | "mobile"
  | "both"
  | "peer";

export type ParsedIntentAction =
  | "open"
  | "lock"
  | "unlock"
  | "notify"
  | "mode"
  | "qa"
  | "command";

export interface ParsedCommand {
  raw: string;
  command: string;
  intent: ParsedIntentAction;
  wireAction: DeviceAction;
  app?: string;
  targetKind: ParsedTargetKind;
  targetSelector?: string;
  explicitlyTargeted: boolean;
}

const MOBILE_ALIASES = [
  "on my mobile client",
  "on the mobile client",
  "on mobile client",
  "on my phone",
  "on the phone",
  "on phone",
  "on my mobile",
  "on the mobile",
  "on mobile",
  "on my android",
  "on the android",
  "on android",
  "on my handset",
  "on handset",
];

const DESKTOP_ALIASES = [
  "on my laptop",
  "on the laptop",
  "on laptop",
  "on my pc",
  "on the pc",
  "on pc",
  "on my desktop",
  "on the desktop",
  "on desktop",
  "on my computer",
  "on the computer",
  "on computer",
  "on my windows",
  "on windows",
  "on host",
];

const SELF_ALIASES = [
  "on this device",
  "on this screen",
  "on this phone",
  "on this laptop",
  "on this computer",
  "on this pc",
  "locally",
  "here",
];

const BOTH_ALIASES = ["on both devices", "on both peers", "on both"];

const MOBILE_NOUNS = ["mobile client", "phone", "mobile", "android", "handset"];
const DESKTOP_NOUNS = ["laptop", "pc", "desktop", "computer", "windows", "host"];
const SELF_NOUNS = ["this device", "this phone", "this laptop", "this pc", "me", "here"];
const BOTH_NOUNS = ["both devices", "both peers", "both"];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripOuterPunctuation(raw: string): string {
  return raw.trim().replace(/^[,\s]+|[.,!?;:\s]+$/g, "").trim();
}

export function normalizeAppName(rawApp: string): string {
  let clean = stripOuterPunctuation(rawApp).toLowerCase();
  clean = clean.replace(/^(?:the\s+|app\s+)/i, "").trim();
  // Defensive trailing target strip in case a caller passes raw phrasing
  for (const phrase of [...BOTH_ALIASES, ...SELF_ALIASES, ...MOBILE_ALIASES, ...DESKTOP_ALIASES]) {
    const rx = new RegExp(`\\s+${escapeRegExp(phrase)}$`, "i");
    if (rx.test(clean)) {
      clean = clean.replace(rx, "").trim();
    }
  }
  const aliasMap: Record<string, string> = {
    yt: "youtube",
    "you tube": "youtube",
    "vs code": "vscode",
    "visual studio code": "vscode",
    "google chrome": "chrome",
    "google maps": "maps",
    "file explorer": "explorer",
    files: "explorer",
    "command prompt": "cmd",
    terminal: "powershell",
    "power shell": "powershell",
    calc: "calculator",
    "system settings": "settings",
  };
  return aliasMap[clean] || clean;
}

function matchPhraseSuffix(
  text: string,
  phrases: string[]
): { remainder: string; matched: string } | null {
  const sorted = [...phrases].sort((a, b) => b.length - a.length);
  for (const phrase of sorted) {
    const rx = new RegExp(`^(.+?)\\s+${escapeRegExp(phrase)}$`, "i");
    const m = text.match(rx);
    if (m && m[1].trim()) {
      return { remainder: stripOuterPunctuation(m[1]), matched: phrase };
    }
  }
  return null;
}

function matchPhrasePrefix(
  text: string,
  phrases: string[]
): { remainder: string; matched: string } | null {
  const sorted = [...phrases].sort((a, b) => b.length - a.length);
  for (const phrase of sorted) {
    const rx = new RegExp(`^${escapeRegExp(phrase)}[,:\\s]+(.+)$`, "i");
    const m = text.match(rx);
    if (m && m[1].trim()) {
      return { remainder: stripOuterPunctuation(m[1]), matched: phrase };
    }
  }
  return null;
}

function isPeerStateQuestion(lower: string): boolean {
  if (
    /^(?:open|launch|start|lock|unlock|cross[\s\-]?unlock|notify|alert|mode|add\s+task|complete\s+task)\s+/.test(
      lower
    )
  ) {
    return false;
  }
  const markers = [
    "connected",
    "online",
    "offline",
    "battery",
    "charging",
    "cpu",
    "ram",
    "memory",
    "mode is",
    "which mode",
    "what mode",
    "is locked",
    "is unlocked",
    "active window",
    "status",
    "peers",
    "which devices",
    "what devices",
    "connected devices",
    "list devices",
    "running on",
    "who is online",
  ];
  return markers.some((m) => lower.includes(m));
}

function classifyIntentAndApp(command: string): {
  intent: ParsedIntentAction;
  wireAction: DeviceAction;
  app?: string;
} {
  const lower = command.toLowerCase().trim();
  if (/^(?:cross[\s-]?)?unlock(?:\s+.*)?$/.test(lower)) {
    return { intent: "unlock", wireAction: "device_unlock" };
  }
  if (/^lock(?:\s+screen|\s+.*)?$/.test(lower)) {
    return { intent: "lock", wireAction: "device_lock" };
  }
  if (lower.startsWith("notify ") || lower.startsWith("alert ")) {
    return { intent: "notify", wireAction: "notify" };
  }
  const openMatch = lower.match(/^(?:open|launch|start)\s+(.+)$/);
  if (openMatch && openMatch[1].trim()) {
    const app = normalizeAppName(command.slice(command.indexOf(" ") + 1));
    return { intent: "open", wireAction: "open_app", app };
  }
  if (
    /^(?:mode\s+|switch\s+to\s+|activate\s+)?(?:normal|gaming|productivity|batla)(?:\s+mode)?$/.test(
      lower
    )
  ) {
    return { intent: "mode", wireAction: "spoken_task" };
  }
  if (isPeerStateQuestion(lower)) {
    return { intent: "qa", wireAction: "spoken_task" };
  }
  return { intent: "command", wireAction: "spoken_task" };
}

function extractTargetFromNoun(
  noun: string,
  peers: Pick<RegisteredDevice, "device_id" | "name" | "role">[]
): { targetKind: ParsedTargetKind; targetSelector: string } | null {
  const clean = noun.trim().toLowerCase();
  if (BOTH_NOUNS.includes(clean)) {
    return { targetKind: "both", targetSelector: "both" };
  }
  if (SELF_NOUNS.includes(clean)) {
    return { targetKind: "local", targetSelector: "local" };
  }
  if (MOBILE_NOUNS.includes(clean)) {
    return { targetKind: "mobile", targetSelector: "mobile" };
  }
  if (DESKTOP_NOUNS.includes(clean)) {
    return { targetKind: "desktop", targetSelector: "desktop" };
  }
  for (const peer of peers) {
    if (peer.device_id.toLowerCase() === clean) {
      return { targetKind: "peer", targetSelector: peer.device_id };
    }
    if (peer.name && peer.name.trim().toLowerCase() === clean) {
      return { targetKind: "peer", targetSelector: peer.device_id };
    }
  }
  return null;
}

/**
 * Shared natural-language target parser for typed chat and voice transcripts.
 * Strips trailing/prefix target phrases BEFORE app-intent matching.
 */
export function parseTargetCommand(
  rawText: string,
  peers: Pick<RegisteredDevice, "device_id" | "name" | "role">[] = []
): ParsedCommand {
  const raw = rawText.trim();
  let cleaned = stripOuterPunctuation(raw);

  // Strip common wake / politeness prefixes
  cleaned = cleaned.replace(
    /^(?:(?:hey|ok|okay|yo)\s+jarvis|jarvis)[,\s]+/i,
    ""
  );
  cleaned = cleaned.replace(
    /^(?:please|can you|could you|would you)\s+/i,
    ""
  );
  cleaned = stripOuterPunctuation(cleaned);

  let targetKind: ParsedTargetKind = "auto";
  let targetSelector: string | undefined;
  let explicitlyTargeted = false;

  const isQuestion = isPeerStateQuestion(cleaned.toLowerCase());

  // 1. Dynamic peer-name phrases (multi-word supported), e.g., "open youtube on <peer name>"
  const peerPhrases: Array<{ phrase: string; peer: Pick<RegisteredDevice, "device_id" | "name" | "role"> }> = [];
  for (const peer of peers) {
    const pName = (peer.name || "").trim();
    if (pName.length >= 2) {
      for (const prep of ["on my ", "on the ", "on "]) {
        peerPhrases.push({ phrase: `${prep}${pName}`, peer });
      }
    }
  }
  peerPhrases.sort((a, b) => b.phrase.length - a.phrase.length);

  if (!isQuestion) {
    for (const item of peerPhrases) {
      const rxSuffix = new RegExp(`^(.+?)\\s+${escapeRegExp(item.phrase)}$`, "i");
      const ms = cleaned.match(rxSuffix);
      if (ms && ms[1].trim()) {
        cleaned = stripOuterPunctuation(ms[1]);
        targetKind =
          item.peer.role === "mobile"
            ? "mobile"
            : item.peer.role === "desktop"
              ? "desktop"
              : "peer";
        targetSelector = item.peer.device_id;
        explicitlyTargeted = true;
        break;
      }
      const rxPrefix = new RegExp(`^${escapeRegExp(item.phrase)}[,:\\s]+(.+)$`, "i");
      const mp = cleaned.match(rxPrefix);
      if (mp && mp[1].trim()) {
        cleaned = stripOuterPunctuation(mp[1]);
        targetKind =
          item.peer.role === "mobile"
            ? "mobile"
            : item.peer.role === "desktop"
              ? "desktop"
              : "peer";
        targetSelector = item.peer.device_id;
        explicitlyTargeted = true;
        break;
      }
    }
  }

  // 2. Role / self / both aliases (suffix first, then prefix)
  if (!explicitlyTargeted && !isQuestion) {
    const aliasGroups: Array<{ kind: ParsedTargetKind; selector: string; phrases: string[] }> = [
      { kind: "both", selector: "both", phrases: BOTH_ALIASES },
      { kind: "local", selector: "local", phrases: SELF_ALIASES },
      { kind: "mobile", selector: "mobile", phrases: MOBILE_ALIASES },
      { kind: "desktop", selector: "desktop", phrases: DESKTOP_ALIASES },
    ];
    for (const group of aliasGroups) {
      const hit =
        matchPhraseSuffix(cleaned, group.phrases) ||
        matchPhrasePrefix(cleaned, group.phrases);
      if (hit) {
        cleaned = hit.remainder;
        targetKind = group.kind;
        targetSelector = group.selector;
        explicitlyTargeted = true;
        break;
      }
    }
  }

  // 3. Direct lock / unlock targeting: "lock my laptop", "unlock phone", "lock both devices"
  if (!explicitlyTargeted) {
    const lockMatch = cleaned.match(
      /^(?:cross[\s-]?)?(un)?lock\s+(?:the\s+|my\s+)?(.+)$/i
    );
    if (lockMatch) {
      const targetNoun = lockMatch[2].trim();
      const resolved = extractTargetFromNoun(targetNoun, peers);
      if (resolved) {
        targetKind = resolved.targetKind;
        targetSelector = resolved.targetSelector;
        explicitlyTargeted = true;
        cleaned = lockMatch[1] ? "unlock" : "lock";
      }
    }
  }

  const normalizedCommand = cleaned.toLowerCase().trim();
  const { intent, wireAction, app } = classifyIntentAndApp(cleaned);

  return {
    raw,
    command:
      intent === "open" && app
        ? `open ${app}`
        : intent === "lock" || intent === "unlock"
          ? intent
          : normalizedCommand || cleaned,
    intent,
    wireAction,
    app,
    targetKind,
    targetSelector,
    explicitlyTargeted,
  };
}
