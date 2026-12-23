/** A cafe's linked devices (kiosk PCs and PS TVs): types and wording for the Devices tab. */

export type CafeDevice = {
  console_id: number;
  name: string;
  station_type: string;
  device_type: 'PC_KIOSK' | 'CONSOLE_TV';
  kiosk_id: string | null;
  linked_at: string | null;
  last_seen_at: string | null;
  online: boolean;
  session_running: boolean;
};

export type UnlinkResult = {
  unlinked: Array<{ console_id: number; name: string }>;
  skipped: Array<{ console_id: number; name: string | null; reason: string }>;
  devices: CafeDevice[];
};

export const count = (n: number) => `${n} device${n === 1 ? '' : 's'}`;

/** Devices that can be unlinked now. The backend skips one with a session on it, so don't offer it. */
export function unlinkable(devices: CafeDevice[]) {
  return devices.filter((d) => !d.session_running);
}

/** Selected ids that are still on the list and free, so a stale tick never reaches the server. */
export function validSelection(devices: CafeDevice[], selected: number[]) {
  const ids = new Set(unlinkable(devices).map((d) => d.console_id));
  return selected.filter((id) => ids.has(id));
}

/** `null` means every device of the cafe. */
export function unlinkBody(consoleIds: number[] | null) {
  return consoleIds === null ? { all: true } : { console_ids: consoleIds };
}

export function resultText(result: Pick<UnlinkResult, 'unlinked' | 'skipped'>) {
  const parts: string[] = [];
  if (result.unlinked.length) parts.push(`Unlinked ${result.unlinked.map((d) => d.name).join(', ')}. The cafe can link ${result.unlinked.length === 1 ? 'it' : 'them'} again now.`);
  for (const d of result.skipped) parts.push(`${d.name || `Station ${d.console_id}`} not unlinked: ${d.reason}`);
  return parts.join(' ') || 'No device was linked.';
}
