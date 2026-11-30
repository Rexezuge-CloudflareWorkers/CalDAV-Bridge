import { CronTasksDurableObject, TaskRegistry } from '@rexezuge/runtime';
import { DatabaseCleanupTask } from '@caldav-bridge/background/scheduled';

/**
 * The cron Durable Object: the kit owns the `/run` contract, the in-flight guard with its 15-minute expiry and the phase
 * loop; this repo owns the one task it runs.
 *
 * The class keeps its name because it is the deployed Durable Object class (wrangler migrations `v2` created it as
 * `CronTasksWorker`), so adopting the kit's base class needs no migration. A failed run answers 500 `{ status: 'failed' }`.
 */
class CronTasksWorker extends CronTasksDurableObject<Env> {
  protected createRegistry(): TaskRegistry {
    return new TaskRegistry().register(1, new DatabaseCleanupTask());
  }
}

export { CronTasksWorker };
