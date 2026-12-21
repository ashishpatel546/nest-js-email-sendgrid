import 'reflect-metadata';
import { mockSend, mockSendMail, mockSetApiKey } from './mocks';
import { BadRequestException, Logger } from '@nestjs/common';
import { SendgridService, SendgridModuleOptions } from '../src';

const baseOptions: SendgridModuleOptions = {
  apiKey: 'SG.test-key',
  defaultFromEmail: 'sender@example.com',
};

function createService(options: Partial<SendgridModuleOptions> = {}) {
  const service = new SendgridService({ ...baseOptions, ...options });
  service.onModuleInit();
  return service;
}

function lastMsg() {
  return mockSend.mock.calls[mockSend.mock.calls.length - 1][0];
}

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

beforeEach(() => {
  mockSend.mockReset();
  mockSend.mockResolvedValue([{ statusCode: 202 }, {}]);
  mockSendMail.mockReset();
  mockSetApiKey.mockReset();
});

describe('SendgridService – existing API (backward compatibility)', () => {
  it('sets the API key on init', () => {
    createService();
    expect(mockSetApiKey).toHaveBeenCalledWith('SG.test-key');
  });

  it('sendEmailFromTemplate sends the exact same payload as before', async () => {
    const service = createService();
    const res = await service.sendEmailFromTemplate({
      to: 'user@example.com',
      subject: 'Hi',
      template: 'd-123',
      data: { name: 'John' },
    });
    expect(res).toBe('success');
    expect(lastMsg()).toEqual({
      to: 'user@example.com',
      from: 'sender@example.com',
      subject: 'Hi',
      templateId: 'd-123',
      dynamicTemplateData: { name: 'John' },
      attachments: undefined,
    });
  });

  it('uses explicit from over defaultFromEmail', async () => {
    const service = createService();
    await service.sendEmailCustomHtmlBody({
      to: ['a@example.com', 'b@example.com'],
      from: 'other@example.com',
      subject: 'S',
      html: '<b>x</b>',
    });
    expect(lastMsg()).toEqual({
      to: ['a@example.com', 'b@example.com'],
      from: 'other@example.com',
      subject: 'S',
      html: '<b>x</b>',
      attachments: undefined,
    });
  });

  it('sendEmailCustomText sends a text body', async () => {
    const service = createService();
    await service.sendEmailCustomText({ to: 'a@example.com', subject: 'S', text: 'hello' });
    expect(lastMsg().text).toBe('hello');
    expect(lastMsg().mailSettings).toBeUndefined();
  });

  it('rejects invalid recipient and sender addresses', async () => {
    const service = createService();
    await expect(
      service.sendEmailCustomText({ to: 'not-an-email', text: 'x' })
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.sendEmailCustomText({ to: 'a@example.com', from: 'bad', text: 'x' })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('converts Buffer attachments to base64 and applies defaults', async () => {
    const service = createService();
    await service.sendEmailUsingFileAttachment({
      to: 'a@example.com',
      subject: 'File',
      html: '<p>see attached</p>',
      attachments: [{ content: Buffer.from('hello'), filename: 'h.txt', type: 'text/plain' }],
    });
    const msg = lastMsg();
    expect(msg.html).toBe('<p>see attached</p>');
    expect(msg.attachments).toEqual([
      {
        content: Buffer.from('hello').toString('base64'),
        filename: 'h.txt',
        type: 'text/plain',
        disposition: 'attachment',
        contentId: undefined,
      },
    ]);
  });

  it('sendEmailUsingFileAttachment requires attachments', async () => {
    const service = createService();
    await expect(
      service.sendEmailUsingFileAttachment({ to: 'a@example.com', text: 'x' })
    ).rejects.toThrow('At least one attachment is required');
  });

  it('propagates SendGrid errors (no retry by default)', async () => {
    const service = createService();
    mockSend.mockRejectedValue(Object.assign(new Error('boom'), { code: 500 }));
    await expect(
      service.sendEmailCustomText({ to: 'a@example.com', text: 'x' })
    ).rejects.toThrow('boom');
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('sendEmailWithUrlAttachment uses nodemailer with the URL', async () => {
    const service = createService();
    mockSendMail.mockResolvedValue({ messageId: 'abc' });
    const res = await service.sendEmailWithUrlAttachment({
      to: 'a@example.com',
      subject: 'S',
      text: 't',
      url: 'https://example.com/f.pdf',
      fileName: 'f.pdf',
    });
    expect(res).toEqual({ messageId: 'abc' });
    expect(mockSendMail).toHaveBeenCalledWith({
      to: 'a@example.com',
      from: 'sender@example.com',
      subject: 'S',
      text: 't',
      attachments: [{ path: 'https://example.com/f.pdf', filename: 'f.pdf' }],
    });
  });
});

describe('SendgridService – envelope options (v2.2.0)', () => {
  it('applies cc, bcc, replyTo, categories, customArgs, sendAt, headers', async () => {
    const service = createService();
    const sendAt = new Date('2030-01-01T00:00:00Z');
    await service.sendEmailFromTemplate({
      to: 'a@example.com',
      template: 'd-1',
      cc: 'c@example.com',
      bcc: ['b1@example.com', 'b2@example.com'],
      replyTo: 'reply@example.com',
      categories: ['welcome'],
      customArgs: { userId: '42' },
      sendAt,
      headers: { 'X-Test': '1' },
      asm: { groupId: 7 },
      batchId: 'batch-1',
      ipPoolName: 'pool',
    });
    expect(lastMsg()).toMatchObject({
      cc: 'c@example.com',
      bcc: ['b1@example.com', 'b2@example.com'],
      replyTo: 'reply@example.com',
      categories: ['welcome'],
      customArgs: { userId: '42' },
      sendAt: Math.floor(sendAt.getTime() / 1000),
      headers: { 'X-Test': '1' },
      asm: { groupId: 7 },
      batchId: 'batch-1',
      ipPoolName: 'pool',
    });
  });

  it('uses defaultReplyTo when replyTo is not given', async () => {
    const service = createService({ defaultReplyTo: 'support@example.com' });
    await service.sendEmailCustomText({ to: 'a@example.com', text: 'x' });
    expect(lastMsg().replyTo).toBe('support@example.com');
  });

  it('accepts a numeric sendAt and floors it', async () => {
    const service = createService();
    await service.sendEmailCustomText({ to: 'a@example.com', text: 'x', sendAt: 1893456000.9 });
    expect(lastMsg().sendAt).toBe(1893456000);
  });

  it('rejects invalid cc / bcc / replyTo / sendAt', async () => {
    const service = createService();
    for (const extra of [
      { cc: 'bad' },
      { bcc: ['ok@example.com', 'bad'] },
      { replyTo: 'bad' },
      { sendAt: new Date('invalid') },
    ]) {
      await expect(
        service.sendEmailCustomText({ to: 'a@example.com', text: 'x', ...extra })
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('passes cc/bcc/replyTo to the SMTP URL attachment method', async () => {
    const service = createService();
    mockSendMail.mockResolvedValue({});
    await service.sendEmailWithUrlAttachment({
      to: 'a@example.com',
      text: 't',
      cc: 'c@example.com',
      replyTo: 'r@example.com',
    });
    expect(mockSendMail.mock.calls[0][0]).toMatchObject({
      cc: 'c@example.com',
      replyTo: 'r@example.com',
    });
  });

  it('supports typed dynamic template data', async () => {
    interface WelcomeData {
      name: string;
      plan: 'free' | 'pro';
    }
    const service = createService();
    await service.sendEmailFromTemplate<WelcomeData>({
      to: 'a@example.com',
      template: 'd-1',
      data: { name: 'Jane', plan: 'pro' },
    });
    expect(lastMsg().dynamicTemplateData).toEqual({ name: 'Jane', plan: 'pro' });
  });
});

describe('SendgridService – sandbox & dry-run (v2.2.0)', () => {
  it('sandboxMode sets mail_settings.sandbox_mode', async () => {
    const service = createService({ sandboxMode: true });
    await service.sendEmailCustomText({ to: 'a@example.com', text: 'x' });
    expect(lastMsg().mailSettings).toEqual({ sandboxMode: { enable: true } });
  });

  it('sandboxMode skips SMTP delivery for URL attachments', async () => {
    const service = createService({ sandboxMode: true });
    const res = await service.sendEmailWithUrlAttachment({ to: 'a@example.com', text: 't' });
    expect(mockSendMail).not.toHaveBeenCalled();
    expect(res.accepted).toEqual(['a@example.com']);
  });

  it('dryRun never calls SendGrid and records messages', async () => {
    const service = createService({ dryRun: true });
    const res = await service.sendEmailFromTemplate({
      to: 'a@example.com',
      template: 'd-1',
      data: { a: 1 },
    });
    expect(res).toBe('success');
    expect(mockSend).not.toHaveBeenCalled();
    const messages = service.getDryRunMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ templateId: 'd-1', to: 'a@example.com' });

    service.clearDryRunMessages();
    expect(service.getDryRunMessages()).toHaveLength(0);
  });

  it('dryRun still validates input', async () => {
    const service = createService({ dryRun: true });
    await expect(
      service.sendEmailCustomText({ to: 'nope', text: 'x' })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('dryRun keeps at most 500 messages', async () => {
    const service = createService({ dryRun: true });
    for (let i = 0; i < 505; i++) {
      await service.sendEmailCustomText({ to: 'a@example.com', text: String(i) });
    }
    const messages = service.getDryRunMessages();
    expect(messages).toHaveLength(500);
    expect(messages[0].text).toBe('5');
  });
});

describe('SendgridService – retry (v2.2.0)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('retries on 429 and succeeds', async () => {
    const service = createService({ retry: { retries: 2, initialDelayMs: 10 } });
    mockSend
      .mockRejectedValueOnce(Object.assign(new Error('rate'), { code: 429 }))
      .mockResolvedValueOnce([{ statusCode: 202 }, {}]);
    const p = service.sendEmailCustomText({ to: 'a@example.com', text: 'x' });
    await jest.runAllTimersAsync();
    await expect(p).resolves.toBe('success');
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('gives up after the configured retries', async () => {
    const service = createService({ retry: { retries: 2, initialDelayMs: 10 } });
    mockSend.mockRejectedValue(Object.assign(new Error('down'), { code: 503 }));
    const p = service.sendEmailCustomText({ to: 'a@example.com', text: 'x' });
    const assertion = expect(p).rejects.toThrow('down');
    await jest.runAllTimersAsync();
    await assertion;
    expect(mockSend).toHaveBeenCalledTimes(3);
  });

  it('does not retry 4xx errors', async () => {
    const service = createService({ retry: {} });
    mockSend.mockRejectedValue(Object.assign(new Error('bad'), { code: 400 }));
    await expect(
      service.sendEmailCustomText({ to: 'a@example.com', text: 'x' })
    ).rejects.toThrow('bad');
    expect(mockSend).toHaveBeenCalledTimes(1);
  });
});

describe('SendgridService – sendBulkEmail (v2.2.0)', () => {
  const makeRecipients = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      to: `user${i}@example.com`,
      data: { index: i },
    }));

  it('sends one personalization per recipient with shared + individual data', async () => {
    const service = createService();
    const res = await service.sendBulkEmail<{ index: number; product: string }>({
      template: 'd-bulk',
      data: { product: 'Widget' },
      subject: 'Hello',
      categories: ['promo'],
      recipients: [
        { to: 'a@example.com', data: { index: 1 }, customArgs: { id: '1' } },
        { to: 'b@example.com', data: { index: 2 }, subject: 'Custom' },
      ],
    });
    expect(res).toEqual({ total: 2, batches: 1, succeeded: 2, failed: [] });
    const msg = lastMsg();
    expect(msg).toMatchObject({
      from: 'sender@example.com',
      templateId: 'd-bulk',
      subject: 'Hello',
      dynamicTemplateData: { product: 'Widget' },
      categories: ['promo'],
      personalizations: [
        { to: 'a@example.com', dynamicTemplateData: { index: 1 }, customArgs: { id: '1' } },
        { to: 'b@example.com', dynamicTemplateData: { index: 2 }, subject: 'Custom' },
      ],
    });
    expect(msg.to).toBeUndefined();
  });

  it('chunks to 1000 recipients per request', async () => {
    const service = createService();
    const res = await service.sendBulkEmail({ text: 'hi', recipients: makeRecipients(2500) });
    expect(res).toEqual({ total: 2500, batches: 3, succeeded: 2500, failed: [] });
    expect(mockSend.mock.calls.map((c) => c[0].personalizations.length)).toEqual([
      1000, 1000, 500,
    ]);
  });

  it('honours a custom batchSize and clamps it to 1000', async () => {
    const service = createService();
    await service.sendBulkEmail({ html: '<p/>', recipients: makeRecipients(25), batchSize: 10 });
    expect(mockSend).toHaveBeenCalledTimes(3);
    mockSend.mockClear();
    await service.sendBulkEmail({ html: '<p/>', recipients: makeRecipients(1500), batchSize: 5000 });
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('counts cc and bcc toward the per-request limit', async () => {
    const service = createService();
    await service.sendBulkEmail({
      text: 'x',
      batchSize: 4,
      recipients: [
        { to: 'a@example.com', cc: 'c@example.com', bcc: 'b@example.com' },
        { to: 'd@example.com', cc: 'e@example.com' },
      ],
    });
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('reports failed batches and continues by default', async () => {
    const service = createService();
    mockSend
      .mockRejectedValueOnce(Object.assign(new Error('fail'), { code: 400 }))
      .mockResolvedValue([{ statusCode: 202 }, {}]);
    const res = await service.sendBulkEmail({ text: 'x', recipients: makeRecipients(3), batchSize: 2 });
    expect(res.succeeded).toBe(1);
    expect(res.failed).toEqual([
      {
        batchIndex: 0,
        recipients: ['user0@example.com', 'user1@example.com'],
        error: 'fail',
        statusCode: 400,
      },
    ]);
  });

  it('masks failed recipients when masking is enabled', async () => {
    const service = createService({ masking: true });
    mockSend.mockRejectedValueOnce(new Error('fail'));
    const res = await service.sendBulkEmail({ text: 'x', recipients: [{ to: 'johndoe@example.com' }] });
    expect(res.failed[0].recipients[0]).not.toContain('johndoe');
  });

  it('throws on first failure with stopOnError', async () => {
    const service = createService();
    mockSend.mockRejectedValueOnce(new Error('fail'));
    await expect(
      service.sendBulkEmail({ text: 'x', recipients: makeRecipients(3), batchSize: 1, stopOnError: true })
    ).rejects.toThrow('fail');
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('validates input', async () => {
    const service = createService();
    await expect(service.sendBulkEmail({ text: 'x', recipients: [] })).rejects.toBeInstanceOf(
      BadRequestException
    );
    await expect(
      service.sendBulkEmail({ recipients: [{ to: 'a@example.com' }] })
    ).rejects.toThrow('One of template, html or text is required');
    await expect(
      service.sendBulkEmail({ text: 'x', recipients: [{ to: 'a@example.com' }, { to: 'bad' }] })
    ).rejects.toThrow('index 1');
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('works with dryRun', async () => {
    const service = createService({ dryRun: true });
    const res = await service.sendBulkEmail({ template: 'd-x', recipients: makeRecipients(1200) });
    expect(res.batches).toBe(2);
    expect(mockSend).not.toHaveBeenCalled();
    expect(service.getDryRunMessages()).toHaveLength(2);
  });
});
