import { useMemo } from "react";
import { isometricSvg, type IsometricDrawing, type TotalsMode } from "../lib/isometric";

/** Read-only isometric drawing, sized by its container. */
export function IsometricPreview({
  drawing,
  className = "",
  grid = true,
  totals = "full",
}: {
  drawing: IsometricDrawing;
  className?: string;
  grid?: boolean;
  totals?: TotalsMode;
}) {
  const svg = useMemo(
    () =>
      isometricSvg(drawing, {
        width: 1200,
        height: 620,
        grid,
        totals,
        background: "#ffffff",
        fontScale: 1.25,
      }),
    [drawing, grid, totals],
  );
  return <div className={`iso-preview ${className}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}
