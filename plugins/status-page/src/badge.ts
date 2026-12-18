import {
  BADGE_HEIGHT,
  escapeXml,
  BADGE_FONT_FAMILY as FONT_FAMILY,
  BADGE_FONT_SIZE as FONT_SIZE,
  measureBadgeTextWidth,
  shortHash,
  truncateLabel,
} from "./badge-text.ts";

export { measureBadgeTextWidth } from "./badge-text.ts";

export type StatusBadgeStyle = "flat" | "pill";
export type StatusBadgeTheme = "dark" | "light";

export interface StatusBadgeInput {
  name: string;
  status: string;
  latencyMs: number | null;
  style?: StatusBadgeStyle;
  theme?: StatusBadgeTheme;
}

interface StatusPalette {
  readonly label: string;
  readonly accentTop: string;
  readonly accentBottom: string;
  readonly dot: string;
  readonly pillDot: string;
  readonly pillTextDark: string;
  readonly pillTextLight: string;
}

function resolvePalette(status: string): StatusPalette {
  const normalized = status.trim().toLowerCase();
  if (normalized === "operational") {
    return {
      label: "Operational",
      accentTop: "#059669",
      accentBottom: "#047857",
      dot: "#a7f3d0",
      pillDot: "#10b981",
      pillTextDark: "#34d399",
      pillTextLight: "#047857",
    };
  }
  if (normalized === "degraded") {
    return {
      label: "Degraded",
      accentTop: "#d97706",
      accentBottom: "#b45309",
      dot: "#fde68a",
      pillDot: "#f59e0b",
      pillTextDark: "#fbbf24",
      pillTextLight: "#b45309",
    };
  }
  if (normalized === "down") {
    return {
      label: "Down",
      accentTop: "#dc2626",
      accentBottom: "#b91c1c",
      dot: "#fecaca",
      pillDot: "#ef4444",
      pillTextDark: "#f87171",
      pillTextLight: "#b91c1c",
    };
  }
  const fallbackLabel =
    !normalized || normalized === "unknown"
      ? "Unknown"
      : `${normalized.slice(0, 1).toUpperCase()}${normalized.slice(1, 16)}`;
  return {
    label: fallbackLabel,
    accentTop: "#475569",
    accentBottom: "#334155",
    dot: "#cbd5e1",
    pillDot: "#94a3b8",
    pillTextDark: "#cbd5e1",
    pillTextLight: "#475569",
  };
}

function formatLatency(status: string, latencyMs: number | null): string | null {
  const normalized = status.trim().toLowerCase();
  if (normalized !== "operational" && normalized !== "degraded") return null;
  if (typeof latencyMs !== "number" || !Number.isFinite(latencyMs) || latencyMs < 0) return null;
  return `${Math.round(latencyMs)}ms`;
}

function renderPillBadgeSvg(opts: {
  label: string;
  palette: StatusPalette;
  latencyText: string | null;
  theme: StatusBadgeTheme;
}): string {
  const { label, palette, latencyText, theme } = opts;
  const h = BADGE_HEIGHT;
  const cy = h / 2;
  const radius = h / 2;
  const isLight = theme === "light";

  const bg = isLight ? "#ffffff" : "#111827";
  const border = isLight ? "#e2e8f0" : "#334155";
  const labelColor = isLight ? "#0f172a" : "#f8fafc";
  const statusColor = isLight ? palette.pillTextLight : palette.pillTextDark;
  const latencyColor = isLight ? "#64748b" : "#94a3b8";
  const dividerColor = isLight ? "#e2e8f0" : "#334155";

  const labelW = measureBadgeTextWidth(label, FONT_SIZE, 600);
  const statusW = measureBadgeTextWidth(palette.label, FONT_SIZE, 600);
  const latencyW = latencyText ? measureBadgeTextWidth(latencyText, FONT_SIZE, 500) : 0;

  let cursor = 10;
  const dotCx = cursor + 3.5;
  cursor += 7 + 6;

  const labelX = cursor;
  cursor += labelW + 8;

  const div1X = cursor;
  cursor += 1 + 8;

  const statusX = cursor;
  cursor += statusW;

  let div2X = 0;
  let latencyX = 0;
  if (latencyText) {
    cursor += 7;
    div2X = cursor;
    cursor += 1 + 7;
    latencyX = cursor;
    cursor += latencyW;
  }

  const totalW = Math.ceil(cursor + 11);
  const ariaValue = latencyText ? `${palette.label} · ${latencyText}` : palette.label;
  const ariaLabel = `${label}: ${ariaValue}`;

  const latencyFragment = latencyText
    ? `\n    <rect x="${div2X}" y="7" width="1" height="10" rx="0.5" fill="${dividerColor}"/>` +
      `\n    <text x="${latencyX}" y="${cy}" dominant-baseline="central" fill="${latencyColor}" font-weight="500">${escapeXml(latencyText)}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${h}" viewBox="0 0 ${totalW} ${h}" role="img" aria-label="${escapeXml(ariaLabel)}">
  <title>${escapeXml(ariaLabel)}</title>
  <rect x="0.5" y="0.5" width="${totalW - 1}" height="${h - 1}" rx="${radius - 0.5}" fill="${bg}" stroke="${border}"/>
  <circle cx="${dotCx}" cy="${cy}" r="5" fill="${palette.pillDot}" fill-opacity="0.2"/>
  <circle cx="${dotCx}" cy="${cy}" r="2.75" fill="${palette.pillDot}"/>
  <g font-family='${FONT_FAMILY}' font-size="${FONT_SIZE}" text-rendering="geometricPrecision">
    <text x="${labelX}" y="${cy}" dominant-baseline="central" fill="${labelColor}" font-weight="600">${escapeXml(label)}</text>
    <rect x="${div1X}" y="7" width="1" height="10" rx="0.5" fill="${dividerColor}"/>
    <text x="${statusX}" y="${cy}" dominant-baseline="central" fill="${statusColor}" font-weight="600">${escapeXml(palette.label)}</text>${latencyFragment}
  </g>
</svg>`;
}

