export interface RoutineSettings {
  time: string;
  text: string;
  enabled: boolean;
}

export interface DailyRoutine extends RoutineSettings {
  id: string;
  lastRunDay?: string;
}

const officeClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function routineClock(now: number) {
  const [day, time] = officeClock.format(now).split(" ");
  return { day, time };
}

export function isRoutineTime(value: unknown): value is string {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function routineIsDue(routine: DailyRoutine, { day, time }: ReturnType<typeof routineClock>) {
  return routine.enabled && routine.time <= time && (!routine.lastRunDay || routine.lastRunDay < day);
}
