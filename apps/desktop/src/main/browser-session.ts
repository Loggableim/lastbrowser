export function attachGuestSession<T>(contents: { getType(): string; session: T }, attach: (session: T) => void): void {
  if (contents.getType() === 'webview') attach(contents.session);
}
export function isPrivateBrowserSession(session: { storagePath: string | null }): boolean {
  return session.storagePath === null;
}
