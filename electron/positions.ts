import type { Position } from "./types";
export const isPosition = (value: unknown): value is Position =>
  value === "developer" || value === "manager" || value === "accountant";
export const positionLabel: Record<Position, string> = {
  developer: "개발 팀원",
  manager: "팀장",
  accountant: "경리",
};
export const reservedSeats = { manager: 8, accountant: 9 } as const;