export function renderStatusBadgeSvg(input: StatusBadgeInput): string {
  const label = truncateLabel(input.name);
  const palette = resolvePalette(input.status);
  const latencyText = formatLatency(input.status, input.latencyMs);

  if (input.style === "pill") {
    return renderPillBadgeSvg({
      label,
      palette,
      latencyText,
      theme: input.theme === "light" ? "light" : "dark",
    });
  }

  const h = BADGE_HEIGHT;
  const cy = h / 2;
  const radius = 6;
  const isLight = input.theme === "light";

  const labelW = measureBadgeTextWidth(label, FONT_SIZE, 500);
  const statusW = measureBadgeTextWidth(palette.label, FONT_SIZE, 600);
  const latencyW = latencyText ? measureBadgeTextWidth(latencyText, FONT_SIZE, 500) : 0;

  const leftPadX = 10;
  const leftW = Math.max(36, labelW + leftPadX * 2);

  let cursor = leftW + 9;
  const dotCx = cursor + 3.5;
  cursor += 7 + 6;

  const statusX = cursor;
  cursor += statusW;

  let dividerX = 0;
  let latencyX = 0;
  if (latencyText) {
    cursor += 7;
    dividerX = cursor;
    cursor += 1 + 7;
    latencyX = cursor;
    cursor += latencyW;
  }

  const totalW = Math.ceil(cursor + 10);
  const rightW = totalW - leftW;

  const leftBgTop = isLight ? "#f8fafc" : "#1e293b";
  const leftBgBottom = isLight ? "#f1f5f9" : "#0f172a";
  const leftTextFill = isLight ? "#0f172a" : "#f8fafc";
  const seamFill = isLight ? "#0f172a" : "#ffffff";
  const seamOpacity = isLight ? "0.1" : "0.12";
  const borderStroke = isLight ? "#0f172a" : "#94a3b8";
  const borderOpacity = isLight ? "0.14" : "0.24";

  const idPrefix = `b-${shortHash(`${label}|${palette.label}|${latencyText ?? ""}|${isLight ? "l" : "d"}`)}`;
  const clipId = `${idPrefix}-c`;
  const leftGradId = `${idPrefix}-l`;
  const rightGradId = `${idPrefix}-r`;
  const sheenId = `${idPrefix}-s`;

  const ariaValue = latencyText ? `${palette.label} · ${latencyText}` : palette.label;
  const ariaLabel = `${label}: ${ariaValue}`;

  const latencyFragment = latencyText
    ? `\n    <rect x="${dividerX}" y="6.5" width="1" height="11" rx="0.5" fill="#ffffff" fill-opacity="0.28"/>` +
      `\n    <text x="${latencyX}" y="${cy}" dominant-baseline="central" fill="#ffffff" fill-opacity="0.92" font-weight="500">${escapeXml(latencyText)}</text>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${h}" viewBox="0 0 ${totalW} ${h}" role="img" aria-label="${escapeXml(ariaLabel)}">
  <title>${escapeXml(ariaLabel)}</title>
  <defs>
    <clipPath id="${clipId}">
      <rect width="${totalW}" height="${h}" rx="${radius}"/>
    </clipPath>
    <linearGradient id="${leftGradId}" x2="0" y2="100%">
      <stop offset="0" stop-color="${leftBgTop}"/>
      <stop offset="1" stop-color="${leftBgBottom}"/>
    </linearGradient>
    <linearGradient id="${rightGradId}" x2="0" y2="100%">
      <stop offset="0" stop-color="${palette.accentTop}"/>
      <stop offset="1" stop-color="${palette.accentBottom}"/>
    </linearGradient>
    <linearGradient id="${sheenId}" x2="0" y2="100%">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.08"/>
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.08"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#${clipId})">
    <rect x="0" y="0" width="${leftW}" height="${h}" fill="url(#${leftGradId})"/>
    <rect x="${leftW}" y="0" width="${rightW}" height="${h}" fill="url(#${rightGradId})"/>
    <rect x="${leftW}" y="0" width="1" height="${h}" fill="${seamFill}" fill-opacity="${seamOpacity}"/>
    <rect x="0" y="0" width="${totalW}" height="${h}" fill="url(#${sheenId})"/>
  </g>
  <rect x="0.5" y="0.5" width="${totalW - 1}" height="${h - 1}" rx="${radius - 0.5}" fill="none" stroke="${borderStroke}" stroke-opacity="${borderOpacity}"/>
  <circle cx="${dotCx}" cy="${cy}" r="5" fill="${palette.dot}" fill-opacity="0.24"/>
  <circle cx="${dotCx}" cy="${cy}" r="2.75" fill="${palette.dot}"/>
  <g font-family='${FONT_FAMILY}' font-size="${FONT_SIZE}" text-rendering="geometricPrecision">
    <text x="${leftW / 2}" y="${cy}" text-anchor="middle" dominant-baseline="central" fill="${leftTextFill}" font-weight="500">${escapeXml(label)}</text>
    <text x="${statusX}" y="${cy}" dominant-baseline="central" fill="#ffffff" font-weight="600">${escapeXml(palette.label)}</text>${latencyFragment}
  </g>
</svg>`;
}
