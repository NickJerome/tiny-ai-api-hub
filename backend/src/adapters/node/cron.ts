import cron from 'node-cron';
import { resetDailyQuota } from '../../storage/queries';
import type { Database } from '../../storage/queries';

/**
 * 启动定时任务
 */
export function startCronJobs(getDb: () => Database): void {
  // 每天 UTC 00:00 重置配额
  cron.schedule('0 0 * * *', async () => {
    console.log('Running daily quota reset...');
    try {
      const db = getDb();
      await resetDailyQuota(db);
      console.log('Daily quota reset completed at', new Date().toISOString());
    } catch (err) {
      console.error('Failed to reset daily quota:', err);
    }
  });

  console.log('Cron jobs started');
}
