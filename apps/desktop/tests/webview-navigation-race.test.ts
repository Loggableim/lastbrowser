import { describe, expect, it } from 'vitest';
import { createNavigationGuard, sameNavigationUrl } from '../src/renderer/webview-navigation-guard.js';

describe('webview navigation guard', () => {
  it('ignores a previous page completion after a new address was requested', () => {
    const guard = createNavigationGuard();
    guard.request('http://127.0.0.1:8123/download');
    guard.start('http://127.0.0.1:8123/download', true);
    expect(guard.commit('https://example.com/')).toBe(false);
    expect(guard.commit('http://127.0.0.1:8123/download')).toBe(true);
  });

  it('invalidates an already queued page update when a newer navigation is requested', () => {
    const guard = createNavigationGuard();
    guard.start('https://old.example/', true);
    expect(guard.commit('https://old.example/')).toBe(true);
    const oldRevision = guard.revision();
    guard.request('https://new.example/');
    expect(guard.isCurrent(oldRevision)).toBe(false);
  });

  it('recognizes equivalent normalized addresses when checking whether navigation changes', () => {
    expect(sameNavigationUrl('https://example.com', 'https://example.com/')).toBe(true);
    expect(sameNavigationUrl('https://example.com/a', 'https://example.com/b')).toBe(false);
  });

  it('accepts a server redirect and later ordinary navigations', () => {
    const guard = createNavigationGuard();
    guard.request('https://example.com');
    guard.start('https://example.com/', true);
    guard.redirect('https://example.org/landing', true);
    expect(guard.commit('https://example.org/landing')).toBe(true);
    guard.start('https://elsewhere.test/', true);
    expect(guard.commit('https://elsewhere.test/')).toBe(true);
  });

  it('does not let child-frame navigation replace the pending main frame', () => {
    const guard = createNavigationGuard();
    guard.request('https://example.org/');
    guard.start('https://example.org/', true);
    guard.start('https://child.example/', false);
    guard.redirect('https://other.example/', false);
    expect(guard.commit('https://example.org/')).toBe(true);
  });

  it('clears a failed navigation only when the failure belongs to it', () => {
    const guard = createNavigationGuard();
    guard.request('https://new.example/');
    guard.start('https://new.example/', true);
    guard.fail('https://old.example/', true);
    expect(guard.commit('https://old.example/')).toBe(false);
    guard.fail('https://new.example/', true);
    expect(guard.commit('https://old.example/')).toBe(true);
  });
});
