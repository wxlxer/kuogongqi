// Preserve the browser-facing Host so the loopback backend can reject foreign Origins.
export function localProxy(target: string) {
  return Object.fromEntries(['/api', '/__edge/', '/storage/v1', '/__local/'].map(path => [path, { target, changeOrigin: false }]));
}
