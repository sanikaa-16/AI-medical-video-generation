import type { JobStats } from "@/lib/db/repository";

export function DashboardStats({ stats }: { stats: JobStats }) {
  const real = stats.completed - stats.completedDemo;
  const cards = [
    { label: "Total video requests", value: stats.total, hint: `${stats.inProgress} in progress` },
    { label: "Completed generations", value: stats.completed, hint: `${real} real · ${stats.completedDemo} demo` },
    { label: "Awaiting script review", value: stats.awaitingReview, hint: "Nothing is generated until approved" },
    { label: "Need attention", value: stats.failed, hint: "Failed requests" },
  ];
  return (
    <section className="stats" aria-label="Summary">
      {cards.map((card) => (
        <div className="card" key={card.label}>
          <div className="stat-value">{card.value}</div>
          <div className="stat-label">{card.label}</div>
          <div className="muted small">{card.hint}</div>
        </div>
      ))}
    </section>
  );
}
