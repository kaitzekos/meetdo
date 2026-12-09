import { describe, expect, it } from 'vitest';
import { missingConnectorFields } from './chat';

describe('missingConnectorFields', () => {
  it('lists every empty required field', () => {
    expect(missingConnectorFields('discord', {})).toEqual([['botToken'], ['channelId']]);
    expect(missingConnectorFields('discord', { botToken: 'x', channelId: '  ' })).toEqual([
      ['channelId'],
    ]);
  });

  it('accepts any one field of a group', () => {
    expect(missingConnectorFields('youtube', { videoId: 'abc', oauthToken: 't' })).toEqual([]);
    expect(missingConnectorFields('youtube', { liveChatId: 'c' })).toEqual([
      ['apiKey', 'oauthToken'],
    ]);
  });

  it('needs nothing for push sources', () => {
    expect(missingConnectorFields('extension', {})).toEqual([]);
  });
});
