import { isShellSafeFavicon } from './tabs.js';

const MAX_FAVICON_BYTES = 100 * 1024;

type GuestWebview = {
  executeJavaScript?: (code: string, userGesture?: boolean) => Promise<unknown>;
};

/**
 * Convert a page favicon into shell-safe local image data using the guest
 * webview's own session (same partition / incognito boundary as the tab).
 * Remote http(s) URLs are never fetched by the shell session.
 */
export async function resolveGuestFaviconDataUrl(
  view: GuestWebview | null | undefined,
  favicon: string | undefined | null
): Promise<string | null> {
  if (!favicon || typeof favicon !== 'string') return null;
  const value = favicon.trim();
  if (!value) return null;
  if (isShellSafeFavicon(value)) return value;
  if (!/^https?:\/\//i.test(value)) return null;
  if (!view || typeof view.executeJavaScript !== 'function') return null;

  try {
    const result = await view.executeJavaScript(
      `(() => {
        const maxBytes = ${MAX_FAVICON_BYTES};
        const url = ${JSON.stringify(value)};
        return fetch(url, { credentials: 'include', cache: 'force-cache', redirect: 'follow' })
          .then((response) => {
            if (!response.ok) throw new Error('favicon fetch failed');
            const length = Number(response.headers.get('content-length') || '0');
            if (length > maxBytes) throw new Error('favicon too large');
            return response.blob();
          })
          .then((blob) => {
            if (!blob || blob.size <= 0 || blob.size > maxBytes) throw new Error('favicon too large');
            if (blob.type && !String(blob.type).startsWith('image/')) throw new Error('not an image');
            return new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
              reader.onerror = () => reject(reader.error || new Error('favicon read failed'));
              reader.readAsDataURL(blob);
            });
          })
          .catch(() => null);
      })()`,
      false
    );
    return typeof result === 'string' && isShellSafeFavicon(result) ? result : null;
  } catch {
    return null;
  }
}
