"use client";

import Link from "next/link";
import { useState } from "react";
import { cart } from "@/lib/cart";

/** Quick reorder: puts the same items and options back into the cart. Availability is checked again at checkout. */
export function OrderAgain({ lang, lines, labels }: { lang: string; lines: { itemId: string; options: string[]; quantity: number }[]; labels: { again: string; done: string; cart: string } }) {
  const [done, setDone] = useState(false);
  return (
    <div className="mt-6">
      <button type="button" className="btn btn-ghost" onClick={() => { for (const l of lines) cart.add(l.itemId, l.options, l.quantity); setDone(true); }}>{labels.again}</button>
      <p className="mt-2 min-h-6" role="status" aria-live="polite">
        {done && (<><span className="font-semibold text-ok">{labels.done}</span>{" · "}<Link href={`/${lang}/cart`} className="underline">{labels.cart}</Link></>)}
      </p>
    </div>
  );
}
