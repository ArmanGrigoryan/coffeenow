"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cart, useCart } from "@/lib/cart";
import { cartDetails, daySlots, placeOrder, quote } from "../actions";

type Dict = {
  title: string; when: string; date: string; time: string; noSlots: string; left: string; full: string; lastOrder: string; notes: string; you: string; name: string; email: string;
  summary: string; items: string; total: string; payment: string; place: string; placing: string; privacy: string; errors: Record<string, string>;
};
type Q = Awaited<ReturnType<typeof quote>>;
type Slots = Awaited<ReturnType<typeof daySlots>>;

const euro = (c: number, lang: string) => new Intl.NumberFormat(`${lang}-BE`, { style: "currency", currency: "EUR" }).format(c / 100);
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const todayStr = () => new Date().toISOString().slice(0, 10);
const inDaysStr = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export function CheckoutForm({ lang, dict, cartLabels }: { lang: "en" | "nl" | "fr"; dict: Dict; cartLabels: { empty: string; menu: string; loading: string } }) {
  const router = useRouter();
  const lines = useCart();
  const [f, setF] = useState({ customerName: "", customerEmail: "", date: "", notes: "" });
  const [minutes, setMinutes] = useState<number | null>(null);
  const [slots, setSlots] = useState<Slots | null>(null);
  const [q, setQ] = useState<Q | null>(null);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const key = JSON.stringify(lines);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  useEffect(() => {
    const parsed = JSON.parse(key);
    if (parsed.length === 0) return;
    let cancelled = false;
    cartDetails(lang, parsed).then((r) => { if (!cancelled && r.gone.length) { cart.removeMany(r.gone); setGone(true); } });
    quote(parsed).then((r) => !cancelled && setQ(r));
    return () => { cancelled = true; };
  }, [key, lang]);
  useEffect(() => {
    if (!f.date) return;
    let cancelled = false;
    // Intentional: clear the chosen time while the slots for the new date load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSlots(null);
    setMinutes(null);
    daySlots(f.date).then((r) => !cancelled && setSlots(r));
    return () => { cancelled = true; };
  }, [f.date]);

  if (lines.length === 0) {
    return (
      <div>
        <p className="text-muted">{cartLabels.empty}</p>
        <Link href={`/${lang}/menu`} className="btn mt-4">{cartLabels.menu}</Link>
      </div>
    );
  }
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (f.customerName.trim().length < 2) return setError("name");
    if (!/^\S+@\S+\.\S+$/.test(f.customerEmail.trim())) return setError("email");
    if (!f.date) return setError("date");
    if (minutes == null) return setError("time");
    start(async () => {
      const res = await placeOrder({ cart: lines.map((l) => ({ itemId: l.itemId, options: l.options, quantity: l.quantity })), ...f, minutes, notes: f.notes || undefined, locale: lang });
      if (res.ok) {
        cart.clear();
        router.push(`/${lang}/order/${res.token}`);
      } else {
        setError(res.error);
        if (f.date) daySlots(f.date).then(setSlots);
      }
    });
  }

  const fieldErr = (k: string) => error === k && <p className="err" role="alert">{dict.errors[k]}</p>;
  return (
    <form onSubmit={submit} noValidate className="grid gap-8">
      {gone && <p className="err text-base" role="status">{dict.errors.unavailable}</p>}
      <fieldset className="card">
        <legend className="px-1 text-lg font-bold">{dict.when}</legend>
        <div className="mt-2">
          <label className="label" htmlFor="date">{dict.date}</label>
          <input id="date" type="date" className="field max-w-xs" min={todayStr()} max={inDaysStr(7)} value={f.date} onChange={set("date")} />
          {fieldErr("date")}
        </div>
        {f.date && (
          <div className="mt-4" aria-live="polite">
            <p className="label">{dict.time}</p>
            {slots === null ? (
              <p className="text-muted">{cartLabels.loading}</p>
            ) : slots.slots.length === 0 ? (
              <p className="text-muted">{dict.noSlots}</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={dict.time}>
                  {slots.slots.map((s) => {
                    const fits = s.remaining >= itemCount;
                    return (
                      <button type="button" key={s.minutes} className="chip" disabled={!fits} aria-pressed={minutes === s.minutes} onClick={() => setMinutes(s.minutes)} aria-label={`${hm(s.minutes)} ${s.remaining === 0 ? dict.full : dict.left.replace("{n}", String(s.remaining))}`}>
                        {hm(s.minutes)}
                        <span className={`block text-xs ${fits ? "text-muted" : "text-danger"}`}>{s.remaining === 0 ? dict.full : dict.left.replace("{n}", String(s.remaining))}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-sm text-muted">{dict.lastOrder.replace("{time}", hm(slots.slots[slots.slots.length - 1].minutes))}</p>
              </>
            )}
            {fieldErr("time")}
          </div>
        )}
        <div className="mt-4">
          <label className="label" htmlFor="notes">{dict.notes}</label>
          <textarea id="notes" className="field" rows={2} maxLength={200} value={f.notes} onChange={set("notes")} />
        </div>
      </fieldset>

      <fieldset className="card">
        <legend className="px-1 text-lg font-bold">{dict.you}</legend>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="customerName">{dict.name}</label><input id="customerName" className="field" autoComplete="name" value={f.customerName} onChange={set("customerName")} />{fieldErr("name")}</div>
          <div><label className="label" htmlFor="customerEmail">{dict.email}</label><input id="customerEmail" type="email" className="field" autoComplete="email" value={f.customerEmail} onChange={set("customerEmail")} />{fieldErr("email")}</div>
        </div>
        <p className="mt-3 text-sm text-muted">{dict.privacy}</p>
      </fieldset>

      <section className="card border-2 border-charcoal" aria-label={dict.summary} aria-live="polite">
        <h2 className="text-lg font-bold">{dict.summary}</h2>
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1">
          <dt>{dict.items}</dt><dd>{itemCount}</dd>
          <dt className="text-xl font-bold">{dict.total}</dt><dd className="text-xl font-bold" data-testid="order-total">{q && q.ok ? euro(q.totalCents, lang) : "…"}</dd>
        </dl>
        <p className="mt-2 text-sm text-muted">{dict.payment}</p>
      </section>

      {error && !["name", "email", "date", "time"].includes(error) && <p className="err text-base" role="alert">{dict.errors[error] ?? dict.errors.generic}</p>}
      <button type="submit" className="btn w-full sm:w-auto" disabled={pending}>{pending ? dict.placing : dict.place}</button>
    </form>
  );
}
