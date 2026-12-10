/** Keep a user's in-progress address intact, but always show a newly selected tab. */
export function shouldSyncAddress(focused: boolean, previousTab: string, nextTab: string): boolean {
  return !focused || previousTab !== nextTab;
}
