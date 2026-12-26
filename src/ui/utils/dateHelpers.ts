import { formatLocalDate } from '../../domain/nfcStateMachine';
import type { CategoryGroup, Weekday } from '../../domain/types';

/** 中文星期简称（下标 1~7 对应 Weekday） */
export const WEEKDAY_LABELS: Record<Weekday, string> = {
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
  7: '周日',
};

/** 四大活动分类中文标签与默认色 */
export const CATEGORY_GROUP_META: Record<
  CategoryGroup,
  { label: string; color: string; bgClass: string; textClass: string }
> = {
  learning: {
    label: '学习',
    color: '#2563EB',
    bgClass: 'bg-blue-50',
    textClass: 'text-blue-700',
  },
  health: {
    label: '健康运动',
    color: '#16A34A',
    bgClass: 'bg-emerald-50',
    textClass: 'text-emerald-700',
  },
  entertainment: {
    label: '娱乐',
    color: '#F59E0B',
    bgClass: 'bg-amber-50',
    textClass: 'text-amber-700',
  },
  buffer: {
    label: '自由缓冲',
    color: '#64748B',
    bgClass: 'bg-slate-100',
    textClass: 'text-slate-700',
  },
};

/** 将 YYYY-MM-DD 安全解析为本地 Date（中午 12:00 避免时区偏移） */
export function parseLocalDate(dateStr: string): Date {
  const parts = dateStr.split('-').map(Number);
  const year = parts[0] ?? 2026;
  const month = (parts[1] ?? 1) - 1;
  const day = parts[2] ?? 1;
  return new Date(year, month, day, 12, 0, 0);
}

/** 获取今天的 YYYY-MM-DD */
export function getTodayDateStr(): string {
  return formatLocalDate(new Date());
}

/** 获取某日期的 Weekday（1=周一 ... 7=周日） */
export function getWeekdayFromDateStr(dateStr: string): Weekday {
  const jsDay = parseLocalDate(dateStr).getDay(); // 0=周日, 1=周一...
  return (jsDay === 0 ? 7 : jsDay) as Weekday;
}

/** 日期偏移 N 天 */
export function addDays(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + days);
  return formatLocalDate(d);
}

/** 获取某日期所在自然周（周一~周日）的 7 天 YYYY-MM-DD 数组 */
export function getWeekDates(anchorDateStr: string): string[] {
  const weekday = getWeekdayFromDateStr(anchorDateStr);
  const monday = addDays(anchorDateStr, -(weekday - 1));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** 友好格式化时长（例如 95 -> "1小时35分"，45 -> "45分钟"，120 -> "2小时"） */
export function formatDurationLabel(minutes: number): string {
  const abs = Math.max(0, Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return `${m}分钟`;
  if (m === 0) return `${h}小时`;
  return `${h}小时${m}分`;
}

/** 将 "HH:MM" 转为当天分钟数（0~1440） */
export function parseTimeInputToMinute(hhmm: string): number {
  if (hhmm === '24:00') return 1440;
  const parts = hhmm.split(':').map(Number);
  const h = parts[0] ?? 0;
  const m = parts[1] ?? 0;
  return Math.max(0, Math.min(1440, h * 60 + m));
}

/** 生成简单唯一 ID */
export function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
