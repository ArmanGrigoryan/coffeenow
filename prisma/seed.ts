import "dotenv/config";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL }) });

const categories = [
  { slug: "coffee", sortOrder: 1, nameEn: "Coffee", nameNl: "Koffie", nameFr: "Café" },
  { slug: "tea", sortOrder: 2, nameEn: "Tea & more", nameNl: "Thee & meer", nameFr: "Thé et plus" },
  { slug: "food", sortOrder: 3, nameEn: "Food", nameNl: "Eten", nameFr: "À manger" },
];

type Opt = [string, string, string, number, boolean?]; // en, nl, fr, delta cents, available
type Grp = { en: string; nl: string; fr: string; min: number; max: number; opts: Opt[] };
type Item = { slug: string; cat: string; hue: number; price: number; allergens: string[]; dietary: string[]; nameEn: string; nameNl: string; nameFr: string; descEn: string; descNl: string; descFr: string; groups: Grp[] };

const SIZE: Grp = { en: "Size", nl: "Maat", fr: "Taille", min: 1, max: 1, opts: [["Small", "Klein", "Petit", 0], ["Medium", "Middel", "Moyen", 50], ["Large", "Groot", "Grand", 100]] };
const MILK: Grp = { en: "Milk", nl: "Melk", fr: "Lait", min: 1, max: 1, opts: [["Whole milk", "Volle melk", "Lait entier", 0], ["Oat milk", "Haverdrank", "Boisson à l'avoine", 40], ["Almond milk", "Amandeldrank", "Boisson à l'amande", 40], ["Soy milk", "Sojadrank", "Boisson au soja", 40, false]] };
const EXTRAS: Grp = { en: "Extras", nl: "Extra's", fr: "Suppléments", min: 0, max: 2, opts: [["Extra shot", "Extra shot", "Shot supplémentaire", 60], ["Vanilla syrup", "Vanillesiroop", "Sirop de vanille", 40], ["Caramel syrup", "Karamelsiroop", "Sirop de caramel", 40]] };

// Allergen and dietary data below is demo content only; a real cafe must verify it.
const items: Item[] = [
  { slug: "flat-white", cat: "coffee", hue: 28, price: 350, allergens: ["milk"], dietary: [], nameEn: "Flat white", nameNl: "Flat white", nameFr: "Flat white", descEn: "Double espresso with velvety milk.", descNl: "Dubbele espresso met fluweelzachte melk.", descFr: "Double espresso avec lait onctueux.", groups: [SIZE, MILK, EXTRAS] },
  { slug: "cappuccino", cat: "coffee", hue: 32, price: 330, allergens: ["milk"], dietary: [], nameEn: "Cappuccino", nameNl: "Cappuccino", nameFr: "Cappuccino", descEn: "Espresso, steamed milk and thick foam.", descNl: "Espresso, gestoomde melk en dikke schuimlaag.", descFr: "Espresso, lait chaud et mousse épaisse.", groups: [SIZE, MILK, EXTRAS] },
  { slug: "iced-latte", cat: "coffee", hue: 38, price: 380, allergens: ["milk"], dietary: [], nameEn: "Iced latte", nameNl: "IJskoffie latte", nameFr: "Latte glacé", descEn: "Espresso over ice with cold milk.", descNl: "Espresso op ijs met koude melk.", descFr: "Espresso sur glace avec lait froid.", groups: [SIZE, MILK, EXTRAS] },
  { slug: "espresso", cat: "coffee", hue: 20, price: 240, allergens: [], dietary: ["vegan"], nameEn: "Espresso", nameNl: "Espresso", nameFr: "Espresso", descEn: "Short, strong and simple.", descNl: "Kort, sterk en eenvoudig.", descFr: "Court, fort et simple.", groups: [{ en: "Shots", nl: "Shots", fr: "Shots", min: 1, max: 1, opts: [["Single", "Enkel", "Simple", 0], ["Double", "Dubbel", "Double", 80]] }] },
  { slug: "matcha-latte", cat: "tea", hue: 100, price: 400, allergens: ["milk"], dietary: ["vegetarian"], nameEn: "Matcha latte", nameNl: "Matcha latte", nameFr: "Latte matcha", descEn: "Ceremonial matcha with milk.", descNl: "Matcha van ceremoniële kwaliteit met melk.", descFr: "Matcha cérémonial avec du lait.", groups: [SIZE, MILK] },
  { slug: "green-tea", cat: "tea", hue: 90, price: 280, allergens: [], dietary: ["vegan"], nameEn: "Green tea", nameNl: "Groene thee", nameFr: "Thé vert", descEn: "Loose-leaf Sencha.", descNl: "Sencha-theeblad.", descFr: "Sencha en feuilles.", groups: [] },
  { slug: "croissant", cat: "food", hue: 40, price: 270, allergens: ["gluten", "milk", "egg"], dietary: ["vegetarian"], nameEn: "Butter croissant", nameNl: "Boterkoek", nameFr: "Croissant au beurre", descEn: "Baked fresh every morning.", descNl: "Elke ochtend vers gebakken.", descFr: "Cuit frais chaque matin.", groups: [] },
  { slug: "banana-bread", cat: "food", hue: 45, price: 320, allergens: ["gluten", "nuts"], dietary: ["vegan"], nameEn: "Banana bread", nameNl: "Bananenbrood", nameFr: "Pain à la banane", descEn: "Moist banana bread with walnuts.", descNl: "Smeuïg bananenbrood met walnoten.", descFr: "Pain à la banane moelleux aux noix.", groups: [] },
];

