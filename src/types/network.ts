export interface NetworkInterfaceInfo {
  name: string;
  ip: string;
  mac: string | null;
  netmask: string;
  cidr: string;
  isVirtual: boolean;
}

export type DeviceRole = "self" | "gateway" | "device";

export interface NetworkDevice {
  ip: string;
  hostname: string | null;
  mac: string | null;
  vendor: string | null;
  latency: string | null;
  role: DeviceRole;
  source: string;
}

export interface ScanResult {
  ok: boolean;
  error?: string;
  cidr?: string;
  interface?: NetworkInterfaceInfo | null;
  interfaces: NetworkInterfaceInfo[];
  gateway: string | null;
  method: string;
  devices: NetworkDevice[];
  durationMs: number;
  scannedAt: string;
}

export interface NetworkAPI {
  isElectron: boolean;
  getInterfaces: () => Promise<{
    interfaces: NetworkInterfaceInfo[];
    gateway: string | null;
  }>;
  scanNetwork: (cidr?: string) => Promise<ScanResult>;
}

declare global {
  interface Window {
    networkAPI?: NetworkAPI;
  }
}
