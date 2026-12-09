import type { CampusEdge, CampusNode, Venue } from '@remote-bites/contracts';

export interface Campus {
  venue: Venue;
  nodes: CampusNode[];
  edges: CampusEdge[];
}

/** Places a diner can be "at": blocks, hostels, the library. Food counters are destinations, not origins. */
export function originPlaces(campus: Campus | undefined): CampusNode[] {
  return (campus?.nodes ?? []).filter((n) => n.kind !== 'food' && n.kind !== 'landmark');
}

export function placeLabel(campus: Campus | undefined, id: string | null | undefined): string {
  if (!id) return 'Set your spot';
  return campus?.nodes.find((n) => n.id === id)?.label ?? id.toUpperCase();
}

export const mins = (seconds: number) => Math.max(1, Math.round(seconds / 60));
