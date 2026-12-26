import { useEffect, useRef, useState } from 'react';
import {
  CalendarClock,
  Copy,
  DatabaseBackup,
  Download,
  Pencil,
  Plus,
  Tag,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import type {
  ActivityCategory,
  CategoryGroup,
  ChildProfile,
  FixedSchedule,
  Weekday,
} from '../../domain/types';
import { calculateDailyTimePool, formatMinuteOfDay } from '../../domain/timePool';
import {
  CATEGORY_GROUP_META,
  WEEKDAY_LABELS,
  formatDurationLabel,
  generateId,
  parseTimeInputToMinute,
} from '../utils/dateHelpers';

export interface SettingsPageProps {
  profile: ChildProfile;
  allCategories: ActivityCategory[];
  fixedSchedules: FixedSchedule[];
  onSaveProfile: (profile: ChildProfile) => Promise<void>;
  onSaveCategory: (category: ActivityCategory) => Promise<void>;
  onSaveFixedSchedule: (schedule: FixedSchedule) => Promise<void>;
  onDeleteFixedSchedule: (id: string) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackupFile: (file: File) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/** 星期 1~7 固定顺序 */
const ALL_WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 7];

/** 工作日（周一~周五） */
const WORKDAY_SET: Weekday[] = [1, 2, 3, 4, 5];

/** 预设 8 个色块 */
const COLOR_SWATCHES: string[] = [
  '#2563EB',
  '#16A34A',
  '#F59E0B',
  '#64748B',
  '#EF4444',
  '#8B5CF6',
  '#EC4899',
  '#14B8A6',
];

/** 各大类默认图标（emoji） */
const GROUP_ICON: Record<CategoryGroup, string> = {
  learning: '📚',
  health: '🏃',
  entertainment: '🎮',
  buffer: '🎈',
};

/** 描述适用星期（如 周一~周五 / 周六、周日 / 具体星期） */
function describeWeekdays(weekdays: Weekday[]): string {
  const sorted = [...weekdays].sort((a, b) => a - b);
  const key = sorted.join(',');
  if (key === '1,2,3,4,5') return '周一~周五';
  if (key === '6,7') return '周六、周日';
  if (key === '1,2,3,4,5,6,7') return '每天';
  return sorted.map((w) => WEEKDAY_LABELS[w]).join('、');
}

/** 将分钟数转为 <input type="time"> 可接受的 HH:MM（1440 交由午夜勾选处理） */
function minuteToTimeInput(minute: number): string {
  return formatMinuteOfDay(Math.max(0, Math.min(1439, minute)));
}

/** 将可用时段列表格式化为 "17:30-18:00、18:45-21:30" */
function describeSlots(slots: { startMinute: number; endMinute: number }[]): string {
  if (slots.length === 0) return '暂无空档';
  return slots
    .map((slot) => `${formatMinuteOfDay(slot.startMinute)}-${formatMinuteOfDay(slot.endMinute)}`)
    .join('、');
}

/** 硬性作息表单状态 */
interface ScheduleFormState {
  /** null 表示新建 */
  id: string | null;
  title: string;
  weekdays: Weekday[];
  startTime: string;
  endTime: string;
  endAtMidnight: boolean;
  isActive: boolean;
}

/** 活动分类表单状态 */
interface CategoryFormState {
  /** null 表示新建 */
  id: string | null;
  name: string;
  group: CategoryGroup;
  color: string;
  nfcCode: string;
}

function emptyScheduleForm(): ScheduleFormState {
  return {
    id: null,
    title: '',
    weekdays: [...WORKDAY_SET],
    startTime: '08:00',
    endTime: '18:00',
    endAtMidnight: false,
    isActive: true,
  };
}

function scheduleToForm(item: FixedSchedule): ScheduleFormState {
  const endAtMidnight = item.endMinute >= 1440;
  return {
    id: item.id,
    title: item.title,
    weekdays: [...item.weekdays],
    startTime: minuteToTimeInput(item.startMinute),
    endTime: minuteToTimeInput(item.endMinute),
    endAtMidnight,
    isActive: item.isActive,
  };
}

function emptyCategoryForm(): CategoryFormState {
  return { id: null, name: '', group: 'learning', color: '#2563EB', nfcCode: '' };
}

function categoryToForm(item: ActivityCategory): CategoryFormState {
  return {
    id: item.id,
    name: item.name,
    group: item.group,
    color: item.color,
    nfcCode: item.nfcCode ?? '',
  };
}

/**
 * 设置中心页面（WO-004）：孩子档案、硬性时间模板与可控时间池预览、
 * 活动分类与 NFC 绑定管理、本地 JSON 备份恢复。
 */
export function SettingsPage(props: SettingsPageProps) {
  const {
    profile,
    allCategories,
    fixedSchedules,
    onSaveProfile,
    onSaveCategory,
    onSaveFixedSchedule,
    onDeleteFixedSchedule,
    onExportBackup,
    onImportBackupFile,
    onShowToast,
  } = props;

  // ===== 模块 1：孩子档案 =====
  const [profileName, setProfileName] = useState(profile.name);
  const [profileGrade, setProfileGrade] = useState(profile.gradeLabel);
  const [profileSaving, setProfileSaving] = useState(false);

  useEffect(() => {
    setProfileName(profile.name);
    setProfileGrade(profile.gradeLabel);
  }, [profile.id, profile.name, profile.gradeLabel]);

  async function handleSaveProfile() {
    const name = profileName.trim();
    if (!name) {
      onShowToast('孩子昵称不能为空');
      return;
    }
    setProfileSaving(true);
    try {
      await onSaveProfile({ ...profile, name, gradeLabel: profileGrade.trim() });
      onShowToast('档案已保存');
    } catch {
      onShowToast('保存失败，请重试');
    } finally {
      setProfileSaving(false);
    }
  }

  // ===== 模块 2：硬性时间模板 =====
  const weekdayPool = calculateDailyTimePool(fixedSchedules, 1);
  const weekendPool = calculateDailyTimePool(fixedSchedules, 6);

  const [scheduleForm, setScheduleForm] = useState<ScheduleFormState | null>(null);
  const [scheduleSaving, setScheduleSaving] = useState(false);

  function openNewScheduleForm() {
    setScheduleForm(emptyScheduleForm());
  }

  function openEditScheduleForm(item: FixedSchedule) {
    setScheduleForm(scheduleToForm(item));
  }

  function toggleWeekday(weekday: Weekday) {
    setScheduleForm((prev) => {
      if (!prev) return prev;
      const exists = prev.weekdays.includes(weekday);
      return {
        ...prev,
        weekdays: exists
          ? prev.weekdays.filter((w) => w !== weekday)
          : [...prev.weekdays, weekday].sort((a, b) => a - b),
      };
    });
  }

  function applyWeekdayPreset(weekdays: Weekday[]) {
    setScheduleForm((prev) => (prev ? { ...prev, weekdays: [...weekdays] } : prev));
  }

  async function handleSaveSchedule() {
    if (!scheduleForm) return;
    const title = scheduleForm.title.trim();
    if (!title) {
      onShowToast('请填写事项名称');
      return;
    }
    if (scheduleForm.weekdays.length === 0) {
      onShowToast('请至少选择一个星期');
      return;
    }
    const startMinute = parseTimeInputToMinute(scheduleForm.startTime);
    const endMinute = scheduleForm.endAtMidnight
      ? 1440
      : parseTimeInputToMinute(scheduleForm.endTime);
    if (endMinute <= startMinute) {
      onShowToast('结束时间必须晚于开始时间');
      return;
    }
    setScheduleSaving(true);
    try {
      await onSaveFixedSchedule({
        id: scheduleForm.id ?? generateId('fix'),
        childId: profile.id,
        title,
        weekdays: [...scheduleForm.weekdays],
        startMinute,
        endMinute,
        isActive: scheduleForm.isActive,
      });
      onShowToast(scheduleForm.id ? '硬性时间已更新' : '硬性时间已添加');
      setScheduleForm(null);
    } catch {
      onShowToast('保存失败，请重试');
    } finally {
      setScheduleSaving(false);
    }
  }

  async function handleToggleSchedule(item: FixedSchedule) {
    try {
      await onSaveFixedSchedule({ ...item, isActive: !item.isActive });
    } catch {
      onShowToast('操作失败，请重试');
    }
  }

  async function handleDeleteSchedule(item: FixedSchedule) {
    if (!window.confirm(`确定删除「${item.title}」吗？`)) return;
    try {
      await onDeleteFixedSchedule(item.id);
      onShowToast('已删除');
    } catch {
      onShowToast('删除失败，请重试');
    }
  }

  // ===== 模块 3：活动分类与 NFC =====
  const [categoryForm, setCategoryForm] = useState<CategoryFormState | null>(null);
  const [categorySaving, setCategorySaving] = useState(false);

  const activeCategories = allCategories.filter((cat) => !cat.isArchived);
  const archivedCategories = allCategories.filter((cat) => cat.isArchived);

  async function handleSaveCategory() {
    if (!categoryForm) return;
    const name = categoryForm.name.trim();
    if (!name) {
      onShowToast('请填写分类名称');
      return;
    }
    const nfcCode = categoryForm.nfcCode.trim().toLowerCase();
    if (nfcCode) {
      const duplicated = allCategories.some(
        (cat) =>
          !cat.isArchived &&
          cat.id !== categoryForm.id &&
          (cat.nfcCode ?? '').trim().toLowerCase() === nfcCode,
      );
      if (duplicated) {
        onShowToast(`NFC 短码「${nfcCode}」已被其他分类占用`);
        return;
      }
    }
    setCategorySaving(true);
    try {
      const editing = categoryForm.id
        ? allCategories.find((cat) => cat.id === categoryForm.id)
        : undefined;
      await onSaveCategory({
        id: categoryForm.id ?? generateId('cat'),
        familyId: profile.familyId,
        name,
        group: categoryForm.group,
        color: categoryForm.color,
        icon: GROUP_ICON[categoryForm.group],
        nfcCode: nfcCode || null,
        isArchived: editing?.isArchived ?? false,
        sortOrder: editing?.sortOrder ?? allCategories.length + 1,
      });
      onShowToast(categoryForm.id ? '分类已更新' : '分类已添加');
      setCategoryForm(null);
    } catch {
      onShowToast('保存失败，请重试');
    } finally {
      setCategorySaving(false);
    }
  }

  async function handleToggleArchive(cat: ActivityCategory) {
    try {
      await onSaveCategory({ ...cat, isArchived: !cat.isArchived });
      onShowToast(cat.isArchived ? `已恢复「${cat.name}」` : `已停用「${cat.name}」`);
    } catch {
      onShowToast('操作失败，请重试');
    }
  }

  function handleCopyNfcUrl(cat: ActivityCategory) {
    const code = (cat.nfcCode ?? '').trim();
    if (!code) {
      onShowToast('该分类尚未绑定 NFC 短码');
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}?nfc=${encodeURIComponent(code)}`;
    if (navigator.clipboard) {
      navigator.clipboard
        .writeText(url)
        .then(() => onShowToast(`已复制 NFC 贴纸网址：${url}`))
        .catch(() => onShowToast(`NFC 贴纸网址：${url}`));
    } else {
      onShowToast(`NFC 贴纸网址：${url}`);
    }
  }

  // ===== 模块 4：备份与恢复 =====
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  async function handleExportBackup() {
    setBackupBusy(true);
    try {
      await onExportBackup();
    } catch {
      onShowToast('导出备份失败，请重试');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleImportFile(file: File) {
    if (!window.confirm('导入将覆盖当前本地全部数据，确定恢复吗？')) return;
    setBackupBusy(true);
    try {
      await onImportBackupFile(file);
      onShowToast('已从备份恢复数据');
    } catch {
      onShowToast('备份文件无效，恢复失败');
    } finally {
      setBackupBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* ===== 模块 1：孩子档案卡片 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <User className="h-4 w-4 text-blue-600" />
          <h2 className="text-base font-semibold text-slate-800">孩子档案</h2>
        </div>
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">孩子昵称</span>
            <input
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="如：小明"
              className="min-h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">年级标签</span>
            <input
              value={profileGrade}
              onChange={(e) => setProfileGrade(e.target.value)}
              placeholder="如：小学四年级"
              className="min-h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 outline-none focus:border-blue-400"
            />
          </label>
          <button
            type="button"
            onClick={handleSaveProfile}
            disabled={profileSaving}
            className="min-h-10 rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {profileSaving ? '保存中…' : '保存档案'}
          </button>
        </div>
      </section>

      {/* ===== 模块 2：硬性时间模板与可控时间池预览 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-emerald-600" />
          <h2 className="text-base font-semibold text-slate-800">每日硬性时间</h2>
        </div>

        {/* 顶部实时汇总条 */}
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-xl bg-emerald-50 p-3">
            <p className="text-sm font-medium text-emerald-700">
              工作日可控：{formatDurationLabel(weekdayPool.totalControllableMinutes)}
            </p>
            <p className="mt-1 text-xs text-emerald-600">
              {describeSlots(weekdayPool.controllableSlots)}
            </p>
          </div>
          <div className="rounded-xl bg-sky-50 p-3">
            <p className="text-sm font-medium text-sky-700">
              周末可控：{formatDurationLabel(weekendPool.totalControllableMinutes)}
            </p>
            <p className="mt-1 text-xs text-sky-600">
              {describeSlots(weekendPool.controllableSlots)}
            </p>
          </div>
        </div>

        {/* 模板列表 */}
        <ul className="mb-3 flex flex-col gap-2">
          {fixedSchedules.length === 0 && (
            <li className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              还没有硬性时间模板，点击下方「添加硬性时间」开始配置。
            </li>
          )}
          {fixedSchedules.map((item) => (
            <li
              key={item.id}
              className={`rounded-xl border p-3 ${
                item.isActive ? 'border-slate-200/80 bg-white' : 'border-slate-200/60 bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p
                    className={`truncate text-sm font-medium ${
                      item.isActive ? 'text-slate-800' : 'text-slate-400 line-through'
                    }`}
                  >
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {formatMinuteOfDay(item.startMinute)} - {formatMinuteOfDay(item.endMinute)}
                    {' · '}
                    {describeWeekdays(item.weekdays)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleSchedule(item)}
                    role="switch"
                    aria-checked={item.isActive}
                    aria-label={item.isActive ? '停用' : '启用'}
                    className={`relative h-6 w-11 rounded-full transition-colors ${
                      item.isActive ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                        item.isActive ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    aria-label="编辑"
                    onClick={() => openEditScheduleForm(item)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="删除"
                    onClick={() => handleDeleteSchedule(item)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={openNewScheduleForm}
          className="mb-3 flex min-h-10 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 py-2 text-sm text-slate-600"
        >
          <Plus className="h-4 w-4" />
          添加硬性时间
        </button>

        {/* 新增 / 编辑表单 */}
        {scheduleForm && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium text-slate-700">
                {scheduleForm.id ? '编辑硬性时间' : '新增硬性时间'}
              </p>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setScheduleForm(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">事项名称</span>
                <input
                  value={scheduleForm.title}
                  onChange={(e) =>
                    setScheduleForm({ ...scheduleForm, title: e.target.value })
                  }
                  placeholder="如：午休、晚托班"
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-400"
                />
              </label>

              <div className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">适用星期</span>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_WEEKDAYS.map((weekday) => {
                    const selected = scheduleForm.weekdays.includes(weekday);
                    return (
                      <button
                        key={weekday}
                        type="button"
                        onClick={() => toggleWeekday(weekday)}
                        className={`min-h-9 rounded-full px-3 py-1.5 text-xs ${
                          selected
                            ? 'bg-emerald-500 text-white'
                            : 'bg-white text-slate-600 border border-slate-200'
                        }`}
                      >
                        {WEEKDAY_LABELS[weekday]}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyWeekdayPreset(WORKDAY_SET)}
                    className="min-h-8 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600"
                  >
                    工作日
                  </button>
                  <button
                    type="button"
                    onClick={() => applyWeekdayPreset([6, 7])}
                    className="min-h-8 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600"
                  >
                    周末
                  </button>
                  <button
                    type="button"
                    onClick={() => applyWeekdayPreset(ALL_WEEKDAYS)}
                    className="min-h-8 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600"
                  >
                    每天
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-500">开始时间</span>
                  <input
                    type="time"
                    value={scheduleForm.startTime}
                    onChange={(e) =>
                      setScheduleForm({ ...scheduleForm, startTime: e.target.value })
                    }
                    className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-400"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-500">结束时间</span>
                  <input
                    type="time"
                    value={scheduleForm.endTime}
                    disabled={scheduleForm.endAtMidnight}
                    onChange={(e) =>
                      setScheduleForm({ ...scheduleForm, endTime: e.target.value })
                    }
                    className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-400 disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={scheduleForm.endAtMidnight}
                  onChange={(e) =>
                    setScheduleForm({ ...scheduleForm, endAtMidnight: e.target.checked })
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
                午夜结束（24:00，如睡觉到次日）
              </label>

              <button
                type="button"
                onClick={handleSaveSchedule}
                disabled={scheduleSaving}
                className="min-h-10 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {scheduleSaving ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ===== 模块 3：活动分类与 NFC 绑定 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <Tag className="h-4 w-4 text-amber-500" />
          <h2 className="text-base font-semibold text-slate-800">活动分类与 NFC 贴纸</h2>
        </div>

        <ul className="mb-3 flex flex-col gap-2">
          {activeCategories.length === 0 && archivedCategories.length === 0 && (
            <li className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              还没有活动分类，点击下方「添加分类」创建第一个吧。
            </li>
          )}
          {activeCategories.map((cat) => {
            const meta = CATEGORY_GROUP_META[cat.group];
            return (
              <li key={cat.id} className="rounded-xl border border-slate-200/80 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: cat.color }}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {cat.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        <span
                          className={`mr-1.5 rounded-full px-1.5 py-0.5 ${meta.bgClass} ${meta.textClass}`}
                        >
                          {meta.label}
                        </span>
                        {cat.nfcCode ? `nfc: ${cat.nfcCode}` : '未绑定 NFC'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {cat.nfcCode && (
                      <button
                        type="button"
                        aria-label="复制 NFC 贴纸网址"
                        onClick={() => handleCopyNfcUrl(cat)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="编辑"
                      onClick={() => setCategoryForm(categoryToForm(cat))}
                      className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleArchive(cat)}
                      className="min-h-9 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-600"
                    >
                      停用
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
          {archivedCategories.map((cat) => {
            const meta = CATEGORY_GROUP_META[cat.group];
            return (
              <li
                key={cat.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 opacity-70"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="h-3 w-3 shrink-0 rounded-full bg-slate-300" />
                  <p className="truncate text-sm text-slate-500 line-through">
                    {cat.name}
                    <span className="ml-1.5 text-xs no-underline">
                      （{meta.label}，已停用）
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleArchive(cat)}
                  className="min-h-9 shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-xs text-slate-600 border border-slate-200"
                >
                  恢复
                </button>
              </li>
            );
          })}
        </ul>

        <button
          type="button"
          onClick={() => setCategoryForm(emptyCategoryForm())}
          className="mb-3 flex min-h-10 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 py-2 text-sm text-slate-600"
        >
          <Plus className="h-4 w-4" />
          添加分类
        </button>

        {categoryForm && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium text-slate-700">
                {categoryForm.id ? '编辑分类' : '新增分类'}
              </p>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setCategoryForm(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">分类名称</span>
                <input
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                  placeholder="如：写作业、户外运动"
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-amber-400"
                />
              </label>

              <div className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">归属大类</span>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.keys(CATEGORY_GROUP_META) as CategoryGroup[]).map((group) => {
                    const meta = CATEGORY_GROUP_META[group];
                    const selected = categoryForm.group === group;
                    return (
                      <button
                        key={group}
                        type="button"
                        onClick={() => setCategoryForm({ ...categoryForm, group })}
                        className={`min-h-9 rounded-full px-3 py-1.5 text-xs border ${
                          selected
                            ? 'border-amber-400 bg-amber-50 text-amber-700'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">标签颜色</span>
                <div className="flex flex-wrap gap-2">
                  {COLOR_SWATCHES.map((color) => {
                    const selected = categoryForm.color === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        aria-label={`选择颜色 ${color}`}
                        onClick={() => setCategoryForm({ ...categoryForm, color })}
                        className={`h-8 w-8 rounded-full border-2 ${
                          selected ? 'border-slate-800' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: color }}
                      />
                    );
                  })}
                </div>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-500">NFC 短码（可选）</span>
                <input
                  value={categoryForm.nfcCode}
                  onChange={(e) => setCategoryForm({ ...categoryForm, nfcCode: e.target.value })}
                  placeholder="如：game（自动转小写）"
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-amber-400"
                />
              </label>

              <button
                type="button"
                onClick={handleSaveCategory}
                disabled={categorySaving}
                className="min-h-10 rounded-xl bg-amber-500 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {categorySaving ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ===== 模块 4：本地数据备份与恢复 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <DatabaseBackup className="h-4 w-4 text-slate-600" />
          <h2 className="text-base font-semibold text-slate-800">数据备份与恢复</h2>
        </div>
        <p className="mb-3 text-xs leading-relaxed text-slate-500">
          所有数据 100% 存储在您手机本地，换机或清理缓存前请定期导出备份。
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={handleExportBackup}
            disabled={backupBusy}
            className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            导出 JSON 备份
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={backupBusy}
            className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            从备份恢复
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) {
              void handleImportFile(file);
            }
          }}
        />
      </section>
    </div>
  );
}