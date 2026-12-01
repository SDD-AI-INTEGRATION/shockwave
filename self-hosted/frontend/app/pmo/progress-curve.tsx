"use client";
import { useEffect, useRef, useState } from "react";
import { planAt, type Operations } from "../../../backend/src/pmo-models";

export function weeklyProgress(operations: Operations, weeks: number) {
  const history = Array.from({ length: weeks }, () => ({ plan: 0, actual: 0 }));
  for (const { tasks } of operations.phases)
    for (const task of tasks) {
      let actual = 0;
      history.forEach((point, week) => {
        actual = task.actual[week] ?? actual;
        point.plan += ((planAt(task, week) || 0) * task.weight) / 100;
        point.actual += (actual * task.weight) / 100;
      });
    }
  return history.map(({ plan, actual }) => ({
    plan: Number(plan.toFixed(2)),
    actual: Number(actual.toFixed(2)),
    index: plan > 0 ? actual / plan : null,
  }));
}
export type ProgressHistory = ReturnType<typeof weeklyProgress>;
export const scheduleIndexLabel = "Schedule Index";

export function ProgressCurve({
  history,
  selected,
  onSelect,
}: {
  history: ProgressHistory;
  selected: number;
  onSelect?: (week: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(0);
  useEffect(() => {
    const panel = container.current;
    if (!panel) return;
    const update = () => setViewport(panel.clientWidth);
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    update();
    return () => observer.disconnect();
  }, []);
  const pad = 48, top = 38, bottom = 199;
  const intervals = Math.max(1, history.length - 1);
  const width = Math.max(viewport, intervals * 66 + pad * 2);
  const x = (week: number) => pad + ((width - pad * 2) * week) / intervals;
  const y = (percent: number) => bottom - (Math.min(125, percent) / 125) * (bottom - top);
  const selectedX = x(selected);
  useEffect(() => {
    const panel = container.current;
    if (panel && viewport && (selectedX - pad < panel.scrollLeft || selectedX + pad > panel.scrollLeft + viewport))
      panel.scrollLeft = selectedX - viewport / 2;
  }, [selectedX, viewport]);
  const series = [
    { name: "Rencana", color: "#254bc0", offset: -9, values: history.map((point) => point.plan) },
    { name: "Realisasi", color: "#087e70", offset: 15, values: history.map((point) => point.actual) },
    { name: scheduleIndexLabel, color: "#9b5b0a", offset: -24, values: history.map((point) => point.index === null ? null : point.index * 100) },
  ];
  return (
    <figure className="pmo-progress-curve">
      <div className="pmo-curve-legend">
        {series.map(({ name, color }) => <span key={name}><i style={{ backgroundColor: color }} />{name}</span>)}
      </div>
      <div className="pmo-curve-scroll" ref={container} role="region" aria-label="Grafik Kurva S" tabIndex={0}>
        <svg width={width} height={232} role="img" aria-label={`Kurva S sampai minggu ${history.length - 1}`}>
          {[0, 25, 50, 75, 100, 125].map((percent) => (
            <g key={percent}><line x1={pad} x2={width - pad} y1={y(percent)} y2={y(percent)} className="pmo-curve-grid" />
              <text x={5} y={y(percent) + 4}>{percent}%</text></g>
          ))}
          <line x1={selectedX} x2={selectedX} y1={top - 8} y2={bottom} className="pmo-curve-selected" />
          {series.map(({ name, color, values, offset }) => (
            <g key={name} fill={color}>
              <path fill="none" stroke={color} strokeWidth={2.5}
                strokeDasharray={name === scheduleIndexLabel ? "5 3" : undefined}
                d={values.map((value, week) => value === null ? "" :
                  `${week > 0 && values[week - 1] !== null ? "L" : "M"}${x(week)} ${y(value)}`).join(" ")} />
              {values.map((value, week) => value === null ? null : (
                <g key={week} className={onSelect ? "pmo-curve-point" : undefined} onClick={() => onSelect?.(week)}>
                  <circle cx={x(week)} cy={y(value)} r={week === selected ? 4.2 : 3}>
                    <title>{name} W{week} · {Number(value.toFixed(1))}%</title>
                  </circle>
                  <text x={x(week)} y={y(value) + offset} textAnchor="middle">{Number(value.toFixed(1))}%</text>
                </g>
              ))}
            </g>
          ))}
          {history.map((_, week) => <text key={week} x={x(week)} y={224} textAnchor="middle">W{week}</text>)}
        </svg>
      </div>
      <figcaption className="pmo-hint">Schedule Index pada grafik dinyatakan dalam persen. Skala grafik sampai 125%.</figcaption>
    </figure>
  );
}
