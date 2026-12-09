import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { releaseAsset } from './cloudflared';
import { ShareTunnel, type ShareState } from './tunnel';

/** A stand-in for the cloudflared process that the test drives by hand. */
function fakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdout: PassThrough;
    stderr: PassThrough;
    kill: () => boolean;
    killed: boolean;
  };
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    setImmediate(() => child.emit('exit', null, 'SIGTERM'));
    return true;
  };
  return child;
}

function setup(timeoutMs = 2000) {
  const child = fakeChild();
  const calls: string[][] = [];
  const changes: ShareState[] = [];
  const tunnel = new ShareTunnel({
    port: 3000,
    findBinary: async () => '/bin/cloudflared',
    spawnImpl: (bin, args) => {
      calls.push([bin, ...args]);
      return child as unknown as ChildProcess;
    },
    timeoutMs,
    onChange: (s) => changes.push(s),
  });
  const say = (line: string) => child.stderr.write(`${line}\n`);
  return { tunnel, child, calls, changes, say };
}

describe('ShareTunnel', () => {
  it('turns on once cloudflared prints the address and connects', async () => {
    const { tunnel, calls, say } = setup();
    const started = tunnel.start();
    await new Promise((r) => setImmediate(r));
    expect(tunnel.state.status).toBe('starting');
    say('INF |  https://quiet-river-bright-owl.trycloudflare.com  |');
    expect(tunnel.url).toBeNull();
    say('INF Registered tunnel connection connIndex=0 location=ams01 protocol=quic');
    expect(await started).toEqual({
      status: 'on',
      url: 'https://quiet-river-bright-owl.trycloudflare.com',
      error: null,
    });
    expect(tunnel.url).toBe('https://quiet-river-bright-owl.trycloudflare.com');
    expect(calls[0]).toEqual([
      '/bin/cloudflared',
      'tunnel',
      '--no-autoupdate',
      '--url',
      'http://127.0.0.1:3000',
    ]);
  });

  it('starts only one cloudflared when asked twice', async () => {
    const { tunnel, calls, say } = setup();
    const a = tunnel.start();
    const b = tunnel.start();
    await new Promise((r) => setImmediate(r));
    say('https://a-b.trycloudflare.com');
    say('Registered tunnel connection');
    expect(await a).toEqual(await b);
    expect(calls).toHaveLength(1);
  });

  it('explains when cloudflared cannot be found or downloaded', async () => {
    const tunnel = new ShareTunnel({
      port: 3000,
      findBinary: async () => {
        throw new Error('Could not download cloudflared from GitHub (HTTP 503).');
      },
    });
    expect(await tunnel.start()).toEqual({
      status: 'error',
      url: null,
      error: 'Could not download cloudflared from GitHub (HTTP 503).',
    });
  });

  it('gives up when Cloudflare does not answer in time', async () => {
    const { tunnel, child } = setup(30);
    const state = await tunnel.start();
    expect(state.status).toBe('error');
    expect(state.error).toMatch(/did not answer in time/);
    expect(child.killed).toBe(true);
  });

  it('reports a cloudflared that quits before the address is ready', async () => {
    const { tunnel, child } = setup();
    const started = tunnel.start();
    await new Promise((r) => setImmediate(r));
    child.emit('exit', 1, null);
    expect((await started).error).toMatch(/stopped before the address was ready/);
  });

  it('stops cleanly, also while starting', async () => {
    const { tunnel, child } = setup();
    const started = tunnel.start();
    await new Promise((r) => setImmediate(r));
    expect(tunnel.stop()).toEqual({ status: 'off', url: null, error: null });
    expect(await started).toEqual({ status: 'off', url: null, error: null });
    expect(child.killed).toBe(true);
  });

  it('says so when a running tunnel drops', async () => {
    const { tunnel, child, say } = setup();
    const started = tunnel.start();
    await new Promise((r) => setImmediate(r));
    say('https://a-b.trycloudflare.com');
    say('Registered tunnel connection');
    await started;
    child.emit('exit', 1, null);
    expect(tunnel.state.status).toBe('error');
    expect(tunnel.state.error).toMatch(/stopped working/);
    expect(tunnel.url).toBeNull();
  });
});

describe('releaseAsset', () => {
  it('picks the official cloudflared download for each computer', () => {
    expect(releaseAsset('win32', 'x64')).toBe('cloudflared-windows-amd64.exe');
    expect(releaseAsset('linux', 'x64')).toBe('cloudflared-linux-amd64');
    expect(releaseAsset('linux', 'arm64')).toBe('cloudflared-linux-arm64');
    expect(releaseAsset('darwin', 'arm64')).toBe('cloudflared-darwin-arm64.tgz');
    expect(releaseAsset('win32', 'arm64')).toBeNull();
    expect(releaseAsset('freebsd', 'x64')).toBeNull();
  });
});
