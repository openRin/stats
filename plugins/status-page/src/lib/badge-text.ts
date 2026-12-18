export const BADGE_FONT_FAMILY =
  '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",Roboto,Helvetica,Arial,sans-serif';

export const BADGE_HEIGHT = 24;
export const BADGE_FONT_SIZE = 11.5;

const VERY_NARROW_CHARS = new Set(["i", "l", "I", "|", "!", ".", ",", ":", ";", "'", "`"]);
const NARROW_CHARS = new Set([
  "j",
  "t",
  "f",
  "r",
  "(",
  ")",
  "[",
  "]",
  "{",
  "}",
  "-",
  "/",
  "\\",
  " ",
  "·",
]);
const WIDE_LOWER_CHARS = new Set(["m", "w"]);
const WIDE_UPPER_CHARS = new Set(["M", "W", "@", "%", "#", "&"]);
const ROUND_UPPER_CHARS = new Set(["O", "Q", "G", "D", "C", "U", "N", "H"]);

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function shortHash(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 6);
}

function isFullWidthCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3041 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe6f) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x2fa1f)
  );
}

export function truncateLabel(raw: string, maxChars = 32): string {
  const trimmed = raw.trim() || "Service";
  const chars = Array.from(trimmed);
  if (chars.length <= maxChars) return trimmed;
  return `${chars
    .slice(0, maxChars - 1)
    .join("")
    .trimEnd()}…`;
}

export function measureBadgeTextWidth(
  text: string,
  fontSize = BADGE_FONT_SIZE,
  weight: 500 | 600 = 500,
): number {
  let width = 0;
  const boldFactor = weight >= 600 ? 1.03 : 1;

  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (isFullWidthCodePoint(cp)) {
      width += fontSize * 1.01;
    } else if (cp > 0xffff) {
      width += fontSize * 1.2;
    } else if (VERY_NARROW_CHARS.has(ch)) {
      width += fontSize * 0.27 * boldFactor;
    } else if (NARROW_CHARS.has(ch)) {
      width += fontSize * 0.36 * boldFactor;
    } else if (ch === "1") {
      width += fontSize * 0.48 * boldFactor;
    } else if (cp >= 48 && cp <= 57) {
      width += fontSize * 0.56 * boldFactor;
    } else if (WIDE_LOWER_CHARS.has(ch)) {
      width += fontSize * 0.82 * boldFactor;
    } else if (WIDE_UPPER_CHARS.has(ch)) {
      width += fontSize * 0.85 * boldFactor;
    } else if (ROUND_UPPER_CHARS.has(ch)) {
      width += fontSize * 0.72 * boldFactor;
    } else if (cp >= 65 && cp <= 90) {
      width += fontSize * 0.64 * boldFactor;
    } else {
      width += fontSize * 0.54 * boldFactor;
    }
  }

  return Math.ceil(width);
}
