import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { databaseCleanupHandle } = vi.hoisted(() => ({
  databaseCleanupHandle: vi.fn(),
}));

vi.mock('@caldav-bridge/background/scheduled', () => ({
  DatabaseCleanupTask: class {
    handle = databaseCleanupHandle;
  },
}));

import { CronTasksWorker, MAX_RUN_AGE_MS } from '@caldav-bridge/background/CronTasksWorker';

describe('CronTasksWorker', () => {
  beforeEach(() => {
    databaseCleanupHandle.mockReset();
    databaseCleanupHandle.mockResolvedValue(undefined);
  });

  it('runs database cleanup for scheduled requests', async () => {
    const env = {} as Env;
    const worker = new CronTasksWorker(fakeDurableObjectState(), env);

    const response = await worker.fetch(runRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'completed' });
    expect(databaseCleanupHandle).toHaveBeenCalledOnce();
    const scheduledEvent = databaseCleanupHandle.mock.calls[0][0] as ScheduledController;
    expect(scheduledEvent.cron).toBe('0 4 * * *');
    expect(scheduledEvent.scheduledTime).toBe(123456);
    expect(databaseCleanupHandle.mock.calls[0][1]).toBe(env);
  });

  it('returns accepted when a cleanup run is already active', async () => {
    let resolveFirstRun: () => void = () => undefined;
    databaseCleanupHandle.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveFirstRun = resolve;
      }),
    );
    const worker = new CronTasksWorker(fakeDurableObjectState(), {} as Env);
    const firstResponse = worker.fetch(runRequest());
    await Promise.resolve();
    await Promise.resolve();

    const secondResponse = await worker.fetch(runRequest());

    expect(secondResponse.status).toBe(202);
    await expect(secondResponse.json()).resolves.toEqual({ status: 'already_running' });
    resolveFirstRun();
    await expect(firstResponse).resolves.toHaveProperty('status', 200);
  });

  it('runs with defaults when the run body is missing or unreadable', async () => {
    const worker = new CronTasksWorker(fakeDurableObjectState(), {} as Env);

    // The scheduled handler always sends a JSON body, but a torn or absent one
    // must not stop the cleanup: the run matters more than its metadata.
    const response = await worker.fetch(new Request('https://cron-tasks.internal/run', { method: 'POST' }));

    expect(response.status).toBe(200);
    const scheduledEvent = databaseCleanupHandle.mock.calls[0][0] as ScheduledController;
    expect(scheduledEvent.cron).toBe('');
    expect(typeof scheduledEvent.scheduledTime).toBe('number');
    // The controller the task receives implements the platform contract, so a
    // task that asks the platform not to retry can be honoured.
    expect(() => scheduledEvent.noRetry()).not.toThrow();
  });

  it('reports a failed run rather than a completed one', async () => {
    // The kit's scheduled task rethrows a failure, so it reaches this worker's
    // catch: a cleanup that could not run is never reported as completed.
    databaseCleanupHandle.mockRejectedValue(new Error('D1 unavailable'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const worker = new CronTasksWorker(fakeDurableObjectState(), {} as Env);

    const response = await worker.fetch(runRequest());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ status: 'failed' });
    consoleError.mockRestore();
  });

  describe('stale run expiry', () => {
    const START = 1_778_200_000_000;

    // A cleanup whose D1 call never settles; the clock is faked (Date only) so
    // the run's age is set rather than waited for.
    async function startWedgedRun(worker: CronTasksWorker): Promise<void> {
      databaseCleanupHandle.mockReturnValueOnce(new Promise<void>(() => undefined));
      void worker.fetch(runRequest());
      await vi.waitFor(() => expect(databaseCleanupHandle).toHaveBeenCalledOnce());
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(START);
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('still blocks a run younger than the maximum age', async () => {
      const worker = new CronTasksWorker(fakeDurableObjectState(), {} as Env);
      await startWedgedRun(worker);

      vi.setSystemTime(START + MAX_RUN_AGE_MS - 1);
      const response = await worker.fetch(runRequest());

      expect(response.status).toBe(202);
      await expect(response.json()).resolves.toEqual({ status: 'already_running' });
    });

    it('expires a wedged run older than the maximum age and starts a new one', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const worker = new CronTasksWorker(fakeDurableObjectState(), {} as Env);
      await startWedgedRun(worker);

      vi.setSystemTime(START + MAX_RUN_AGE_MS);
      const response = await worker.fetch(runRequest());

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ status: 'completed' });
      expect(databaseCleanupHandle).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Expiring a cron run'), expect.anything());

      // The replacement released the guard; the still-hung run does not hold it.
      const next = await worker.fetch(runRequest());
      await expect(next.json()).resolves.toEqual({ status: 'completed' });
    });
  });

  it('rejects unsupported routes and methods', async () => {
    const worker = new CronTasksWorker(fakeDurableObjectState(), {} as Env);

    const missing = await worker.fetch(new Request('https://cron-tasks.internal/missing', { method: 'POST' }));
    const method = await worker.fetch(new Request('https://cron-tasks.internal/run', { method: 'GET' }));

    expect(missing.status).toBe(404);
    expect(method.status).toBe(405);
    expect(method.headers.get('Allow')).toBe('POST');
  });
});

function runRequest(): Request {
  return new Request('https://cron-tasks.internal/run', {
    method: 'POST',
    body: JSON.stringify({ cron: '0 4 * * *', scheduledTime: 123456 }),
  });
}

function fakeDurableObjectState(): DurableObjectState {
  return { waitUntil: vi.fn() } as unknown as DurableObjectState;
}
