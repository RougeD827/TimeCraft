import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardList,
  Pencil,
  Plus,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  ActivityCategory,
  BehaviorLog,
  BehaviorSource,
  ChildProfile,
  FixedSchedule,
  NfcTapOutcome,
  PlanBlock,
  WeeklyQuota,
} from '../../domain/types';
import { calcDurationMinutes, isActiveLogOverdue } from '../../domain/nfcStateMachine';
import { calculatePeriodSummary } from '../../domain/analytics';
import { calculateDailyTimePool, formatMinuteOfDay } from '../../domain/timePool';
import {
  CATEGORY_GROUP_META,
  WEEKDAY_LABELS,
  formatDurationLabel,
  generateId,
  getTodayDateStr,
  getWeekDates,
  getWeekdayFromDateStr,
  parseLocalDate,
  parseTimeInputToMinute,
} from '../utils/dateHelpers';

export interface TodayPageProps {
  profile: ChildProfile;
  categories: ActivityCategory[];
  allCategories: ActivityCategory[];
  fixedSchedules: FixedSchedule[];
  planBlocks: PlanBlock[];
  weeklyQuotas: WeeklyQuota[];
  behaviorLogs: BehaviorLog[];
  activeLog: BehaviorLog | undefined;
  onTriggerNfcTap: (
    nfcCode: string,
    source?: BehaviorSource,
    deviceTag?: string,
  ) => Promise<NfcTapOutcome | null>;
  onSaveBehaviorLog: (log: BehaviorLog) => Promise<void>;
  onDeleteBehaviorLog: (id: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/** 补录 / 修正表单状态 */
interface LogFormState {
  mode: 'backfill' | 'edit';
  /** 修正模式下被修正记录的原对象 */
  editing: BehaviorLog | null;
  date: string;
  categoryId: string;
  startTime: string;
  endTime: string;
  deviceTag: string;
  note: string;
}

/** 数字补零到两位 */
function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 毫秒时长格式化为 HH:MM:SS */
function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

/** ISO 时间戳转 <input type="time"> 可接受的本地 HH:MM */
function isoToTimeInput(iso: string): string {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 今日日期 + HH:MM 组合为本地 Date */
function toLocalDateFromTime(today: string, hhmm: string): Date {
  const base = parseLocalDate(today);
  const minute = parseTimeInputToMinute(hhmm);
  base.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
  return base;
}

/** 数据来源中文小标签 */
function sourceLabel(source: BehaviorSource): string {
  if (source === 'nfc') return 'NFC';
  if (source === 'manual') return '手动';
  if (source === 'backfill') return '补录';
  return '探针';
}

/**
 * 今日看板与 NFC 实时计时页（WO-006）：实时计时横幅 + 忘刷预警、
 * 快捷计时网格、规划 vs 实际双轨对照、补录与修正表单。
 */
export function TodayPage(props: TodayPageProps) {
  const {
    profile,
    categories,
    allCategories,
    fixedSchedules,
    planBlocks,
    weeklyQuotas,
    behaviorLogs,
    activeLog,
    onTriggerNfcTap,
    onSaveBehaviorLog,
    onDeleteBehaviorLog,
    onShowToast,
  } = props;

  const today = getTodayDateStr();
  const activeCategories = useMemo(
    () => categories.filter((cat) => !cat.isArchived),
    [categories],
  );
  const categoryMap = useMemo(
    () => new Map<string, ActivityCategory>(allCategories.map((cat) => [cat.id, cat])),
    [allCategories],
  );

  // ===== 每秒实时跳动 =====
  const [nowTick, setNowTick] = useState(() => new Date());
  useEffect(() => {
    if (!activeLog) return;
    setNowTick(new Date());
    const timer = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [activeLog]);

  // ===== 今日概览数据 =====
  const weekday = getWeekdayFromDateStr(today);
  const pool = useMemo(
    () => calculateDailyTimePool(fixedSchedules, weekday),
    [fixedSchedules, weekday],
  );
  const todayPlanBlocks = useMemo(
    () =>
      planBlocks
        .filter((block) => block.date === today)
        .sort((a, b) => a.startMinute - b.startMinute),
    [planBlocks, today],
  );
  const todayFinishedLogs = useMemo(
    () =>
      behaviorLogs
        .filter((log) => log.date === today && log.endTime !== null)
        .sort((a, b) => b.startTime.localeCompare(a.startTime)),
    [behaviorLogs, today],
  );
  const todayActualMinutes = todayFinishedLogs.reduce(
    (sum, log) => sum + log.durationMinutes,
    0,
  );
  const todaySummary = useMemo(
    () => calculatePeriodSummary(allCategories, todayPlanBlocks, todayFinishedLogs),
    [allCategories, todayPlanBlocks, todayFinishedLogs],
  );

  // ===== 本周配额实时进度（仅当本周设定了周配额时展示） =====
  const thisWeekDates = useMemo(() => getWeekDates(today), [today]);
  const thisWeekMonday = thisWeekDates[0] ?? today;
  const thisWeekDateSet = useMemo(() => new Set(thisWeekDates), [thisWeekDates]);

  const thisWeekQuotaItems = useMemo(() => {
    const currentQuotas = weeklyQuotas.filter(
      (q) => q.weekStartDate === thisWeekMonday && q.targetMinutes > 0,
    );
    if (currentQuotas.length === 0) return [];

    const usedMap = new Map<string, number>();
    for (const log of behaviorLogs) {
      if (log.endTime === null || log.durationMinutes <= 0) continue;
      if (!thisWeekDateSet.has(log.date)) continue;
      usedMap.set(log.categoryId, (usedMap.get(log.categoryId) ?? 0) + log.durationMinutes);
    }

    return currentQuotas
      .map((quota) => {
        const cat = categoryMap.get(quota.categoryId);
        const finishedMinutes = usedMap.get(quota.categoryId) ?? 0;
        const activeExtra =
          activeLog && activeLog.categoryId === quota.categoryId
            ? Math.floor(
                Math.max(0, nowTick.getTime() - new Date(activeLog.startTime).getTime()) /
                  60000,
              )
            : 0;
        return {
          quota,
          category: cat,
          usedMinutes: finishedMinutes + activeExtra,
          activeExtra,
        };
      })
      .sort((a, b) => {
        // 娱乐类红线配额优先排在最上面，方便家长随时盯住剩余额度
        const aEnt = a.category?.group === 'entertainment' ? 0 : 1;
        const bEnt = b.category?.group === 'entertainment' ? 0 : 1;
        if (aEnt !== bEnt) return aEnt - bEnt;
        return (a.category?.sortOrder ?? 99) - (b.category?.sortOrder ?? 99);
      });
  }, [weeklyQuotas, thisWeekMonday, behaviorLogs, thisWeekDateSet, categoryMap, activeLog, nowTick]);

  // ===== 表单 =====
  const [form, setForm] = useState<LogFormState | null>(null);
  const [saving, setSaving] = useState(false);

  function openBackfillForm() {
    const firstCategory = activeCategories[0];
    if (!firstCategory) {
      onShowToast('请先在设置中心添加活动分类');
      return;
    }
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const defaultEndMin = Math.max(1, Math.min(1439, nowMinutes));
    const defaultStartMin = Math.max(0, defaultEndMin - 60);
    setForm({
      mode: 'backfill',
      editing: null,
      date: today,
      categoryId: firstCategory.id,
      startTime: formatMinuteOfDay(defaultStartMin),
      endTime: formatMinuteOfDay(defaultEndMin),
      deviceTag: '',
      note: '',
    });
  }

  function openEditForm(log: BehaviorLog) {
    const category = categoryMap.get(log.categoryId);
    if (!category) {
      onShowToast('该记录关联的分类已不存在');
      return;
    }
    setForm({
      mode: 'edit',
      editing: log,
      date: log.date,
      categoryId: log.categoryId,
      startTime: isoToTimeInput(log.startTime),
      endTime:
        log.endTime !== null ? isoToTimeInput(log.endTime) : isoToTimeInput(new Date().toISOString()),
      deviceTag: log.deviceTag ?? '',
      note: log.note ?? '',
    });
  }

  async function handleSaveForm() {
    if (!form) return;
    const category = categoryMap.get(form.categoryId);
    if (!category) {
      onShowToast('请选择活动分类');
      return;
    }
    const startMinute = parseTimeInputToMinute(form.startTime);
    const endMinute = parseTimeInputToMinute(form.endTime);
    if (endMinute <= startMinute) {
      onShowToast('结束时间必须晚于开始时间');
      return;
    }
    const targetDate = form.date || today;
    const start = toLocalDateFromTime(targetDate, form.startTime);
    const end = toLocalDateFromTime(targetDate, form.endTime);
    const startIso = start.toISOString();
    const endIso = end.toISOString();
    const durationMinutes = calcDurationMinutes(startIso, end);
    const deviceTag = form.deviceTag.trim() || undefined;
    const note = form.note.trim() || undefined;

    setSaving(true);
    try {
      if (form.mode === 'backfill' || !form.editing) {
        await onSaveBehaviorLog({
          id: generateId('log'),
          childId: profile.id,
          date: targetDate,
          categoryId: form.categoryId,
          startTime: startIso,
          endTime: endIso,
          durationMinutes,
          source: 'backfill',
          ...(deviceTag !== undefined ? { deviceTag } : {}),
          isEdited: true,
          ...(note !== undefined ? { note } : {}),
        });
        onShowToast(
          targetDate === today ? '已补录一条今日记录' : `已补录 ${targetDate} 的记录`,
        );
      } else {
        await onSaveBehaviorLog({
          ...form.editing,
          date: targetDate,
          categoryId: form.categoryId,
          startTime: startIso,
          endTime: endIso,
          durationMinutes,
          isEdited: true,
          deviceTag,
          note,
        });
        onShowToast('记录已修正');
      }
      setForm(null);
    } catch {
      onShowToast('保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  // ===== 模块 1：结束本次计时（显式点击红色停止按钮立即结算，不受 NFC 10 秒防抖限制） =====
  async function handleStopActive() {
    if (!activeLog) return;
    const now = new Date();
    try {
      await onSaveBehaviorLog({
        ...activeLog,
        endTime: now.toISOString(),
        durationMinutes: calcDurationMinutes(activeLog.startTime, now),
      });
      onShowToast('计时已结束并入账');
    } catch {
      onShowToast('操作失败，请重试');
    }
  }

  // ===== 模块 2：快捷卡片点击 =====
  async function handleCategoryTap(cat: ActivityCategory) {
    const nfcCode = (cat.nfcCode ?? '').trim();
    if (nfcCode) {
      try {
        await onTriggerNfcTap(nfcCode, 'manual');
      } catch {
        onShowToast('操作失败，请重试');
      }
      return;
    }

    // 无 NFC 短码的纯手动分类：手动复刻状态机逻辑
    const now = new Date();
    try {
      if (!activeLog) {
        await onSaveBehaviorLog({
          id: generateId('log'),
          childId: profile.id,
          date: today,
          categoryId: cat.id,
          startTime: now.toISOString(),
          endTime: null,
          durationMinutes: 0,
          source: 'manual',
          isEdited: false,
        });
        onShowToast(`已开始「${cat.name}」计时`);
        return;
      }
      if (activeLog.categoryId === cat.id) {
        const elapsedSeconds =
          (now.getTime() - new Date(activeLog.startTime).getTime()) / 1000;
        if (elapsedSeconds >= 0 && elapsedSeconds < 10) {
          onShowToast('防抖保护：距上次触碰不足 10 秒，本次忽略');
          return;
        }
        await onSaveBehaviorLog({
          ...activeLog,
          endTime: now.toISOString(),
          durationMinutes: calcDurationMinutes(activeLog.startTime, now),
        });
        onShowToast(`已结束「${cat.name}」计时`);
        return;
      }
      // 他类切换：先结算旧记录再新建
      await onSaveBehaviorLog({
        ...activeLog,
        endTime: now.toISOString(),
        durationMinutes: calcDurationMinutes(activeLog.startTime, now),
      });
      await onSaveBehaviorLog({
        id: generateId('log'),
        childId: profile.id,
        date: today,
        categoryId: cat.id,
        startTime: now.toISOString(),
        endTime: null,
        durationMinutes: 0,
        source: 'manual',
        isEdited: false,
      });
      onShowToast(`已切换到「${cat.name}」计时`);
    } catch {
      onShowToast('操作失败，请重试');
    }
  }

  async function handleDeleteLog(log: BehaviorLog) {
    if (!window.confirm('确定删除这条行为记录吗？')) return;
    try {
      await onDeleteBehaviorLog(log.id);
      onShowToast('已删除');
    } catch {
      onShowToast('删除失败，请重试');
    }
  }

  const activeCategory = activeLog ? categoryMap.get(activeLog.categoryId) : undefined;
  const overdue = activeLog ? isActiveLogOverdue(activeLog, nowTick) : false;

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* ===== 模块 1：实时计时状态大横幅 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        {activeLog ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: activeCategory?.color ?? '#94a3b8' }}
              />
              <p className="truncate text-sm font-medium text-slate-800">
                {activeCategory?.name ?? '未知活动'}
              </p>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                {activeLog.source === 'nfc'
                  ? 'NFC 刷卡'
                  : activeLog.source === 'manual'
                    ? '手动计时'
                    : activeLog.source === 'backfill'
                      ? '补录记录'
                      : '探针采集'}
              </span>
            </div>

            <p className="text-4xl font-semibold tabular-nums tracking-wide text-slate-900">
              {formatElapsed(nowTick.getTime() - new Date(activeLog.startTime).getTime())}
            </p>
            <p className="text-xs text-slate-500">
              {isoToTimeInput(activeLog.startTime)} 开始
            </p>

            {overdue && (
              <div className="flex flex-col gap-2 rounded-xl bg-amber-50 p-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  已连续计时超过 4 小时，是否忘了刷结束？
                </p>
                <button
                  type="button"
                  onClick={() => openEditForm(activeLog)}
                  className="flex min-h-9 items-center justify-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-medium text-white"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  去修正结束时间
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleStopActive}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-500 px-4 py-3 text-base font-semibold text-white"
            >
              <Square className="h-5 w-5" />
              结束本次计时
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium text-slate-800">
              {profile.name} 的今日看板
            </p>
            <p className="text-xs text-slate-500">
              {today}（{WEEKDAY_LABELS[weekday]}）
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-emerald-50 p-2.5 text-center">
                <p className="text-[11px] text-emerald-600">可控总时长</p>
                <p className="mt-0.5 text-sm font-semibold text-emerald-700">
                  {formatDurationLabel(pool.totalControllableMinutes)}
                </p>
              </div>
              <div className="rounded-xl bg-blue-50 p-2.5 text-center">
                <p className="text-[11px] text-blue-600">已完成时长</p>
                <p className="mt-0.5 text-sm font-semibold text-blue-700">
                  {formatDurationLabel(todayActualMinutes)}
                </p>
              </div>
              <div className="rounded-xl bg-amber-50 p-2.5 text-center">
                <p className="text-[11px] text-amber-600">计划达成率</p>
                <p className="mt-0.5 text-sm font-semibold text-amber-700">
                  {todaySummary.complianceRate}%
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ===== 模块 2：一键快捷计时网格 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <h2 className="mb-3 text-base font-semibold text-slate-800">一键计时</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {activeCategories.map((cat) => {
            const isRunning = activeLog?.categoryId === cat.id;
            const meta = CATEGORY_GROUP_META[cat.group];
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryTap(cat)}
                className={`flex min-h-20 flex-col items-start gap-1.5 rounded-2xl border p-3 text-left ${
                  isRunning ? 'bg-slate-50' : 'bg-white border-slate-200/80'
                }`}
                style={isRunning ? { borderColor: cat.color } : undefined}
              >
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span className="truncate text-sm font-medium text-slate-800">
                    {cat.name}
                  </span>
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${meta.bgClass} ${meta.textClass}`}
                >
                  {isRunning ? '计时中' : cat.nfcCode ? '可刷 NFC' : '手动计时'}
                </span>
              </button>
            );
          })}
          {activeCategories.length === 0 && (
            <p className="col-span-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-500 sm:col-span-3">
              还没有活动分类，请先到「设置」页添加。
            </p>
          )}
        </div>
      </section>

      {/* ===== 模块 2.5：本周总量配额进度（仅在设定了周配额时展示） ===== */}
      {thisWeekQuotaItems.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-800">本周配额进度</h2>
            <span className="text-[11px] text-slate-400">
              {thisWeekMonday} 起
            </span>
          </div>
          <ul className="flex flex-col gap-2.5">
            {thisWeekQuotaItems.map(({ quota, category, usedMinutes, activeExtra }) => {
              const isEntertainment = category?.group === 'entertainment';
              const target = quota.targetMinutes;
              const ratio = Math.min(100, Math.round((usedMinutes / target) * 100));
              const overtime = usedMinutes > target;
              const diff = Math.abs(target - usedMinutes);
              return (
                <li key={quota.id} className="rounded-xl bg-slate-50 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: category?.color ?? '#94a3b8' }}
                      />
                      <span className="truncate text-xs font-medium text-slate-800">
                        {category?.name ?? '未知分类'}
                      </span>
                      <span className="shrink-0 rounded-full bg-white px-1.5 py-0.5 text-[10px] text-slate-500">
                        {isEntertainment ? '周上限' : '周目标'}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 text-[11px] font-medium ${
                        isEntertainment
                          ? overtime
                            ? 'text-red-600'
                            : 'text-amber-700'
                          : usedMinutes >= target
                            ? 'text-emerald-600'
                            : 'text-slate-600'
                      }`}
                    >
                      {isEntertainment
                        ? overtime
                          ? `超出 ${formatDurationLabel(diff)}`
                          : `剩 ${formatDurationLabel(diff)}`
                        : usedMinutes >= target
                          ? '已达标'
                          : `差 ${formatDurationLabel(diff)}`}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-1.5 rounded-full transition-all"
                      style={{
                        width: `${ratio}%`,
                        backgroundColor:
                          isEntertainment && overtime
                            ? '#ef4444'
                            : (category?.color ?? '#3b82f6'),
                      }}
                    />
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">
                    已用 {formatDurationLabel(usedMinutes)} / {formatDurationLabel(target)}
                    {activeExtra > 0 && `（含当前计时 +${activeExtra}分）`}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* ===== 模块 3：今日规划 vs 实际双轨对照 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-800">今日对照</h2>
          <button
            type="button"
            onClick={openBackfillForm}
            className="flex min-h-9 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            补录记录
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {/* 今日预规划 */}
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <ClipboardList className="h-3.5 w-3.5" />
              今日预规划
            </p>
            <ul className="flex flex-col gap-1.5">
              {todayPlanBlocks.length === 0 && (
                <li className="text-xs text-slate-400">
                  今日暂无预规划，可前往「规划」页安排。
                </li>
              )}
              {todayPlanBlocks.map((block) => {
                const cat = categoryMap.get(block.categoryId);
                return (
                  <li
                    key={block.id}
                    className="flex items-center gap-2 rounded-lg bg-white p-2"
                  >
                    <span
                      className="w-1.5 shrink-0 self-stretch rounded-full"
                      style={{ backgroundColor: cat?.color ?? '#94a3b8' }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-800">
                        {block.title}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {formatMinuteOfDay(block.startMinute)} -{' '}
                        {formatMinuteOfDay(block.endMinute)}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10px] text-slate-500">
                      {formatDurationLabel(block.plannedMinutes)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* 今日实际行为流水 */}
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="mb-2 text-xs font-medium text-slate-600">今日实际行为</p>
            <ul className="flex flex-col gap-1.5">
              {todayFinishedLogs.length === 0 && (
                <li className="text-xs text-slate-400">今天还没有已完成的记录。</li>
              )}
              {todayFinishedLogs.map((log) => {
                const cat = categoryMap.get(log.categoryId);
                return (
                  <li key={log.id} className="flex items-center gap-2 rounded-lg bg-white p-2">
                    <span
                      className="w-1.5 shrink-0 self-stretch rounded-full"
                      style={{ backgroundColor: cat?.color ?? '#94a3b8' }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-800">
                        {cat?.name ?? '未知分类'}
                        {log.isEdited && (
                          <span className="ml-1 rounded-full bg-slate-100 px-1 py-0.5 text-[9px] text-slate-500">
                            已修正
                          </span>
                        )}
                      </p>
                      <p className="flex items-center gap-1 text-[10px] text-slate-500">
                        {log.endTime !== null && (
                          <span>
                            {isoToTimeInput(log.startTime)} - {isoToTimeInput(log.endTime)}
                          </span>
                        )}
                        <span>·</span>
                        <span>{formatDurationLabel(log.durationMinutes)}</span>
                        <span className="rounded-full bg-slate-100 px-1 py-0.5">
                          {sourceLabel(log.source)}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label="修正时间"
                        onClick={() => openEditForm(log)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="删除"
                        onClick={() => handleDeleteLog(log)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </section>

      {/* ===== 模块 4：补录 / 修正底部抽屉弹窗（点击即在眼前弹出，不会滚出视野） ===== */}
      {form && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4"
          onClick={() => setForm(null)}
        >
          <section
            role="dialog"
            aria-modal="true"
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-4 pb-6 shadow-xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-800">
                {form.mode === 'backfill' ? '补录行为记录' : '修正记录时间'}
              </h2>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setForm(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500"
              >
                <span className="text-lg leading-none">×</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">活动分类</span>
                <div className="flex flex-wrap gap-1.5">
                  {activeCategories.map((cat) => {
                    const selected = form.categoryId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setForm({ ...form, categoryId: cat.id })}
                        className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs ${
                          selected
                            ? 'border-blue-400 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: cat.color }}
                        />
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {form.mode === 'backfill' && (
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-500">记录日期</span>
                  <input
                    type="date"
                    value={form.date}
                    max={today}
                    onChange={(e) => setForm({ ...form, date: e.target.value || today })}
                    className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
                  />
                </label>
              )}

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-500">开始时间</span>
                  <input
                    type="time"
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-500">结束时间</span>
                  <input
                    type="time"
                    value={form.endTime}
                    onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                    className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">设备标签（可选）</span>
                <input
                  value={form.deviceTag}
                  onChange={(e) => setForm({ ...form, deviceTag: e.target.value })}
                  placeholder="如：iPad、电视、书桌"
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">家长备注（可选）</span>
                <input
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  placeholder="如：忘刷结束，手动改回 20:15"
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
                />
              </label>

              <div className="mt-1 flex gap-2">
                <button
                  type="button"
                  onClick={() => setForm(null)}
                  className="min-h-10 flex-1 rounded-xl bg-slate-100 px-4 py-2 text-sm font-medium text-slate-600"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveForm}
                  disabled={saving}
                  className="min-h-10 flex-[2] rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {saving ? '保存中…' : form.mode === 'backfill' ? '保存补录' : '保存修正'}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}