import { describe, expect, test } from "bun:test";
import { measureBadgeTextWidth, renderStatusBadgeSvg } from "../lib/badge.ts";

function parseNumericAttr(svg: string, attr: string): number {
  const match = svg.match(new RegExp(`${attr}="(\\d+)"`));
  expect(match).not.toBeNull();
  return Number(match![1]);
}

describe("renderStatusBadgeSvg", () => {
  test("renders a clipped split badge with exact integer geometry and viewBox", () => {
    const svg = renderStatusBadgeSvg({
      name: "博客",
      status: "operational",
      latencyMs: 114,
    });

    const width = parseNumericAttr(svg, "width");
    const height = parseNumericAttr(svg, "height");
    expect(height).toBe(24);
    expect(svg).toContain(`viewBox="0 0 ${width} ${height}"`);
    expect(svg).toContain("<clipPath id=");
    expect(svg).toContain("<title>博客: Operational · 114ms</title>");
    expect(svg).toContain('dominant-baseline="central"');

    // Left + right rect widths must add up cleanly to total width with no seam gap or notch.
    const leftRect = svg.match(
      /<rect x="0" y="0" width="(\d+)" height="24" fill="url\(#[^"]+l\)"\/>/,
    );
    const rightRect = svg.match(
      /<rect x="(\d+)" y="0" width="(\d+)" height="24" fill="url\(#[^"]+r\)"\/>/,
    );
    expect(leftRect).not.toBeNull();
    expect(rightRect).not.toBeNull();
    const leftW = Number(leftRect![1]);
    const rightX = Number(rightRect![1]);
    const rightW = Number(rightRect![2]);
    expect(rightX).toBe(leftW);
    expect(leftW + rightW).toBe(width);
    // Short CJK label ("博客") should not be artificially padded to 64px.
    expect(leftW).toBeLessThan(50);
  });

  test("measures CJK wider than ASCII so long Chinese names never overflow", () => {
    const cjkW = measureBadgeTextWidth("核心博客内容网关");
    const asciiW = measureBadgeTextWidth("core-api");
    expect(cjkW).toBeGreaterThan(asciiW * 1.6);

    const svg = renderStatusBadgeSvg({
      name: "核心博客内容网关",
      status: "operational",
      latencyMs: 42,
    });
    const leftRect = svg.match(
      /<rect x="0" y="0" width="(\d+)" height="24" fill="url\(#[^"]+l\)"\/>/,
    );
    expect(Number(leftRect![1])).toBeGreaterThanOrEqual(cjkW + 20);
  });

  test("escapes XML special characters and truncates overlong names safely", () => {
    const svg = renderStatusBadgeSvg({
      name: 'Blog & <Docs> "Main" — 12345678901234567890',
      status: "degraded",
      latencyMs: 640,
    });
    expect(svg).toContain("&amp;");
    expect(svg).toContain("&lt;Docs&gt;");
    expect(svg).toContain("&quot;Main&quot;");
    expect(svg).toContain("…");
    expect(svg).toContain("Degraded");
    expect(svg).toContain("640ms");
  });

  test("omits latency for down and unknown states", () => {
    const downSvg = renderStatusBadgeSvg({
      name: "支付网关",
      status: "down",
      latencyMs: 320,
    });
    expect(downSvg).toContain("Down");
    expect(downSvg).not.toContain("320ms");

    const unknownSvg = renderStatusBadgeSvg({
      name: "Mail Worker",
      status: "unknown",
      latencyMs: null,
    });
    expect(unknownSvg).toContain("Unknown");
  });

  test("supports pill style and light/dark themes", () => {
    const pillLight = renderStatusBadgeSvg({
      name: "博客",
      status: "operational",
      latencyMs: 95,
      style: "pill",
      theme: "light",
    });
    expect(pillLight).toContain('fill="#ffffff"');
    expect(pillLight).toContain('rx="11.5"');
    expect(pillLight).toContain("Operational");
    expect(pillLight).toContain("95ms");

    const flatLight = renderStatusBadgeSvg({
      name: "博客",
      status: "operational",
      latencyMs: 95,
      style: "flat",
      theme: "light",
    });
    expect(flatLight).toContain('stop-color="#f8fafc"');
  });
});
