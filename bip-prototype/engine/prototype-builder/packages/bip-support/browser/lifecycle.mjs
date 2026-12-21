// Only the one-shot acceptance runner owns a BrowserServer. Page evidence and
// context artifacts must be complete before shortening a stalled process shutdown.
export const BROWSER_SHUTDOWN_GRACE_MS = 1000;

function ownedProcess(server) {
  const child = server.process();
  if (!child || !Number.isSafeInteger(child.pid) || child.pid <= 0) {
    throw Object.assign(new Error('No owned browser process is available for cleanup'), { code: 'BROWSER_PROCESS_NOT_OWNED' });
  }
  return child;
}
const exited = child => child.exitCode != null || child.signalCode != null;
const errorObject = error => error instanceof Error ? error : new Error('Browser cleanup rejected: ' + String(error), { cause: error });

// Error recovery is a separate path: it can never turn a failed run into PASS.
export async function terminateOwnedBrowserServer(server) {
  const child = ownedProcess(server);
  const started = Date.now();
  await server.kill();
  if (!exited(child)) {
    throw Object.assign(new Error('Browser termination did not confirm process exit'), { code: 'BROWSER_PROCESS_STILL_RUNNING' });
  }
  return { strategy: 'terminate-after-error', elapsedMs: Date.now() - started,
    processId: child.pid, processExited: true, exitCode: child.exitCode, signal: child.signalCode };
}

export async function closeOwnedBrowserServer(browser, server, { graceMs = BROWSER_SHUTDOWN_GRACE_MS } = {}) {
  if (!Number.isSafeInteger(graceMs) || graceMs <= 0) throw new Error('Invalid browser shutdown grace period');
  if (browser.contexts().length !== 0) {
    throw Object.assign(new Error('Browser contexts must finish closing before process cleanup'), { code: 'BROWSER_CONTEXTS_STILL_OPEN' });
  }
  const child = ownedProcess(server);
  const started = Date.now();
  let timer;
  let terminationRequested = false;
  const evidence = () => ({
    strategy: terminationRequested ? 'graceful-then-terminate' : 'graceful',
    graceMs, elapsedMs: Date.now() - started, terminationRequested,
    contextsBeforeCleanup: 0, processId: child.pid, processExited: exited(child),
    exitCode: child.exitCode, signal: child.signalCode,
  });
  // Keep rejection observed even if the timeout wins. A failed graceful close
  // is still a failure after resource cleanup, never a passing browser verdict.
  const graceful = Promise.resolve().then(() => server.close())
    .then(() => ({ closed: true }), error => ({ error }));
  try {
    const first = await Promise.race([
      graceful,
      new Promise(resolve => { timer = setTimeout(() => resolve({ timedOut: true }), graceMs); }),
    ]);
    clearTimeout(timer);
    if ((first.timedOut || Object.hasOwn(first, 'error')) && !exited(child)) {
      // This public handle owns exactly the launched headless process group.
      // kill() waits for process exit and Playwright's temporary-file cleanup attempt.
      terminationRequested = true;
      await server.kill();
    }
    const completed = await graceful;
    if (Object.hasOwn(completed, 'error')) throw completed.error;
    if (!exited(child)) {
      throw Object.assign(new Error('Browser shutdown did not confirm process exit'), { code: 'BROWSER_PROCESS_STILL_RUNNING' });
    }
    return evidence();
  } catch (error) {
    throw Object.assign(errorObject(error), { browserCleanup: evidence() });
  } finally {
    clearTimeout(timer);
  }
}
