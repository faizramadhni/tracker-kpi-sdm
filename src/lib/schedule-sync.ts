/**
 * Dynamic schedule consistency checks for workplan tasks and survey settings.
 * Replaces static seeded `schedule_warning` text so warnings always reflect live DB dates.
 */

export interface ScheduleTaskInput {
  code: string;
  status: string;
  start_date: string;
  end_date: string;
  actual_end_date?: string | null;
  schedule_warning?: string | null;
}

export interface ScheduleSettingsInput {
  survey_close_date?: string | null;
  survey_p2_date?: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(val: unknown): val is string {
  return typeof val === "string" && ISO_DATE_RE.test(val.trim());
}

/**
 * Computes a live schedule warning for a workplan task based on current task dates
 * and `system_settings` (`survey_close_date`, `survey_p2_date`). Returns `null` when synced.
 */
export function computeTaskScheduleWarning(
  task: ScheduleTaskInput,
  settings: ScheduleSettingsInput
): string | null {
  const startDate = String(task.start_date || "").trim();
  const endDate = String(task.end_date || "").trim();
  const actualEndDate = String(task.actual_end_date || "").trim();

  if (isValidIsoDate(startDate) && isValidIsoDate(endDate) && startDate > endDate) {
    return `Jadwal tidak valid: tanggal mulai (${startDate}) lebih lambat dari tanggal selesai (${endDate}).`;
  }

  const closeDate = isValidIsoDate(settings.survey_close_date)
    ? settings.survey_close_date.trim()
    : null;
  const p2Date = isValidIsoDate(settings.survey_p2_date)
    ? settings.survey_p2_date.trim()
    : null;

  if (task.code === "17" && closeDate) {
    const matchesPlan = endDate === closeDate;
    const matchesActual = task.status === "SELESAI" && actualEndDate === closeDate;
    if (!matchesPlan && !matchesActual && isValidIsoDate(endDate)) {
      return `Jadwal tidak sinkron: tanggal selesai Tahap 17 (${endDate}) berbeda dengan Penutupan Survei Putaran 1 (${closeDate}).`;
    }
  }

  if (task.code === "18" && task.status !== "SELESAI" && closeDate && isValidIsoDate(endDate)) {
    if (endDate < closeDate) {
      return `Jadwal tidak sinkron: tenggat Tahap 18 (${endDate}) lebih awal dari Penutupan Survei Putaran 1 (${closeDate}).`;
    }
  }

  if (task.code === "20" && task.status !== "SELESAI" && p2Date && isValidIsoDate(endDate)) {
    if (endDate !== p2Date) {
      return `Jadwal tidak sinkron: tanggal selesai Tahap 20 (${endDate}) berbeda dengan jadwal Survei Putaran 2 (${p2Date}).`;
    }
  }

  return null;
}

/**
 * Returns a new array of tasks with `schedule_warning` dynamically computed.
 */
export function applyDynamicScheduleWarnings<T extends ScheduleTaskInput>(
  tasks: T[],
  settings: ScheduleSettingsInput
): Array<T & { schedule_warning: string | null }> {
  return tasks.map((task) => ({
    ...task,
    schedule_warning: computeTaskScheduleWarning(task, settings),
  }));
}
