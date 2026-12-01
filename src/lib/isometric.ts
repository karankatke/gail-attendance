/**
 * Isometric pipe drawing for the GAIL job card.
 *
 * Both GI and MLC are drawn the same way: the supervisor taps a direction
 * for every turn and enters that segment's length. Fittings (regulator,
 * isolation valve, appliance valve, union, wall, appliance) are added at the
 * current end of the active run. The meter is fixed at the origin and has two
 * ports on top: GI on the left and MLC on the right.
 */

export type IsoDir = "up" | "down" | "left" | "right" | "in" | "out";

export interface IsoSegment {
  id: string;
  dir: IsoDir;
  /** Length in metres. */
  length_m: number;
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
  /** Inserted after this many segments (0 = at the meter port). */
  after: number;
}

export interface IsoRun {
  segments: IsoSegment[];
  items: IsoItem[];
}

export interface IsometricDrawing {
  version: 2;
  gi: IsoRun;
  mlc: IsoRun;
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
  appliance: { label: "Appliance", short: "APP", hint: "Stove / appliance" },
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

export function newItem(type: IsoItemType, after: number): IsoItem {
  return { id: uid("fit"), type, after: Math.max(0, Math.round(after)) };
}

export function emptyDrawing(): IsometricDrawing {
  return {
    version: 2,
    gi: { segments: [], items: [] },
    mlc: { segments: [], items: [] },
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

/** Convert an older one-total MLC run into measured turns. */
function spreadLegacyMlc(segments: IsoSegment[], total: number): IsoSegment[] {
  if (segments.length === 0) {
    return total > 0 ? [{ id: uid("seg"), dir: "up", length_m: round2(total) }] : [];
  }
  if (total <= 0) return segments;
  const n = segments.length;
  const per = Math.floor((total / n) * 100) / 100;
  let remaining = round2(total);
  return segments.map((seg, index) => {
    const length = index === n - 1 ? remaining : per;
    remaining = round2(remaining - length);
    return { ...seg, length_m: round2(length) };
  });
}

function normaliseRun(raw: unknown, legacyTotal?: number): IsoRun {
  const value = (raw ?? {}) as { segments?: unknown; items?: unknown; total_m?: unknown };
  let segments = parseSegments(value.segments);
  const total =
    legacyTotal != null
      ? Number(legacyTotal)
      : Number.isFinite(Number(value.total_m))
        ? Number(value.total_m)
        : 0;
  const needsLengths = segments.length > 0 && segments.every((s) => s.length_m <= 0);
  const hasLegacyTotal = Number.isFinite(total) && total > 0;
  if (hasLegacyTotal && (needsLengths || segments.length === 0)) {
    segments = spreadLegacyMlc(segments, total);
  }
  return {
    segments,
    items: parseItems(value.items, segments.length),
  };
}

/** Accepts anything that came back from the database and returns a safe drawing. */
export function normaliseDrawing(raw: unknown): IsometricDrawing {
  if (!raw || typeof raw !== "object") return emptyDrawing();
  const value = raw as {
    gi?: unknown;
    mlc?: { total_m?: unknown; segments?: unknown; items?: unknown };
  };
  const legacyMlcTotal = Number(value.mlc?.total_m);
  return {
    version: 2,
    gi: normaliseRun(value.gi),
    mlc: normaliseRun(value.mlc, Number.isFinite(legacyMlcTotal) ? legacyMlcTotal : undefined),
  };
}

export function runTotal(run: IsoRun): number {
  return round2(run.segments.reduce((sum, s) => sum + s.length_m, 0));
}

export function giTotal(drawing: IsometricDrawing): number {
  return runTotal(drawing.gi);
}

export function mlcTotal(drawing: IsometricDrawing): number {
  return runTotal(drawing.mlc);
}

export function hasDrawing(drawing: IsometricDrawing | null | undefined): boolean {
  if (!drawing) return false;
  return (
    drawing.gi.segments.length > 0 ||
    drawing.gi.items.length > 0 ||
    drawing.mlc.segments.length > 0 ||
    drawing.mlc.items.length > 0
  );
}

/* ------------------------------------------------------------------ */
/* SVG rendering                                                       */
/* ------------------------------------------------------------------ */

interface Pt {
  x: number;
  y: number;
}

// Meter dimensions in metres. The two ports sit on the top edge.
const METER_W = 1.0;
const METER_H = 0.62;
const PORT_W = 0.08;
const PORT_H = 0.14;
const PORT_X = METER_W / 2 - PORT_W / 2;
const METER_TOP = -METER_H / 2;
const PORT_TIP = METER_TOP - PORT_H;

const INK = "#0f172a";
const RED = "#dc2626";
const GRID = "#94a3b8";

export type TotalsMode = "none" | "full";

export interface IsoSvgOptions {
  width: number;
  height: number;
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

function gridMarkup(
  width: number,
  height: number,
  spacing: number,
  clipId: string,
  originX: number,
  originY: number,
): string {
  const t = Math.tan(Math.PI / 6);
  const paths: string[] = [];

  const startX = ((originX % spacing) + spacing) % spacing;
  for (let x = startX; x <= width + spacing; x += spacing) {
    paths.push(`M${x.toFixed(1)} 0V${height.toFixed(1)}`);
  }

  const kMax = Math.ceil((height + width * t) / spacing) + 2;
  for (let k = -kMax; k <= kMax; k += 1) {
    const offset = k * spacing;
    const plusY0 = originY - t * originX + offset;
    const plusY1 = originY + t * (width - originX) + offset;
    paths.push(`M0 ${plusY0.toFixed(1)}L${width.toFixed(1)} ${plusY1.toFixed(1)}`);
    const minusY0 = originY + t * originX + offset;
    const minusY1 = originY - t * (width - originX) + offset;
    paths.push(`M0 ${minusY0.toFixed(1)}L${width.toFixed(1)} ${minusY1.toFixed(1)}`);
  }

  return `<g clip-path="url(#${clipId})" stroke="${GRID}" stroke-width="${Math.max(
    0.5,
    spacing * 0.018,
  ).toFixed(2)}" opacity="0.25"><path d="${paths.join(" ")}"/></g>`;
}

function pipeAngle(segments: IsoSegment[], after: number): number {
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
    const r = f * 0.55;
    parts.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="#ffffff" stroke="${colour}" stroke-width="${sw.toFixed(
        1,
      )}"/>`,
    );
    parts.push(text(x, y + f * 0.3, "R", f * 0.78, colour, `text-anchor="middle" font-weight="700"`));
  } else if (type === "service_regulator") {
    const w = f * 0.56;
    const h = f * 0.52;
    const topW = w * 0.58;
    const body = `<path d="M${(x - w).toFixed(1)} ${(y + h / 2).toFixed(1)} L${(x + w).toFixed(
      1,
    )} ${(y + h / 2).toFixed(1)} L${(x + topW).toFixed(1)} ${(y - h / 2).toFixed(
      1,
    )} L${(x - topW).toFixed(1)} ${(y - h / 2).toFixed(
      1,
    )} Z" fill="#ffffff" stroke="${colour}" stroke-width="${sw.toFixed(1)}"/>`;
    parts.push(rotate(body));
    parts.push(
      text(x, y + f * 0.19, "SR", f * 0.55, colour, `text-anchor="middle" font-weight="700"`),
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
    const t = f * 0.26;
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

function meterMarkup(x: number, y: number, scale: number, f: number): string {
  const w = METER_W * scale;
  const h = METER_H * scale;
  const pw = Math.max(4, PORT_W * scale);
  const leftX = x - PORT_X * scale;
  const rightX = x + PORT_X * scale;
  const top = y + METER_TOP * scale;
  const tip = y + PORT_TIP * scale;
  const sw = Math.max(1.4, f * 0.12);
  const labelSize = Math.min(f * 0.7, w * 0.2);
  const portSize = Math.min(f * 0.45, w * 0.13);

  const parts: string[] = [];
  parts.push(
    `<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w.toFixed(
      1,
    )}" height="${h.toFixed(1)}" rx="${(f * 0.16).toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${(
      sw * 1.25
    ).toFixed(1)}"/>`,
  );
  parts.push(
    `<rect x="${(leftX - pw / 2).toFixed(1)}" y="${tip.toFixed(1)}" width="${pw.toFixed(
      1,
    )}" height="${(top - tip).toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${sw.toFixed(
      1,
    )}"/>`,
  );
  parts.push(
    `<rect x="${(rightX - pw / 2).toFixed(1)}" y="${tip.toFixed(1)}" width="${pw.toFixed(
      1,
    )}" height="${(top - tip).toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${sw.toFixed(
      1,
    )}"/>`,
  );
  parts.push(
    text(x, y + labelSize * 0.36, "MTR", labelSize, INK, `text-anchor="middle" font-weight="700"`),
  );
  if (w > f * 2.4) {
    parts.push(
      text(
        x - METER_W * 0.18 * scale,
        top + portSize * 1.4,
        "GI",
        portSize,
        INK,
        `text-anchor="middle" font-weight="700"`,
      ),
    );
    parts.push(
      text(
        x + METER_W * 0.18 * scale,
        top + portSize * 1.4,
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

  const giStart: Pt = { x: -PORT_X, y: PORT_TIP };
  const mlcStart: Pt = { x: PORT_X, y: PORT_TIP };

  const giPoints: Pt[] = [giStart];
  for (const seg of drawing.gi.segments) {
    giPoints.push(add(giPoints[giPoints.length - 1], dirPt(seg.dir, seg.length_m)));
  }
  const mlcPoints: Pt[] = [mlcStart];
  for (const seg of drawing.mlc.segments) {
    mlcPoints.push(add(mlcPoints[mlcPoints.length - 1], dirPt(seg.dir, seg.length_m)));
  }

  // Bounds in metres, including the meter body and its two ports.
  let minX = -METER_W / 2;
  let maxX = METER_W / 2;
  let minY = -METER_H / 2;
  let maxY = METER_H / 2;
  const include = (p: Pt, pad = 0) => {
    minX = Math.min(minX, p.x - pad);
    maxX = Math.max(maxX, p.x + pad);
    minY = Math.min(minY, p.y - pad);
    maxY = Math.max(maxY, p.y + pad);
  };
  include({ x: -PORT_X, y: PORT_TIP }, PORT_W / 2 + 0.05);
  include({ x: PORT_X, y: PORT_TIP }, PORT_W / 2 + 0.05);
  for (const p of giPoints) include(p, 0.07);
  for (const p of mlcPoints) include(p, 0.07);

  const rawSpanX = Math.max(0.8, maxX - minX);
  const rawSpanY = Math.max(0.6, maxY - minY);
  const spanX = Math.max(rawSpanX, 2.7);
  const spanY = Math.max(rawSpanY, 1.7);

  const padX = W * 0.06;
  const padTop = H * 0.07;
  const bottomBand = totals === "none" ? H * 0.05 : H * 0.17;
  const availW = Math.max(50, W - padX * 2);
  const availH = Math.max(50, H - padTop - bottomBand);
  const scale = Math.min(availW / spanX, availH / spanY);
  const itemF = Math.min(f, Math.max(f * 0.4, scale * 0.22));

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const ox = W / 2 - cx * scale;
  const oy = padTop + availH / 2 - cy * scale;
  const map = (p: Pt): Pt => ({ x: ox + p.x * scale, y: oy + p.y * scale });

  const meter = map({ x: 0, y: 0 });
  const giPx = giPoints.map(map);
  const mlcPx = mlcPoints.map(map);

  const parts: string[] = [];
  const clipId = `iso-${Math.random().toString(36).slice(2, 9)}`;
  parts.push(
    `<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>`,
  );
  if (opts.background) {
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${opts.background}"/>`);
  }
  if (opts.grid) {
    const gridSteps = [0.1, 0.2, 0.25, 0.5, 1, 2, 5];
    const gridTarget = Math.max(34, f * 1.3);
    const gridStepM = gridSteps.find((s) => s * scale >= gridTarget) ?? 5;
    const gridSpacing = Math.max(16, gridStepM * scale);
    parts.push(gridMarkup(W, H, gridSpacing, clipId, meter.x, meter.y));
  }

  // Pipe runs.
  const runMarkup = (points: Pt[], colour: string) => {
    if (points.length < 2) return;
    parts.push(
      `<polyline points="${points
        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(" ")}" fill="none" stroke="${colour}" stroke-width="${sw.toFixed(
        1,
      )}" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
  };
  runMarkup(giPx, INK);
  runMarkup(mlcPx, RED);

  // Bend dots.
  for (const p of giPx.slice(1, -1)) {
    parts.push(
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(sw * 1.05).toFixed(
        1,
      )}" fill="${INK}"/>`,
    );
  }
  for (const p of mlcPx.slice(1, -1)) {
    parts.push(
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(sw * 1.05).toFixed(
        1,
      )}" fill="${RED}"/>`,
    );
  }

  // End arrows unless a wall or appliance closes the run.
  const drawEnd = (points: Pt[], run: IsoRun, colour: string) => {
    if (points.length < 2) return;
    const closing = run.items.some((i) => i.after === run.segments.length);
    if (closing) return;
    parts.push(arrowHead(points[points.length - 1], points[points.length - 2], colour, f * 0.95));
  };
  drawEnd(giPx, drawing.gi, INK);
  drawEnd(mlcPx, drawing.mlc, RED);

  // Fittings. Track their boxes so segment labels can avoid them.
  interface Box {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }
  const occupied: Box[] = [
    {
      x1: meter.x - (METER_W * scale) / 2 - 5,
      y1: meter.y - (METER_H * scale) / 2 - f * 1.2,
      x2: meter.x + (METER_W * scale) / 2 + 5,
      y2: meter.y + (METER_H * scale) / 2 + 5,
    },
  ];
  const overlaps = (box: Box) =>
    occupied.some((o) => box.x1 < o.x2 && box.x2 > o.x1 && box.y1 < o.y2 && box.y2 > o.y1);

  const drawItems = (run: IsoRun, points: Pt[], colour: string) => {
    for (const item of run.items) {
      const index = Math.max(0, Math.min(points.length - 1, item.after));
      const base = points[index];
      let px = base.x;
      let py = base.y;
      // Nudge fittings at the very start along the first turn so they do not
      // sit on top of the meter ports.
      if (item.after === 0 && run.segments.length > 0 && points.length > 1) {
        const first = run.segments[0];
        const segLen = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
        const offset = Math.min(scale * 0.25, itemF * 0.9, segLen * 0.4);
        const d = ISO_DIRS[first.dir];
        px += d.dx * offset;
        py += d.dy * offset;
      }
      const angle = pipeAngle(run.segments, item.after);
      const labelSize = Math.max(f * 0.5, itemF * 0.62);
      const label = ISO_ITEMS[item.type].short;
      const labelHalfW = Math.max(itemF * 0.45, label.length * labelSize * 0.32);
      const labelCentreY = py + Math.max(itemF * 1.28, labelSize * 1.15);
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
        itemSymbolMarkup(item.type, px, py, itemF, angle, colour, showLabel, labelSize),
      );
      occupied.push({
        x1: px - itemF * 0.9,
        y1: py - itemF * 0.9,
        x2: px + itemF * 0.9,
        y2: py + itemF * 1.1,
      });
      if (showLabel) occupied.push(labelBox);
    }
  };
  drawItems(drawing.gi, giPx, INK);
  drawItems(drawing.mlc, mlcPx, RED);

  // Meter and its two top ports sit above the pipe ends.
  parts.push(meterMarkup(meter.x, meter.y, scale, f));

  // Length on every turn, for both runs.

  const drawLabels = (run: IsoRun, points: Pt[], colour: string) => {
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      const seg = run.segments[i - 1];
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
      const size = f * 0.92;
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
        const inside = box.x1 > 4 && box.x2 < W - 4 && box.y1 > 4 && box.y2 < H - 4;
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
          )}" y2="${edgeY.toFixed(1)}" stroke="${colour}" stroke-width="${Math.max(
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
          colour,
          `text-anchor="middle" font-weight="600" ${halo(size)}`,
        ),
      );
    }
  };

  drawLabels(drawing.gi, giPx, INK);
  drawLabels(drawing.mlc, mlcPx, RED);

  // Totals strip.
  const totalY = H * 0.965;
  const totalSize = f * 1.02;
  const gi = giTotal(drawing);
  const mlc = mlcTotal(drawing);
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
    if (mlc > 0) {
      parts.push(
        text(
          W * 0.98,
          totalY,
          `MLC PIPE :- ${formatLength(mlc)} m`,
          totalSize,
          RED,
          `text-anchor="end" font-weight="700" ${halo(totalSize)}`,
        ),
      );
    }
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
