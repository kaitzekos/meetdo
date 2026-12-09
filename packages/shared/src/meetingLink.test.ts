import { describe, expect, it } from 'vitest';
import { parseMeetingLink } from './meetingLink';

describe('parseMeetingLink', () => {
  it('reads a Google Meet link', () => {
    expect(parseMeetingLink('https://meet.google.com/abc-defg-hij')).toEqual({
      platform: 'meet',
      url: 'https://meet.google.com/abc-defg-hij',
    });
  });

  it('keeps the authuser-free Meet link and drops tracking params', () => {
    expect(parseMeetingLink(' meet.google.com/abc-defg-hij?pli=1 ')?.url).toBe(
      'https://meet.google.com/abc-defg-hij',
    );
  });

  it('reads Teams work and personal links', () => {
    const work =
      'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22x%22%7d';
    expect(parseMeetingLink(work)).toEqual({ platform: 'teams', url: work });
    expect(parseMeetingLink('https://teams.live.com/meet/9876543210?p=abc')?.platform).toBe(
      'teams',
    );
    expect(parseMeetingLink('https://teams.microsoft.com/meet/123456789?p=xyz')?.platform).toBe(
      'teams',
    );
  });

  it('reads a Zoom link with its meeting number and passcode', () => {
    expect(parseMeetingLink('https://us02web.zoom.us/j/85012345678?pwd=AbC.1')).toEqual({
      platform: 'zoom',
      url: 'https://us02web.zoom.us/j/85012345678?pwd=AbC.1',
      meetingNumber: '85012345678',
      passcode: 'AbC.1',
    });
    expect(parseMeetingLink('https://zoom.us/wc/join/85012345678')?.meetingNumber).toBe(
      '85012345678',
    );
  });

  it('refuses anything else', () => {
    for (const bad of [
      '',
      'hello',
      'https://meet.google.com/',
      'https://meet.google.com.evil.com/abc-defg-hij',
      'http://meet.google.com/abc-defg-hij',
      'https://zoom.us/j/12',
      'https://example.com/j/85012345678',
      'javascript:alert(1)',
    ])
      expect(parseMeetingLink(bad), bad).toBeNull();
  });
});
