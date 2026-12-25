import { isDatabaseConnected } from "../config/database";

export interface HealthStatus {
  status: "ok" | "degraded";
  database: "up" | "down";
  uptimeSeconds: number;
  timestamp: string;
}

/** Deliberately minimal: no versions, hostnames, connection strings or environment details. */
export function getHealth(): HealthStatus {
  const dbUp = isDatabaseConnected();
  return {
    status: dbUp ? "ok" : "degraded",
    database: dbUp ? "up" : "down",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}
