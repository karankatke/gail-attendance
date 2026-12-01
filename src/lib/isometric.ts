/**
 * Isometric pipe drawing for the GAIL job card.
 *
 * GI is the measured run: every turn has a direction and a length, and every
 * fitting is recorded. MLC is a flexible pipe: the supervisor taps directions
 * only; each tap advances the red line by one fixed step, and the final MLC
 * length is entered once.
 */

export type IsoDir = "up" | "down" | "left" | "right" | "in" | "out";

export interface IsoSegment {
  id: string;
  dir: IsoDir;
  /** Length in metres. */
  length_m: number;
}

export interface MlcSegment {
  id: string;
  dir: IsoDir;
}

export type IsoItemType =
  | "regulator"
  | "service_regulator"
  | "isolation"
  | "av"
  | "union"
  | "wall"
  | "appliance";

export interface IsoItem {
  id: string;
  type: IsoItemType;
  /** Inserted after this many turns (0 = at the meter port). */
  after: number;
}

export interface IsoRun {
  segments: IsoSegment[];
  items: IsoItem[];
}

export interface MlcRun {
  segments: MlcSegment[];
  items: IsoItem[];
  /** The single measured MLC length, end to end. */
  total_m: number | null;
}

export interface IsometricDrawing {
  version: 3;
  gi: IsoRun;
  mlc: MlcRun;
}

const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;

export const ISO_ORDER: IsoDir[] = ["left", "up", "in", "out", "down", "right"];

export const ISO_DIRS: Record<
  IsoDir,
  { label: string; arrow: string; dx: number; dy: number; hint: string }
> = {
  left: { label: "Left", arrow: "↖", dx: -COS30, dy: -SIN30, hint: "left / up-left" },
  up: { label: "Up", arrow: "↑", dx: 0, dy: -1, hint: "straight up" },
  in: { label: "In", arrow: "↗", dx: COS30, dy: -SIN30, hint: "into the flat" },
  out: { label: "Out", arrow: "↙", dx: -COS30, dy: SIN30, hint: "out / down-left" },
  down: { label: "Down", arrow: "↓", dx: 0, dy: 1, hint: "straight down" },
  right: { label: "Right", arrow: "↘", dx: COS30, dy: SIN30, hint: "right / down-right" },
};

export const ISO_ITEMS: Record<
  IsoItemType,
  { label: string; short: string; hint: string }
> = {
  regulator: { label: "Regulator", short: "R", hint: "Pressure regulator" },
  service_regulator: {
    label: "Service regulator",
    short: "SR",
    hint: "Service regulator",
  },
  isolation: { label: "Isolation valve", short: "IV", hint: "Isolation valve" },
  av: { label: "App. valve", short: "AV", hint: "Appliance valve" },
  union: { label: "Union", short: "U", hint: "Pipe union" },
  wall: { label: "Wall", short: "WALL", hint: "Wall crossing" },
  appliance: { label: "Stove", short: "STOVE", hint: "Stove / appliance" },
};

export const ISO_ITEM_ORDER: IsoItemType[] = [
  "regulator",
  "service_regulator",
  "isolation",
  "av",
  "union",
  "wall",
  "appliance",
];

export function isIsoDir(value: unknown): value is IsoDir {
  return typeof value === "string" && value in ISO_DIRS;
}

export function isIsoItemType(value: unknown): value is IsoItemType {
  return typeof value === "string" && value in ISO_ITEMS;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function uid(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

export function newSegment(dir: IsoDir, length_m = 0): IsoSegment {
  return { id: uid("seg"), dir, length_m: round2(length_m) };
}

export function newMlcSegment(dir: IsoDir): MlcSegment {
  return { id: uid("mlc"), dir };
}

export function newItem(type: IsoItemType, after: number): IsoItem {
  return { id: uid("fit"), type, after: Math.max(0, Math.round(after)) };
}

export function emptyDrawing(): IsometricDrawing {
  return {
    version: 3,
    gi: { segments: [], items: [] },
    mlc: { segments: [], items: [], total_m: null },
  };
}

function parseSegments(raw: unknown): IsoSegment[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const seg = item as { id?: unknown; dir?: unknown; length_m?: unknown };
    if (!isIsoDir(seg.dir)) return [];
    const length = round2(Number(seg.length_m));
    if (!Number.isFinite(length) || length < 0) return [];
    return [
      {
        id: typeof seg.id === "string" && seg.id ? seg.id : `seg-${index}`,
        dir: seg.dir,
        length_m: length,
      },
    ];
  });
}

function parseMlcSegments(raw: unknown): MlcSegment[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const seg = item as { id?: unknown; dir?: unknown };
    if (!isIsoDir(seg.dir)) return [];
    return [
      {
        id: typeof seg.id === "string" && seg.id ? seg.id : `mlc-${index}`,
        dir: seg.dir,
      },
    ];
  });
}

function parseItems(raw: unknown, segmentCount: number): IsoItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const fit = item as { id?: unknown; type?: unknown; after?: unknown };
    if (!isIsoItemType(fit.type)) return [];
    const after = Math.max(0, Math.min(segmentCount, Math.round(Number(fit.after) || 0)));
    return [
      {
        id: typeof fit.id === "string" && fit.id ? fit.id : `fit-${index}`,
        type: fit.type,
        after,
      },
    ];
  });
}

