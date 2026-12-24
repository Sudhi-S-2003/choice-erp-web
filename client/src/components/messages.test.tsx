// Notice's tones: `info` and `success` announce a change (role="status", an icon); `neutral` is the plain grey box that
// explains (why a screen is closed to a role), read as the page's text (27 Nov 2026, in place of six copies).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { ErrorBox, ErrorRef, LoadFailed, Notice } from './messages';

describe('Notice', () => {
  it('neutral is the plain grey paragraph: no icon, no role', () => {
    expect(renderToStaticMarkup(<Notice tone="neutral">Your role cannot open the outbox.</Notice>)).toBe(
      '<p class="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">Your role cannot open the outbox.</p>',
    );
  });

  it('info and success still announce, with their icon', () => {
    for (const tone of ['info', 'success'] as const) {
      const html = renderToStaticMarkup(<Notice tone={tone}>Saved.</Notice>);
      expect(html.startsWith('<div role="status"')).toBe(true);
      expect(html).toContain('<svg');
    }
  });
});

describe('the Ref of an error', () => {
  const refused = new ApiError({ status: 404, code: 'TRIP_NOT_FOUND', message: 'This trip could not be found.', requestId: 'req-7f3a' });

  it('shows on every error a service answered, whatever words the screen uses', () => {
    for (const html of [
      renderToStaticMarkup(<ErrorBox error={refused} />),
      renderToStaticMarkup(<ErrorBox error={refused}>Not saved.</ErrorBox>),
      renderToStaticMarkup(<LoadFailed error={refused} onRetry={() => {}} what="the trip" words="It was closed." />),
      renderToStaticMarkup(<ErrorRef error={refused} />),
    ])
      expect(html.match(/Ref req-7f3a/g)).toHaveLength(1);
  });

  it('LoadFailed says the words given, else the sentence of the service', () => {
    expect(renderToStaticMarkup(<LoadFailed error={refused} onRetry={() => {}} what="the trip" words="It was closed." />)).toContain('Could not load the trip. It was closed.');
    expect(renderToStaticMarkup(<LoadFailed error={refused} onRetry={() => {}} what="the trip" />)).toContain('Could not load the trip. This trip could not be found.');
  });

  it('is nothing for an error that reached no service', () => {
    expect(renderToStaticMarkup(<ErrorRef error={new Error('boom')} />)).toBe('');
    expect(renderToStaticMarkup(<ErrorRef error={null} />)).toBe('');
  });
});
