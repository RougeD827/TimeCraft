import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  History,
  Layers,
  Pencil,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActivityCategory,
  BehaviorLog,
  CategoryGroup,
  ChildProfile,
  FixedSchedule,
  PlanBlock,
  WeeklyQuota,
} from '../../domain/types';
import { mergePlannedMinutesByCategory } from '../../domain/analytics';
import {
  calculateDailyTimePool,
  calculateWeeklyTimePool,
  formatMinuteOfDay,
} from '../../domain/timePool';
import {
  CATEGORY_GROUP_META,
  WEEKDAY_LABELS,
  addDays,
  formatDurationLabel,
  generateId,
  getTodayDateStr,
  getWeekDates,
  getWeekdayFromDateStr,
  parseLocalDate,
  parseTimeInputToMinute,
} from '../utils/dateHelpers';
import { RatioDonutChart, type DonutSegment } from '../components/RatioDonutChart';

export interface PlanPageProps {
  profile: ChildProfile;
  categories: ActivityCategory[];
  fixedSchedules: FixedSchedule[];
  planBlocks: PlanBlock[];
  weeklyQuotas: WeeklyQuota[];
  behaviorLogs: BehaviorLog[];
  onSavePlanBlock: (block: PlanBlock) => Promise<void>;
  onSavePlanBlocks: (blocks: PlanBlock[]) => Promise<void>;
  onDeletePlanBlock: (id: string) => Promise<void>;
  onSaveWeeklyQuota: (quota: WeeklyQuota) => Promise<void>;
  onSaveWeeklyQuotas: (quotas: WeeklyQuota[]) => Promise<void>;
  onDeleteWeeklyQuota: (id: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/** 周切换偏移：-1 上周 / 0 本周 / 1 下周 */
type WeekOffset = -1 | 0 | 1;

/** 规划页视图模式：按周总览 / 按日精排 */
type PlanViewMode = 'week' | 'day';

/** 计划块表单状态（新建支持多选星期批量落盘，编辑针对单日单条） */
interface PlanFormState {
  /** null 表示新建 */
  id: string | null;
  categoryId: string;
  title: string;
  startTime: string;
  endTime: string;
  targetPoints: string;
  /** 新建时选中的目标日期数组（YYYY-MM-DD）；编辑时固定为原日期 */
  targetDates: string[];
}

/** 周总量配额表单状态 */
interface QuotaFormState {
  categoryId: string;
  hours: string;
  minutes: string;
}

const QUOTA_PRESETS: Array<{ label: string; totalMinutes: number }> = [
  { label: '30分', totalMinutes: 30 },
  { label: '1小时', totalMinutes: 60 },
  { label: '1.5小时', totalMinutes: 90 },
  { label: '2小时', totalMinutes: 120 },
  { label: '3小时', totalMinutes: 180 },
  { label: '5小时', totalMinutes: 300 },
];

/** 将分钟数转为 <input type="time"> 可接受的 HH:MM */
function minuteToTimeInput(minute: number): string {
  return formatMinuteOfDay(Math.max(0, Math.min(1439, minute)));
}

/** 获取某日期字符串的月/日展示（如 "1/4"） */
function shortMonthDay(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 获取某日期字符串的日号（1~31） */
function dayNumber(dateStr: string): number {
  return parseLocalDate(dateStr).getDate();
}

/**
 * 可控时间规划页（V1.1 三合一升级）：
 * - 按周总览视图：整周可控总池 + 周总量配额（不限每天几点）+ 周占比环形图 + 7 日日程一览
 * - 按日精排视图：单日可控时间池 + 单日计划块精调 + 复制昨日/上周
 * - 批量排程表单：新建计划块支持勾选工作日/周末/全周/自定义多天一键生成
 */
export function PlanPage(props: PlanPageProps) {
  const {
    profile,
    categories,
    fixedSchedules,
    planBlocks,
    weeklyQuotas,
    behaviorLogs,
    onSavePlanBlock,
    onSavePlanBlocks,
    onDeletePlanBlock,
    onSaveWeeklyQuota,
    onSaveWeeklyQuotas,
    onDeleteWeeklyQuota,
    onShowToast,
  } = props;

  const today = getTodayDateStr();

  // ===== 视图模式、周切换与日期选择 =====
  const [viewMode, setViewMode] = useState<PlanViewMode>('week');
  const [weekOffset, setWeekOffset] = useState<WeekOffset>(0);
  const [selectedDate, setSelectedDate] = useState<string>(today);

  const weekDates = useMemo<string[]>(() => {
    const thisMonday = getWeekDates(today)[0] ?? today;
    return Array.from({ length: 7 }, (_, i) => addDays(thisMonday, i + weekOffset * 7));
  }, [today, weekOffset]);

  const weekStartDate = weekDates[0] ?? today;
  const weekDateSet = useMemo(() => new Set(weekDates), [weekDates]);

  const weekShortTitle = weekOffset === 0 ? '本周' : weekOffset === -1 ? '上周' : '下周';

  const weekLabel = useMemo<string>(() => {
    const monday = weekDates[0] ?? today;
    const sunday = weekDates[6] ?? monday;
    return `${weekShortTitle}（${monday} ~ ${sunday}）`;
  }, [weekDates, weekShortTitle, today]);

  // ===== 分类索引 =====
  const activeCategories = useMemo(
    () => categories.filter((cat) => !cat.isArchived),
    [categories],
  );
  const categoryMap = useMemo(
    () => new Map<string, ActivityCategory>(categories.map((cat) => [cat.id, cat])),
    [categories],
  );

  // ===== 本周数据聚合（周可控池 + 周配额 + 周日程 + 周实际已用） =====
  const weeklyPool = useMemo(
    () => calculateWeeklyTimePool(fixedSchedules),
    [fixedSchedules],
  );

  const weekPlanBlocks = useMemo(
    () =>
      planBlocks
        .filter((block) => weekDateSet.has(block.date))
        .sort((a, b) =>
          a.date !== b.date ? a.date.localeCompare(b.date) : a.startMinute - b.startMinute,
        ),
    [planBlocks, weekDateSet],
  );

  const currentWeekQuotas = useMemo(
    () =>
      weeklyQuotas.filter(
        (quota) => quota.weekStartDate === weekStartDate && quota.targetMinutes > 0,
      ),
    [weeklyQuotas, weekStartDate],
  );

  const quotaByCategoryId = useMemo(
    () => new Map<string, WeeklyQuota>(currentWeekQuotas.map((q) => [q.categoryId, q])),
    [currentWeekQuotas],
  );

  const weekActualByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of behaviorLogs) {
      if (log.endTime === null || log.durationMinutes <= 0) continue;
      if (!weekDateSet.has(log.date)) continue;
      map.set(log.categoryId, (map.get(log.categoryId) ?? 0) + log.durationMinutes);
    }
    return map;
  }, [behaviorLogs, weekDateSet]);

