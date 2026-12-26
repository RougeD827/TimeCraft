import type { JSX } from 'react';
import { formatDurationLabel } from '../utils/dateHelpers';

/** 环形图单个扇段 */
export interface DonutSegment {
  key: string;
  label: string;
  minutes: number;
  color: string;
}

export interface RatioDonutChartProps {
  segments: DonutSegment[];
  centerTitle: string;
  centerSubtitle?: string;
}

/** SVG 画布尺寸 */
const VIEWBOX_SIZE = 120;
/** 环中心点 */
const CENTER = VIEWBOX_SIZE / 2;
/** 环半径 */
const RADIUS = 48;
/** 环描边宽度 */
const STROKE_WIDTH = 14;
/** 周长 */
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * 轻量纯 SVG 环形占比图（不依赖任何第三方图表库）
 */
export function RatioDonutChart(props: RatioDonutChartProps): JSX.Element {
  const { segments, centerTitle, centerSubtitle } = props;
  const totalMinutes = segments.reduce((sum, seg) => sum + seg.minutes, 0);

  let accumulated = 0;
  const arcs =
    totalMinutes > 0
      ? segments
          .filter((seg) => seg.minutes > 0)
          .map((seg) => {
            const fraction = seg.minutes / totalMinutes;
            const dashLength = fraction * CIRCUMFERENCE;
            const offset = accumulated * CIRCUMFERENCE;
            accumulated += fraction;
            return { seg, dashLength, offset };
          })
      : [];

  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
      <svg
        viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
        className="h-32 w-32 shrink-0"
        role="img"
        aria-label={`占比环形图，共 ${formatDurationLabel(totalMinutes)}`}
      >
        {/* 底色空环 */}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={RADIUS}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={STROKE_WIDTH}
        />
        {arcs.map(({ seg, dashLength, offset }) => (
          <circle
            key={seg.key}
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            stroke={seg.color}
            strokeWidth={STROKE_WIDTH}
            strokeDasharray={`${dashLength} ${CIRCUMFERENCE - dashLength}`}
            strokeDashoffset={-offset}
            transform={`rotate(-90 ${CENTER} ${CENTER})`}
          />
        ))}
        <text
          x={CENTER}
          y={centerSubtitle ? CENTER - 4 : CENTER + 5}
          textAnchor="middle"
          className="fill-slate-800 text-[15px] font-semibold"
        >
          {totalMinutes > 0 ? centerTitle : '暂无规划'}
        </text>
        {totalMinutes > 0 && centerSubtitle && (
          <text
            x={CENTER}
            y={CENTER + 14}
            textAnchor="middle"
            className="fill-slate-400 text-[10px]"
          >
            {centerSubtitle}
          </text>
        )}
      </svg>

      {/* 紧凑图例列表 */}
      <ul className="flex w-full flex-col gap-1.5">
        {segments.length === 0 && (
          <li className="text-xs text-slate-400">暂无数据</li>
        )}
        {segments.map((seg) => {
          const percent =
            totalMinutes > 0 ? Math.round((seg.minutes / totalMinutes) * 100) : 0;
          return (
            <li key={seg.key} className="flex items-center gap-2 text-xs">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: seg.color }}
              />
              <span className="min-w-0 flex-1 truncate text-slate-600">{seg.label}</span>
              <span className="text-slate-500">{formatDurationLabel(seg.minutes)}</span>
              <span className="w-9 text-right font-medium text-slate-700">{percent}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}