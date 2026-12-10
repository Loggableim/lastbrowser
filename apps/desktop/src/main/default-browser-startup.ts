export function registerStartupWebProtocols(app: { isDefaultProtocolClient(scheme: string): boolean; setAsDefaultProtocolClient(scheme: string): boolean }, platform: NodeJS.Platform): void {
  if (platform === 'darwin') return;
  for (const scheme of ['http', 'https']) {
    if (!app.isDefaultProtocolClient(scheme)) app.setAsDefaultProtocolClient(scheme);
  }
}