  const weekScheduledByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const block of weekPlanBlocks) {
      map.set(block.categoryId, (map.get(block.categoryId) ?? 0) + block.plannedMinutes);
    }
    return map;
  }, [weekPlanBlocks]);

  /** 防重复计算口径后的本周各分类有效计划时长 */
  const mergedWeekPlannedByCategory = useMemo(
    () => mergePlannedMinutesByCategory(weekPlanBlocks, currentWeekQuotas),
    [weekPlanBlocks, currentWeekQuotas],
  );

  const weekPlannedMinutes = useMemo(() => {
    let total = 0;
    for (const mins of mergedWeekPlannedByCategory.values()) {
      total += mins;
    }
    return total;
  }, [mergedWeekPlannedByCategory]);

  const weekRemainingMinutes = weeklyPool.totalControllableMinutes - weekPlannedMinutes;
  const weekExceeded = weekRemainingMinutes < 0;

  const sortedWeekQuotas = useMemo(() => {
    return [...currentWeekQuotas].sort((a, b) => {
      const catA = categoryMap.get(a.categoryId);
      const catB = categoryMap.get(b.categoryId);
      return (catA?.sortOrder ?? 99) - (catB?.sortOrder ?? 99);
    });
  }, [currentWeekQuotas, categoryMap]);

  /** 本周 4 大类规划占比环形图数据（严格按去重口径） */
  const weekRatioSegments = useMemo<DonutSegment[]>(() => {
    const groupMinutes = new Map<CategoryGroup, number>();
    for (const [categoryId, minutes] of mergedWeekPlannedByCategory) {
      const category = categoryMap.get(categoryId);
      if (!category) continue;
      groupMinutes.set(category.group, (groupMinutes.get(category.group) ?? 0) + minutes);
    }
    return (Object.keys(CATEGORY_GROUP_META) as CategoryGroup[]).map((group) => {
      const meta = CATEGORY_GROUP_META[group];
      return {
        key: group,
        label: meta.label,
        minutes: groupMinutes.get(group) ?? 0,
        color: meta.color,
      };
    });
  }, [mergedWeekPlannedByCategory, categoryMap]);

  // ===== 按日视图数据 =====
  const weekday = getWeekdayFromDateStr(selectedDate);
  const dayPool = useMemo(
    () => calculateDailyTimePool(fixedSchedules, weekday),
    [fixedSchedules, weekday],
  );

  const dayPlanBlocks = useMemo(
    () =>
      planBlocks
        .filter((block) => block.date === selectedDate)
        .sort((a, b) => a.startMinute - b.startMinute),
    [planBlocks, selectedDate],
  );

  const dayPlannedMinutes = dayPlanBlocks.reduce((sum, block) => sum + block.plannedMinutes, 0);
  const dayRemainingMinutes = dayPool.totalControllableMinutes - dayPlannedMinutes;
  const dayExceeded = dayRemainingMinutes < 0;

  const [dayRatioScope, setDayRatioScope] = useState<'day' | 'week'>('day');

  const dayOnlyRatioSegments = useMemo<DonutSegment[]>(() => {
    const groupMinutes = new Map<CategoryGroup, number>();
    for (const block of dayPlanBlocks) {
      const category = categoryMap.get(block.categoryId);
      if (!category) continue;
      groupMinutes.set(
        category.group,
        (groupMinutes.get(category.group) ?? 0) + block.plannedMinutes,
      );
    }
    return (Object.keys(CATEGORY_GROUP_META) as CategoryGroup[]).map((group) => {
      const meta = CATEGORY_GROUP_META[group];
      return {
        key: group,
        label: meta.label,
        minutes: groupMinutes.get(group) ?? 0,
        color: meta.color,
      };
    });
  }, [dayPlanBlocks, categoryMap]);

  const activeDayChartSegments =
    dayRatioScope === 'day' ? dayOnlyRatioSegments : weekRatioSegments;
  const activeDayChartTotal = activeDayChartSegments.reduce((sum, s) => sum + s.minutes, 0);

  // ===== 表单 1：计划块表单（新增支持多选日期 / 编辑单条） =====
  const [planForm, setPlanForm] = useState<PlanFormState | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const planFormRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (planForm) {
      planFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [planForm?.id, planForm !== null]);

  function openNewPlanForm(initialDates: string[]) {
    const firstCategory = activeCategories[0];
    if (!firstCategory) {
      onShowToast('请先在设置中心添加活动分类');
      return;
    }
    const anchorDate = initialDates[0] ?? selectedDate;
    const anchorWeekday = getWeekdayFromDateStr(anchorDate);
    const anchorPool = calculateDailyTimePool(fixedSchedules, anchorWeekday);
    const firstSlot = anchorPool.controllableSlots[0];
    setPlanForm({
      id: null,
      categoryId: firstCategory.id,
      title: firstCategory.name,
      startTime: firstSlot ? minuteToTimeInput(firstSlot.startMinute) : '18:00',
      endTime: firstSlot ? minuteToTimeInput(firstSlot.endMinute) : '19:00',
      targetPoints: '5',
      targetDates: initialDates.length > 0 ? initialDates : [selectedDate],
    });
  }

  function openEditPlanForm(block: PlanBlock) {
    setPlanForm({
      id: block.id,
      categoryId: block.categoryId,
      title: block.title,
      startTime: minuteToTimeInput(block.startMinute),
      endTime: minuteToTimeInput(block.endMinute),
      targetPoints: block.targetPoints !== undefined ? String(block.targetPoints) : '',
      targetDates: [block.date],
    });
  }

  function toggleTargetDate(date: string) {
    setPlanForm((prev) => {
      if (!prev || prev.id !== null) return prev;
      const exists = prev.targetDates.includes(date);
      const next = exists
        ? prev.targetDates.filter((d) => d !== date)
        : [...prev.targetDates, date].sort();
      return { ...prev, targetDates: next };
    });
  }

  function setTargetDatesPreset(dates: string[]) {
    setPlanForm((prev) => (prev && prev.id === null ? { ...prev, targetDates: dates } : prev));
  }

  async function handleSavePlanForm() {
    if (!planForm) return;
    const category = categoryMap.get(planForm.categoryId);
    if (!category) {
      onShowToast('请选择活动分类');
      return;
    }
    const title = planForm.title.trim() || category.name;
    const startMinute = parseTimeInputToMinute(planForm.startTime);
    const endMinute = parseTimeInputToMinute(planForm.endTime);
    if (endMinute <= startMinute) {
      onShowToast('结束时间必须晚于开始时间');
      return;
    }
    const targetPoints =
      planForm.targetPoints.trim() === '' ? undefined : Number(planForm.targetPoints);
    if (targetPoints !== undefined && (!Number.isFinite(targetPoints) || targetPoints <= 0)) {
      onShowToast('达标积分需为正数，或留空');
      return;
    }
    if (planForm.targetDates.length === 0) {
      onShowToast('请至少选择 1 天');
      return;
    }

    setSavingPlan(true);
    try {
      const nowIso = new Date().toISOString();
      if (planForm.id) {
        const editing = planBlocks.find((block) => block.id === planForm.id);
        await onSavePlanBlock({
          id: planForm.id,
          childId: profile.id,
          date: planForm.targetDates[0] ?? selectedDate,
          categoryId: planForm.categoryId,
          title,
          startMinute,
          endMinute,
          plannedMinutes: endMinute - startMinute,
          ...(targetPoints !== undefined ? { targetPoints } : {}),
          createdAt: editing?.createdAt ?? nowIso,
          updatedAt: nowIso,
        });
        onShowToast('计划块已更新');
      } else {
        const blocksToCreate: PlanBlock[] = planForm.targetDates.map((date) => ({
          id: generateId('plan'),
          childId: profile.id,
          date,
          categoryId: planForm.categoryId,
          title,
          startMinute,
          endMinute,
          plannedMinutes: endMinute - startMinute,
          ...(targetPoints !== undefined ? { targetPoints } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        }));
        await onSavePlanBlocks(blocksToCreate);
        onShowToast(
          blocksToCreate.length > 1
            ? `已批量添加到 ${blocksToCreate.length} 天`
            : '计划块已添加',
        );
      }
      setPlanForm(null);
    } catch {
      onShowToast('保存失败，请重试');
    } finally {
      setSavingPlan(false);
    }
  }

  async function handleDeleteBlock(block: PlanBlock) {
    if (!window.confirm(`确定删除「${block.title}」吗？`)) return;
    try {
      await onDeletePlanBlock(block.id);
      onShowToast('已删除该计划块');
    } catch {
      onShowToast('删除失败，请重试');
    }
  }

  function applySlot(slotStart: number, slotEnd: number) {
    setPlanForm((prev) =>
      prev
        ? {
            ...prev,
            startTime: minuteToTimeInput(slotStart),
            endTime: minuteToTimeInput(slotEnd),
          }
        : prev,
    );
  }

  // ===== 表单 2：周总量配额表单 =====
  const [quotaForm, setQuotaForm] = useState<QuotaFormState | null>(null);
  const [savingQuota, setSavingQuota] = useState(false);
  const quotaFormRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (quotaForm) {
      quotaFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [quotaForm?.categoryId, quotaForm !== null]);

  function buildQuotaFormForCategory(categoryId: string): QuotaFormState {
    const existing = quotaByCategoryId.get(categoryId);
    const defaultTotal = existing ? existing.targetMinutes : 120;
    return {
      categoryId,
      hours: String(Math.floor(defaultTotal / 60)),
      minutes: String(defaultTotal % 60),
    };
  }

  function openNewQuotaForm() {
    if (activeCategories.length === 0) {
      onShowToast('请先在设置中心添加活动分类');
      return;
    }
    // 优先选中一个尚未设置配额的分类，方便连续配置
    const preferred =
      activeCategories.find((cat) => !quotaByCategoryId.has(cat.id)) ?? activeCategories[0];
    if (!preferred) return;
    setQuotaForm(buildQuotaFormForCategory(preferred.id));
  }

  function openEditQuotaForm(quota: WeeklyQuota) {
    setQuotaForm({
      categoryId: quota.categoryId,
      hours: String(Math.floor(quota.targetMinutes / 60)),
      minutes: String(quota.targetMinutes % 60),
    });
  }

  function applyQuotaPreset(totalMinutes: number) {
    setQuotaForm((prev) =>
      prev
        ? {
            ...prev,
            hours: String(Math.floor(totalMinutes / 60)),
            minutes: String(totalMinutes % 60),
          }
        : prev,
    );
  }

  async function handleSaveQuotaForm() {
    if (!quotaForm) return;
    const category = categoryMap.get(quotaForm.categoryId);
    if (!category) {
      onShowToast('请选择活动分类');
      return;
    }
    const h = quotaForm.hours.trim() === '' ? 0 : Number(quotaForm.hours);
    const m = quotaForm.minutes.trim() === '' ? 0 : Number(quotaForm.minutes);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0) {
      onShowToast('请输入有效的小时和分钟数');
      return;
    }
    const totalMinutes = Math.round(h * 60 + m);
    if (totalMinutes <= 0) {
      onShowToast('周配额时长必须大于 0 分钟');
      return;
    }
    if (totalMinutes > 7 * 1440) {
      onShowToast('周配额不能超过一周总时长');
      return;
    }

    setSavingQuota(true);
    try {
      const existing = quotaByCategoryId.get(quotaForm.categoryId);
      await onSaveWeeklyQuota({
        id: existing?.id ?? generateId('quota'),
        childId: profile.id,
        weekStartDate,
        categoryId: quotaForm.categoryId,
        targetMinutes: totalMinutes,
        updatedAt: new Date().toISOString(),
      });
      const label = category.group === 'entertainment' ? '周上限' : '周目标';
      onShowToast(
        `已设置「${category.name}」${weekShortTitle}${label}为 ${formatDurationLabel(totalMinutes)}`,
      );
      setQuotaForm(null);
    } catch {
      onShowToast('保存失败，请重试');
    } finally {
      setSavingQuota(false);
    }
  }

  async function handleDeleteQuota(quota: WeeklyQuota) {
    const catName = categoryMap.get(quota.categoryId)?.name ?? '该分类';
    if (!window.confirm(`确定移除「${catName}」的${weekShortTitle}总量配额吗？`)) return;
    try {
      await onDeleteWeeklyQuota(quota.id);
      onShowToast(`已移除「${catName}」的周配额`);
    } catch {
      onShowToast('删除失败，请重试');
    }
  }

  // ===== 快捷复用：复制昨日 / 复制上周（周配额 + 每日日程一键复用） =====
  const [copying, setCopying] = useState(false);

  async function handleCopyYesterday() {
    const yesterday = addDays(selectedDate, -1);
    const sourceBlocks = planBlocks.filter((block) => block.date === yesterday);
    if (sourceBlocks.length === 0) {
      onShowToast('昨日暂无计划可复制');
      return;
    }
    setCopying(true);
    try {
      const nowIso = new Date().toISOString();
      const copied = sourceBlocks.map((block) => ({
        ...block,
        id: generateId('plan'),
        date: selectedDate,
        createdAt: nowIso,
        updatedAt: nowIso,
      }));
      await onSavePlanBlocks(copied);
      onShowToast(`已复制昨日 ${copied.length} 个计划块到当天`);
    } catch {
      onShowToast('复制失败，请重试');
    } finally {
      setCopying(false);
    }
  }

  async function handleCopyLastWeek() {
    const lastWeekStart = addDays(weekStartDate, -7);
    const lastWeekDateSet = new Set(
      Array.from({ length: 7 }, (_, i) => addDays(lastWeekStart, i)),
    );
    const lastWeekBlocks = planBlocks.filter((block) => lastWeekDateSet.has(block.date));
    const lastWeekQuotas = weeklyQuotas.filter(
      (q) => q.weekStartDate === lastWeekStart && q.targetMinutes > 0,
    );

    if (lastWeekBlocks.length === 0 && lastWeekQuotas.length === 0) {
      onShowToast('上一周暂无周配额或日程可复制');
      return;
    }

    const hasExisting = weekPlanBlocks.length > 0 || currentWeekQuotas.length > 0;
    if (
      hasExisting &&
      !window.confirm(
        `${weekShortTitle}已有规划，确定把上一周的周配额与每日日程复制到${weekShortTitle}吗？`,
      )
    ) {
      return;
    }

    setCopying(true);
    try {
      const nowIso = new Date().toISOString();
      if (lastWeekQuotas.length > 0) {
        const copiedQuotas: WeeklyQuota[] = lastWeekQuotas.map((q) => {
          const existingSameCat = quotaByCategoryId.get(q.categoryId);
          return {
            id: existingSameCat?.id ?? generateId('quota'),
            childId: profile.id,
            weekStartDate,
            categoryId: q.categoryId,
            targetMinutes: q.targetMinutes,
            updatedAt: nowIso,
          };
        });
        await onSaveWeeklyQuotas(copiedQuotas);
      }

      if (lastWeekBlocks.length > 0) {
        const copiedBlocks: PlanBlock[] = lastWeekBlocks.map((block) => ({
          ...block,
          id: generateId('plan'),
          date: addDays(block.date, 7),
          createdAt: nowIso,
          updatedAt: nowIso,
        }));
        await onSavePlanBlocks(copiedBlocks);
      }

      const parts: string[] = [];
      if (lastWeekQuotas.length > 0) parts.push(`${lastWeekQuotas.length} 项周配额`);
      if (lastWeekBlocks.length > 0) parts.push(`${lastWeekBlocks.length} 个日程块`);
      onShowToast(`已复制上一周的 ${parts.join('和 ')} 到${weekShortTitle}`);
    } catch {
      onShowToast('复制失败，请重试');
    } finally {
      setCopying(false);
    }
  }

  function switchWeek(nextOffset: WeekOffset) {
    setWeekOffset(nextOffset);
    setPlanForm(null);
    setQuotaForm(null);
    const thisMonday = getWeekDates(today)[0] ?? today;
    const newWeek = Array.from(
      { length: 7 },
      (_, i) => addDays(thisMonday, i + nextOffset * 7),
    );
    if (!newWeek.includes(selectedDate)) {
      setSelectedDate(nextOffset === 0 ? today : (newWeek[0] ?? today));
    }
  }

  function jumpToDayDetail(date: string) {
    setSelectedDate(date);
    setPlanForm(null);
    setViewMode('day');
  }

  // ===== 共享计划块表单渲染（按周视图 & 按日视图共用） =====
  const planFormAnchorSlots = useMemo(() => {
    if (!planForm) return [];
    const anchorDate = planForm.targetDates[0] ?? selectedDate;
    return calculateDailyTimePool(fixedSchedules, getWeekdayFromDateStr(anchorDate))
      .controllableSlots;
  }, [planForm, selectedDate, fixedSchedules]);

  function renderPlanBlockForm() {
    if (!planForm) return null;
    const isCreate = planForm.id === null;
    const workdayDates = weekDates.slice(0, 5);
    const weekendDates = weekDates.slice(5, 7);

    return (
      <div ref={planFormRef} className="rounded-xl border border-blue-200 bg-slate-50 p-3.5">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-sm font-semibold text-slate-800">
            {isCreate
              ? '新增计划块（支持批量排多天）'
              : `编辑计划块（${planForm.targetDates[0] ?? selectedDate}）`}
          </p>
          <button
            type="button"
            aria-label="关闭"
            onClick={() => setPlanForm(null)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {/* 分类选择 */}
          <div className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">活动分类</span>
            <div className="flex flex-wrap gap-1.5">
              {activeCategories.map((cat) => {
                const selected = planForm.categoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setPlanForm((prev) => {
                        if (!prev) return prev;
                        const oldCatName = categoryMap.get(prev.categoryId)?.name ?? '';
                        const shouldSyncTitle = !prev.title.trim() || prev.title === oldCatName;
                        return {
                          ...prev,
                          categoryId: cat.id,
                          title: shouldSyncTitle ? cat.name : prev.title,
                        };
                      })
                    }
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

          {/* 备注 */}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">备注（可选）</span>
            <input
              value={planForm.title}
              onChange={(e) => setPlanForm({ ...planForm, title: e.target.value })}
              placeholder="默认为分类名称"
              className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
            />
          </label>

          {/* 时间段 */}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">开始时间</span>
              <input
                type="time"
                value={planForm.startTime}
                onChange={(e) => setPlanForm({ ...planForm, startTime: e.target.value })}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">结束时间</span>
              <input
                type="time"
                value={planForm.endTime}
                onChange={(e) => setPlanForm({ ...planForm, endTime: e.target.value })}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
              />
            </label>
          </div>

          {planFormAnchorSlots.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">按可控时段快速填入</span>
              <div className="flex flex-wrap gap-1.5">
                {planFormAnchorSlots.map((slot) => (
                  <button
                    key={`${slot.startMinute}-${slot.endMinute}`}
                    type="button"
                    onClick={() => applySlot(slot.startMinute, slot.endMinute)}
                    className="min-h-8 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600"
                  >
                    {formatMinuteOfDay(slot.startMinute)}-{formatMinuteOfDay(slot.endMinute)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 能力 A：新建时多选本周应用日期 */}
          {isCreate && (
            <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700">
                  应用到{weekShortTitle}哪几天（已选 {planForm.targetDates.length} 天）
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setTargetDatesPreset([selectedDate])}
                  className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600"
                >
                  仅当天
                </button>
                <button
                  type="button"
                  onClick={() => setTargetDatesPreset(workdayDates)}
                  className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] text-blue-700"
                >
                  工作日(一~五)
                </button>
                <button
                  type="button"
                  onClick={() => setTargetDatesPreset(weekendDates)}
                  className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] text-amber-700"
                >
                  周末(六日)
                </button>
                <button
                  type="button"
                  onClick={() => setTargetDatesPreset([...weekDates])}
                  className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] text-emerald-700"
                >
                  全周 7 天
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {weekDates.map((date) => {
                  const wd = getWeekdayFromDateStr(date);
                  const checked = planForm.targetDates.includes(date);
                  return (
                    <button
                      key={date}
                      type="button"
                      onClick={() => toggleTargetDate(date)}
                      className={`flex min-h-11 flex-col items-center justify-center rounded-lg text-[11px] font-medium transition-colors ${
                        checked
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <span>{WEEKDAY_LABELS[wd].replace('周', '')}</span>
                      <span className="text-[10px] opacity-80">{dayNumber(date)}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-400">
                保存后每天生成独立计划块，后续单独改某一天不会影响其他天。
              </p>
            </div>
          )}

          {/* 达标积分 */}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">达标参考积分（可选，留空不计）</span>
            <input
              type="number"
              min={1}
              value={planForm.targetPoints}
              onChange={(e) => setPlanForm({ ...planForm, targetPoints: e.target.value })}
              placeholder="默认 5"
              className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
            />
          </label>

          <button
            type="button"
            onClick={handleSavePlanForm}
            disabled={savingPlan}
            className="min-h-10 rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {savingPlan
              ? '保存中…'
              : isCreate && planForm.targetDates.length > 1
                ? `保存到已选 ${planForm.targetDates.length} 天`
                : '保存'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* ===== 顶部：周切换 + 「按周 / 按日」视图切换 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            aria-label="上周"
            disabled={weekOffset <= -1}
            onClick={() => weekOffset > -1 && switchWeek((weekOffset - 1) as WeekOffset)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
            <CalendarRange className="h-4 w-4 text-blue-600" />
            {weekLabel}
          </div>
          <button
            type="button"
            aria-label="下周"
            disabled={weekOffset >= 1}
            onClick={() => weekOffset < 1 && switchWeek((weekOffset + 1) as WeekOffset)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {(['-1', '0', '1'] as const).map((offsetStr) => {
              const offset = Number(offsetStr) as WeekOffset;
              const selected = weekOffset === offset;
              return (
                <button
                  key={offsetStr}
                  type="button"
                  onClick={() => switchWeek(offset)}
                  className={`min-h-8 rounded-full px-3 py-1 text-xs ${
                    selected
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {offset === -1 ? '上周' : offset === 0 ? '本周' : '下周'}
                </button>
              );
            })}
          </div>

          <div className="flex rounded-full bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode('week');
                setPlanForm(null);
              }}
              className={`flex min-h-8 items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === 'week'
                  ? 'bg-white text-blue-600 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              按周
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('day');
                setPlanForm(null);
                setQuotaForm(null);
              }}
              className={`flex min-h-8 items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === 'day'
                  ? 'bg-white text-blue-600 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              按日
            </button>
          </div>
        </div>

        {/* 按日视图下展示 7 日快捷点选条 */}
        {viewMode === 'day' && (
          <div className="mt-3 grid grid-cols-7 gap-1">
            {weekDates.map((date) => {
              const dateWeekday = getWeekdayFromDateStr(date);
              const isSelected = date === selectedDate;
              const hasPlans = planBlocks.some((block) => block.date === date);
              const isToday = date === today;
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => {
                    setSelectedDate(date);
                    setPlanForm(null);
                  }}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-xs ${
                    isSelected
                      ? 'bg-blue-600 text-white'
                      : isToday
                        ? 'bg-blue-50 text-blue-700'
                        : 'bg-slate-50 text-slate-600'
                  }`}
                >
                  <span>{WEEKDAY_LABELS[dateWeekday]}</span>
                  <span className="font-semibold">{dayNumber(date)}</span>
                  <span
                    className={`h-1 w-1 rounded-full ${
                      hasPlans
                        ? isSelected
                          ? 'bg-white'
                          : 'bg-blue-500'
                        : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* ====================== 模式 1：按周总览视图 ====================== */}
      {/* ================================================================= */}
      {viewMode === 'week' ? (
        <>
          {/* 卡片 ①：本周可控时间池总盘 */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-800">
                {weekShortTitle}可控时间池总盘
              </h2>
              <button
                type="button"
                onClick={handleCopyLastWeek}
                disabled={copying}
                className="flex min-h-8 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600 disabled:opacity-50"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                复制上一周
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-emerald-50 p-2.5 text-center">
                <p className="text-[11px] text-emerald-600">{weekShortTitle}总可控</p>
                <p className="mt-0.5 text-sm font-semibold text-emerald-700">
                  {formatDurationLabel(weeklyPool.totalControllableMinutes)}
                </p>
              </div>
              <div className="rounded-xl bg-blue-50 p-2.5 text-center">
                <p className="text-[11px] text-blue-600">{weekShortTitle}已规划</p>
                <p className="mt-0.5 text-sm font-semibold text-blue-700">
                  {formatDurationLabel(weekPlannedMinutes)}
                </p>
              </div>
              <div
                className={`rounded-xl p-2.5 text-center ${
                  weekExceeded ? 'bg-red-50' : 'bg-amber-50'
                }`}
              >
                <p
                  className={`text-[11px] ${
                    weekExceeded ? 'text-red-600' : 'text-amber-600'
                  }`}
                >
                  {weekExceeded ? '超出提醒' : '剩余机动'}
                </p>
                <p
                  className={`mt-0.5 text-sm font-semibold ${
                    weekExceeded ? 'text-red-700' : 'text-amber-700'
                  }`}
                >
                  {weekExceeded
                    ? `超出 ${formatDurationLabel(-weekRemainingMinutes)}`
                    : formatDurationLabel(weekRemainingMinutes)}
                </p>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              周配额与每日排程已按分类自动去重统计，绝不重复叠加。
            </p>
          </section>

          {/* 卡片 ②：本周总量配额（不限每天几点） */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Target className="h-4 w-4 text-indigo-600" />
                <h2 className="text-base font-semibold text-slate-800">
                  {weekShortTitle}总量配额
                </h2>
              </div>
              <button
                type="button"
                onClick={openNewQuotaForm}
                className="flex min-h-8 items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                设周配额
              </button>
            </div>

            {sortedWeekQuotas.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
                适合<strong>电子游戏、电视、阅读、运动</strong>等不绑死每天几点的弹性项：设定一周总上限或总目标后，刷
                NFC 计时会自动累计并扣减本周余额。
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {sortedWeekQuotas.map((quota) => {
                  const category = categoryMap.get(quota.categoryId);
                  const isEntertainment = category?.group === 'entertainment';
                  const actual = weekActualByCategory.get(quota.categoryId) ?? 0;
                  const scheduled = weekScheduledByCategory.get(quota.categoryId) ?? 0;
                  const target = quota.targetMinutes;
                  const ratio = Math.min(100, Math.round((actual / target) * 100));
                  const overtime = actual > target;
                  const diff = Math.abs(target - actual);
                  const scheduledOverQuota = scheduled > target;

                  return (
                    <li
                      key={quota.id}
                      className="rounded-xl border border-slate-200/80 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: category?.color ?? '#94a3b8' }}
                          />
                          <span className="truncate text-sm font-medium text-slate-800">
                            {category?.name ?? '未知分类'}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${
                              isEntertainment
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {isEntertainment ? '周上限' : '周目标'}{' '}
                            {formatDurationLabel(target)}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label="编辑周配额"
                            onClick={() => openEditQuotaForm(quota)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="删除周配额"
                            onClick={() => handleDeleteQuota(quota)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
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

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px]">
                        <span className="text-slate-500">
                          已用 {formatDurationLabel(actual)} / {formatDurationLabel(target)}
                        </span>
                        <span
                          className={`font-medium ${
                            isEntertainment
                              ? overtime
                                ? 'text-red-600'
                                : 'text-amber-700'
                              : actual >= target
                                ? 'text-emerald-600'
                                : 'text-slate-600'
                          }`}
                        >
                          {isEntertainment
                            ? overtime
                              ? `已超出 ${formatDurationLabel(diff)}`
                              : `剩余 ${formatDurationLabel(diff)}`
                            : actual >= target
                              ? '已达标'
                              : `还差 ${formatDurationLabel(diff)}`}
                        </span>
                      </div>

                      {scheduled > 0 && (
                        <p
                          className={`mt-1 text-[10px] ${
                            scheduledOverQuota ? 'text-red-600' : 'text-slate-400'
                          }`}
                        >
                          {scheduledOverQuota
                            ? `提醒：已排入日日程 ${formatDurationLabel(scheduled)}，超出周配额 ${formatDurationLabel(scheduled - target)}`
                            : `已排入日日程 ${formatDurationLabel(scheduled)} · 弹性机动 ${formatDurationLabel(target - scheduled)}`}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {/* 新增 / 编辑周配额表单 */}
            {quotaForm && (
              <div
                ref={quotaFormRef}
                className="mt-3 rounded-xl border border-indigo-200 bg-slate-50 p-3.5"
              >
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-sm font-semibold text-slate-800">
                    {quotaByCategoryId.has(quotaForm.categoryId)
                      ? `调整${weekShortTitle}配额`
                      : `新增${weekShortTitle}配额`}
                  </p>
                  <button
                    type="button"
                    aria-label="关闭"
                    onClick={() => setQuotaForm(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-slate-500">选择分类</span>
                    <div className="flex flex-wrap gap-1.5">
                      {activeCategories.map((cat) => {
                        const selected = quotaForm.categoryId === cat.id;
                        const hasQuota = quotaByCategoryId.has(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setQuotaForm(buildQuotaFormForCategory(cat.id))}
                            className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs ${
                              selected
                                ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                                : 'border-slate-200 bg-white text-slate-600'
                            }`}
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: cat.color }}
                            />
                            {cat.name}
                            {hasQuota && (
                              <span className="text-[10px] opacity-70">·已设</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-slate-500">常用周时长一键填入</span>
                    <div className="flex flex-wrap gap-1.5">
                      {QUOTA_PRESETS.map((preset) => (
                        <button
                          key={preset.totalMinutes}
                          type="button"
                          onClick={() => applyQuotaPreset(preset.totalMinutes)}
                          className="min-h-8 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-xs text-slate-500">小时</span>
                      <input
                        type="number"
                        min={0}
                        max={99}
                        value={quotaForm.hours}
                        onChange={(e) =>
                          setQuotaForm({ ...quotaForm, hours: e.target.value })
                        }
                        className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-400"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs text-slate-500">分钟</span>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        value={quotaForm.minutes}
                        onChange={(e) =>
                          setQuotaForm({ ...quotaForm, minutes: e.target.value })
                        }
                        className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-400"
                      />
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveQuotaForm}
                    disabled={savingQuota}
                    className="min-h-10 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {savingQuota ? '保存中…' : '保存周配额'}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 卡片 ③：本周规划占比环形图 */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <h2 className="mb-3 text-base font-semibold text-slate-800">
              {weekShortTitle}规划占比
            </h2>
            <RatioDonutChart
              segments={weekRatioSegments}
              centerTitle={formatDurationLabel(weekPlannedMinutes)}
              centerSubtitle="周规划"
            />
          </section>

          {/* 卡片 ④：一周 7 天日程排期总览 + 批量排程入口 */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-800">一周日程排期</h2>
              <button
                type="button"
                onClick={() => openNewPlanForm(weekDates.slice(0, 5))}
                className="flex min-h-8 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                批量排日程
              </button>
            </div>

            {planForm && <div className="mb-3">{renderPlanBlockForm()}</div>}

            <ul className="flex flex-col gap-2">
              {weekDates.map((date) => {
                const wd = getWeekdayFromDateStr(date);
                const dailyPool = weeklyPool.byWeekday[wd];
                const blocksOfDay = weekPlanBlocks.filter((b) => b.date === date);
                const dayTotal = blocksOfDay.reduce((sum, b) => sum + b.plannedMinutes, 0);
                const isToday = date === today;
                const overDay = dayTotal > dailyPool.totalControllableMinutes;

                return (
                  <li
                    key={date}
                    className={`rounded-xl border p-3 ${
                      isToday
                        ? 'border-blue-200 bg-blue-50/40'
                        : 'border-slate-200/80 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-800">
                          {WEEKDAY_LABELS[wd]}
                        </span>
                        <span className="text-xs text-slate-500">
                          {shortMonthDay(date)}
                        </span>
                        {isToday && (
                          <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">
                            今天
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[11px] ${
                            overDay ? 'font-medium text-red-600' : 'text-slate-500'
                          }`}
                        >
                          已排 {formatDurationLabel(dayTotal)} / 可控{' '}
                          {formatDurationLabel(dailyPool.totalControllableMinutes)}
                        </span>
                        <button
                          type="button"
                          aria-label={`为${WEEKDAY_LABELS[wd]}添加计划块`}
                          onClick={() => openNewPlanForm([date])}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToDayDetail(date)}
                          className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-600"
                        >
                          精调
                        </button>
                      </div>
                    </div>

                    {blocksOfDay.length === 0 ? (
                      <p className="mt-1.5 text-[11px] text-slate-400">
                        暂无定时日程（弹性活动可走上方周配额）
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {blocksOfDay.map((block) => {
                          const cat = categoryMap.get(block.categoryId);
                          return (
                            <button
                              key={block.id}
                              type="button"
                              onClick={() => openEditPlanForm(block)}
                              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-left text-[11px] text-slate-700"
                            >
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: cat?.color ?? '#94a3b8' }}
                              />
                              <span className="font-medium text-slate-500">
                                {formatMinuteOfDay(block.startMinute)}-
                                {formatMinuteOfDay(block.endMinute)}
                              </span>
                              <span className="truncate">{block.title}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      ) : (
        /* ================================================================= */
        /* ====================== 模式 2：按日精排视图 ====================== */
        /* ================================================================= */
        <>
          {/* ===== 当日可控时间池摘要 ===== */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <h2 className="mb-3 text-base font-semibold text-slate-800">
              {selectedDate} 可控时间池
            </h2>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-emerald-50 p-2.5 text-center">
                <p className="text-[11px] text-emerald-600">可控总时长</p>
                <p className="mt-0.5 text-sm font-semibold text-emerald-700">
                  {formatDurationLabel(dayPool.totalControllableMinutes)}
                </p>
              </div>
              <div className="rounded-xl bg-blue-50 p-2.5 text-center">
                <p className="text-[11px] text-blue-600">已规划时长</p>
                <p className="mt-0.5 text-sm font-semibold text-blue-700">
                  {formatDurationLabel(dayPlannedMinutes)}
                </p>
              </div>
              <div
                className={`rounded-xl p-2.5 text-center ${
                  dayExceeded ? 'bg-red-50' : 'bg-amber-50'
                }`}
              >
                <p
                  className={`text-[11px] ${
                    dayExceeded ? 'text-red-600' : 'text-amber-600'
                  }`}
                >
                  {dayExceeded ? '超出提醒' : '剩余机动'}
                </p>
                <p
                  className={`mt-0.5 text-sm font-semibold ${
                    dayExceeded ? 'text-red-700' : 'text-amber-700'
                  }`}
                >
                  {dayExceeded
                    ? `超出 ${formatDurationLabel(-dayRemainingMinutes)}`
                    : formatDurationLabel(dayRemainingMinutes)}
                </p>
              </div>
            </div>
            {dayExceeded && (
              <p className="mt-2 text-xs text-red-600">
                已超出可控时长 {formatDurationLabel(-dayRemainingMinutes)}，建议精简安排。
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {dayPool.controllableSlots.length === 0 ? (
                <span className="text-xs text-slate-400">当日暂无可控时段</span>
              ) : (
                dayPool.controllableSlots.map((slot) => (
                  <span
                    key={`${slot.startMinute}-${slot.endMinute}`}
                    className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600"
                  >
                    {formatMinuteOfDay(slot.startMinute)}-
                    {formatMinuteOfDay(slot.endMinute)}
                  </span>
                ))
              )}
            </div>
          </section>

          {/* ===== 规划占比环形图 ===== */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-800">规划占比</h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setDayRatioScope('day')}
                  className={`min-h-8 rounded-full px-3 py-1 text-xs ${
                    dayRatioScope === 'day'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  当日占比
                </button>
                <button
                  type="button"
                  onClick={() => setDayRatioScope('week')}
                  className={`min-h-8 rounded-full px-3 py-1 text-xs ${
                    dayRatioScope === 'week'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {weekShortTitle}占比
                </button>
              </div>
            </div>
            <RatioDonutChart
              segments={activeDayChartSegments}
              centerTitle={formatDurationLabel(activeDayChartTotal)}
              centerSubtitle="已规划"
            />
          </section>

          {/* ===== 当日计划块列表 ===== */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-800">当日计划块</h2>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyYesterday}
                  disabled={copying}
                  className="flex min-h-9 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-600 disabled:opacity-50"
                >
                  <History className="h-3.5 w-3.5" />
                  复制昨日
                </button>
                <button
                  type="button"
                  onClick={handleCopyLastWeek}
                  disabled={copying}
                  className="flex min-h-9 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-600 disabled:opacity-50"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  复制上周
                </button>
              </div>
            </div>

            <ul className="mb-3 flex flex-col gap-2">
              {dayPlanBlocks.length === 0 && (
                <li className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                  当日还没有计划块，点击下方「添加计划块」开始安排（支持一次勾选多天批量生成）。
                </li>
              )}
              {dayPlanBlocks.map((block) => {
                const category = categoryMap.get(block.categoryId);
                const meta = category ? CATEGORY_GROUP_META[category.group] : undefined;
                return (
                  <li
                    key={block.id}
                    className="flex items-stretch gap-2 rounded-xl border border-slate-200/80 p-2.5"
                  >
                    <span
                      className="w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: category?.color ?? '#94a3b8' }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {block.title}
                        {block.targetPoints !== undefined && (
                          <span className="ml-1.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">
                            +{block.targetPoints}分
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {formatMinuteOfDay(block.startMinute)} -{' '}
                        {formatMinuteOfDay(block.endMinute)}
                        {' · '}
                        {formatDurationLabel(block.plannedMinutes)}
                        {meta && (
                          <>
                            {' · '}
                            {meta.label}
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="编辑"
                        onClick={() => openEditPlanForm(block)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="删除"
                        onClick={() => handleDeleteBlock(block)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <button
              type="button"
              onClick={() => openNewPlanForm([selectedDate])}
              className="mb-3 flex min-h-10 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 py-2 text-sm text-slate-600"
            >
              <Plus className="h-4 w-4" />
              添加计划块
            </button>

            {renderPlanBlockForm()}
          </section>
        </>
      )}
    </div>
  );
}
