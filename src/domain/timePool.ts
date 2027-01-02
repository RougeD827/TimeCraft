import type {
  FixedSchedule,
  TimeInterval,
  TimePoolResult,
  Weekday,
  WeeklyTimePoolResult,
} from './types';

/** 一天的总分钟数 */
const DAY_TOTAL_MINUTES = 1440;

/**
 * 合并重叠或首尾相邻的分钟区间（会自动裁剪到 [0, 1440] 并过滤无效区间）
 */
export function mergeTimeIntervals(intervals: TimeInterval[]): TimeInterval[] {
  // 第一步：裁剪到 [0, 1440] 并过滤掉裁剪后 endMinute <= startMinute 的无效区间
  const valid: TimeInterval[] = [];
  for (const interval of intervals) {
    const start = Math.max(0, interval.startMinute);
    const end = Math.min(DAY_TOTAL_MINUTES, interval.endMinute);
    if (end > start) {
      valid.push({ startMinute: start, endMinute: end });
    }
  }

  if (valid.length === 0) {
    return [];
  }

  // 第二步：按起始分钟升序排序
  valid.sort((a, b) => a.startMinute - b.startMinute);

  // 第三步：遍历排序后的区间，合并重叠或首尾相邻的区间
  const merged: TimeInterval[] = [];
  for (const interval of valid) {
    const last = merged[merged.length - 1];
    if (last && interval.startMinute <= last.endMinute) {
      // 重叠或首尾相邻：扩展上一个区间的结束分钟
      last.endMinute = Math.max(last.endMinute, interval.endMinute);
    } else {
      merged.push({ startMinute: interval.startMinute, endMinute: interval.endMinute });
    }
  }

  return merged;
}

/**
 * 计算指定星期几的每日可控时间池（剥离硬性时间）
 */
export function calculateDailyTimePool(
  schedules: FixedSchedule[],
  weekday: Weekday,
): TimePoolResult {
  // 第一步：过滤出 isActive === true 且 weekdays 包含该 weekday 的模板，
  // 提取为 TimeInterval 数组
  const applicableIntervals: TimeInterval[] = schedules
    .filter((schedule) => schedule.isActive && schedule.weekdays.includes(weekday))
    .map((schedule) => ({
      startMinute: schedule.startMinute,
      endMinute: schedule.endMinute,
    }));

  // 第二步：合并重叠或首尾相邻的硬性时间区间（内部会裁剪到 [0, 1440] 并过滤无效区间）
  const fixedSlots = mergeTimeIntervals(applicableIntervals);

  // 第三步：用全天 [0, 1440] 减去硬性时间区间，得到有序的可控时间段
  const controllableSlots: TimeInterval[] = [];
  let cursor = 0;
  for (const slot of fixedSlots) {
    if (slot.startMinute > cursor) {
      controllableSlots.push({ startMinute: cursor, endMinute: slot.startMinute });
    }
    cursor = Math.max(cursor, slot.endMinute);
  }
  if (cursor < DAY_TOTAL_MINUTES) {
    controllableSlots.push({ startMinute: cursor, endMinute: DAY_TOTAL_MINUTES });
  }

  // 第四步：汇总分钟数
  const totalFixedMinutes = fixedSlots.reduce(
    (sum, slot) => sum + (slot.endMinute - slot.startMinute),
    0,
  );
  const totalControllableMinutes = controllableSlots.reduce(
    (sum, slot) => sum + (slot.endMinute - slot.startMinute),
    0,
  );

  return {
    weekday,
    fixedSlots,
    controllableSlots,
    totalFixedMinutes,
    totalControllableMinutes,
  };
}

/**
 * 计算整周（周一~周日）可控时间池汇总
 */
export function calculateWeeklyTimePool(
  schedules: FixedSchedule[],
): WeeklyTimePoolResult {
  const weekdays: Weekday[] = [1, 2, 3, 4, 5, 6, 7];
  const byWeekday = {} as Record<Weekday, TimePoolResult>;
  let totalFixedMinutes = 0;
  let totalControllableMinutes = 0;

  for (const weekday of weekdays) {
    const daily = calculateDailyTimePool(schedules, weekday);
    byWeekday[weekday] = daily;
    totalFixedMinutes += daily.totalFixedMinutes;
    totalControllableMinutes += daily.totalControllableMinutes;
  }

  return {
    byWeekday,
    totalFixedMinutes,
    totalControllableMinutes,
  };
}

/**
 * 将分钟数（0~1440）格式化为 "HH:MM"，例如 450 -> "07:30"，1440 -> "24:00"
 */
export function formatMinuteOfDay(minute: number): string {
  const clamped = Math.max(0, Math.min(DAY_TOTAL_MINUTES, Math.round(minute)));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}