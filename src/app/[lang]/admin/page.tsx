import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../dictionaries";
import { AutoRefresh } from "@/components/AutoRefresh";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function Dashboard({ params, searchParams }: PageProps<"/[lang]/admin">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const sp = await searchParams;
  await requireUser(lang);
  const d = await getDictionary(lang);
  const t = d.admin.dashboard;

  const todayStart = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
  const since = new Date(todayStart.getTime() - 14 * 86_400_000);
  const [inProgress, todayCount, sales, top, recent] = await Promise.all([
    db.order.count({ where: { status: { in: ["RECEIVED", "PREPARING", "READY"] } } }),
    db.order.count({ where: { pickupAt: { gte: todayStart, lt: new Date(todayStart.getTime() + 86_400_000) }, status: { not: "CANCELLED" } } }),
    db.order.aggregate({ where: { status: { not: "CANCELLED" } }, _sum: { totalCents: true } }),
    db.orderItem.groupBy({ by: ["name"], where: { order: { status: { not: "CANCELLED" } } }, _sum: { quantity: true }, orderBy: { _sum: { quantity: "desc" } }, take: 5 }),
    db.order.findMany({ where: { pickupAt: { gte: since }, status: { not: "CANCELLED" } }, select: { pickupAt: true } }),
  ]);
  // Busy periods: orders per pickup hour over the last 14 days.
  const perHour = new Map<number, number>();
  for (const o of recent) perHour.set(o.pickupAt.getUTCHours(), (perHour.get(o.pickupAt.getUTCHours()) ?? 0) + 1);
  const hoursShown = [...perHour.keys()].sort((a, b) => a - b);
  const maxN = Math.max(1, ...perHour.values());

  return (
    <div>
      <AutoRefresh seconds={8} />
      <h1 className="text-3xl font-bold">{t.title}</h1>
      <p className="text-sm text-muted">{t.live}</p>
      {sp.forbidden && <p className="err mt-2" role="alert">{d.admin.forbidden}</p>}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="card"><p className="text-sm text-muted">{t.queue}</p><p className="text-3xl font-bold" data-testid="queue-count">{inProgress}</p></div>
        <div className="card"><p className="text-sm text-muted">{t.today}</p><p className="text-3xl font-bold">{todayCount}</p></div>
        <div className="card"><p className="text-sm text-muted">{t.sales}</p><p className="text-3xl font-bold">{formatPrice(sales._sum.totalCents ?? 0, lang)}</p></div>
      </div>

      <h2 className="mt-8 text-xl font-bold">{t.busy}</h2>
      {hoursShown.length === 0 ? <p className="mt-2 text-muted">{t.none}</p> : (
        <ul className="mt-3 grid gap-1" aria-label={t.busy}>
          {hoursShown.map((h) => (
            <li key={h} className="flex items-center gap-3 text-sm">
              <span className="w-14 font-mono">{String(h).padStart(2, "0")}:00</span>
              <span aria-hidden="true" className="h-4 rounded bg-brass" style={{ width: `${Math.max(4, ((perHour.get(h) ?? 0) / maxN) * 100)}%`, maxWidth: "70%" }} />
              <span>{perHour.get(h)}</span>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-8 text-xl font-bold">{t.popular}</h2>
      {top.length === 0 ? <p className="mt-2 text-muted">{t.none}</p> : (
        <ol className="mt-2 grid gap-2">
          {top.map((r) => <li key={r.name} className="card flex justify-between py-3"><span>{r.name}</span><strong>{r._sum.quantity}</strong></li>)}
        </ol>
      )}
    </div>
  );
}
