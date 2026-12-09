export interface BotConfig {
  meetdoUrl: string;
  eventId: string;
  ingestToken: string;
  sdkKey: string;
  sdkSecret: string;
  meetingNumber: string;
  passcode: string;
  botName: string;
  /** Email the bot was invited with as a panelist. Zoom requires an email to join webinars. */
  panelistEmail?: string;
  /** tk from the panelist's personal join link, if the webinar uses one. */
  panelistTk?: string;
  zak?: string;
  obfToken?: string;
  /** Meeting SDK for web version loaded from Zoom's CDN. */
  sdkVersion: string;
  /** chromium (bundled), chrome or msedge. Unset: try them in that order. */
  browser?: string;
  headless: boolean;
}

export class ConfigError extends Error {}

const REQUIRED = [
  'MEETDO_URL',
  'EVENT_ID',
  'INGEST_TOKEN',
  'ZOOM_SDK_KEY',
  'ZOOM_SDK_SECRET',
  'ZOOM_MEETING_NUMBER',
] as const;

/** Reads and checks the bot's environment. Throws ConfigError with every problem at once. */
export function loadConfig(env: Record<string, string | undefined>): BotConfig {
  const get = (k: string) => env[k]?.trim() || undefined;
  const problems = REQUIRED.filter((k) => !get(k)).map((k) => `${k} is required`);
  const meetingNumber = (get('ZOOM_MEETING_NUMBER') ?? '').replace(/[\s-]/g, '');
  if (meetingNumber && !/^\d{9,12}$/.test(meetingNumber))
    problems.push('ZOOM_MEETING_NUMBER must be the 9-12 digit meeting or webinar ID');
  const meetdoUrl = (get('MEETDO_URL') ?? '').replace(/\/+$/, '');
  if (meetdoUrl && !/^https?:\/\/[^/]+/.test(meetdoUrl))
    problems.push('MEETDO_URL must start with http:// or https://');
  if (get('ZOOM_ZAK') && get('ZOOM_OBF_TOKEN'))
    problems.push('Set ZOOM_ZAK or ZOOM_OBF_TOKEN, not both');
  const browser = get('ZOOM_BOT_BROWSER');
  if (browser && !['chromium', 'chrome', 'msedge'].includes(browser))
    problems.push('ZOOM_BOT_BROWSER must be chromium, chrome or msedge');
  if (problems.length) throw new ConfigError(problems.join('\n'));
  return {
    meetdoUrl,
    eventId: get('EVENT_ID')!,
    ingestToken: get('INGEST_TOKEN')!,
    sdkKey: get('ZOOM_SDK_KEY')!,
    sdkSecret: get('ZOOM_SDK_SECRET')!,
    meetingNumber,
    passcode: env.ZOOM_PASSCODE ?? '',
    botName: get('ZOOM_BOT_NAME') ?? 'meetdo chat',
    panelistEmail: get('ZOOM_PANELIST_EMAIL'),
    panelistTk: get('ZOOM_PANELIST_TK'),
    zak: get('ZOOM_ZAK'),
    obfToken: get('ZOOM_OBF_TOKEN'),
    sdkVersion: get('ZOOM_SDK_VERSION') ?? '6.10.5',
    browser,
    headless: get('ZOOM_BOT_HEADLESS') !== 'false',
  };
}
