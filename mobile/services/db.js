import * as SQLite from 'expo-sqlite';

let dbPromise;

async function getDb() {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('belcit-pos.db');
  }
  return dbPromise;
}

export async function initDb() {
  const db = await getDb();

  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS products (
      _id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      barcode TEXT,
      category TEXT,
      price REAL NOT NULL,
      cost REAL,
      stock REAL,
      unit TEXT,
      updatedAt TEXT
    );

    CREATE TABLE IF NOT EXISTS inventory (
      productId TEXT NOT NULL,
      branchId TEXT NOT NULL,
      quantity REAL NOT NULL,
      updatedAt TEXT,
      PRIMARY KEY (productId, branchId)
    );

    CREATE TABLE IF NOT EXISTS sales (
      _id TEXT PRIMARY KEY NOT NULL,
      cashierId TEXT,
      branchId TEXT,
      total REAL NOT NULL,
      paymentMethod TEXT,
      createdAt TEXT NOT NULL,
      syncStatus TEXT NOT NULL DEFAULT 'pending'
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      _id TEXT PRIMARY KEY NOT NULL,
      saleId TEXT NOT NULL,
      productId TEXT NOT NULL,
      quantity REAL NOT NULL,
      price REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      _id TEXT PRIMARY KEY NOT NULL,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_failed (
      _id TEXT PRIMARY KEY NOT NULL,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      failedAt TEXT NOT NULL,
      reason TEXT
    );

    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );
  `);
}

// replace: true makes the local copy match the server list exactly, so products
// deleted in the Back Office stop showing on the terminal (and can't be sold
// offline, which the server would later reject).
export async function upsertProducts(products = [], { replace = false } = {}) {
  if (!Array.isArray(products)) return;
  if (products.length === 0 && !replace) return;
  const db = await getDb();

  await db.withTransactionAsync(async () => {
    if (replace) await db.runAsync(`DELETE FROM products`);
    for (const p of products) {
      if (!p?._id || !p?.name) continue;
      await db.runAsync(
        `INSERT INTO products (_id, name, barcode, category, price, cost, stock, unit, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(_id) DO UPDATE SET
           name=excluded.name,
           barcode=excluded.barcode,
           category=excluded.category,
           price=excluded.price,
           cost=excluded.cost,
           stock=excluded.stock,
           unit=excluded.unit,
           updatedAt=excluded.updatedAt
        `,
        [
          String(p._id),
          String(p.name),
          p.barcode ? String(p.barcode) : null,
          p.category ? String(p.category) : null,
          Number(p.price ?? 0),
          p.cost == null ? null : Number(p.cost),
          p.stock == null ? null : Number(p.stock),
          p.unit ? String(p.unit) : null,
          new Date().toISOString(),
        ],
      );
    }
  });
}

export async function getProducts({ limit = 100 } = {}) {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT * FROM products ORDER BY name ASC LIMIT ?`,
    [Number(limit)],
  );
}

// Lower the saved stock after a sale so the Sell screen stays close to reality
// while offline. The next product refresh replaces it with the server's count.
export async function deductLocalStock(items = []) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const i of items) {
      if (!i?.productId) continue;
      await db.runAsync(
        `UPDATE products SET stock = MAX(0, COALESCE(stock, 0) - ?) WHERE _id = ?`,
        [Number(i.quantity || 0), String(i.productId)],
      );
    }
  });
}

export async function getProductByBarcode(barcode) {
  if (!barcode) return null;
  const db = await getDb();
  const rows = await db.getAllAsync(`SELECT * FROM products WHERE barcode = ? LIMIT 1`, [
    String(barcode),
  ]);
  return rows?.[0] || null;
}

export async function enqueueSync(type, payload) {
  const db = await getDb();
  const id =
    global.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await db.runAsync(
    `INSERT INTO sync_queue (_id, type, payload, createdAt) VALUES (?, ?, ?, ?)`,
    [id, String(type), JSON.stringify(payload ?? {}), new Date().toISOString()],
  );
  return id;
}

export async function getSyncQueue({ limit = 20 } = {}) {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT * FROM sync_queue ORDER BY createdAt ASC LIMIT ?`,
    [Number(limit)],
  );
}

// Sales saved on the terminal but not yet on the server, and sales the server
// refused (kept in sync_failed).
export async function getSyncCounts() {
  const db = await getDb();
  const [q] = await db.getAllAsync(`SELECT COUNT(*) AS n FROM sync_queue`);
  const [f] = await db.getAllAsync(`SELECT COUNT(*) AS n FROM sync_failed`);
  return { pending: Number(q?.n ?? 0), rejected: Number(f?.n ?? 0) };
}

// Sales made on this terminal that the server doesn't have yet (queued) or
// refused, as { soldAt, total }, so reports can say what they leave out.
export async function getUnsentSales() {
  const db = await getDb();
  const read = async (table) => {
    const rows = await db.getAllAsync(
      `SELECT payload, createdAt FROM ${table} WHERE type = 'sale:create'`,
    );
    return rows.map((r) => {
      let p = {};
      try {
        p = JSON.parse(r.payload || '{}');
      } catch {
        // unreadable payload: still count it, with no amount
      }
      const total = (Array.isArray(p.items) ? p.items : []).reduce(
        (a, i) => a + Number(i.price || 0) * Number(i.quantity || 0),
        0,
      );
      return { soldAt: p.soldAt || r.createdAt, total };
    });
  };
  return { pending: await read('sync_queue'), refused: await read('sync_failed') };
}

export async function deleteSyncQueueItem(id) {
  const db = await getDb();
  await db.runAsync(`DELETE FROM sync_queue WHERE _id = ?`, [String(id)]);
}

// The server permanently rejected this item (4xx). Park it in sync_failed so it
// stops blocking the queue but is still auditable on the device.
export async function markSyncQueueItemFailed(item, reason) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT OR REPLACE INTO sync_failed (_id, type, payload, createdAt, failedAt, reason)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        String(item._id),
        String(item.type),
        String(item.payload ?? '{}'),
        String(item.createdAt ?? ''),
        new Date().toISOString(),
        reason == null ? null : String(reason),
      ],
    );
    await db.runAsync(`DELETE FROM sync_queue WHERE _id = ?`, [String(item._id)]);
  });
}

export async function getKV(key) {
  const db = await getDb();
  const rows = await db.getAllAsync(`SELECT value FROM kv WHERE key = ? LIMIT 1`, [String(key)]);
  return rows?.[0]?.value ?? null;
}

export async function setKV(key, value) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
    [String(key), value == null ? null : String(value)],
  );
}

export async function getFailedSyncItems({ limit = 50 } = {}) {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT * FROM sync_failed ORDER BY failedAt DESC LIMIT ?`,
    [Number(limit)],
  );
}