/** Accepts v1 / v2 / v3 drawings and returns the current v3 shape. */
export function normaliseDrawing(raw: unknown): IsometricDrawing {
  if (!raw || typeof raw !== "object") return emptyDrawing();
  const value = raw as {
    gi?: { segments?: unknown; items?: unknown };
    mlc?: {
      segments?: unknown;
      items?: unknown;
      total_m?: unknown;
    };
  };

  const giSegments = parseSegments(value.gi?.segments);
  const giItems = parseItems(value.gi?.items, giSegments.length);

  const rawMlcSegments = Array.isArray(value.mlc?.segments) ? value.mlc!.segments : [];
  const mlcSegments = parseMlcSegments(rawMlcSegments);
  const mlcItems = parseItems(value.mlc?.items, mlcSegments.length);
  let total = Number(value.mlc?.total_m);
  if (!Number.isFinite(total) || total <= 0) {
    // v2 stored a length on every MLC bend; fold those into the single total.
    const sum = rawMlcSegments.reduce((acc: number, item) => {
      if (!item || typeof item !== "object") return acc;
      const n = Number((item as { length_m?: unknown }).length_m);
      return acc + (Number.isFinite(n) && n > 0 ? n : 0);
    }, 0);
    total = sum > 0 ? round2(sum) : 0;
  }

  return {
    version: 3,
    gi: { segments: giSegments, items: giItems },
    mlc: {
      segments: mlcSegments,
      items: mlcItems,
      total_m: Number.isFinite(total) && total > 0 ? round2(total) : null,
    },
  };
}

export function giTotal(drawing: IsometricDrawing): number {
  return round2(drawing.gi.segments.reduce((sum, s) => sum + s.length_m, 0));
}

export function mlcTotal(drawing: IsometricDrawing): number {
  return drawing.mlc.total_m ?? 0;
}

export function hasDrawing(drawing: IsometricDrawing | null | undefined): boolean {
  if (!drawing) return false;
  return (
    drawing.gi.segments.length > 0 ||
    drawing.gi.items.length > 0 ||
    drawing.mlc.segments.length > 0 ||
    drawing.mlc.items.length > 0 ||
    drawing.mlc.total_m != null
  );
}

/* ------------------------------------------------------------------ */
/* SVG rendering                                                       */
/* ------------------------------------------------------------------ */

interface Pt {
  x: number;
  y: number;
}

// Meter dimensions in metres. The two ports sit on the top edge, near the sides.
const METER_W = 1.0;
const METER_H = 0.62;
const PORT_W = 0.08;
const PORT_H = 0.14;
const PORT_X = METER_W / 2 - PORT_W / 2;

const INK = "#0f172a";
const RED = "#dc2626";
const GRID = "#94a3b8";

export type TotalsMode = "none" | "full";

export interface IsoSvgOptions {
  width: number;
  height: number;
  /** Draw the GI graph-paper grid and the scale label. */
  grid?: boolean;
  totals?: TotalsMode;
  background?: string;
  /** Scale text and symbols up for small on-screen previews. */
  fontScale?: number;
}

function dirPt(dir: IsoDir, metres: number): Pt {
  const d = ISO_DIRS[dir];
  return { x: d.dx * metres, y: d.dy * metres };
}

function add(a: Pt, b: Pt): Pt {
  return { x: a.x + b.x, y: a.y + b.y };
}

function formatLength(m: number): string {
  return m.toFixed(2);
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function text(
  x: number,
  y: number,
  value: string,
  size: number,
  colour: string,
  extra = "",
): string {
  return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size.toFixed(
    1,
  )}" fill="${colour}" ${extra}>${esc(value)}</text>`;
}

function halo(size: number): string {
  return `paint-order="stroke" stroke="#ffffff" stroke-width="${(size * 0.38).toFixed(
    1,
  )}" stroke-linejoin="round"`;
}

function arrowHead(tip: Pt, from: Pt, colour: string, size: number): string {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const bx = tip.x - ux * size;
  const by = tip.y - uy * size;
  const nx = -uy;
  const ny = ux;
  return `<path d="M${tip.x.toFixed(1)} ${tip.y.toFixed(1)} L${(bx + nx * size * 0.55).toFixed(
    1,
  )} ${(by + ny * size * 0.55).toFixed(1)} L${(bx - nx * size * 0.55).toFixed(1)} ${(
    by -
    ny * size * 0.55
  ).toFixed(1)} Z" fill="${colour}"/>`;
}

interface GridSpec {
  minorPx: number;
  majorPx: number;
}

/**
 * The drawing is schematic: it keeps small turns visible and compresses long runs
 * so the route stays readable without pretending to be an exact scale drawing.
 */
function visualMetres(real: number): number {
  return Math.max(0.35, Math.sqrt(Math.max(0, real)));
}

function gridMarkup(
  clipId: string,
  origin: Pt,
  width: number,
  height: number,
  grid: GridSpec,
  f: number,
): string {
  const t = Math.tan(Math.PI / 6);
  const parts: string[] = [];

  const lines = (spacing: number, strokeWidth: number, opacity: number) => {
    if (!Number.isFinite(spacing) || spacing < 1) return;
    const paths: string[] = [];
    const startX = ((origin.x % spacing) + spacing) % spacing;
    for (let x = startX; x <= width + spacing; x += spacing) {
      paths.push(`M${x.toFixed(1)} 0V${height.toFixed(1)}`);
    }
    const kMax = Math.ceil((height + width * t) / spacing) + 2;
    for (let k = -kMax; k <= kMax; k += 1) {
      const offset = k * spacing;
      const plusY0 = origin.y - t * origin.x + offset;
      const plusY1 = origin.y + t * (width - origin.x) + offset;
      paths.push(`M0 ${plusY0.toFixed(1)}L${width.toFixed(1)} ${plusY1.toFixed(1)}`);
      const minusY0 = origin.y + t * origin.x + offset;
      const minusY1 = origin.y - t * (width - origin.x) + offset;
      paths.push(`M0 ${minusY0.toFixed(1)}L${width.toFixed(1)} ${minusY1.toFixed(1)}`);
    }
    parts.push(
      `<g clip-path="url(#${clipId})" stroke="${GRID}" stroke-width="${strokeWidth.toFixed(
        2,
      )}" opacity="${opacity}"><path d="${paths.join(" ")}"/></g>`,
    );
  };

  if (grid.minorPx >= 10) {
    lines(grid.minorPx, Math.max(0.45, f * 0.014), 0.14);
  }
  lines(grid.majorPx, Math.max(0.8, f * 0.025), 0.35);
  return parts.join("");
}

