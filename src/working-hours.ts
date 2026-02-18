export interface WorkingHoursConfig {
  /** Whether working hours enforcement is enabled. */
  enabled: boolean;
  /** Start hour in 24h format (0-23). */
  startHour: number;
  /** End hour in 24h format (0-23). E.g., 18 means messages blocked from 18:00 onward. */
  endHour: number;
  /** Days of the week that are working days (0=Sunday, 6=Saturday). */
  workDays: number[];
  /** IANA timezone string (e.g., "America/New_York"). Defaults to system timezone. */
  timezone?: string;
}

export const DEFAULT_WORKING_HOURS: WorkingHoursConfig = {
  enabled: false,
  startHour: 9,
  endHour: 18,
  workDays: [1, 2, 3, 4, 5], // Monday–Friday
};

/**
 * Check if the current time is within working hours.
 * Returns null if allowed, or an error string if outside working hours.
 */
export function checkWorkingHours(
  config: WorkingHoursConfig,
  now: Date = new Date()
): string | null {
  if (!config.enabled) return null;

  const localNow = config.timezone
    ? new Date(now.toLocaleString("en-US", { timeZone: config.timezone }))
    : now;

  const day = localNow.getDay();
  const hour = localNow.getHours();

  if (!config.workDays.includes(day)) {
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return `Outside working hours: today is ${dayNames[day]}, which is not a configured work day. Work days: ${config.workDays.map((d) => dayNames[d]).join(", ")}. Adjust "workingHours" in config to change this.`;
  }

  if (config.startHour === config.endHour) {
    // Same start and end means all hours are allowed
    return null;
  }

  if (config.startHour < config.endHour) {
    // Normal range: e.g., 9–18
    if (hour < config.startHour || hour >= config.endHour) {
      return `Outside working hours: current time is ${hour}:${String(localNow.getMinutes()).padStart(2, "0")}, working hours are ${config.startHour}:00–${config.endHour}:00. Adjust "workingHours" in config to change this.`;
    }
  } else {
    // Overnight range: e.g., 22–6 (night shift)
    if (hour >= config.endHour && hour < config.startHour) {
      return `Outside working hours: current time is ${hour}:${String(localNow.getMinutes()).padStart(2, "0")}, working hours are ${config.startHour}:00–${config.endHour}:00. Adjust "workingHours" in config to change this.`;
    }
  }

  return null;
}
