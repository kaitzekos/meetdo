import { describe, expect, it } from 'vitest';
import { publicUrlProblem } from './publicUrl';

describe('publicUrlProblem', () => {
  it('accepts a public https address', () => {
    expect(publicUrlProblem('https://meetdo.example.com')).toBeNull();
    expect(publicUrlProblem('https://abc-def.trycloudflare.com')).toBeNull();
  });

  it('explains missing, local, private and plain http addresses', () => {
    expect(publicUrlProblem(null)).toMatch(/no public address/);
    expect(publicUrlProblem('http://localhost:3000')).toMatch(
      /localhost only works on this computer/,
    );
    expect(publicUrlProblem('https://127.0.0.1')).toMatch(/cannot reach/);
    expect(publicUrlProblem('https://192.168.1.20:3000')).toMatch(/cannot reach/);
    expect(publicUrlProblem('https://[::1]:3000')).toMatch(/cannot reach/);
    expect(publicUrlProblem('http://meetdo.example.com')).toMatch(/not https/);
    expect(publicUrlProblem('nonsense')).toMatch(/not a valid address/);
  });
});
