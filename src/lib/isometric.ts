/**
 * Isometric pipe drawing for the GAIL job card.
 *
 * The supervisor taps a direction for every GI turn and enters that
 * segment's length. MLC is drawn as a route of bends with the length
 * entered once, end to end. Everything is stored as plain JSON so the
 * drawing can be reopened and edited.
 */

export type IsoDir = "up" | "down" | "left" | "right" | "in" | "out";

export interface IsoSegment {
  id: string;
  dir: IsoDir;
  /** Length in metres. MLC bends keep 0 here; the run has one total. */
  length_m: number;
}

export interface IsometricDrawing {
  version: 1;
  gi: { segments: IsoSegment[] };
  mlc: { segments: IsoSegment[]; total_m: number | null };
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

export function isIsoDir(value: unknown): value is IsoDir {
  return typeof value === "string" && value in ISO_DIRS;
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

export function emptyDrawing(): IsometricDrawing {
  return { version: 1, gi: { segments: [] }, mlc: { segments: [], total_m: null } };
}

/** Accepts anything that came back from the database and returns a safe drawing. */
export function normaliseDrawing(raw: unknown): IsometricDrawing {
  const out = emptyDrawing();
  if (!raw || typeof raw !== "object") return out;
  const value = raw as {
    gi?: { segments?: unknown };
    mlc?: { segments?: unknown; total_m?: unknown };
  };

  const gi = Array.isArray(value.gi?.segments) ? value.gi.segments : [];
  out.gi.segments = gi.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const seg = item as { id?: unknown; dir?: unknown; length_m?: unknown };
    if (!isIsoDir(seg.dir)) return [];
    const length = round2(Number(seg.length_m));
    if (!Number.isFinite(length) || length <= 0) return [];
    return [
      {
        id: typeof seg.id === "string" && seg.id ? seg.id : `gi-${index}`,
        dir: seg.dir,
        length_m: length,
      },
    ];
  });

  const mlc = Array.isArray(value.mlc?.segments) ? value.mlc.segments : [];
  out.mlc.segments = mlc.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const seg = item as { id?: unknown; dir?: unknown };
    if (!isIsoDir(seg.dir)) return [];
    return [
      {
        id: typeof seg.id === "string" && seg.id ? seg.id : `mlc-${index}`,
        dir: seg.dir,
        length_m: 0,
      },
    ];
  });

  const total = Number(value.mlc?.total_m);
  out.mlc.total_m = Number.isFinite(total) && total > 0 ? round2(total) : null;
  return out;
}

export function giTotal(drawing: IsometricDrawing): number {
  return round2(drawing.gi.segments.reduce((sum, s) => sum + s.length_m, 0));
}

export function mlcTotal(drawing: IsometricDrawing): number {
  return drawing.mlc.total_m ?? 0;
}

export function hasDrawing(drawing: IsometricDrawing | null | undefined): boolean {
  if (!drawing) return false;
  return drawing.gi.segments.length > 0 || drawing.mlc.segments.length > 0 || drawing.mlc.total_m != null;
}

export function segmentCount(drawing: IsometricDrawing): number {
  return drawing.gi.segments.length + drawing.mlc.segments.length;
}

/* ------------------------------------------------------------------ */
/* SVG rendering                                                       */
/* ------------------------------------------------------------------ */

interface Pt {
  x: number;
  y: number;
}

const METER_W = 0.72;
const METER_H = 0.46;
const REG_OFFSET = 0.62;
const REG_R = 0.115;
const STOVE_R = 0.17;
const MLC_START: Pt = { x: -0.36, y: 0.24 };

const INK = "#0f172a";
const RED = "#dc2626";
const GRID = "#94a3b8";

export type TotalsMode = "none" | "excel" | "full";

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

function gridMarkup(width: number, height: number, spacing: number, clipId: string): string {
  const t = Math.tan(Math.PI / 6);
  const paths: string[] = [];
  for (let x = 0; x <= width; x += spacing) paths.push(`M${x.toFixed(1)} 0V${height.toFixed(1)}`);
  for (let c = -height * t; c <= width; c += spacing) {
    paths.push(`M${c.toFixed(1)} 0L${(c + height * t).toFixed(1)} ${height.toFixed(1)}`);
  }
  for (let c = 0; c <= width + height * t; c += spacing) {
    paths.push(`M${c.toFixed(1)} 0L${(c - height * t).toFixed(1)} ${height.toFixed(1)}`);
  }
  return `<g clip-path="url(#${clipId})" stroke="${GRID}" stroke-width="${Math.max(
    0.5,
    spacing * 0.018,
  ).toFixed(2)}" opacity="0.25"><path d="${paths.join(" ")}"/></g>`;
}

