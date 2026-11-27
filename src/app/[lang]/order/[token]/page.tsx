import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { CancelButton } from "./CancelButton";
import { OrderAgain } from "./OrderAgain";
import { AutoRefresh } from "@/components/AutoRefresh";
import { db } from "@/lib/db";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";

// Private page: never indexed.
export const metadata: Metadata = { robots: { index: false, follow: false } };

const FLOW = ["RECEIVED", "PREPARING", "READY", "COLLECTED"] as const;

export default async function OrderPage({ params }: PageProps<"/[lang]/order/[token]">) {
  const { lang, token } = await params;
  if (!hasLocale(lang)) notFound();
  const d = await getDictionary(lang);
  const o = await db.order.findUnique({ where: { token }, include: { items: { include: { modifiers: true } } } });
  if (!o) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <h1 className="text-3xl font-bold">{d.order.notFound}</h1>
      </div>
    );
  }
  const when = new Intl.DateTimeFormat(lang, { dateStyle: "full", timeStyle: "short", timeZone: "UTC" }).format(o.pickupAt);
  const idx = (FLOW as readonly string[]).indexOf(o.status);
  const cancelled = o.status === "CANCELLED";
  const final = cancelled || o.status === "COLLECTED";
  const reorder = o.items.map((i) => ({ itemId: i.itemId, options: i.modifiers.map((m) => m.optionId), quantity: i.quantity }));
  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <AutoRefresh seconds={6} enabled={!final} />
      <h1 className="text-4xl font-bold">{d.order.title}</h1>
      <p className="mt-3 text-lg">{d.order.thanks.replace("{name}", o.customerName.split(" ")[0])}</p>
      <p className="mt-1 font-mono">{d.order.number} #{o.orderNo}</p>

      <h2 className="mt-6 text-lg font-bold">{d.order.progress}</h2>
      {cancelled ? (
        <p className="mt-2 font-semibold text-danger" data-testid="status">{d.order.status.CANCELLED}</p>
      ) : (
        <ol className="mt-2 grid gap-2" aria-label={d.order.progress}>
          {FLOW.map((s, i) => (
            <li key={s} aria-current={i === idx ? "step" : undefined} className={`flex items-center gap-3 rounded border p-2 ${i < idx ? "border-ok text-ok" : i === idx ? "border-charcoal bg-charcoal font-bold text-white" : "border-line text-muted"}`}>
              <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border text-xs">{i < idx ? "✓" : i + 1}</span>
              <span {...(i === idx ? { "data-testid": "status" } : {})}>{d.order.status[s]}</span>
            </li>
          ))}
        </ol>
      )}

      <dl className="card mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="font-semibold">{d.order.items}</dt>
        <dd>
          <ul>
            {o.items.map((i) => (
              <li key={i.id}>{i.quantity} × {i.name}{i.modifiers.length > 0 && <span className="text-muted"> ({i.modifiers.map((m) => m.name).join(", ")})</span>}</li>
            ))}
          </ul>
        </dd>
        <dt className="font-semibold">{d.order.when}</dt>
        <dd>{when}</dd>
        <dt className="font-semibold">{d.order.total}</dt>
        <dd>{formatPrice(o.totalCents, lang)}</dd>
      </dl>
      <p className="mt-2 text-sm text-muted">{d.order.payment}</p>

      <OrderAgain lang={lang} lines={reorder} labels={{ again: d.order.again, done: d.order.againDone, cart: d.nav.cart }} />
      {o.status === "RECEIVED" && <CancelButton token={token} labels={d.order} />}
      {!final && <p className="mt-2 text-sm text-muted">{d.order.cancelNote}</p>}
      <p className="mt-6 text-sm text-muted">{d.order.keep} <span className="break-all font-mono">/{lang}/order/{token}</span></p>
      <p className="mt-1 text-sm text-muted">{d.order.emailNote}</p>
    </div>
  );
}
