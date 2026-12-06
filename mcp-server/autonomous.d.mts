export const AUTONOMOUS_FILE: string;
export function autonomousPath(dataDir: string): string;
export function readAutonomous(dataDir: string): { enabled: boolean; enabledAt: string | null };
export function isAutonomous(dataDir: string): boolean;
export function writeAutonomous(dataDir: string, enabled: boolean, now?: Date): { enabled: boolean; enabledAt: string | null };
export function ensureAutonomousDefault(dataDir: string, now?: Date): { enabled: boolean; enabledAt: string | null };