function pipeAngle(segments: { dir: IsoDir }[], after: number): number {
  let dir: IsoDir | null = null;
  if (after > 0 && segments[after - 1]) dir = segments[after - 1].dir;
  else if (segments[after]) dir = segments[after].dir;
  else if (segments[0]) dir = segments[0].dir;
  if (!dir) return -90;
  const d = ISO_DIRS[dir];
  return (Math.atan2(d.dy, d.dx) * 180) / Math.PI;
}

function itemSymbolMarkup(
  type: IsoItemType,
  x: number,
  y: number,
  f: number,
  angleDeg: number,
  colour: string,
  showLabel: boolean,
  labelSize = f * 0.62,
): string {
  const sw = Math.max(1.1, f * 0.11);
  const parts: string[] = [];
  const rotate = (inner: string) =>
    `<g transform="rotate(${angleDeg.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})">${inner}</g>`;

  if (type === "regulator") {
    const r = f * 0.56;
    parts.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="#ffffff" stroke="${colour}" stroke-width="${sw.toFixed(
        1,
      )}"/>`,
    );
    parts.push(text(x, y + f * 0.32, "R", f * 0.8, colour, `text-anchor="middle" font-weight="700"`));
  } else if (type === "service_regulator") {
    // A larger trapezium so the SR is unmistakable next to the stove.
    const srF = f * 1.35;
    const w = srF * 0.62;
    const h = srF * 0.58;
    const topW = w * 0.58;
    const body = `<path d="M${(x - w).toFixed(1)} ${(y + h / 2).toFixed(1)} L${(x + w).toFixed(
      1,
    )} ${(y + h / 2).toFixed(1)} L${(x + topW).toFixed(1)} ${(y - h / 2).toFixed(
      1,
    )} L${(x - topW).toFixed(1)} ${(y - h / 2).toFixed(
      1,
    )} Z" fill="#ffffff" stroke="${colour}" stroke-width="${(sw * 1.15).toFixed(1)}"/>`;
    parts.push(rotate(body));
    parts.push(
      text(x, y + srF * 0.17, "SR", srF * 0.52, colour, `text-anchor="middle" font-weight="700"`),
    );
  } else if (type === "isolation") {
    const w = f * 0.48;
    const h = f * 0.38;
    const backing = `<rect x="${(x - w * 1.4).toFixed(1)}" y="${(y - h * 1.4).toFixed(
      1,
    )}" width="${(w * 2.8).toFixed(1)}" height="${(h * 2.8).toFixed(1)}" fill="#ffffff"/>`;
    const body = `<path d="M${(x - w).toFixed(1)} ${(y - h).toFixed(1)} L${(x - w).toFixed(
      1,
    )} ${(y + h).toFixed(1)} L${x.toFixed(1)} ${y.toFixed(1)} L${(x + w).toFixed(1)} ${(
      y + h
    ).toFixed(1)} L${(x + w).toFixed(1)} ${(y - h).toFixed(1)} Z" fill="${colour}"/>`;
    parts.push(rotate(backing + body));
  } else if (type === "av") {
    const w = f * 0.42;
    const h = f * 0.32;
    const backing = `<rect x="${(x - w * 1.4).toFixed(1)}" y="${(y - h * 1.4).toFixed(
      1,
    )}" width="${(w * 2.8).toFixed(1)}" height="${(h * 2.8).toFixed(1)}" fill="#ffffff"/>`;
    const body = `<path d="M${(x - w).toFixed(1)} ${(y - h).toFixed(1)} L${(x - w).toFixed(
      1,
    )} ${(y + h).toFixed(1)} L${x.toFixed(1)} ${y.toFixed(1)} L${(x + w).toFixed(1)} ${(
      y + h
    ).toFixed(1)} L${(x + w).toFixed(1)} ${(y - h).toFixed(1)} Z" fill="#ffffff" stroke="${colour}" stroke-width="${sw.toFixed(
      1,
    )}"/>`;
    const stem = `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(
      1,
    )}" y2="${(y - f * 0.9).toFixed(1)}" stroke="${colour}" stroke-width="${sw.toFixed(1)}"/>`;
    const handle = `<line x1="${(x - f * 0.26).toFixed(1)}" y1="${(y - f * 0.9).toFixed(
      1,
    )}" x2="${(x + f * 0.26).toFixed(1)}" y2="${(y - f * 0.9).toFixed(1)}" stroke="${colour}" stroke-width="${sw.toFixed(
      1,
    )}"/>`;
    parts.push(rotate(backing + body + stem + handle));
  } else if (type === "union") {
    const w = f * 0.36;
    const h = f * 0.22;
    const backing = `<rect x="${(x - w * 1.3).toFixed(1)}" y="${(y - h * 1.5).toFixed(
      1,
    )}" width="${(w * 2.6).toFixed(1)}" height="${(h * 3).toFixed(1)}" fill="#ffffff"/>`;
    const body = `<rect x="${(x - w).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${(
      w * 2
    ).toFixed(1)}" height="${(h * 2).toFixed(1)}" fill="#ffffff" stroke="${colour}" stroke-width="${sw.toFixed(
      1,
    )}"/>`;
    const ridges = `<line x1="${(x - w * 0.42).toFixed(1)}" y1="${(y - h).toFixed(
      1,
    )}" x2="${(x - w * 0.42).toFixed(1)}" y2="${(y + h).toFixed(1)}" stroke="${colour}" stroke-width="${sw.toFixed(
      1,
    )}"/><line x1="${(x + w * 0.42).toFixed(1)}" y1="${(y - h).toFixed(1)}" x2="${(
      x +
      w * 0.42
    ).toFixed(1)}" y2="${(y + h).toFixed(1)}" stroke="${colour}" stroke-width="${sw.toFixed(1)}"/>`;
    parts.push(rotate(backing + body + ridges));
  } else if (type === "wall") {
    const w = f * 0.85;
    const t = f * 0.3;
    const backing = `<rect x="${(x - t * 1.6).toFixed(1)}" y="${(y - w * 1.12).toFixed(
      1,
    )}" width="${(t * 3.2).toFixed(1)}" height="${(w * 2.24).toFixed(1)}" fill="#ffffff"/>`;
    const bar = `<rect x="${(x - t / 2).toFixed(1)}" y="${(y - w).toFixed(1)}" width="${t.toFixed(
      1,
    )}" height="${(w * 2).toFixed(1)}" fill="${colour}"/>`;
    const hatches = [-0.62, -0.21, 0.21, 0.62]
      .map(
        (k) =>
          `<line x1="${(x - t).toFixed(1)}" y1="${(y + w * k).toFixed(1)}" x2="${(
            x + t
          ).toFixed(1)}" y2="${(y + w * (k - 0.22)).toFixed(1)}" stroke="#ffffff" stroke-width="${(
            t * 0.3
          ).toFixed(1)}"/>`,
      )
      .join("");
    parts.push(rotate(backing + bar + hatches));
  } else if (type === "appliance") {
    const r = f * 0.62;
    parts.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="#ffffff" stroke="${colour}" stroke-width="${sw.toFixed(
        1,
      )}"/>`,
    );
    parts.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * 0.45).toFixed(
        1,
      )}" fill="none" stroke="${colour}" stroke-width="${Math.max(1, sw * 0.8).toFixed(1)}"/>`,
    );
    parts.push(
      `<path d="M${(x - r * 0.8).toFixed(1)} ${(y - r * 0.8).toFixed(1)}l${(r * 1.6).toFixed(
        1,
      )} ${(r * 1.6).toFixed(1)}M${(x + r * 0.8).toFixed(1)} ${(y - r * 0.8).toFixed(1)}l${(
        -r * 1.6
      ).toFixed(1)} ${(r * 1.6).toFixed(1)}" stroke="${colour}" stroke-width="${Math.max(
        1,
        sw * 0.7,
      ).toFixed(1)}"/>`,
    );
  }

  if (showLabel) {
    const label = ISO_ITEMS[type].short;
    parts.push(
      text(
        x,
        y + Math.max(f * 1.28, labelSize * 1.15),
        label,
        labelSize,
        colour,
        `text-anchor="middle" font-weight="700" ${halo(labelSize)}`,
      ),
    );
  }
  return parts.join("");
}

