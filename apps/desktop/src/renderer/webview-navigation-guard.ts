type PendingNavigation = { url: string; requested: boolean };

function comparableUrl(url: string): string {
  try { return new URL(url).href; } catch { return url; }
}

export function sameNavigationUrl(left: string, right: string): boolean {
  return comparableUrl(left) === comparableUrl(right);
}

/** Prevent a late completion from an older page from replacing a newer request. */
export function createNavigationGuard() {
  let pending: PendingNavigation | undefined;
  let generation = 0;
  return {
    revision(): number { return generation; },
    isCurrent(revision: number): boolean { return generation === revision; },
    request(url: string): void {
      generation++;
      pending = { url: comparableUrl(url), requested: true };
    },
    start(url: string, main: boolean): void {
      if (!main) return;
      const next = comparableUrl(url);
      if (pending?.requested && pending.url !== next) return;
      generation++;
      pending = { url: next, requested: false };
    },
    redirect(url: string, main: boolean): void {
      if (main && pending && !pending.requested) {
        generation++;
        pending.url = comparableUrl(url);
      }
    },
    commit(url: string): boolean {
      if (pending && pending.url !== comparableUrl(url)) return false;
      pending = undefined;
      return true;
    },
    fail(url: string, main: boolean): void {
      if (main && pending?.url === comparableUrl(url)) pending = undefined;
    }
  };
}

const guards = new WeakMap<object, ReturnType<typeof createNavigationGuard>>();
export function navigationGuardFor(view: object): ReturnType<typeof createNavigationGuard> {
  let guard = guards.get(view);
  if (!guard) {
    guard = createNavigationGuard();
    guards.set(view, guard);
  }
  return guard;
}
