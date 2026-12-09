import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const RELEASES = 'https://github.com/cloudflare/cloudflared/releases/latest/download';

/** The cloudflared release file for this computer, or null when Cloudflare does not publish one. */
export function releaseAsset(
  platform: string = process.platform,
  arch: string = process.arch,
): string | null {
  const cpu = arch === 'x64' ? 'amd64' : arch === 'arm64' ? 'arm64' : null;
  if (!cpu) return null;
  if (platform === 'win32') return cpu === 'amd64' ? 'cloudflared-windows-amd64.exe' : null;
  if (platform === 'linux') return `cloudflared-linux-${cpu}`;
  if (platform === 'darwin') return `cloudflared-darwin-${cpu}.tgz`;
  return null;
}

function works(bin: string): boolean {
  const r = spawnSync(bin, ['--version'], { stdio: 'ignore', timeout: 10_000, windowsHide: true });
  return r.status === 0;
}

/**
 * Finds Cloudflare's tunnel program: CLOUDFLARED_PATH, then one on the PATH (the Docker image ships it), then a copy
 * meetdo downloaded earlier into the data folder. Downloads the official release from GitHub when there is none.
 */
export async function findCloudflared(
  dataDir: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const fromEnv = process.env.CLOUDFLARED_PATH;
  if (fromEnv) {
    if (works(fromEnv)) return fromEnv;
    throw new Error(`CLOUDFLARED_PATH is set to ${fromEnv}, but that program does not run.`);
  }
  if (works('cloudflared')) return 'cloudflared';

  const exe = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  const binDir = path.join(dataDir, 'bin');
  const local = path.join(binDir, exe);
  if (existsSync(local) && works(local)) return local;

  const asset = releaseAsset();
  if (!asset)
    throw new Error(
      `Cloudflare does not publish cloudflared for ${process.platform} ${process.arch}. Install it yourself and set CLOUDFLARED_PATH.`,
    );

  mkdirSync(binDir, { recursive: true });
  const res = await fetchImpl(`${RELEASES}/${asset}`);
  if (!res.ok)
    throw new Error(
      `Could not download cloudflared from GitHub (HTTP ${res.status}). Check the internet connection.`,
    );
  const bytes = Buffer.from(await res.arrayBuffer());

  if (asset.endsWith('.tgz')) {
    const archive = path.join(binDir, asset);
    writeFileSync(archive, bytes);
    const r = spawnSync('tar', ['-xzf', archive, '-C', binDir], { stdio: 'ignore' });
    rmSync(archive, { force: true });
    if (r.status !== 0) throw new Error('Could not unpack cloudflared.');
  } else {
    const partial = `${local}.download`;
    writeFileSync(partial, bytes);
    renameSync(partial, local);
  }
  if (process.platform !== 'win32') chmodSync(local, 0o755);
  if (!works(local))
    throw new Error('cloudflared was downloaded but does not run on this computer.');
  return local;
}