export function isometricSvg(drawing: IsometricDrawing, opts: IsoSvgOptions): string {
  const W = Math.max(240, Math.round(opts.width));
  const H = Math.max(140, Math.round(opts.height));
  const totals = opts.totals ?? "none";
  const f = Math.max(8, Math.min(W, H) * 0.036 * (opts.fontScale ?? 1));
  const sw = Math.max(1.4, f * 0.15);

  const reg = dirPt("left", REG_OFFSET);

  const giPoints: Pt[] = [reg];
  for (const seg of drawing.gi.segments) {
    giPoints.push(add(giPoints[giPoints.length - 1], dirPt(seg.dir, seg.length_m)));
  }

  const hasMlc = drawing.mlc.total_m != null || drawing.mlc.segments.length > 0;
  const mlcDirs: IsoDir[] =
    drawing.mlc.segments.length > 0
      ? drawing.mlc.segments.map((s) => s.dir)
      : hasMlc
        ? ["up"]
        : [];
  const giRun = drawing.gi.segments.reduce((sum, s) => sum + s.length_m, 0);
  const mlcRawLength = drawing.mlc.total_m != null ? drawing.mlc.total_m : 0.6 * mlcDirs.length;
  // MLC is a schematic run on the job card. Keep it from dwarfing the GI
  // route, which is the part drawn to scale turn by turn.
  const mlcVisualTotal =
    drawing.gi.segments.length > 0 && mlcRawLength > 0
      ? Math.min(mlcRawLength, Math.max(2.4, giRun * 1.7))
      : mlcRawLength;
  const mlcStep = mlcDirs.length > 0 ? Math.max(0.35, mlcVisualTotal / mlcDirs.length) : 0;

  const mlcPoints: Pt[] = [MLC_START];
  for (const dir of mlcDirs) {
    mlcPoints.push(add(mlcPoints[mlcPoints.length - 1], dirPt(dir, mlcStep)));
  }
  const stove = mlcPoints[mlcPoints.length - 1];

  // Bounds in metres.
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
  include(reg, REG_R + 0.08);
  include(MLC_START, 0.06);
  for (const p of giPoints) include(p, 0.06);
  for (const p of mlcPoints) include(p, 0.06);
  if (hasMlc) include(stove, STOVE_R + 0.14);

  const rawSpanX = Math.max(0.6, maxX - minX);
  const rawSpanY = Math.max(0.4, maxY - minY);
  const spanX = Math.max(rawSpanX, 2.3);
  const spanY = Math.max(rawSpanY, 1.35);

  const padX = W * 0.055;
  const padTop = H * 0.06;
  const bottomBand = totals === "none" ? H * 0.05 : H * 0.17;
  const availW = Math.max(40, W - padX * 2);
  const availH = Math.max(40, H - padTop - bottomBand);
  const scale = Math.min(availW / spanX, availH / spanY);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const ox = W / 2 - cx * scale;
  const oy = padTop + availH / 2 - cy * scale;
  const map = (p: Pt): Pt => ({ x: ox + p.x * scale, y: oy + p.y * scale });

  const meter = map({ x: 0, y: 0 });
  const regPx = map(reg);
  const giPx = giPoints.map(map);
  const mlcPx = mlcPoints.map(map);
  const stovePx = map(stove);

  const mw = METER_W * scale;
  const mh = METER_H * scale;
  const rr = Math.max(f * 0.5, REG_R * scale);
  const sr = Math.max(f * 0.55, STOVE_R * scale);

  const parts: string[] = [];
  const clipId = `iso-${Math.random().toString(36).slice(2, 9)}`;
  parts.push(`<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>`);
  if (opts.background) {
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${opts.background}"/>`);
  }
  if (opts.grid) parts.push(gridMarkup(W, H, Math.max(14, f * 1.25), clipId));

  // Meter to regulator lead, then the two pipe runs.
  parts.push(
    `<line x1="${meter.x.toFixed(1)}" y1="${meter.y.toFixed(1)}" x2="${regPx.x.toFixed(
      1,
    )}" y2="${regPx.y.toFixed(1)}" stroke="${INK}" stroke-width="${sw.toFixed(
      1,
    )}" stroke-linecap="round"/>`,
  );
  if (giPx.length > 1) {
    parts.push(
      `<polyline points="${giPx.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}" fill="none" stroke="${INK}" stroke-width="${sw.toFixed(
        1,
      )}" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
  }
  if (mlcPx.length > 1) {
    parts.push(
      `<polyline points="${mlcPx.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}" fill="none" stroke="${RED}" stroke-width="${sw.toFixed(
        1,
      )}" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
  }

  // Bend dots.
  for (const p of giPx.slice(1, -1)) {
    parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(sw * 1.05).toFixed(1)}" fill="${INK}"/>`);
  }
  for (const p of mlcPx.slice(1, -1)) {
    parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(sw * 0.9).toFixed(1)}" fill="${RED}"/>`);
  }

  // GI end arrow (riser direction).
  if (giPx.length > 1) {
    parts.push(arrowHead(giPx[giPx.length - 1], giPx[giPx.length - 2], INK, f * 0.95));
  }

  // Meter and regulator symbols sit on top of the pipe ends.
  parts.push(
    `<rect x="${(meter.x - mw / 2).toFixed(1)}" y="${(meter.y - mh / 2).toFixed(1)}" width="${mw.toFixed(
      1,
    )}" height="${mh.toFixed(1)}" rx="${(f * 0.18).toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${(
      sw * 1.35
    ).toFixed(1)}"/>`,
  );
  parts.push(
    text(meter.x, meter.y + f * 0.38, "M", f * 1.15, INK, `text-anchor="middle" font-weight="700"`),
  );

  parts.push(
    `<circle cx="${regPx.x.toFixed(1)}" cy="${regPx.y.toFixed(1)}" r="${rr.toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="${(
      sw * 1.35
    ).toFixed(1)}"/>`,
  );
  parts.push(
    text(regPx.x, regPx.y + f * 0.3, "R", f * 0.92, INK, `text-anchor="middle" font-weight="700"`),
  );

  // Stove / burner at the MLC end.
  if (hasMlc && mlcPx.length > 1) {
    parts.push(
      `<circle cx="${stovePx.x.toFixed(1)}" cy="${stovePx.y.toFixed(1)}" r="${sr.toFixed(1)}" fill="#ffffff" stroke="${RED}" stroke-width="${(
        sw * 1.2
      ).toFixed(1)}"/>`,
    );
    parts.push(
      `<circle cx="${stovePx.x.toFixed(1)}" cy="${stovePx.y.toFixed(1)}" r="${(sr * 0.45).toFixed(
        1,
      )}" fill="none" stroke="${RED}" stroke-width="${Math.max(1, sw * 0.6).toFixed(1)}"/>`,
    );
    parts.push(
      `<path d="M${(stovePx.x - sr * 0.75).toFixed(1)} ${(stovePx.y - sr * 0.75).toFixed(1)}l${(
        sr * 1.5
      ).toFixed(1)} ${(sr * 1.5).toFixed(1)}M${(stovePx.x + sr * 0.75).toFixed(1)} ${(
        stovePx.y -
        sr * 0.75
      ).toFixed(1)}l${(-sr * 1.5).toFixed(1)} ${(sr * 1.5).toFixed(1)}" stroke="${RED}" stroke-width="${Math.max(
        1,
        sw * 0.45,
      ).toFixed(1)}"/>`,
    );
    parts.push(
      text(stovePx.x, stovePx.y + sr + f * 0.95, "STOVE", f * 0.78, RED, `text-anchor="middle" font-weight="600"`),
    );
  }

  // GI length on every turn. Try both sides and a few offsets so the numbers
  // stay clear of the symbols and of each other.
  interface Box {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }
  const occupied: Box[] = [
    { x1: meter.x - mw / 2 - 4, y1: meter.y - mh / 2 - 4, x2: meter.x + mw / 2 + 4, y2: meter.y + mh / 2 + 4 },
    { x1: regPx.x - rr - 4, y1: regPx.y - rr - 4, x2: regPx.x + rr + 4, y2: regPx.y + rr + 4 },
  ];
  if (hasMlc && mlcPx.length > 1) {
    occupied.push({
      x1: stovePx.x - sr - 4,
      y1: stovePx.y - sr - 4,
      x2: stovePx.x + sr + 4,
      y2: stovePx.y + sr + f * 1.4,
    });
  }
  const overlaps = (box: Box) =>
    occupied.some(
      (o) => box.x1 < o.x2 && box.x2 > o.x1 && box.y1 < o.y2 && box.y2 > o.y1,
    );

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
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    if (nx * (mx - meter.x) + ny * (my - meter.y) < 0) {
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
      Math.max(
        0,
        ((chosen.x - a.x) * vx + (chosen.y - a.y) * vy) / (len * len),
      ),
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

  // Totals strip.
  const totalY = totals === "excel" ? H * 0.975 : H * 0.965;
  const totalSize = f * (totals === "excel" ? 1.28 : 1.02);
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
    if (mlc != null && mlc > 0) {
      if (totals === "full") {
        parts.push(
          text(
            W * 0.97,
            totalY,
            `MLC PIPE :- ${formatLength(mlc)} m`,
            totalSize,
            RED,
            `text-anchor="end" font-weight="700" ${halo(totalSize)}`,
          ),
        );
      } else {
        parts.push(
          text(
            W * 0.835,
            totalY,
            `${formatLength(mlc)} m`,
            totalSize,
            RED,
            `font-weight="700" ${halo(totalSize)}`,
          ),
        );
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif">${parts.join(
    "",
  )}</svg>`;
}

/** SVG as a data URL, ready for an <img> or a canvas. */
export function isometricDataUrl(drawing: IsometricDrawing, opts: IsoSvgOptions): string {
  const svg = isometricSvg(drawing, opts);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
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
