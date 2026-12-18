/**
 * Seeds a new store database: Zimbabwe grocery catalogue, categories,
 * store settings and staff accounts (Admin, Manager, two Cashiers).
 *
 * Usage (MONGO_URI from the environment or backend/.env):
 *   npm run seed:store
 *   npm run seed:store -- --save-credentials ~/belcit-logins.json
 *   SEED_CREDENTIALS=~/belcit-logins.json npm run seed:store   # reuse logins
 *   (keep that file outside the repo: it holds plain-text passwords)
 *
 * Safe to run again:
 * - products are matched by name: price, cost, category and unit are updated;
 *   stock and barcode are only set when the product is first created, so
 *   stock counts and scanned barcodes are never overwritten;
 * - existing users are left unchanged (passwords are never reset here).
 *
 * New users get random passwords and PINs unless SEED_CREDENTIALS points at a
 * JSON file of { "<email>": { "password": "...", "pin": "1234" } }. The
 * logins are printed once; keep them somewhere safe.
 */
require('dotenv').config({ quiet: true });
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { connectMongo } = require('../config/db');
const Product = require('../modules/products/product.model');
const Category = require('../modules/products/category.model');
const Settings = require('../modules/settings/settings.model');
const User = require('../modules/users/user.model');
const catalogue = require('./data/zwGroceryCatalogue');

const STAFF = [
  { name: 'Store Admin', email: 'admin@belcit.local', role: 'Admin' },
  { name: 'Store Manager', email: 'manager@belcit.local', role: 'Manager' },
  { name: 'Cashier 1', email: 'cashier1@belcit.local', role: 'Cashier' },
  { name: 'Cashier 2', email: 'cashier2@belcit.local', role: 'Cashier' },
];

// In-store EAN-13 codes (prefix 200 = for use inside one shop), derived from
// the product name so they stay the same on every run. Replace them with the
// manufacturer barcode by editing the product, if you scan packaging.
function storeBarcode(name) {
  const digits = BigInt('0x' + crypto.createHash('sha1').update(name).digest('hex'))
    .toString()
    .slice(-9);
  const body = '200' + digits.padStart(9, '0');
  const sum = body
    .split('')
    .reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return body + ((10 - (sum % 10)) % 10);
}

const round2 = (n) => Math.round(n * 100) / 100;

function randomPassword(length = 12) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789'];
  const all = sets.join('');
  const chars = sets.map((s) => s[crypto.randomInt(s.length)]);
  while (chars.length < length) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

// 4 digits, not all the same and not a straight run like 1234 / 9876.
function randomPin(taken) {
  for (;;) {
    const pin = String(crypto.randomInt(1000, 10000));
    const d = pin.split('').map(Number);
    const same = d.every((x) => x === d[0]);
    const up = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
    const down = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
    if (!same && !up && !down && !taken.has(pin)) {
      taken.add(pin);
      return pin;
    }
  }
}

function flag(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1] || '';
}

async function seedProducts() {
  const rows = [];
  for (const group of catalogue) {
    for (const [name, price, unit] of group.items) {
      rows.push({
        name,
        category: group.category,
        price: round2(price),
        cost: round2(price * (1 - group.margin)),
        unit: unit || group.unit,
        stock: group.stock,
        stockAlert: Math.max(3, Math.round(group.stock / 5)),
        barcode: storeBarcode(name),
      });
    }
  }
  const codes = new Set(rows.map((r) => r.barcode));
  if (codes.size !== rows.length) throw new Error('Two catalogue products produced the same barcode.');

  let created = 0;
  let updated = 0;
  for (const r of rows) {
    // Leave the barcode out if another product already uses it.
    const clash = await Product.exists({ barcode: r.barcode, name: { $ne: r.name } });
    const res = await Product.updateOne(
      { name: r.name },
      {
        $set: { category: r.category, price: r.price, cost: r.cost, unit: r.unit },
        $setOnInsert: { stock: r.stock, stockAlert: r.stockAlert, ...(clash ? {} : { barcode: r.barcode }) },
      },
      { upsert: true },
    );
    if (res.upsertedCount) created += 1;
    else updated += 1;
  }
  return { created, updated, total: rows.length };
}

async function seedCategories() {
  let created = 0;
  for (const group of catalogue) {
    const res = await Category.updateOne(
      { name: group.category },
      { $setOnInsert: { name: group.category } },
      { upsert: true },
    );
    if (res.upsertedCount) created += 1;
  }
  return created;
}

async function seedSettings() {
  if (await Settings.exists({})) return false;
  await Settings.create({ companyName: 'Belcit Trading', currency: 'USD' });
  return true;
}

async function seedUsers() {
  const given = process.env.SEED_CREDENTIALS
    ? JSON.parse(fs.readFileSync(path.resolve(process.env.SEED_CREDENTIALS), 'utf8'))
    : {};
  const takenPins = new Set(Object.values(given).map((c) => String(c.pin || '')));
  const created = [];
  const existing = [];
  for (const s of STAFF) {
    if (await User.exists({ email: s.email })) {
      existing.push(s.email);
      continue;
    }
    const password = given[s.email]?.password || randomPassword();
    const pin = String(given[s.email]?.pin || randomPin(takenPins));
    if (!/^\d{4,6}$/.test(pin)) throw new Error(`PIN for ${s.email} must be 4-6 digits.`);
    // Both are hashed by the User model's pre-save hooks.
    await new User({ ...s, password, pinHash: pin }).save();
    created.push({ ...s, password, pin });
  }
  return { created, existing };
}

async function main() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }
  await connectMongo(process.env.MONGO_URI);
  const dbName = mongoose.connection.db.databaseName;
  const host = mongoose.connection.host;
  console.log(`Seeding database "${dbName}" on ${host}\n`);

  const settingsCreated = await seedSettings();
  const categoriesCreated = await seedCategories();
  const products = await seedProducts();
  const users = await seedUsers();

  console.log(`Store settings: ${settingsCreated ? 'created' : 'already there (unchanged)'}`);
  console.log(`Categories:     ${catalogue.length} (${categoriesCreated} new)`);
  console.log(`Products:       ${products.total} (${products.created} new, ${products.updated} prices updated)`);
  if (users.existing.length) console.log(`Users already there (unchanged): ${users.existing.join(', ')}`);

  if (users.created.length) {
    console.log('\nNew staff logins (shown once, keep them safe):');
    for (const u of users.created) {
      console.log(`  ${u.role.padEnd(8)} ${u.name.padEnd(14)} ${u.email.padEnd(24)} password ${u.password}   PIN ${u.pin}`);
    }
    const save = flag('--save-credentials');
    if (save) {
      const out = Object.fromEntries(users.created.map((u) => [u.email, { name: u.name, role: u.role, password: u.password, pin: u.pin }]));
      fs.writeFileSync(path.resolve(save), JSON.stringify(out, null, 2));
      console.log(`\nLogins saved to ${path.resolve(save)}`);
    }
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
