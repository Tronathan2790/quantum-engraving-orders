import { formatAud, type BenchSummary } from "@/lib/format";

const items = [
  { key: "pending", label: "Pending Orders" },
  { key: "completedToday", label: "Completed Today" },
  { key: "awaitingPayment", label: "Awaiting Payment" },
  { key: "revenueAud", label: "Total Revenue (AUD)" },
] as const;

export function SummaryCards({ summary }: { summary: BenchSummary }) {
  return (
    <section aria-label="Bench summary" className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
      {items.map((item) => {
        const value =
          item.key === "revenueAud" ? formatAud(summary.revenueAud) : String(summary[item.key]);
        return (
          <article
            key={item.key}
            className="rounded-2xl border border-border bg-card/80 px-3 py-3 sm:px-4 sm:py-4"
          >
            <p className="text-[10px] leading-tight font-medium tracking-[0.14em] text-muted-foreground uppercase sm:text-[11px]">
              {item.label}
            </p>
            <p className="mt-2 font-display text-2xl leading-none tracking-tight text-foreground tabular-nums sm:text-4xl">
              {value}
            </p>
            {item.key === "revenueAud" ? (
              <p className="mt-2 text-[11px] text-muted-foreground">Paid upfront</p>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
