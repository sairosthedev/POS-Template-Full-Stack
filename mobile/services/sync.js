import { api } from './api';
import { deleteSyncQueueItem, getSyncCounts, getSyncQueue, markSyncQueueItemFailed } from './db';

// Answers that mean "try again later", not "this sale is wrong": the sign-in
// expired (it uploads after the cashier signs in again), a timeout, rate limit.
const RETRY_LATER = new Set([401, 408, 429]);

export async function runSyncOnce() {
  const queue = await getSyncQueue({ limit: 25 });

  let processed = 0;
  let failed = 0;

  for (const item of queue || []) {
    if (item.type !== 'sale:create') {
      // Unknown type: keep it (or you can drop it if desired)
      continue;
    }

    const payload = JSON.parse(item.payload || '{}');
    try {
      // Payloads carry a clientSaleId, so the backend ignores retries of a sale
      // it has already recorded.
      await api.post('/api/sales', payload);
      await deleteSyncQueueItem(item._id);
      processed += 1;
    } catch (err) {
      const status = err?.response?.status;
      if (status >= 400 && status < 500 && !RETRY_LATER.has(status)) {
        // Permanently rejected (e.g. stock ran out while offline). Park it so it
        // can't block the rest of the queue forever.
        const reason = err?.response?.data?.message || `HTTP ${status}`;
        await markSyncQueueItemFailed(item, reason);
        failed += 1;
        continue;
      }
      // Offline, server error or expired sign-in: keep everything queued and
      // retry the whole batch on the next sync.
      break;
    }
  }

  const counts = await getSyncCounts();
  return { processed, failed, ...counts };
}
