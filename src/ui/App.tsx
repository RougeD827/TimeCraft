import { Suspense, lazy, useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  CalendarClock,
  Clock,
  Nfc,
  Settings,
  X,
} from 'lucide-react';
import { useTimeCraftData } from './hooks/useTimeCraftData';
import { TodayPage } from './pages/TodayPage';

// 按需懒加载非首屏页面，让刷 NFC 打开「今日」页时解析体积大幅瘦身
const PlanPage = lazy(() =>
  import('./pages/PlanPage').then((m) => ({ default: m.PlanPage })),
);
const SummaryPage = lazy(() =>
  import('./pages/SummaryPage').then((m) => ({ default: m.SummaryPage })),
);
const PointsPage = lazy(() =>
  import('./pages/PointsPage').then((m) => ({ default: m.PointsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

type TabKey = 'today' | 'plan' | 'summary' | 'points' | 'settings';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof Clock }> = [
  { key: 'today', label: '今日', icon: Clock },
  { key: 'plan', label: '规划', icon: CalendarClock },
  { key: 'summary', label: '总结', icon: BarChart3 },
  { key: 'points', label: '积分', icon: Award },
  { key: 'settings', label: '设置', icon: Settings },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const data = useTimeCraftData();

  useEffect(() => {
    if (!data.lastToast) return;
    const timer = window.setTimeout(() => {
      data.clearToast();
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [data.lastToast, data.clearToast]);

  const activeCategory = data.activeLog
    ? data.allCategories.find((c) => c.id === data.activeLog?.categoryId)
    : undefined;

  return (
    <div className="mx-auto flex h-full max-w-md flex-col bg-slate-50 text-slate-900 shadow-sm">
      {/* 顶部栏 */}
      <header className="flex items-center justify-between border-b border-slate-200/80 bg-white px-4 py-3.5">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            TimeCraft 时光匠
          </h1>
          <p className="text-xs text-slate-500">
            {data.profile
              ? `${data.profile.name} · ${data.profile.gradeLabel}`
              : '正在加载本地数据…'}
          </p>
        </div>
        {data.activeLog && activeCategory ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
            <span
              className="h-2 w-2 animate-pulse rounded-full"
              style={{ backgroundColor: activeCategory.color }}
            />
            计时中：{activeCategory.name}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
            <Nfc className="h-3.5 w-3.5" />
            NFC 待命
          </span>
        )}
      </header>

      {/* 顶部轻提示 Toast */}
      {data.lastToast && (
        <div className="mx-4 mt-3 flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs text-indigo-800">
          <span>{data.lastToast}</span>
          <button
            type="button"
            onClick={data.clearToast}
            aria-label="关闭提示"
            className="ml-2 text-indigo-500 hover:text-indigo-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 主内容区 */}
      <main className="flex-1 overflow-y-auto px-4 py-4">
        {!data.ready || !data.profile ? (
          <div className="rounded-2xl bg-white p-6 text-center text-sm text-slate-500">
            正在初始化本地数据库…
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-400">
                正在切换页面…
              </div>
            }
          >
            {activeTab === 'settings' ? (
              <SettingsPage
                profile={data.profile}
                allCategories={data.allCategories}
                fixedSchedules={data.fixedSchedules}
                onSaveProfile={data.saveProfile}
                onSaveCategory={data.saveCategory}
                onSaveFixedSchedule={data.saveFixedSchedule}
                onDeleteFixedSchedule={data.deleteFixedSchedule}
                onExportBackup={data.exportBackup}
                onImportBackupFile={data.importBackupFile}
                onShowToast={data.showToast}
              />
            ) : activeTab === 'plan' ? (
              <PlanPage
                profile={data.profile}
                categories={data.categories}
                fixedSchedules={data.fixedSchedules}
                planBlocks={data.planBlocks}
                weeklyQuotas={data.weeklyQuotas}
                behaviorLogs={data.behaviorLogs}
                onSavePlanBlock={data.savePlanBlock}
                onSavePlanBlocks={data.savePlanBlocks}
                onDeletePlanBlock={data.deletePlanBlock}
                onSaveWeeklyQuota={data.saveWeeklyQuota}
                onSaveWeeklyQuotas={data.saveWeeklyQuotas}
                onDeleteWeeklyQuota={data.deleteWeeklyQuota}
                onShowToast={data.showToast}
              />
            ) : activeTab === 'today' ? (
              <TodayPage
                profile={data.profile}
                categories={data.categories}
                allCategories={data.allCategories}
                fixedSchedules={data.fixedSchedules}
                planBlocks={data.planBlocks}
                weeklyQuotas={data.weeklyQuotas}
                behaviorLogs={data.behaviorLogs}
                activeLog={data.activeLog}
                onTriggerNfcTap={data.triggerNfcTap}
                onSaveBehaviorLog={data.saveBehaviorLog}
                onDeleteBehaviorLog={data.deleteBehaviorLog}
                onShowToast={data.showToast}
              />
            ) : activeTab === 'summary' ? (
              <SummaryPage
                profile={data.profile}
                allCategories={data.allCategories}
                planBlocks={data.planBlocks}
                weeklyQuotas={data.weeklyQuotas}
                behaviorLogs={data.behaviorLogs}
                pointLedger={data.pointLedger}
                onAddPointEntry={data.addPointEntry}
                onShowToast={data.showToast}
              />
            ) : (
              <PointsPage
                profile={data.profile}
                pointLedger={data.pointLedger}
                onAddPointEntry={data.addPointEntry}
                onShowToast={data.showToast}
              />
            )}
          </Suspense>
        )}
      </main>

      {/* 底部 5 标签导航 */}
      <nav className="grid grid-cols-5 border-t border-slate-200/80 bg-white px-1 py-2">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex flex-col items-center gap-1 rounded-xl py-1 text-[11px] font-medium transition-colors ${
                isActive ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
