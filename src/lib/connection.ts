import type { ConnectionType } from "./types";

export const CONNECTION_TYPES: { id: ConnectionType; label: string; hint: string }[] = [
  { id: "domestic", label: "Domestic", hint: "Flats, villas and homes" },
  { id: "commercial", label: "Commercial", hint: "Shops, restaurants and offices" },
  { id: "industrial", label: "Industrial", hint: "Factories, plants and workshops" },
];

export function connectionLabel(type: ConnectionType | null | undefined): string {
  return CONNECTION_TYPES.find((t) => t.id === type)?.label ?? "Domestic";
}

/** Badge classes for the classification chip. */
export function connectionBadge(type: ConnectionType | null | undefined): string {
  switch (type) {
    case "commercial":
      return "bg-sky-50 text-sky-700";
    case "industrial":
      return "bg-violet-50 text-violet-700";
    default:
      return "bg-slate-100 text-slate-600";
  }
}

/** A flat's own tag wins, otherwise the site default. */
export function effectiveConnectionType(
  siteType: ConnectionType | null | undefined,
  flatType: ConnectionType | null | undefined,
): ConnectionType {
  return flatType ?? siteType ?? "domestic";
}

export function isMixedConnection(
  siteType: ConnectionType | null | undefined,
  flatType: ConnectionType | null | undefined,
): boolean {
  return !!flatType && !!siteType && flatType !== siteType;
}