async function main() {
  await db.activityLog.deleteMany();
  await db.orderItemModifier.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
  await db.modifierOption.deleteMany();
  await db.modifierGroup.deleteMany();
  await db.menuItem.deleteMany();
  await db.category.deleteMany();
  await db.setting.deleteMany();
  await db.user.deleteMany();

  const hash = await bcrypt.hash("demo1234", 10);
  await db.user.create({ data: { email: "owner@coffeenow.demo", name: "Demo Owner", passwordHash: hash, role: "OWNER" } });
  await db.user.create({ data: { email: "barista@coffeenow.demo", name: "Demo Barista", passwordHash: hash, role: "STAFF" } });
  await db.setting.create({ data: { id: 1 } });

  const cat: Record<string, string> = {};
  for (const c of categories) cat[c.slug] = (await db.category.create({ data: c })).id;
  const rows: Awaited<ReturnType<typeof db.menuItem.create>>[] = [];
  for (const it of items) {
    const { groups, cat: c, price, ...rest } = it;
    const row = await db.menuItem.create({ data: { ...rest, priceCents: price, categoryId: cat[c] } });
    rows.push(row);
    for (const [gi, g] of groups.entries()) {
      const grp = await db.modifierGroup.create({ data: { itemId: row.id, nameEn: g.en, nameNl: g.nl, nameFr: g.fr, minSelect: g.min, maxSelect: g.max, sortOrder: gi } });
      for (const [oi, o] of g.opts.entries()) await db.modifierOption.create({ data: { groupId: grp.id, nameEn: o[0], nameNl: o[1], nameFr: o[2], priceDeltaCents: o[3], available: o[4] ?? true, sortOrder: oi } });
    }
  }

  // Demo history: collected orders over the last 2 weeks, clustered around morning and lunch for the "busy periods" chart.
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const names = ["Anna Peeters", "Luc Maes", "Sara Jacobs", "Tom Wouters", "Ines Claes"];
  const hours = [8, 8, 8, 9, 9, 10, 12, 12, 13, 15];
  let n = 0;
  for (let back = 1; back <= 14; back++) {
    const day = new Date(today.getTime() - back * 86_400_000);
    if (day.getUTCDay() === 0) continue;
    for (let k = 0; k < 6; k++) {
      const it = rows[(n + k) % rows.length];
      const qty = 1 + ((n + k) % 3 === 0 ? 1 : 0);
      const pickupAt = new Date(day.getTime() + (hours[(n + k) % hours.length] * 60 + ((n + k) % 4) * 15) * 60_000);
      await db.order.create({ data: {
        token: randomBytes(18).toString("base64url"), status: (n + k) % 11 === 0 ? "CANCELLED" : "COLLECTED", customerName: names[(n + k) % names.length], customerEmail: `demo.guest${((n + k) % names.length) + 1}@example.com`,
        pickupAt, itemCount: qty, totalCents: it.priceCents * qty, readyAt: new Date(pickupAt.getTime() - 3 * 60_000), collectedAt: new Date(pickupAt.getTime() + 2 * 60_000),
        items: { create: [{ itemId: it.id, name: it.nameEn, unitPriceCents: it.priceCents, quantity: qty }] },
      } });
    }
    n++;
  }
  console.log(`Seeded: ${categories.length} categories, ${items.length} items with modifiers, ${n * 6} past orders. Logins: owner@coffeenow.demo / barista@coffeenow.demo, password demo1234`);
}

main().finally(() => db.$disconnect());
