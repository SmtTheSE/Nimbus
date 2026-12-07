/** Types for device-health.mjs (device check-up rules). */
export interface DiskReading { name: string; mount: string; totalGB: number; freeGB: number; main: boolean }
export interface BatteryReading { percent: number | null; charging: boolean | null; state?: string; cycleCount?: number | null; healthPercent?: number | null }
export interface ProcessReading { name: string; cpu: number; memMB: number }
export interface DeviceReport {
  disks?: DiskReading[];
  battery?: BatteryReading | null;
  memory?: { totalGB: number; freeGB: number; freePercent?: number | null } | null;
  topProcesses?: ProcessReading[];
  uptimeDays?: number | null;
  network?: { online: boolean } | null;
  updates?: string[] | null;
}
export interface DeviceFinding { level: 'act' | 'warn' | 'ok'; area: string; text: string }
export function parseDf(stdout: string): DiskReading[];
export function parsePmsetBatt(stdout: string): { percent: number; charging: boolean; state: string } | null;
export function parseIoregBattery(stdout: string): { cycleCount: number | null; healthPercent: number | null } | null;
export function parsePs(stdout: string, limit?: number): ProcessReading[];
export function parseMemoryPressure(stdout: string): number | null;
export function parseSoftwareUpdate(stdout: string): string[];
export function deviceFindings(report: DeviceReport): DeviceFinding[];
export function deviceSummary(findings: DeviceFinding[]): string;
