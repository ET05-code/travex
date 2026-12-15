/** Shared by the Devices server actions and their client components ("use server" files may only export functions). */
export interface DeviceActionState {
  ok: boolean;
  message: string | null;
  /** Present only right after creating or rotating: it cannot be shown again. */
  apiKey?: string;
  macAddress?: string;
}

export const DEVICE_INITIAL: DeviceActionState = { ok: false, message: null };
