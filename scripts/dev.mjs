// Runs the server and the web dev server side by side on any OS, and stops both when either exits.
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';

const win = process.platform === 'win32';
// On Windows npm runs through a shell, so killing the child alone leaves the server and Vite running.
const kill = (child) =>
  win
    ? spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    : child.kill();

/** True when something already answers on the port. Windows lets two apps listen on one port, so binding alone can't tell. */
const answers = (port, host) =>
  new Promise((resolve) => {
    const s = net.connect({ port, host });
    s.setTimeout(300);
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('timeout', () => (s.destroy(), resolve(false)));
    s.once('error', () => resolve(false));
  });

// Another dev app on 3000 would silently receive every /api call from Vite, so pick the first free port.
let port = Number(process.env.PORT) || 3000;
const wanted = port;
while ((await answers(port, '127.0.0.1')) || (await answers(port, '::1'))) port += 1;
if (port !== wanted)
  console.log(`[dev] Port ${wanted} is used by another app; the meetdo server runs on ${port}.`);

const env = { ...process.env, PORT: String(port), MEETDO_SERVER: `http://127.0.0.1:${port}` };
const children = ['@meetdo/server', '@meetdo/web'].map((ws) =>
  spawn('npm', ['run', 'dev', '--workspace', ws], { stdio: 'inherit', shell: win, env }),
);

let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) kill(child);
  process.exitCode = code;
};

for (const child of children) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