function meterMarkup(
  x: number,
  y: number,
  scale: number,
  f: number,
  flipped = false,
): string {
  const w = METER_W * scale;
  const h = METER_H * scale;
  const pw = Math.max(4, PORT_W * scale);
  const leftX = x - PORT_X * scale;
  const rightX = x + PORT_X * scale;
  const bodyTop = y - h / 2;
  const bodyBottom = y + h / 2;
  const edgeY = flipped ? bodyBottom : bodyTop;
  const tipY = flipped ? bodyBottom + PORT_H * scale : bodyTop - PORT_H * scale;
  const portY = Math.min(edgeY, tipY);
  const portH = Math.abs(tipY - edgeY);
  const sw = Math.max(1.4, f * 0.12);
  const labelSize = Math.min(f * 0.7, w * 0.2);
  const portSize = Math.min(f * 0.45, w * 0.13);

  const parts: string[] = [];
  parts.push(
    `<rect x="${(x - w / 2).toFixed(1)}" y="${bodyTop.toFixed(1)}" width="${w.toFixed(
      1,
    )}" height="${h.toFixed(1)}" rx="${(f * 0.16).toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${(
      sw * 1.25
    ).toFixed(1)}"/>`,
  );
  parts.push(
    `<rect x="${(leftX - pw / 2).toFixed(1)}" y="${portY.toFixed(1)}" width="${pw.toFixed(
      1,
    )}" height="${portH.toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${sw.toFixed(
      1,
    )}"/>`,
  );
  parts.push(
    `<rect x="${(rightX - pw / 2).toFixed(1)}" y="${portY.toFixed(1)}" width="${pw.toFixed(
      1,
    )}" height="${portH.toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${sw.toFixed(
      1,
    )}"/>`,
  );
  parts.push(
    text(x, y + labelSize * 0.36, "MTR", labelSize, INK, `text-anchor="middle" font-weight="700"`),
  );
  if (w > f * 2.4) {
    const labY = flipped ? bodyBottom - portSize * 0.55 : bodyTop + portSize * 1.4;
    parts.push(
      text(
        x - METER_W * 0.18 * scale,
        labY,
        "GI",
        portSize,
        INK,
        `text-anchor="middle" font-weight="700"`,
      ),
    );
    parts.push(
      text(
        x + METER_W * 0.18 * scale,
        labY,
        "MLC",
        portSize,
        RED,
        `text-anchor="middle" font-weight="700"`,
      ),
    );
  }
  return parts.join("");
}

