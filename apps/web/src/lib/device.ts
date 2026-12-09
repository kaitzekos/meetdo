const KEY = 'meetdo:device';

/** A random id per browser so repeat votes from one phone count once. Not an identity. */
export function deviceId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}
