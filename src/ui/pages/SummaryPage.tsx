import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Coins, Trophy } from 'lucide-react';
import type {
  ActivityCategory,
  BehaviorLog,
  ChildProfile,
  PlanBlock,
  PointLedgerEntry,
  WeeklyQuota,
} from '../../domain/types';
import { calculatePeriodSummary } from '../../domain/analytics';
import { hasSettledPeriod, suggestPeriodPoints } from '../../domain/points';
import {
  CATEGORY_GROUP_META,
  addDays,
  formatDurationLabel,
  generateId,
  getTodayDateStr,
  getWeekDates,
} from '../utils/dateHelpers';
import { RatioDonutChart, type DonutSegment } from '../components/RatioDonutChart';

export interface SummaryPageProps {
  profile: ChildProfile;
  allCategories: ActivityCategory[];
  planBlocks: PlanBlock[];
  weeklyQuotas: WeeklyQuota[];
  behaviorLogs: BehaviorLog[];
  pointLedger: PointLedgerEntry[];
  onAddPointEntry: (entry: PointLedgerEntry) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/** 周期范围：今日 / 本周 / 上周 */
type PeriodScope = 'today' | 'thisWeek' | 'lastWeek';

/**
 * 周期总结页（WO-007）：达成率总览、规划 vs 实际占比环形图、
 * 分分类偏差明细与一键周期积分结算（防重复结算）。
 */
export function SummaryPage(props: SummaryPageProps) {
  const {
    profile,
    allCategories,
    planBlocks,
    weeklyQuotas,
    behaviorLogs,
    pointLedger,
    onAddPointEntry,
    onShowToast,
  } = props;

  const today = getTodayDateStr();

  // ===== 周期切换 =====
  const [scope, setScope] = useState<PeriodScope>('today');

  const { scopedPlans, scopedQuotas, scopedLogs, periodKey, scopeLabel } = useMemo(() => {
    const weekDates = getWeekDates(today);
    const monday = weekDates[0] ?? today;
    if (scope === 'today') {
      const dates = new Set([today]);
      return {
        scopedPlans: planBlocks.filter((block) => dates.has(block.date)),
        scopedQuotas: [] as WeeklyQuota[],
        scopedLogs: behaviorLogs.filter((log) => dates.has(log.date)),
        periodKey: today,
        scopeLabel: `今日（${today}）`,
      };
    }
    const offset = scope === 'thisWeek' ? 0 : -7;
    const dates = new Set(
      Array.from({ length: 7 }, (_, i) => addDays(monday, i + offset)),
    );
    const scopedMonday = addDays(monday, offset);
    return {
      scopedPlans: planBlocks.filter((block) => dates.has(block.date)),
      scopedQuotas: weeklyQuotas.filter(
        (quota) => quota.weekStartDate === scopedMonday && quota.targetMinutes > 0,
      ),
      scopedLogs: behaviorLogs.filter((log) => dates.has(log.date)),
      periodKey: `week-${scopedMonday}`,
      scopeLabel:
        scope === 'thisWeek'
          ? `本周（${scopedMonday} 起）`
          : `上周（${scopedMonday} 起）`,
    };
  }, [scope, today, planBlocks, weeklyQuotas, behaviorLogs]);

  const quotaCategoryIds = useMemo(
    () => new Set(scopedQuotas.map((q) => q.categoryId)),
    [scopedQuotas],
  );

  // ===== 达成率总览 =====
  const summary = useMemo(
    () => calculatePeriodSummary(allCategories, scopedPlans, scopedLogs, scopedQuotas),
    [allCategories, scopedPlans, scopedLogs, scopedQuotas],
  );

  const rate = summary.complianceRate;
  const rateColor =
    rate >= 90
      ? 'text-emerald-600'
      : rate >= 75
        ? 'text-blue-600'
        : rate >= 60
          ? 'text-amber-600'
          : 'text-orange-600';

  // ===== 占比环形图（实际 / 规划切换） =====
  const [ratioMode, setRatioMode] = useState<'actual' | 'planned'>('actual');

  const donutSegments = useMemo<DonutSegment[]>(() => {
    return summary.byGroup.map((item) => {
      const meta = CATEGORY_GROUP_META[item.group];
      return {
        key: item.group,
        label: meta.label,
        minutes: ratioMode === 'actual' ? item.actualMinutes : item.plannedMinutes,
        color: meta.color,
      };
    });
  }, [summary.byGroup, ratioMode]);

  const donutTotal = donutSegments.reduce((sum, seg) => sum + seg.minutes, 0);

  // ===== 一键周期积分结算 =====
  const suggestion = useMemo(
    () => suggestPeriodPoints(rate, summary.entertainmentOvertimeMinutes),
    [rate, summary.entertainmentOvertimeMinutes],
  );
  const settled = hasSettledPeriod(pointLedger, periodKey);

  const [finalDelta, setFinalDelta] = useState<string>(String(suggestion.delta));
  const [finalReason, setFinalReason] = useState<string>(suggestion.reason);
  const [settling, setSettling] = useState(false);

  useEffect(() => {
    setFinalDelta(String(suggestion.delta));
    setFinalReason(suggestion.reason);
  }, [suggestion]);

  async function handleSettle() {
    if (settled) return;
    const delta = Number(finalDelta);
    if (!Number.isFinite(delta) || !Number.isInteger(delta)) {
      onShowToast('结算分值需为整数');
      return;
    }
    const reason = finalReason.trim();
    if (!reason) {
      onShowToast('请填写结算原因');
      return;
    }
    setSettling(true);
    try {
      await onAddPointEntry({
        id: generateId('pt'),
        childId: profile.id,
        date: today,
        delta,
        type: delta >= 0 ? 'plan_reward' : 'overtime_penalty',
        reason,
        relatedPeriod: periodKey,
        createdAt: new Date().toISOString(),
      });
      onShowToast('本周期积分已结算');
    } catch {
      onShowToast('结算失败，请重试');
    } finally {
      setSettling(false);
    }
  }

  // ===== 偏差明细的双条对比宽度 =====
  const maxCategoryMinutes = summary.byCategory.reduce(
    (max, item) => Math.max(max, item.plannedMinutes, item.actualMinutes),
    0,
  );

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* ===== 周期切换条 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="flex gap-1.5">
          {(
            [
              ['today', '今日'],
              ['thisWeek', '本周'],
              ['lastWeek', '上周'],
            ] as Array<[PeriodScope, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setScope(value)}
              className={`min-h-10 flex-1 rounded-full px-3 py-2 text-sm font-medium ${
                scope === value
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-center text-xs text-slate-500">{scopeLabel}</p>
      </section>

      {/* ===== 核心达成率总览卡片 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-500" />
          <h2 className="text-base font-semibold text-slate-800">计划达成率</h2>
        </div>
        <p className={`mt-2 text-center text-5xl font-bold tabular-nums ${rateColor}`}>
          {rate}%
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-slate-50 p-2.5 text-center">
            <p className="text-[11px] text-slate-500">总规划时长</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-700">
              {formatDurationLabel(summary.totalPlannedMinutes)}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-2.5 text-center">
            <p className="text-[11px] text-slate-500">总实际时长</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-700">
              {formatDurationLabel(summary.totalActualMinutes)}
            </p>
          </div>
          <div
            className={`rounded-xl p-2.5 text-center ${
              summary.entertainmentOvertimeMinutes > 0 ? 'bg-red-50' : 'bg-slate-50'
            }`}
          >
            <p
              className={`text-[11px] ${
                summary.entertainmentOvertimeMinutes > 0 ? 'text-red-600' : 'text-slate-500'
              }`}
            >
              娱乐超时
            </p>
            <p
              className={`mt-0.5 text-sm font-semibold ${
                summary.entertainmentOvertimeMinutes > 0 ? 'text-red-700' : 'text-slate-700'
              }`}
            >
              {summary.entertainmentOvertimeMinutes > 0
                ? formatDurationLabel(summary.entertainmentOvertimeMinutes)
                : '无'}
            </p>
          </div>
        </div>
        {summary.entertainmentOvertimeMinutes > 0 && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-red-600">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            娱乐类超出规划 {formatDurationLabel(summary.entertainmentOvertimeMinutes)}，
            建议和孩子一起回顾时间安排。
          </p>
        )}
      </section>

      {/* ===== 占比对比环形图 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-800">占比对比</h2>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setRatioMode('actual')}
              className={`min-h-8 rounded-full px-3 py-1 text-xs ${
                ratioMode === 'actual'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              实际占比
            </button>
            <button
              type="button"
              onClick={() => setRatioMode('planned')}
              className={`min-h-8 rounded-full px-3 py-1 text-xs ${
                ratioMode === 'planned'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              规划占比
            </button>
          </div>
        </div>
        <RatioDonutChart
          segments={donutSegments}
          centerTitle={formatDurationLabel(donutTotal)}
          centerSubtitle={ratioMode === 'actual' ? '实际' : '规划'}
        />
      </section>

      {/* ===== 分分类偏差明细 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <h2 className="mb-3 text-base font-semibold text-slate-800">分分类对照明细</h2>
        <ul className="flex flex-col gap-2.5">
          {summary.byCategory.length === 0 && (
            <li className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              该周期暂无规划或实际记录，先去「规划」页或刷 NFC 开始记录吧。
            </li>
          )}
          {summary.byCategory.map((item) => {
            const deviation = item.deviationMinutes;
            const deviationLabel =
              deviation > 0
                ? `+${deviation}分钟`
                : deviation < 0
                  ? `${deviation}分钟`
                  : '刚好达标';
            const deviationClass =
              deviation > 0
                ? 'bg-orange-50 text-orange-600'
                : deviation < 0
                  ? 'bg-blue-50 text-blue-600'
                  : 'bg-emerald-50 text-emerald-600';
            const plannedWidth =
              maxCategoryMinutes > 0
                ? Math.round((item.plannedMinutes / maxCategoryMinutes) * 100)
                : 0;
            const actualWidth =
              maxCategoryMinutes > 0
                ? Math.round((item.actualMinutes / maxCategoryMinutes) * 100)
                : 0;
            return (
              <li key={item.categoryId} className="rounded-xl bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate text-sm font-medium text-slate-800">
                      {item.categoryName}
                    </span>
                    {quotaCategoryIds.has(item.categoryId) && (
                      <span className="shrink-0 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] text-indigo-600">
                        周配额
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${deviationClass}`}
                  >
                    {deviationLabel}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  规划 {formatDurationLabel(item.plannedMinutes)} · 实际{' '}
                  {formatDurationLabel(item.actualMinutes)}
                </p>
                <div className="mt-1.5 flex flex-col gap-1">
                  <div className="h-1.5 w-full rounded-full bg-slate-200/70">
                    <div
                      className="h-1.5 rounded-full bg-slate-400"
                      style={{ width: `${plannedWidth}%` }}
                    />
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200/70">
                    <div
                      className="h-1.5 rounded-full"
                      style={{ width: `${actualWidth}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ===== 一键周期积分结算 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center gap-2">
          <Coins className="h-4 w-4 text-amber-500" />
          <h2 className="text-base font-semibold text-slate-800">周期积分结算</h2>
        </div>

        {settled ? (
          <div className="flex flex-col items-center gap-2 rounded-xl bg-slate-50 p-4">
            <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-medium text-slate-500">
              本周期已结算积分
            </span>
            <p className="text-xs text-slate-400">
              同一周期只会结算一次，可在「积分」页查看流水明细。
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-700">
              {suggestion.reason}
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">最终分值（可微调，负数为扣分）</span>
              <input
                type="number"
                value={finalDelta}
                onChange={(e) => setFinalDelta(e.target.value)}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-amber-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">结算原因</span>
              <input
                value={finalReason}
                onChange={(e) => setFinalReason(e.target.value)}
                placeholder="如：本周计划整体完成良好"
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-amber-400"
              />
            </label>
            <button
              type="button"
              onClick={handleSettle}
              disabled={settling}
              className="min-h-10 rounded-xl bg-amber-500 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {settling ? '结算中…' : '确认结算本周期积分'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}