export function isometricSvg(drawing: IsometricDrawing, opts: IsoSvgOptions): string {
  const W = Math.max(240, Math.round(opts.width));
  const H = Math.max(140, Math.round(opts.height));
  const totals = opts.totals ?? "none";
  const f = Math.max(8, Math.min(W, H) * 0.036 * (opts.fontScale ?? 1));
  const sw = Math.max(1.4, f * 0.15);

  // The route is schematic: it starts at the regulator and every turn gets a
  // readable length, not an exact scale.
  const routeM: Pt[] = [{ x: 0, y: 0 }];
  for (const seg of drawing.gi.segments) {
    routeM.push(add(routeM[routeM.length - 1], dirPt(seg.dir, visualMetres(seg.length_m))));
  }

  const hasMlc =
    drawing.mlc.segments.length > 0 ||
    drawing.mlc.total_m != null ||
    drawing.mlc.items.length > 0;
  const giZoneW = W * (hasMlc ? 0.62 : 0.94);
  const padX = W * 0.035;
  const startItems = drawing.gi.items.filter((i) => i.after === 0);
  const padTop = H * 0.05;
  const bottomBand = totals === "none" ? H * 0.06 : H * 0.17;
  const availH = Math.max(80, H - padTop - bottomBand);
  const availW = Math.max(80, giZoneW - padX * 2);

  // Route bounds in schematic metres, with room for the fittings.
  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  const include = (p: Pt, pad = 0) => {
    minX = Math.min(minX, p.x - pad);
    maxX = Math.max(maxX, p.x + pad);
    minY = Math.min(minY, p.y - pad);
    maxY = Math.max(maxY, p.y + pad);
  };
  for (const p of routeM) include(p, 0.08);
  for (const item of drawing.gi.items) {
    const p = routeM[Math.max(0, Math.min(routeM.length - 1, item.after))];
    include(p, 0.16);
  }

  // The meter is a symbol, so keep its on-page size fixed: a very short route
  // must not turn the meter into a wall, and a long route must not erase it.
  const meterW = Math.max(96, Math.min(320, W * 0.12));
  const meterScale = meterW / METER_W;
  const meterH = METER_H * meterScale;
  const portRun = (METER_H + PORT_H) * meterScale; // port tip to far body edge
  const bodyEdge = PORT_H * meterScale; // port tip to near body edge
  const meterCentre = (METER_H / 2 + PORT_H) * meterScale; // port tip to centre

  const routeW = Math.max(0.35, maxX - minX);
  const routeH = Math.max(0.25, maxY - minY);
  // Put the meter on the side the route grows away from, so the pipe never
  // has to run through the meter body.
  const meterAbove = maxY > -minY;

  const computeLayout = (scale: number) => {
    const itemF = Math.min(f, Math.max(f * 0.48, scale * 0.2));
    const gap = itemF * 1.25;
    const margin = Math.max(8, f * 0.35);
    let lead =
      startItems.length > 0
        ? Math.max(22, itemF * 1.2, (startItems.length - 1) * gap + margin)
        : 0;

    // Only the part of the route that actually passes the meter's width can
    // collide with the meter. A branch far to the side must not push the
    // whole drawing away and leave the pipe floating above the port.
    const bandPad = Math.max(6, f * 0.3);
    const bandMin = (-0.04 * meterScale - bandPad) / scale;
    const bandMax = (0.96 * meterScale + bandPad) / scale;
    let bandMinY = 0;
    let bandMaxY = 0;
    for (let i = 0; i < routeM.length; i += 1) {
      const p = routeM[i];
      const q = routeM[i + 1];
      if (!q) {
        if (p.x >= bandMin && p.x <= bandMax) {
          bandMinY = Math.min(bandMinY, p.y);
          bandMaxY = Math.max(bandMaxY, p.y);
        }
        continue;
      }
      if (Math.max(p.x, q.x) >= bandMin && Math.min(p.x, q.x) <= bandMax) {
        bandMinY = Math.min(bandMinY, p.y, q.y);
        bandMaxY = Math.max(bandMaxY, p.y, q.y);
      }
    }

    if (meterAbove) {
      // Body is above the start; keep every upward point below its bottom.
      lead = Math.max(lead, -bandMinY * scale - bodyEdge + margin);
    } else {
      // Body is below the start; keep every downward point above its top.
      lead = Math.max(lead, bandMaxY * scale - bodyEdge + margin);
    }

    const startX = padX + Math.max((METER_W / 2 - PORT_X) * meterScale, -minX * scale);
    const startY = meterAbove ? padTop + lead + portRun : padTop - minY * scale;
    const giPx = routeM.map((p) => ({
      x: startX + p.x * scale,
      y: startY + p.y * scale,
    }));
    const center = {
      x: startX + PORT_X * meterScale,
      y: startY + (meterAbove ? -1 : 1) * (lead + meterCentre),
    };
    const portPx = { x: startX, y: startY + (meterAbove ? -lead : lead) };
    const mlcPortPx = { x: center.x + PORT_X * meterScale, y: portPx.y };

    const rightmost = Math.max(
      startX + maxX * scale,
      center.x + (METER_W / 2) * meterScale,
    );
    const bottommost = Math.max(
      startY + maxY * scale,
      center.y + (METER_H / 2) * meterScale,
    );
    return {
      giPx,
      giStartPx: giPx[0],
      meter: center,
      portPx,
      mlcPortPx,
      leadPx: lead,
      leadUnit: { x: 0, y: meterAbove ? -1 : 1 },
      leadGap: gap,
      itemF,
      usedW: rightmost - padX,
      usedH: bottommost - padTop,
    };
  };

  let giScale = Math.min(
    (availW - meterW * 0.7) / routeW,
    (availH - portRun - Math.max(22, f * 1.2)) / routeH,
  );
  giScale = Math.max(1.5, giScale);
  let layout = computeLayout(giScale);
  for (let guard = 0; guard < 6; guard += 1) {
    if (layout.usedW <= availW + 0.5 && layout.usedH <= availH + 0.5) break;
    giScale *= 0.87;
    layout = computeLayout(giScale);
  }

  // Centre the drawing in the free area so a tall route sits on the sheet
  // instead of hugging one corner.
  const shiftX = Math.max(0, (availW - layout.usedW) / 2);
  const shiftY = Math.max(0, (availH - layout.usedH) / 2);
  const giPx = layout.giPx.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }));
  const giStartPx = giPx[0];
  const meter = { x: layout.meter.x + shiftX, y: layout.meter.y + shiftY };
  const portPx = { x: layout.portPx.x + shiftX, y: layout.portPx.y + shiftY };
  const mlcPortPx = { x: layout.mlcPortPx.x + shiftX, y: layout.mlcPortPx.y + shiftY };
  const { leadUnit, leadGap } = layout;
  const giItemF = layout.itemF;

  const parts: string[] = [];
  const clipId = `iso-${Math.random().toString(36).slice(2, 9)}`;
  parts.push(
    `<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath><clipPath id="${clipId}-gi"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>`,
  );
  if (opts.background) {
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${opts.background}"/>`);
  }

  // Light graph-paper guide; the measurements are printed on every turn.
  const grid: GridSpec = {
    minorPx: Math.max(16, f * 1.2),
    majorPx: Math.max(48, f * 3.6),
  };
  if (opts.grid) {
    parts.push(gridMarkup(`${clipId}-gi`, giStartPx, W, H, grid, f));
  }

  // MLC schematic coordinates: one tap = one constant step.
  const mlcUnit: Pt[] = [{ x: 0, y: 0 }];
  for (const seg of drawing.mlc.segments) {
    mlcUnit.push(add(mlcUnit[mlcUnit.length - 1], dirPt(seg.dir, 1)));
  }
  const mlcStart = mlcPortPx;
  // A fixed, generous step keeps the MLC direction line readable.
  const mlcStep = Math.max(48, Math.min(90, Math.min(W, H) * 0.11));
  const mlcPx = mlcUnit.map((p) => ({
    x: mlcStart.x + p.x * mlcStep,
    y: mlcStart.y + p.y * mlcStep,
  }));

  // Pipe runs: GI is drawn first, then the meter sits over the line start.
  if (giPx.length > 1) {
    parts.push(
      `<polyline points="${giPx
        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(" ")}" fill="none" stroke="#ffffff" stroke-width="${(sw * 3.2).toFixed(
        1,
      )}" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    parts.push(
      `<polyline points="${giPx
        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(" ")}" fill="none" stroke="${INK}" stroke-width="${sw.toFixed(
        1,
      )}" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
  }
  for (const p of giPx.slice(1, -1)) {
    parts.push(
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(sw * 1.05).toFixed(
        1,
      )}" fill="${INK}"/>`,
    );
  }

  // Meter body and ports are drawn before the fittings so the R cannot hide.
  parts.push(meterMarkup(meter.x, meter.y, meterScale, f, meterAbove));

  interface Box {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }
  const occupied: Box[] = [
    {
      x1: meter.x - meterW / 2 - 5,
      y1: meter.y - meterH / 2 - f * 1.5,
      x2: meter.x + meterW / 2 + 5,
      y2: meter.y + meterH / 2 + 5,
    },
  ];
  const overlaps = (box: Box) =>
    occupied.some((o) => box.x1 < o.x2 && box.x2 > o.x1 && box.y1 < o.y2 && box.y2 > o.y1);

  const drawGiItems = () => {
    const leadLength = Math.hypot(portPx.x - giStartPx.x, portPx.y - giStartPx.y);
    if (leadLength > 1) {
      parts.push(
        `<line x1="${portPx.x.toFixed(1)}" y1="${portPx.y.toFixed(1)}" x2="${giStartPx.x.toFixed(
          1,
        )}" y2="${giStartPx.y.toFixed(1)}" stroke="${INK}" stroke-width="${Math.max(
          1,
          sw * 0.6,
        ).toFixed(1)}" opacity="0.65"/>`,
      );
    }
    const groups = new Map<number, number>();
    for (const item of drawing.gi.items) {
      const after = Math.max(0, Math.min(giPx.length - 1, item.after));
      const index = groups.get(after) ?? 0;
      groups.set(after, index + 1);
      const base = giPx[after];
      const firstDir = drawing.gi.segments[0]?.dir ?? "up";
      const dir = ISO_DIRS[after === 0 ? firstDir : drawing.gi.segments[after - 1]?.dir ?? firstDir];
      let px = base.x;
      let py = base.y;
      if (after === 0) {
        // Fittings at the port sit on the lead between the meter and the
        // regulator. The measured run starts from the last one, so the pipe
        // starts at the R and not at the bare port.
        const step = (startItems.length - 1 - index) * leadGap;
        px = giStartPx.x + leadUnit.x * step;
        py = giStartPx.y + leadUnit.y * step;
      } else if (index > 0) {
        px += dir.dx * index * giItemF * 1.25;
        py += dir.dy * index * giItemF * 1.25;
      }
      const angle = pipeAngle(drawing.gi.segments, item.after);
      const labelSize = Math.max(f * 0.5, giItemF * 0.62);
      const label = ISO_ITEMS[item.type].short;
      const labelHalfW = Math.max(giItemF * 0.45, label.length * labelSize * 0.32);
      const labelCentreY = py + Math.max(giItemF * 1.28, labelSize * 1.2);
      const labelBox: Box = {
        x1: px - labelHalfW,
        y1: labelCentreY - labelSize * 0.7,
        x2: px + labelHalfW,
        y2: labelCentreY + labelSize * 0.7,
      };
      const showLabel =
        item.type !== "regulator" &&
        item.type !== "service_regulator" &&
        !overlaps(labelBox);
      parts.push(
        itemSymbolMarkup(
          item.type,
          px,
          py,
          item.type === "service_regulator" ? Math.max(giItemF, f * 0.6) : giItemF,
          angle,
          INK,
          showLabel,
          labelSize,
        ),
      );
      occupied.push({
        x1: px - giItemF * 1.1,
        y1: py - giItemF * 1.1,
        x2: px + giItemF * 1.1,
        y2: py + giItemF * 1.3,
      });
      if (showLabel) occupied.push(labelBox);
    }
  };
  drawGiItems();

  // GI end arrow unless a fitting closes the line.
  if (giPx.length > 1) {
    const closing = drawing.gi.items.some((i) => i.after === drawing.gi.segments.length);
    if (!closing) {
      parts.push(arrowHead(giPx[giPx.length - 1], giPx[giPx.length - 2], INK, f * 0.95));
    }
  }

  // MLC is schematic: directions only, on the same grid, starting at the MLC port.
  if (hasMlc) {
    if (mlcPx.length > 1) {
      parts.push(
        `<polyline points="${mlcPx
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" ")}" fill="none" stroke="#ffffff" stroke-width="${(sw * 3).toFixed(
          1,
        )}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
      parts.push(
        `<polyline points="${mlcPx
          .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" ")}" fill="none" stroke="${RED}" stroke-width="${sw.toFixed(
          1,
        )}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
      for (const p of mlcPx.slice(1, -1)) {
        parts.push(
          `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(sw * 1.05).toFixed(
            1,
          )}" fill="${RED}"/>`,
        );
      }
    }

    const mlcItemF = Math.max(f * 0.55, Math.min(f, W * 0.012));
    const drawMlcItems = () => {
      const groups = new Map<number, number>();
      for (const item of drawing.mlc.items) {
        const after = Math.max(0, Math.min(mlcPx.length - 1, item.after));
        const index = groups.get(after) ?? 0;
        groups.set(after, index + 1);
        const base = mlcPx[after] ?? mlcStart;
        const dir = ISO_DIRS[drawing.mlc.segments[Math.max(0, after - 1)]?.dir ?? "up"];
        const px = base.x + dir.dx * index * mlcItemF * 1.2;
        const py = base.y + dir.dy * index * mlcItemF * 1.2;
        const angle = pipeAngle(drawing.mlc.segments, item.after);
        const labelSize = Math.max(f * 0.48, mlcItemF * 0.62);
        const showLabel = item.type !== "regulator" && item.type !== "service_regulator";
        parts.push(
          itemSymbolMarkup(
            item.type,
            px,
            py,
            item.type === "service_regulator" ? Math.max(mlcItemF, f * 0.6) : mlcItemF,
            angle,
            RED,
            showLabel,
            labelSize,
          ),
        );
        occupied.push({
          x1: px - mlcItemF * 1.1,
          y1: py - mlcItemF * 1.1,
          x2: px + mlcItemF * 1.1,
          y2: py + mlcItemF * 1.3,
        });
      }
    };
    drawMlcItems();

    if (drawing.mlc.total_m != null && drawing.mlc.total_m > 0) {
      const end = mlcPx[mlcPx.length - 1] ?? mlcStart;
      parts.push(
        text(
          Math.min(W - W * 0.02, end.x + f * 0.9),
          Math.max(padTop + f, end.y - f * 0.9),
          `${formatLength(drawing.mlc.total_m)} m`,
          Math.max(8, f * 0.72),
          RED,
          `font-weight="700" ${halo(Math.max(8, f * 0.72))}`,
        ),
      );
    }
    const noteSize = Math.max(6.5, f * 0.42);
    parts.push(
      text(
        W * 0.98,
        H * 0.965 - Math.max(12, f * 1.05),
        "MLC schematic · direction only",
        noteSize,
        "#94a3b8",
        `text-anchor="end" ${halo(noteSize)}`,
      ),
    );
  }

  // GI length labels with collision avoidance.
  const drawGiLabels = () => {
    for (let i = 1; i < giPx.length; i += 1) {
      const a = giPx[i - 1];
      const b = giPx[i];
      const seg = drawing.gi.segments[i - 1];
      if (!seg) continue;
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const len = Math.hypot(vx, vy) || 1;
      const ux = vx / len;
      const uy = vy / len;
      let nx = -uy;
      let ny = ux;
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      if (nx * (midX - meter.x) + ny * (midY - meter.y) < 0) {
        nx = -nx;
        ny = -ny;
      }

      const value = formatLength(seg.length_m);
      const size = f * 0.9;
      const halfW = Math.max(f * 0.45, value.length * size * 0.31);
      const halfH = size * 0.62;
      const candidates: { x: number; y: number }[] = [];
      for (const along of [0.5, 0.34, 0.66, 0.2, 0.8]) {
        for (const side of [1, -1]) {
          for (const gap of [0.95, 1.6, 2.4]) {
            candidates.push({
              x: a.x + vx * along + nx * side * f * gap,
              y: a.y + vy * along + ny * side * f * gap,
            });
          }
        }
      }

      let chosen = candidates[0];
      for (const c of candidates) {
        const box: Box = { x1: c.x - halfW, y1: c.y - halfH, x2: c.x + halfW, y2: c.y + halfH };
        const inside = box.x1 > 4 && box.x2 < giZoneW - 2 && box.y1 > 4 && box.y2 < H - 4;
        if (inside && !overlaps(box)) {
          chosen = c;
          break;
        }
      }

      const box: Box = {
        x1: chosen.x - halfW,
        y1: chosen.y - halfH,
        x2: chosen.x + halfW,
        y2: chosen.y + halfH,
      };
      occupied.push(box);

      const anchorT = Math.min(
        1,
        Math.max(0, ((chosen.x - a.x) * vx + (chosen.y - a.y) * vy) / (len * len)),
      );
      const anchorX = a.x + vx * anchorT;
      const anchorY = a.y + vy * anchorT;
      const edgeX = Math.min(Math.max(anchorX, box.x1), box.x2);
      const edgeY = Math.min(Math.max(anchorY, box.y1), box.y2);
      if (Math.hypot(anchorX - chosen.x, anchorY - chosen.y) > f * 1.3) {
        parts.push(
          `<line x1="${anchorX.toFixed(1)}" y1="${anchorY.toFixed(1)}" x2="${edgeX.toFixed(
            1,
          )}" y2="${edgeY.toFixed(1)}" stroke="${INK}" stroke-width="${Math.max(
            0.6,
            sw * 0.24,
          ).toFixed(1)}" stroke-dasharray="${(f * 0.2).toFixed(1)} ${(f * 0.16).toFixed(
            1,
          )}" opacity="0.45"/>`,
        );
      }

      parts.push(
        text(
          chosen.x,
          chosen.y + f * 0.3,
          value,
          size,
          INK,
          `text-anchor="middle" font-weight="600" ${halo(size)}`,
        ),
      );
    }
  };
  drawGiLabels();

  // Totals and scale strip.
  const totalY = H * 0.965;
  const totalSize = f * 1.0;
  const gi = giTotal(drawing);
  const mlc = drawing.mlc.total_m;
  if (totals !== "none") {
    if (gi > 0) {
      parts.push(
        text(
          W * 0.02,
          totalY,
          `GI PIPE :- ${formatLength(gi)} m`,
          totalSize,
          INK,
          `font-weight="700" ${halo(totalSize)}`,
        ),
      );
    }
    parts.push(
      text(
        W * 0.98,
        totalY,
        `MLC PIPE :- ${mlc != null ? `${formatLength(mlc)} m` : "—"}`,
        totalSize,
        RED,
        `text-anchor="end" font-weight="700" ${halo(totalSize)}`,
      ),
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif">${parts.join(
    "",
  )}</svg>`;
}

/** Small icon for a fitting legend chip. */
export function isoItemIcon(type: IsoItemType, size = 28): string {
  const f = size * 0.44;
  const body = itemSymbolMarkup(type, size / 2, size / 2 - size * 0.04, f, 0, INK, false);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif">${body}</svg>`;
}

