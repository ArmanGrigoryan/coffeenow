"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { OrderError, changeOrderStatus } from "@/lib/orders";
import { requireUser } from "@/lib/session";
import type { OrderStatus } from "@/lib/rules";

// Every mutation re-checks the session on the server. Hiding buttons in the UI is not authorization.

async function log(actor: string, action: string, entity: string, entityId?: string, detail?: string) {
  await db.activityLog.create({ data: { actor, action, entity, entityId, detail } });
}

export async function moveOrder(lang: string, orderId: string, to: OrderStatus) {
  const user = await requireUser(lang); // owner and baristas run the queue
  try {
    await changeOrderStatus(orderId, to, user.email);
  } catch (e) {
    if (!(e instanceof OrderError)) throw e; // stale page: ignore invalid transitions
  }
  revalidatePath(`/${lang}/admin`, "layout");
}

const itemSchema = z.object({ id: z.string(), priceEur: z.coerce.number().min(0).max(100), allergens: z.string().max(200) });
const ALLERGENS = ["gluten", "milk", "egg", "nuts", "soy", "sesame"];

export async function saveItem(lang: string, formData: FormData) {
  const user = await requireUser(lang, ["OWNER"]);
  const p = itemSchema.safeParse({ id: formData.get("id"), priceEur: formData.get("price"), allergens: String(formData.get("allergens") ?? "") });
  if (!p.success) return;
  const allergens = [...new Set(p.data.allergens.split(",").map((a) => a.trim().toLowerCase()).filter((a) => ALLERGENS.includes(a)))];
  await db.menuItem.update({ where: { id: p.data.id }, data: { priceCents: Math.round(p.data.priceEur * 100), available: formData.get("available") === "on", allergens } });
  await log(user.email, "menu.item.updated", "MenuItem", p.data.id);
  revalidatePath(`/${lang}`, "layout");
}

/** Baristas can mark an option sold out during service (e.g. oat milk ran out); only the owner edits prices and hours. */
export async function setOptionAvailable(lang: string, optionId: string, available: boolean) {
  const user = await requireUser(lang);
  await db.modifierOption.update({ where: { id: optionId }, data: { available } });
  await log(user.email, available ? "menu.option.on" : "menu.option.off", "ModifierOption", optionId);
  revalidatePath(`/${lang}`, "layout");
}

const toMin = (v: FormDataEntryValue | null) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

const rulesSchema = z.object({
  cutoffMin: z.coerce.number().int().min(0).max(240),
  prepMin: z.coerce.number().int().min(0).max(240),
  capacityPerSlot: z.coerce.number().int().min(1).max(200),
});

export async function saveSettings(lang: string, formData: FormData) {
  const user = await requireUser(lang, ["OWNER"]);
  const r = rulesSchema.safeParse({ cutoffMin: formData.get("cutoffMin"), prepMin: formData.get("prepMin"), capacityPerSlot: formData.get("capacityPerSlot") });
  if (!r.success) return;
  const parts: string[] = [];
  for (let wd = 0; wd < 7; wd++) {
    if (formData.get(`closed${wd}`) === "on") continue;
    const open = toMin(formData.get(`open${wd}`));
    const close = toMin(formData.get(`close${wd}`));
    if (open == null || close == null || close <= open) continue;
    parts.push(`${wd}:${fmt(open)}-${fmt(close)}`);
  }
  await db.setting.upsert({ where: { id: 1 }, update: { hours: parts.join(","), ...r.data }, create: { id: 1, hours: parts.join(","), ...r.data } });
  await log(user.email, "settings.updated", "Setting", "1");
  revalidatePath(`/${lang}`, "layout");
}
