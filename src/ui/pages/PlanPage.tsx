import { useMemo, useState } from 'react';
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  History,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActivityCategory,
  CategoryGroup,
  ChildProfile,
  FixedSchedule,
  PlanBlock,
} from '../../domain/types';
import { calculateDailyTimePool, formatMinuteOfDay } from '../../domain/timePool';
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
  onSavePlanBlock: (block: PlanBlock) => Promise<void>;
  onDeletePlanBlock: (id: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/** 周切换偏移：-1 上周 / 0 本周 / 1 下周 */
type WeekOffset = -1 | 0 | 1;

/** 计划块表单状态 */
interface PlanFormState {
  /** null 表示新建 */
  id: string | null;
  categoryId: string;
  title: string;
  startTime: string;
  endTime: string;
  targetPoints: string;
}

/** 将分钟数转为 <input type="time"> 可接受的 HH:MM */
function minuteToTimeInput(minute: number): string {
  return formatMinuteOfDay(Math.max(0, Math.min(1439, minute)));
}

/** 获取某日期字符串的日号（1~31） */
function dayNumber(dateStr: string): number {
  return parseLocalDate(dateStr).getDate();
}

/**
 * 可控时间规划页（WO-005）：周视图日期条、可控时间池摘要、
 * 占比环形图、计划块增删改与一键复制昨日/上周规划。
 */
export function PlanPage(props: PlanPageProps) {
  const {
    profile,
    categories,
    fixedSchedules,
    planBlocks,
    onSavePlanBlock,
    onDeletePlanBlock,
    onShowToast,
  } = props;

  const today = getTodayDateStr();

  // ===== 周切换与日期选择 =====
  const [weekOffset, setWeekOffset] = useState<WeekOffset>(0);
  const [selectedDate, setSelectedDate] = useState<string>(today);

  const weekDates = useMemo<string[]>(() => {
    const thisMonday = getWeekDates(today)[0] ?? today;
    return Array.from({ length: 7 }, (_, i) => addDays(thisMonday, i + weekOffset * 7));
  }, [today, weekOffset]);

  const weekLabel = useMemo<string>(() => {
    const monday = weekDates[0] ?? today;
    const sunday = weekDates[6] ?? monday;
    if (weekOffset === 0) return `本周（${monday} ~ ${sunday}）`;
    if (weekOffset === -1) return `上周（${monday} ~ ${sunday}）`;
    return `下周（${monday} ~ ${sunday}）`;
  }, [weekDates, weekOffset, today]);

  // ===== 当日可控时间池 =====
  const weekday = getWeekdayFromDateStr(selectedDate);
  const pool = useMemo(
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

  const plannedMinutes = dayPlanBlocks.reduce(
    (sum, block) => sum + block.plannedMinutes,
    0,
  );
  const remainingMinutes = pool.totalControllableMinutes - plannedMinutes;
  const exceeded = remainingMinutes < 0;

  // ===== 占比环形图（当日 / 本周切换） =====
  const [ratioScope, setRatioScope] = useState<'day' | 'week'>('day');

  const activeCategories = useMemo(
    () => categories.filter((cat) => !cat.isArchived),
    [categories],
  );
  const categoryMap = useMemo(
    () => new Map<string, ActivityCategory>(activeCategories.map((cat) => [cat.id, cat])),
    [activeCategories],
  );

  const ratioSegments = useMemo(() => {
    const scoped =
      ratioScope === 'day'
        ? dayPlanBlocks
        : planBlocks.filter((block) => weekDates.includes(block.date));
    const groupMinutes = new Map<CategoryGroup, number>();
    for (const block of scoped) {
      const category = categoryMap.get(block.categoryId);
      if (!category) continue;
      groupMinutes.set(
        category.group,
        (groupMinutes.get(category.group) ?? 0) + block.plannedMinutes,
      );
    }
    const segments: DonutSegment[] = [];
    for (const group of Object.keys(CATEGORY_GROUP_META) as CategoryGroup[]) {
      const meta = CATEGORY_GROUP_META[group];
      segments.push({
        key: group,
        label: meta.label,
        minutes: groupMinutes.get(group) ?? 0,
        color: meta.color,
      });
    }
    return segments;
  }, [ratioScope, dayPlanBlocks, planBlocks, weekDates, categoryMap]);

  const ratioTotalMinutes = ratioSegments.reduce((sum, seg) => sum + seg.minutes, 0);

  // ===== 计划块表单 =====
  const [form, setForm] = useState<PlanFormState | null>(null);
  const [saving, setSaving] = useState(false);

  function openNewForm() {
    const firstCategory = activeCategories[0];
    if (!firstCategory) {
      onShowToast('请先在设置中心添加活动分类');
      return;
    }
    const firstSlot = pool.controllableSlots[0];
    setForm({
      id: null,
      categoryId: firstCategory.id,
      title: firstCategory.name,
      startTime: firstSlot ? minuteToTimeInput(firstSlot.startMinute) : '18:00',
      endTime: firstSlot ? minuteToTimeInput(firstSlot.endMinute) : '19:00',
      targetPoints: '5',
    });
  }

  function openEditForm(block: PlanBlock) {
    setForm({
      id: block.id,
      categoryId: block.categoryId,
      title: block.title,
      startTime: minuteToTimeInput(block.startMinute),
      endTime: minuteToTimeInput(block.endMinute),
      targetPoints: block.targetPoints !== undefined ? String(block.targetPoints) : '',
    });
  }

  async function handleSaveForm() {
    if (!form) return;
    const category = categoryMap.get(form.categoryId);
    if (!category) {
      onShowToast('请选择活动分类');
      return;
    }
    const title = form.title.trim() || category.name;
    const startMinute = parseTimeInputToMinute(form.startTime);
    const endMinute = parseTimeInputToMinute(form.endTime);
    if (endMinute <= startMinute) {
      onShowToast('结束时间必须晚于开始时间');
      return;
    }
    const targetPoints = form.targetPoints.trim() === '' ? undefined : Number(form.targetPoints);
    if (targetPoints !== undefined && (!Number.isFinite(targetPoints) || targetPoints <= 0)) {
      onShowToast('达标积分需为正数，或留空');
      return;
    }
    setSaving(true);
    try {
      const editing = form.id ? planBlocks.find((block) => block.id === form.id) : undefined;
      const nowIso = new Date().toISOString();
      await onSavePlanBlock({
        id: form.id ?? generateId('plan'),
        childId: profile.id,
        date: selectedDate,
        categoryId: form.categoryId,
        title,
        startMinute,
        endMinute,
        plannedMinutes: endMinute - startMinute,
        ...(targetPoints !== undefined ? { targetPoints } : {}),
        createdAt: editing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      });
      onShowToast(form.id ? '计划块已更新' : '计划块已添加');
      setForm(null);
    } catch {
      onShowToast('保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteBlock(block: PlanBlock) {
    if (!window.confirm(`确定删除「${block.title}」吗？`)) return;
    try {
      await onDeletePlanBlock(block.id);
      onShowToast('已删除');
    } catch {
      onShowToast('删除失败，请重试');
    }
  }

  /** 按可控时段一键填入起止时间 */
  function applySlot(slotStart: number, slotEnd: number) {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            startTime: minuteToTimeInput(slotStart),
            endTime: minuteToTimeInput(slotEnd),
          }
        : prev,
    );
  }

  // ===== 快捷复用：复制昨日 / 复制上周 =====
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
      for (const block of sourceBlocks) {
        await onSavePlanBlock({
          ...block,
          id: generateId('plan'),
          date: selectedDate,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      onShowToast(`已复制昨日 ${sourceBlocks.length} 个计划块到今天`);
    } catch {
      onShowToast('复制失败，请重试');
    } finally {
      setCopying(false);
    }
  }

  async function handleCopyLastWeek() {
    const monday = weekDates[0] ?? today;
    const lastWeekBlocks = planBlocks.filter((block) => {
      const diffDays = Math.round(
        (parseLocalDate(block.date).getTime() - parseLocalDate(monday).getTime()) / 86400000,
      );
      return diffDays >= -7 && diffDays <= -1;
    });
    if (lastWeekBlocks.length === 0) {
      onShowToast('上周暂无计划可复制');
      return;
    }
    const hasThisWeekPlans = planBlocks.some((block) => weekDates.includes(block.date));
    if (
      hasThisWeekPlans &&
      !window.confirm('本周已有计划，是否追加复制上周规划？')
    ) {
      return;
    }
    setCopying(true);
    try {
      const nowIso = new Date().toISOString();
      for (const block of lastWeekBlocks) {
        await onSavePlanBlock({
          ...block,
          id: generateId('plan'),
          date: addDays(block.date, 7),
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      onShowToast(`已复制上周 ${lastWeekBlocks.length} 个计划块到本周`);
    } catch {
      onShowToast('复制失败，请重试');
    } finally {
      setCopying(false);
    }
  }

  function switchWeek(nextOffset: WeekOffset) {
    setWeekOffset(nextOffset);
    const thisMonday = getWeekDates(today)[0] ?? today;
    const newWeek = Array.from(
      { length: 7 },
      (_, i) => addDays(thisMonday, i + nextOffset * 7),
    );
    if (!newWeek.includes(selectedDate)) {
      setSelectedDate(nextOffset === 0 ? today : (newWeek[0] ?? today));
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* ===== 顶部周切换与 7 日日期条 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            aria-label="上周"
            onClick={() => weekOffset > -1 && switchWeek((weekOffset - 1) as WeekOffset)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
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
            onClick={() => weekOffset < 1 && switchWeek((weekOffset + 1) as WeekOffset)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 flex flex-wrap gap-1.5">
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

        <div className="grid grid-cols-7 gap-1">
          {weekDates.map((date) => {
            const dateWeekday = getWeekdayFromDateStr(date);
            const isSelected = date === selectedDate;
            const hasPlans = planBlocks.some((block) => block.date === date);
            const isToday = date === today;
            return (
              <button
                key={date}
                type="button"
                onClick={() => setSelectedDate(date)}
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
      </section>

      {/* ===== 当日可控时间池摘要 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <h2 className="mb-3 text-base font-semibold text-slate-800">
          {selectedDate} 可控时间池
        </h2>
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-emerald-50 p-2.5 text-center">
            <p className="text-[11px] text-emerald-600">可控总时长</p>
            <p className="mt-0.5 text-sm font-semibold text-emerald-700">
              {formatDurationLabel(pool.totalControllableMinutes)}
            </p>
          </div>
          <div className="rounded-xl bg-blue-50 p-2.5 text-center">
            <p className="text-[11px] text-blue-600">已规划时长</p>
            <p className="mt-0.5 text-sm font-semibold text-blue-700">
              {formatDurationLabel(plannedMinutes)}
            </p>
          </div>
          <div
            className={`rounded-xl p-2.5 text-center ${
              exceeded ? 'bg-red-50' : 'bg-amber-50'
            }`}
          >
            <p className={`text-[11px] ${exceeded ? 'text-red-600' : 'text-amber-600'}`}>
              {exceeded ? '超出提醒' : '剩余机动'}
            </p>
            <p
              className={`mt-0.5 text-sm font-semibold ${
                exceeded ? 'text-red-700' : 'text-amber-700'
              }`}
            >
              {exceeded
                ? `超出 ${formatDurationLabel(-remainingMinutes)}`
                : formatDurationLabel(remainingMinutes)}
            </p>
          </div>
        </div>
        {exceeded && (
          <p className="mt-2 text-xs text-red-600">
            已超出可控时长 {formatDurationLabel(-remainingMinutes)}，建议精简安排。
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {pool.controllableSlots.length === 0 ? (
            <span className="text-xs text-slate-400">当日暂无可控时段</span>
          ) : (
            pool.controllableSlots.map((slot) => (
              <span
                key={`${slot.startMinute}-${slot.endMinute}`}
                className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600"
              >
                {formatMinuteOfDay(slot.startMinute)}-{formatMinuteOfDay(slot.endMinute)}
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
              onClick={() => setRatioScope('day')}
              className={`min-h-8 rounded-full px-3 py-1 text-xs ${
                ratioScope === 'day'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              当日占比
            </button>
            <button
              type="button"
              onClick={() => setRatioScope('week')}
              className={`min-h-8 rounded-full px-3 py-1 text-xs ${
                ratioScope === 'week'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              本周占比
            </button>
          </div>
        </div>
        <RatioDonutChart
          segments={ratioSegments}
          centerTitle={formatDurationLabel(ratioTotalMinutes)}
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
              当日还没有计划块，点击下方「添加计划块」开始安排可控时间。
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
                    {meta && <>{' · '}{meta.label}</>}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="编辑"
                    onClick={() => openEditForm(block)}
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
          onClick={openNewForm}
          className="mb-3 flex min-h-10 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 py-2 text-sm text-slate-600"
        >
          <Plus className="h-4 w-4" />
          添加计划块
        </button>

        {/* ===== 新增 / 编辑计划块表单 ===== */}
        {form && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium text-slate-700">
                {form.id ? '编辑计划块' : '新增计划块'}（{selectedDate}）
              </p>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setForm(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500"
              >
                <X className="h-4 w-4" />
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
                        onClick={() =>
                          setForm((prev) => {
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

              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">备注（可选）</span>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="默认为分类名称"
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
                />
              </label>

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

              {pool.controllableSlots.length > 0 && (
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-slate-500">按可控时段快速填入</span>
                  <div className="flex flex-wrap gap-1.5">
                    {pool.controllableSlots.map((slot) => (
                      <button
                        key={`${slot.startMinute}-${slot.endMinute}`}
                        type="button"
                        onClick={() => applySlot(slot.startMinute, slot.endMinute)}
                        className="min-h-8 rounded-full bg-white border border-slate-200 px-2.5 py-1 text-xs text-slate-600"
                      >
                        {formatMinuteOfDay(slot.startMinute)}-{formatMinuteOfDay(slot.endMinute)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">达标参考积分（可选，留空不计）</span>
                <input
                  type="number"
                  min={1}
                  value={form.targetPoints}
                  onChange={(e) => setForm({ ...form, targetPoints: e.target.value })}
                  placeholder="默认 5"
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
                />
              </label>

              <button
                type="button"
                onClick={handleSaveForm}
                disabled={saving}
                className="min-h-10 rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {saving ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}