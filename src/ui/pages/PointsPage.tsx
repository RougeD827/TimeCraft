import { useMemo, useState } from 'react';
import { BookOpen, Gift, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import type { ChildProfile, PointEntryType, PointLedgerEntry } from '../../domain/types';
import { calculatePointSummary } from '../../domain/points';
import { generateId, getTodayDateStr } from '../utils/dateHelpers';

export interface PointsPageProps {
  profile: ChildProfile;
  pointLedger: PointLedgerEntry[];
  onAddPointEntry: (entry: PointLedgerEntry) => Promise<void>;
  onShowToast: (msg: string) => void;
}

/** 手动奖惩模式：奖励加分 / 违约扣分 / 积分兑换 */
type ManualMode = 'reward' | 'penalty' | 'redeem';

/** 流水筛选：全部 / 奖励 / 扣减 */
type LedgerFilter = 'all' | 'reward' | 'deduction';

/** 快捷分值胶囊 */
const QUICK_VALUES: number[] = [2, 5, 10, 20];

/** 积分类型中文标签 */
function entryTypeLabel(type: PointEntryType): string {
  if (type === 'plan_reward') return '达标奖励';
  if (type === 'overtime_penalty') return '超时扣分';
  if (type === 'manual_adjust') return '手动奖惩';
  return '积分兑换';
}

/**
 * 纯积分账本页（WO-007）：银行存折式总览、家长快捷奖惩表单、
 * 按时间倒序的完整积分流水明细。
 */
export function PointsPage(props: PointsPageProps) {
  const { profile, pointLedger, onAddPointEntry, onShowToast } = props;

  const today = getTodayDateStr();

  // ===== 存折总览 =====
  const summary = useMemo(() => calculatePointSummary(pointLedger), [pointLedger]);

  // ===== 手动奖惩表单 =====
  const [mode, setMode] = useState<ManualMode>('reward');
  const [value, setValue] = useState<string>('5');
  const [reason, setReason] = useState<string>('');
  const [saving, setSaving] = useState(false);

  function handleModeChange(next: ManualMode) {
    setMode(next);
    setReason('');
  }

  async function handleSubmitEntry() {
    const amount = Number(value);
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
      onShowToast('请输入正整数分值');
      return;
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      onShowToast('请填写原因说明');
      return;
    }
    const delta = mode === 'reward' ? amount : -amount;
    const type: PointEntryType = mode === 'redeem' ? 'redeem' : 'manual_adjust';

    setSaving(true);
    try {
      await onAddPointEntry({
        id: generateId('pt'),
        childId: profile.id,
        date: today,
        delta,
        type,
        reason: trimmedReason,
        createdAt: new Date().toISOString(),
      });
      setReason('');
      onShowToast('已入账');
    } catch {
      onShowToast('入账失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  // ===== 流水明细（倒序 + 筛选） =====
  const [filter, setFilter] = useState<LedgerFilter>('all');

  const filteredLedger = useMemo(() => {
    const sorted = [...pointLedger].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    if (filter === 'reward') return sorted.filter((entry) => entry.delta > 0);
    if (filter === 'deduction') return sorted.filter((entry) => entry.delta < 0);
    return sorted;
  }, [pointLedger, filter]);

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* ===== 积分存折总览大卡片 ===== */}
      <section className="rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 p-5 text-white">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4" />
          <p className="text-xs font-medium opacity-90">当前总积分</p>
        </div>
        <p className="mt-1 text-5xl font-bold tabular-nums">{summary.totalBalance}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white/15 p-2.5">
            <p className="flex items-center gap-1 text-[11px] opacity-90">
              <TrendingUp className="h-3 w-3" />
              累计奖励
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums">
              +{summary.totalEarned}
            </p>
          </div>
          <div className="rounded-xl bg-white/15 p-2.5">
            <p className="flex items-center gap-1 text-[11px] opacity-90">
              <TrendingDown className="h-3 w-3" />
              累计扣减 / 兑换
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums">
              -{summary.totalDeducted}
            </p>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed opacity-80">
          积分如何兑换心愿或自由时长，可由家长与孩子共同商量约定。
        </p>
      </section>

      {/* ===== 家长快捷手动奖惩 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <h2 className="mb-3 text-base font-semibold text-slate-800">家长快捷奖惩</h2>

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => handleModeChange('reward')}
            className={`flex min-h-9 flex-1 items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium ${
              mode === 'reward'
                ? 'bg-emerald-500 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            奖励加分
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('penalty')}
            className={`flex min-h-9 flex-1 items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium ${
              mode === 'penalty'
                ? 'bg-red-500 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <TrendingDown className="h-3.5 w-3.5" />
            违约扣分
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('redeem')}
            className={`flex min-h-9 flex-1 items-center justify-center gap-1 rounded-full px-2 py-1.5 text-xs font-medium ${
              mode === 'redeem'
                ? 'bg-violet-500 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <Gift className="h-3.5 w-3.5" />
            积分兑换
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {QUICK_VALUES.map((quickValue) => {
            const selected = Number(value) === quickValue;
            return (
              <button
                key={quickValue}
                type="button"
                onClick={() => setValue(String(quickValue))}
                className={`min-h-9 rounded-full px-3.5 py-1.5 text-sm font-medium ${
                  selected
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {quickValue}
              </button>
            );
          })}
          <input
            type="number"
            min={1}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="自定义"
            className="min-h-9 min-w-20 flex-1 rounded-full border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-amber-400"
          />
        </div>

        <label className="mt-3 flex flex-col gap-1">
          <span className="text-xs text-slate-500">原因说明（必填）</span>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              mode === 'redeem'
                ? '如：兑换周末电影'
                : mode === 'penalty'
                  ? '如：未按约定完成收拾'
                  : '如：主动整理书桌'
            }
            className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-amber-400"
          />
        </label>

        <button
          type="button"
          onClick={handleSubmitEntry}
          disabled={saving}
          className="mt-3 min-h-10 w-full rounded-xl bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {saving
            ? '入账中…'
            : `确认入账（${mode === 'reward' ? '+' : '-'}${Number(value) > 0 ? value : '?'} 分）`}
        </button>
      </section>

      {/* ===== 积分流水明细 ===== */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-base font-semibold text-slate-800">
            <BookOpen className="h-4 w-4 text-slate-500" />
            积分流水
          </h2>
          <div className="flex gap-1">
            {(
              [
                ['all', '全部'],
                ['reward', '奖励'],
                ['deduction', '扣减'],
              ] as Array<[LedgerFilter, string]>
            ).map(([filterValue, label]) => (
              <button
                key={filterValue}
                type="button"
                onClick={() => setFilter(filterValue)}
                className={`min-h-8 rounded-full px-2.5 py-1 text-xs ${
                  filter === filterValue
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <ul className="flex flex-col gap-2">
          {filteredLedger.length === 0 && (
            <li className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              暂无积分流水记录，快在上面给孩子记第一笔吧。
            </li>
          )}
          {filteredLedger.map((entry) => (
            <li
              key={entry.id}
              className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">
                  {entry.reason}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  <span className="mr-1.5 rounded-full bg-slate-200/70 px-1.5 py-0.5">
                    {entryTypeLabel(entry.type)}
                  </span>
                  {entry.date}
                </p>
              </div>
              <span
                className={`shrink-0 text-lg font-bold tabular-nums ${
                  entry.delta >= 0 ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {entry.delta >= 0 ? `+${entry.delta}` : entry.delta}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}