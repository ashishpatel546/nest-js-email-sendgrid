import { BadRequestException } from '@nestjs/common';
import { maskEmailList } from '../src/utils/email-masking.util';
import { SendgridService } from '../src/sendgrid.service';

describe('maskEmailList', () => {
  it('masks well-formed addresses exactly as before', () => {
    expect(maskEmailList(['john.doe@example.com', 'ab@x.co.uk'], true)).toEqual([
      'jo******oe@e****e.com',
      '**@x****x.co.uk',
    ]);
  });

  it('returns addresses unchanged when masking is off', () => {
    expect(maskEmailList('not-an-email', false)).toEqual(['not-an-email']);
  });

  it.each(['not-an-email', '', '@example.com', 'john@', 'a@localhost'])(
    'does not throw for %p',
    (value) => {
      expect(() => maskEmailList(value, true)).not.toThrow();
    }
  );

  it('hides malformed values instead of logging them', () => {
    expect(maskEmailList(['not-an-email', 'john@'], true)).toEqual(['***', '***']);
    expect(maskEmailList('a@localhost', true)).toEqual(['*@l****t']);
  });

  it('handles undefined/null input', () => {
    expect(maskEmailList(undefined, true)).toEqual([]);
    expect(maskEmailList(null, true)).toEqual([]);
  });
});

describe('SendgridService with masking and an invalid address', () => {
  const service = new SendgridService({
    apiKey: 'SG.test',
    defaultFromEmail: 'no-reply@example.com',
    masking: true,
    dryRun: true,
  });

  it.each([
    ['sendEmailCustomText', { to: 'not-an-email', subject: 's', text: 't' }],
    ['sendEmailCustomHtmlBody', { to: 'not-an-email', subject: 's', html: '<p/>' }],
    ['sendEmailFromTemplate', { to: ['ok@example.com', 'bad'], template: 'd-x' }],
    [
      'sendEmailUsingFileAttachment',
      { to: 'bad', text: 't', attachments: [{ content: 'aGk=', filename: 'a.txt', type: 'text/plain' }] },
    ],
  ])('%s rejects with BadRequestException (400), not TypeError', async (method, params) => {
    await expect((service as any)[method](params)).rejects.toBeInstanceOf(BadRequestException);
    expect(service.getDryRunMessages()).toHaveLength(0);
  });
});
