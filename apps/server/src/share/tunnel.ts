import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';

export type ShareStatus = 'off' | 'starting' | 'on' | 'error';

export interface ShareState {
  status: ShareStatus;
  /** The public https address while sharing, such as https://some-words.trycloudflare.com. */
  url: string | null;
  error: string | null;
}

export interface ShareTunnelOptions {
  /** The port this server listens on. */
  port: number;
  /** Finds or downloads the cloudflared program and returns its path. */
  findBinary: () => Promise<string>;
  spawnImpl?: (bin: string, args: string[]) => ChildProcess;
  /** How long to wait for Cloudflare before giving up. */
  timeoutMs?: number;
  onChange?: (state: ShareState) => void;
}

const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;
const CONNECTED_RE = /Registered tunnel connection/i;

/**
 * A Cloudflare quick tunnel: a free public https address for this server, with no account and no open ports. The
 * address changes every time sharing starts, and it lasts until sharing stops or meetdo exits.
 */
export class ShareTunnel {
  private child: ChildProcess | null = null;
  private starting: Promise<ShareState> | null = null;
  state: ShareState = { status: 'off', url: null, error: null };

  constructor(private readonly opts: ShareTunnelOptions) {}

  get url(): string | null {
    return this.state.status === 'on' ? this.state.url : null;
  }

  private set(state: ShareState) {
    this.state = state;
    this.opts.onChange?.(state);
  }

  start(): Promise<ShareState> {
    if (this.state.status === 'on') return Promise.resolve(this.state);
    this.starting ??= this.launch().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async launch(): Promise<ShareState> {
    this.set({ status: 'starting', url: null, error: null });
    let bin: string;
    try {
      bin = await this.opts.findBinary();
    } catch (err) {
      this.set({ status: 'error', url: null, error: (err as Error).message });
      return this.state;
    }
    // Stopped while cloudflared was being found or downloaded.
    if (this.state.status !== 'starting') return this.state;

    const args = ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${this.opts.port}`];
    const child = (this.opts.spawnImpl ?? ((b, a) => spawn(b, a, { windowsHide: true })))(
      bin,
      args,
    );
    this.child = child;

    return new Promise<ShareState>((resolve) => {
      let url: string | null = null;
      let connected = false;
      let settled = false;
      const finish = (state: ShareState) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.set(state);
        resolve(state);
      };
      const timer = setTimeout(() => {
        child.kill();
        finish({
          status: 'error',
          url: null,
          error: 'Cloudflare did not answer in time. Check the internet connection and try again.',
        });
      }, this.opts.timeoutMs ?? 60_000);

      const read = (line: string) => {
        url ??= line.match(URL_RE)?.[0] ?? null;
        if (CONNECTED_RE.test(line)) connected = true;
        if (url && connected) finish({ status: 'on', url, error: null });
      };
      for (const stream of [child.stdout, child.stderr])
        if (stream) createInterface({ input: stream }).on('line', read);

      child.on('error', (err) =>
        finish({
          status: 'error',
          url: null,
          error: `Could not start cloudflared: ${err.message}`,
        }),
      );
      child.on('exit', () => {
        const stoppedByHost = this.child !== child;
        if (!stoppedByHost) this.child = null;
        if (!settled && stoppedByHost) finish(this.state);
        else if (!settled)
          finish({
            status: 'error',
            url: null,
            error: 'cloudflared stopped before the address was ready. Try again.',
          });
        // Sharing ended on its own after it was running (network loss, cloudflared crash).
        else if (this.state.status === 'on' && this.state.url === url)
          this.set({
            status: 'error',
            url: null,
            error: 'The public address stopped working. Share again to get a new one.',
          });
      });
    });
  }

  stop(): ShareState {
    const child = this.child;
    this.child = null;
    child?.kill();
    this.set({ status: 'off', url: null, error: null });
    return this.state;
  }
}