/** Small meter icon (two ports on top) for the legend. */
export function isoMeterIcon(size = 28): string {
  const w = size * 0.68;
  const h = size * 0.38;
  const pw = size * 0.12;
  const ph = size * 0.15;
  const x = (size - w) / 2;
  const y = (size - h) / 2 + size * 0.08;
  const left = x + w * 0.25;
  const right = x + w * 0.75;
  const top = y;
  const tip = y - ph;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif"><rect x="${x.toFixed(
    1,
  )}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${(
    size * 0.05
  ).toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${Math.max(1.1, size * 0.055).toFixed(
    1,
  )}"/><rect x="${(left - pw / 2).toFixed(1)}" y="${tip.toFixed(1)}" width="${pw.toFixed(
    1,
  )}" height="${(top - tip).toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${Math.max(
    1,
    size * 0.05,
  ).toFixed(1)}"/><rect x="${(right - pw / 2).toFixed(1)}" y="${tip.toFixed(1)}" width="${pw.toFixed(
    1,
  )}" height="${(top - tip).toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${Math.max(
    1,
    size * 0.05,
  ).toFixed(1)}"/><text x="${size / 2}" y="${(y + h * 0.7).toFixed(
    1,
  )}" font-size="${(size * 0.16).toFixed(1)}" fill="${INK}" text-anchor="middle" font-weight="700">MTR</text></svg>`;
}

/** Rasterise the drawing to a white JPEG data URL (smaller than PNG). */
export async function isometricJpegDataUrl(
  drawing: IsometricDrawing,
  opts: IsoSvgOptions,
): Promise<string> {
  const svg = isometricSvg(drawing, opts);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = new Image();
  img.decoding = "async";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not render the drawing."));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(opts.width);
  canvas.height = Math.round(opts.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not render the drawing.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

/** Rasterise the drawing to a transparent PNG data URL. */
export async function isometricPngDataUrl(
  drawing: IsometricDrawing,
  opts: IsoSvgOptions,
): Promise<string> {
  const svg = isometricSvg(drawing, opts);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = new Image();
  img.decoding = "async";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not render the drawing."));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(opts.width);
  canvas.height = Math.round(opts.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not render the drawing.");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
