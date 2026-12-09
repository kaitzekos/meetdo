// Runs the server and the web dev server side by side on any OS, and stops both when either exits.
import { spawn, spawnSync } from 'node:child_process';

const win = process.platform === 'win32';
// On Windows npm runs through a shell, so killing the child alone leaves the server and Vite running.
const kill = (child) =>
  win
    ? spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    : child.kill();

const children = ['@meetdo/server', '@meetdo/web'].map((ws) =>
  spawn('npm', ['run', 'dev', '--workspace', ws], { stdio: 'inherit', shell: win }),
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
