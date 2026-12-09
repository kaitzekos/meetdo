/** What the browser page needs to join. The signature is made in Node; the SDK secret never reaches the page. */
export interface JoinParams {
  sdkVersion: string;
  signature: string;
  meetingNumber: string;
  password: string;
  userName: string;
  userEmail?: string;
  tk?: string;
  zak?: string;
  obfToken?: string;
}

/**
 * Local page that loads the Meeting SDK for web (Component View) from Zoom's CDN, joins, and reports back
 * through two functions the bot exposes with Playwright: meetdoChat(payload) and meetdoStatus(kind, detail).
 */
export function renderPage(p: JoinParams): string {
  const v = encodeURIComponent(p.sdkVersion);
  const cdn = `https://source.zoom.us/${v}`;
  // Safe inside <script>: no "</script>" or "<!--" can survive this.
  const json = JSON.stringify(p).replace(/</g, '\\u003c');
  const vendor = ['react', 'react-dom', 'redux', 'redux-thunk', 'lodash']
    .map((n) => `<script src="${cdn}/lib/vendor/${n}.min.js"></script>`)
    .join('\n');
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>meetdo meeting bot</title>
${vendor}
<script src="${cdn}/zoom-meeting-embedded-${v}.min.js"></script>
</head><body><div id="zoom"></div>
<script>
const p = ${json};
const status = (kind, detail) => window.meetdoStatus(kind, typeof detail === 'string' ? detail : JSON.stringify(detail ?? null));
window.addEventListener('error', (e) => status('page-error', String(e.message)));
if (typeof ZoomMtgEmbedded === 'undefined') {
  status('fatal', 'Could not load the Zoom Meeting SDK ' + p.sdkVersion + ' from source.zoom.us');
} else {
  const client = ZoomMtgEmbedded.createClient();
  client
    .init({ zoomAppRoot: document.getElementById('zoom'), language: 'en-US', patchJsMedia: true, leaveOnPageUnload: true })
    .then(() => {
      // Listeners can only be added after init.
      client.on('chat-on-message', (m) => window.meetdoChat(m));
      client.on('connection-change', (c) => status('connection', c && c.state));
      // Only pass the optional tokens that are set (JSON already dropped the undefined ones).
      const { sdkVersion, ...args } = p;
      return client.join(args);
    })
    .then(() => {
      const me = client.getCurrentUser();
      status('joined', { userId: me && me.userId, userRole: me && me.userRole });
    })
    .catch((e) => status('join-failed', e));
}
</script></body></html>`;
}
