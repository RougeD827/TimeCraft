import type {
  ActivityCategory,
  BehaviorLog,
  BehaviorSource,
  NfcTapOutcome,
} from './types';

/** NFC 一键触发引擎的可选参数 */
export interface NfcTapOptions {
  childId: string;
  now: Date;
  source?: BehaviorSource;
  deviceTag?: string;
  /** 防抖阈值（秒），默认 10 */
  debounceSeconds?: number;
  /** 可选 ID 生成器，便于测试固定 ID */
  createId?: () => string;
}

/** 默认防抖阈值（秒） */
const DEFAULT_DEBOUNCE_SECONDS = 10;

/** 默认超时未结束阈值（分钟），240 分钟 = 4 小时 */
const DEFAULT_OVERDUE_THRESHOLD_MINUTES = 240;

/** 格式化本地日期为 YYYY-MM-DD */
export function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 计算两个时间戳之间的持续分钟数（>=0；若 >0 秒且四舍五入为 0，则保底计 1 分钟） */
export function calcDurationMinutes(startIso: string, endDate: Date): number {
  const elapsedSeconds =
    (endDate.getTime() - new Date(startIso).getTime()) / 1000;
  if (elapsedSeconds <= 0) {
    return 0;
  }
  const minutes = Math.round(elapsedSeconds / 60);
  return minutes === 0 ? 1 : minutes;
}

/** 归一化 NFC 短码：去除首尾空格并转小写 */
function normalizeNfcCode(code: string): string {
  return code.trim().toLowerCase();
}

/** 内部默认 ID 生成器（纯计算，不依赖浏览器 API） */
function fallbackCreateId(): string {
  return `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** 处理一次 NFC / 快捷按钮触发，返回状态机流转结果（纯函数，不修改入参） */
export function processNfcTap(
  nfcCode: string,
  categories: ActivityCategory[],
  activeLog: BehaviorLog | undefined,
  options: NfcTapOptions,
): NfcTapOutcome {
  const normalized = normalizeNfcCode(nfcCode);
  const matched = normalized
    ? categories.find(
        (category) =>
          !category.isArchived &&
          category.nfcCode !== null &&
          normalizeNfcCode(category.nfcCode) === normalized,
      )
    : undefined;

  if (!matched) {
    return {
      action: 'unknown_tag',
      nfcCode,
      message: `未识别的 NFC 标签：${nfcCode.trim() || '（空）'}`,
    };
  }

  const createId = options.createId ?? fallbackCreateId;
  const source: BehaviorSource = options.source ?? 'nfc';

  if (!activeLog) {
    const startedLog: BehaviorLog = {
      id: createId(),
      childId: options.childId,
      date: formatLocalDate(options.now),
      categoryId: matched.id,
      startTime: options.now.toISOString(),
      endTime: null,
      durationMinutes: 0,
      source,
      isEdited: false,
      ...(options.deviceTag !== undefined ? { deviceTag: options.deviceTag } : {}),
    };
    return {
      action: 'started',
      nfcCode,
      startedLog,
      message: `已开始「${matched.name}」计时`,
    };
  }

  if (activeLog.categoryId === matched.id) {
    const elapsedSeconds =
      (options.now.getTime() - new Date(activeLog.startTime).getTime()) / 1000;
    const debounceSeconds = options.debounceSeconds ?? DEFAULT_DEBOUNCE_SECONDS;
    if (elapsedSeconds >= 0 && elapsedSeconds < debounceSeconds) {
      return {
        action: 'ignored_debounce',
        nfcCode,
        message: `防抖保护：距上次触碰不足 ${debounceSeconds} 秒，本次忽略`,
      };
    }

    const stoppedLog: BehaviorLog = {
      ...activeLog,
      endTime: options.now.toISOString(),
      durationMinutes: calcDurationMinutes(activeLog.startTime, options.now),
    };
    return {
      action: 'stopped',
      nfcCode,
      stoppedLog,
      message: `已结束「${matched.name}」计时`,
    };
  }

  const stoppedLog: BehaviorLog = {
    ...activeLog,
    endTime: options.now.toISOString(),
    durationMinutes: calcDurationMinutes(activeLog.startTime, options.now),
  };
  const startedLog: BehaviorLog = {
    id: createId(),
    childId: options.childId,
    date: formatLocalDate(options.now),
    categoryId: matched.id,
    startTime: options.now.toISOString(),
    endTime: null,
    durationMinutes: 0,
    source,
    isEdited: false,
    ...(options.deviceTag !== undefined ? { deviceTag: options.deviceTag } : {}),
  };
  return {
    action: 'switched',
    nfcCode,
    stoppedLog,
    startedLog,
    message: `已切换到「${matched.name}」计时`,
  };
}

/** 检测进行中记录是否超时未结束（默认阈值 240 分钟 = 4 小时） */
export function isActiveLogOverdue(
  activeLog: BehaviorLog | undefined,
  now: Date,
  thresholdMinutes?: number,
): boolean {
  if (!activeLog || activeLog.endTime !== null) {
    return false;
  }
  const threshold = thresholdMinutes ?? DEFAULT_OVERDUE_THRESHOLD_MINUTES;
  const elapsedMinutes =
    (now.getTime() - new Date(activeLog.startTime).getTime()) / 60000;
  return elapsedMinutes >= threshold;
}