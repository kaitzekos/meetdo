const KEY = 'meetdo:device';

/** crypto.randomUUID only exists on HTTPS and localhost; a self-hosted server on plain http over Wi-Fi has neither. */
const randomId = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** A random id per browser so repeat votes from one phone count once. Not an identity. */
export function deviceId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = randomId();
    localStorage.setItem(KEY, id);
  }
  return id;
}
