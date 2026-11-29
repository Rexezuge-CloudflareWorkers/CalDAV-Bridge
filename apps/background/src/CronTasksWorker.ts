import { AbstractDurableObjectWorker } from '@rexezuge/runtime';
import { DatabaseCleanupTask } from '@caldav-bridge/background/scheduled';

const CRON_TASKS_RUN_PATH = '/run';

/**
 * How long an in-flight run may hold the `already_running` guard.
 *
 * The guard is in-memory, so a cleanup whose D1 call never settles would make
 * every later trigger answer 202 until the Durable Object is evicted, and the
 * cleanup would silently stop. A run older than this is treated as wedged: it is
 * logged and a new run is allowed. Fifteen minutes, the same value and semantics
 * as AWS-AccessBridge's `CronTasksWorker`, pending the kit's cron Durable Object.
 * Against this repo's daily cron it is far shorter than one tick, so the next
 * scheduled run after a wedged one always starts fresh.
 */
const MAX_RUN_AGE_MS = 15 * 60 * 1000;

interface ActiveRun {
  promise: Promise<void>;
  startedAt: number;
}

interface CronTasksRunRequest {
  cron?: unknown;
  scheduledTime?: unknown;
}

class CronTasksWorker extends AbstractDurableObjectWorker {
  protected currentRun: ActiveRun | undefined;

  protected async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== CRON_TASKS_RUN_PATH) return Response.json({ error: 'Not Found' }, { status: 404 });
    if (request.method !== 'POST') return Response.json({ error: 'Method Not Allowed' }, { status: 405, headers: { Allow: 'POST' } });
    if (this.currentRun) {
      const ageMs = Date.now() - this.currentRun.startedAt;
      if (ageMs < MAX_RUN_AGE_MS) return Response.json({ status: 'already_running' }, { status: 202 });
      // The old promise is abandoned, not cancelled: nothing can cancel a hung
      // await. Its `finally` below compares identity, so when (if) it settles it
      // cannot clear the guard of the run that replaced it.
      console.warn('Expiring a cron run that outlived the maximum age; starting a new one:', { ageMs, maxAgeMs: MAX_RUN_AGE_MS });
      this.currentRun = undefined;
    }

    const run: ActiveRun = { promise: this.runScheduledTaskRequest(request), startedAt: Date.now() };
    this.currentRun = run;
    try {
      await run.promise;
      return Response.json({ status: 'completed' });
    } catch (error) {
      console.error('Cron task run failed:', error);
      return Response.json({ status: 'failed' }, { status: 500 });
    } finally {
      if (this.currentRun === run) this.currentRun = undefined;
    }
  }

  protected async runScheduledTaskRequest(request: Request): Promise<void> {
    await this.runScheduledTasks(await this.createScheduledController(request));
  }

  protected async createScheduledController(request: Request): Promise<ScheduledController> {
    const payload = await this.readRunRequest(request);
    return {
      cron: typeof payload.cron === 'string' ? payload.cron : '',
      scheduledTime: typeof payload.scheduledTime === 'number' ? payload.scheduledTime : Date.now(),
      noRetry: (): void => undefined,
    };
  }

  protected async readRunRequest(request: Request): Promise<CronTasksRunRequest> {
    try {
      return (await request.json()) as CronTasksRunRequest;
    } catch {
      return {};
    }
  }

  protected async runScheduledTasks(event: ScheduledController): Promise<void> {
    const ctx: ExecutionContext = this.createExecutionContext();
    await Promise.all([new DatabaseCleanupTask().handle(event, this.env, ctx)]);
  }
}

export { CronTasksWorker, MAX_RUN_AGE_MS };
