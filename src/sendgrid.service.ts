import {
  Injectable,
  Logger,
  OnModuleInit,
  BadRequestException,
  Inject,
} from '@nestjs/common';
import { MailDataRequired, MailService } from '@sendgrid/mail';
import { SendgridModuleOptions } from './interfaces/sendgrid-options.interface';
import { checkValidEmailList } from './utils/email-validator.util';
import { SENDGRID_OPTIONS } from './sendgrid.constants';
import * as https from 'https';
import { createTransport, Transporter } from 'nodemailer';
import { maskEmailList } from './utils/email-masking.util';
import {
  ResolvedRetryOptions,
  getErrorStatusCode,
  resolveRetryOptions,
  withRetry,
} from './utils/retry.util';
import {
  chunkPersonalizations,
  toArray,
  toUnixSeconds,
} from './utils/bulk.util';
import {
  BulkEmailParams,
  BulkEmailResult,
} from './interfaces/bulk-email.interface';

import type { PersonalizationData } from './utils/bulk.util';

/** Maximum recipients (to + cc + bcc across personalizations) per SendGrid request. */
export const SENDGRID_MAX_RECIPIENTS_PER_REQUEST = 1000;
/** Maximum number of dry-run messages kept in memory. */
const DRY_RUN_BUFFER_LIMIT = 500;

@Injectable()
export class SendgridService implements OnModuleInit {
  private readonly logger = new Logger(SendgridService.name);
  private sgService: MailService;
  private nodemailerTransport: Transporter;
  private fromEmail: string;
  /** Flag to control email masking in logs for privacy */
  private readonly masking: boolean = this.options.masking === true;
  /** Resolved retry configuration (0 retries when `retry` option is not set) */
  private readonly retryOptions: ResolvedRetryOptions = resolveRetryOptions(
    this.options.retry
  );
  /** Messages captured while `dryRun` is enabled */
  private readonly dryRunMessages: MailDataRequired[] = [];

  /**
   * Creates an instance of SendgridService
   * @param options - Configuration options for SendGrid service
   *                 Including apiKey, defaultFromEmail, and optional masking flag
   */
  constructor(
    @Inject(SENDGRID_OPTIONS) private readonly options: SendgridModuleOptions
  ) {
    this.fromEmail = options.defaultFromEmail;
    this.nodemailerTransport = createTransport({
      host: 'smtp.sendgrid.net',
      port: 587,
      auth: {
        user: 'apikey',
        pass: this.options.apiKey,
      },
    });
    this.logger.log('SendGrid service instance created');
  }

  /**
   * Fetches file content from URL with proper error handling and content type detection
   * @param url - URL to fetch the file from
   * @returns Promise resolving to {content: string, contentType: string}
   */
  private async fetchFileFromUrl(
    url: string
  ): Promise<{ content: string; contentType: string }> {
    return new Promise((resolve, reject) => {
      https
        .get(url, (response) => {
          if (response.statusCode !== 200) {
            reject(new Error(`Failed to fetch file: ${response.statusCode}`));
            return;
          }

          const contentType =
            response.headers['content-type'] || 'application/octet-stream';
          const chunks: Buffer[] = [];

          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () => {
            try {
              const buffer = Buffer.concat(chunks);
              resolve({
                content: buffer.toString('base64'),
                contentType,
              });
            } catch (error) {
              reject(new Error(`Failed to process file: ${error.message}`));
            }
          });
          response.on('error', (error) =>
            reject(new Error(`Network error: ${error.message}`))
          );
        })
        .on('error', (error) =>
          reject(new Error(`Request failed: ${error.message}`))
        );
    });
  }

  /**
   * Prepares attachments for the email
   * @param params - Email parameters containing attachment info
   * @returns Array of attachment objects
   */
  private async prepareAttachments(
    params: Pick<EmailParams<object>, 'attachments' | 'url' | 'fileName'>
  ) {
    try {
      if (!params.attachments?.length && !params.url) return undefined;

      const attachments = [];

      // Handle URL-based attachment if provided
      if (params.url) {
        this.logger.debug(`Fetching attachment from URL: ${params.url}`);
        const { content, contentType } = await this.fetchFileFromUrl(
          params.url
        );

        if (!content) {
          throw new Error('Failed to fetch attachment content');
        }

        attachments.push({
          content,
          filename: params.fileName || 'attachment',
          type: contentType,
          disposition: 'attachment',
        });
      }

      // Handle regular attachments
      if (params.attachments?.length) {
        const validAttachments = params.attachments.filter(
          (att) => att.content && att.filename
        );
        attachments.push(
          ...validAttachments.map((attachment) => ({
            content: Buffer.isBuffer(attachment.content)
              ? attachment.content.toString('base64')
              : attachment.content,
            filename: attachment.filename,
            type: attachment.type || 'application/octet-stream',
            disposition: attachment.disposition || 'attachment',
            contentId: attachment.contentId,
          }))
        );
      }

      return attachments.length > 0 ? attachments : undefined;
    } catch (error) {
      this.logger.error(`Error preparing attachments: ${error.message}`);
      throw new BadRequestException(
        `Failed to prepare attachments: ${error.message}`
      );
    }
  }

  /**
   * Sends an email using a SendGrid template
   * @param {EmailParams} params The email parameters object
   * @returns {Promise<string>} Promise resolving to 'success' when email is sent
   * @throws {BadRequestException} if email addresses are invalid
   */
  async sendEmailFromTemplate<TData extends object = Record<string, any>>(
    params: EmailParams<TData>
  ) {
    // Initial log uses masked emails when masking is enabled
    this.logger.log(
      `Sending template email to: ${maskEmailList(
        Array.isArray(params.to) ? params.to : [params.to],
        this.masking
      ).join(', ')}`
    );
    const msg: MailDataRequired = {
      to: params.to,
      from: params.from || this.fromEmail,
      subject: params.subject,
      templateId: params.template,
      dynamicTemplateData: params.data as Record<string, any> | undefined,
      attachments: await this.prepareAttachments(params),
    };

    const toEmails = Array.isArray(msg.to)
      ? (msg.to as string[])
      : ([msg.to] as string[]);

    if (!checkValidEmailList(toEmails)) {
      throw new BadRequestException('Invalid email address provided');
    }

    if (!checkValidEmailList([msg.from as string])) {
      throw new BadRequestException('Invalid sender email address');
    }

    this.applyEnvelopeOptions(msg, params);

    try {
      this.logger.debug('Attempting to send email via SendGrid');
      await this.dispatch(msg);
      this.logger.log(
        `Email sent successfully to: ${maskEmailList(
          params.to,
          this.masking
        ).join(', ')}`
      );
      return 'success';
    } catch (error) {
      this.logger.error(`Failed to send email: ${error.message}`, error.stack);
      this.logger.error('Unable to send email via send grid.');
      throw error;
    }
  }

  /**
   * Sends an email with one or more file attachments (Buffer or base64 string).
   *
   * Use this method when the backend has an in-memory file — for example a file
   * uploaded via Swagger/Multer — and needs to forward it as an email attachment.
   *
   * Supports both SendGrid template and custom HTML body:
   * - Provide `template` + `data` for a dynamic template email
   * - Provide `html` for a custom HTML body email
   * - Provide `text` for a plain text body email
   *
   * @example
   * // Multer file upload forwarded as attachment
   * await sendgridService.sendEmailUsingFileAttachment({
   *   to: 'user@example.com',
   *   subject: 'Your document',
   *   template: 'd-xxxx',
   *   data: { name: 'John' },
   *   attachments: [{
   *     content: file.buffer,        // Buffer — auto-converted internally
   *     filename: file.originalname,
   *     type: file.mimetype,
   *   }],
   * });
   *
   * @param {EmailParams} params The email parameters object — `attachments` is required
   * @returns {Promise<string>} Promise resolving to 'success' when email is sent
   * @throws {BadRequestException} if attachments are missing or email addresses are invalid
   */
  async sendEmailUsingFileAttachment<
    TData extends object = Record<string, any>
  >(params: EmailParams<TData>) {
    if (!params.attachments?.length) {
      throw new BadRequestException(
        'At least one attachment is required for sendEmailUsingFileAttachment'
      );
    }

    this.logger.log(
      `Sending email with file attachment(s) to: ${maskEmailList(
        Array.isArray(params.to) ? params.to : [params.to],
        this.masking
      ).join(', ')}`
    );

    const msg: MailDataRequired = {
      to: params.to,
      from: params.from || this.fromEmail,
      subject: params.subject,
      attachments: await this.prepareAttachments(params),
      ...(params.template
        ? {
            templateId: params.template,
            dynamicTemplateData: params.data as Record<string, any> | undefined,
          }
        : params.html
        ? { html: params.html }
        : { text: params.text }),
    };

    const toEmails = Array.isArray(msg.to)
      ? (msg.to as string[])
      : ([msg.to] as string[]);

    if (!checkValidEmailList(toEmails)) {
      throw new BadRequestException('Invalid email address provided');
    }

    if (!checkValidEmailList([msg.from as string])) {
      throw new BadRequestException('Invalid sender email address');
    }

    this.applyEnvelopeOptions(msg, params);

    try {
      this.logger.debug(
        `Attempting to send email with ${params.attachments.length} attachment(s) via SendGrid`
      );
      await this.dispatch(msg);
      this.logger.log(
        `Email with file attachment(s) sent successfully to: ${maskEmailList(
          params.to,
          this.masking
        ).join(', ')}`
      );
      return 'success';
    } catch (error) {
      this.logger.error(
        `Failed to send email with file attachment: ${error.message}`,
        error.stack
      );
      throw error;
    }
  }

  /**
   * Sends an email with custom HTML body
   * @param {EmailParams} params The email parameters object
   * @returns {Promise<string>} Promise resolving to 'success' when email is sent
   * @throws {BadRequestException} if email addresses are invalid
   */
  async sendEmailCustomHtmlBody(params: EmailParams) {
    // Initial log uses masked emails when masking is enabled
    this.logger.log(
      `Sending HTML email to: ${maskEmailList(
        Array.isArray(params.to) ? params.to : [params.to],
        this.masking
      ).join(', ')}`
    );
    const msg: MailDataRequired = {
      to: params.to,
      from: params.from || this.fromEmail,
      subject: params.subject,
      html: params.html,
      attachments: await this.prepareAttachments(params),
    };

    const toEmails = Array.isArray(msg.to)
      ? (msg.to as string[])
      : ([msg.to] as string[]);

    if (!checkValidEmailList(toEmails)) {
      throw new BadRequestException('Invalid email address provided');
    }

    if (!checkValidEmailList([msg.from as string])) {
      throw new BadRequestException('Invalid sender email address');
    }

    this.applyEnvelopeOptions(msg, params);

    try {
      this.logger.debug('Attempting to send HTML email via SendGrid');
      await this.dispatch(msg);
      this.logger.log(
        `Email sent successfully to: ${maskEmailList(
          params.to,
          this.masking
        ).join(', ')}`
      );
      return 'success';
    } catch (error) {
      this.logger.error(
        `Failed to send HTML email: ${error.message}`,
        error.stack
      );
      this.logger.error('Unable to send email via send grid.');
      throw error;
    }
  }

  /**
   * Sends an email with plain text content
   * @param {EmailParams} params The email parameters object
   * @returns {Promise<string>} Promise resolving to 'success' when email is sent
   * @throws {BadRequestException} if email addresses are invalid
   */
  async sendEmailCustomText(params: EmailParams) {
    // Initial log uses masked emails when masking is enabled
    this.logger.log(
      `Sending text email to: ${maskEmailList(
        Array.isArray(params.to) ? params.to : [params.to],
        this.masking
      ).join(', ')}`
    );
    const msg: MailDataRequired = {
      to: params.to,
      from: params.from || this.fromEmail,
      subject: params.subject,
      text: params.text,
      attachments: await this.prepareAttachments(params),
    };

    const toEmails = Array.isArray(msg.to)
      ? (msg.to as string[])
      : ([msg.to] as string[]);

    if (!checkValidEmailList(toEmails)) {
      throw new BadRequestException('Invalid email address provided');
    }

    if (!checkValidEmailList([msg.from as string])) {
      throw new BadRequestException('Invalid sender email address');
    }

    this.applyEnvelopeOptions(msg, params);

    try {
      this.logger.debug('Attempting to send text email via SendGrid');
      await this.dispatch(msg);
      this.logger.log(
        `Email sent successfully to: ${maskEmailList(
          params.to,
          this.masking
        ).join(', ')}`
      );
      return 'success';
    } catch (error) {
      this.logger.error(
        `Failed to send text email: ${error.message}`,
        error.stack
      );
      this.logger.error('Unable to send email via send grid.');
      throw error;
    }
  }

  /**
   * Sends an email with a URL-based attachment using Nodemailer.
   *
   * Works with any publicly accessible URL — AWS S3, Google Cloud Storage,
   * Azure Blob Storage, CDN links, or any direct HTTPS file link.
   * Nodemailer fetches the file from the URL and streams it as an attachment.
   *
   * > **⚠ Breaking Change:** This method was previously named `sendEmailWithS3Attachment`.
   * > It has been renamed to `sendEmailWithUrlAttachment` to better reflect that it
   * > supports any public URL, not just AWS S3 links. Please update all usages.
   *
   * @param params - The email parameters object
   * @returns Promise resolving to the Nodemailer sent message info
   */
  async sendEmailWithUrlAttachment(params: EmailParams) {
    // Initial log uses masked emails when masking is enabled
    this.logger.log(
      `Sending email with URL attachment to: ${maskEmailList(
        Array.isArray(params.to) ? params.to : [params.to],
        this.masking
      ).join(', ')}`
    );

    try {
      const mailOptions: Record<string, unknown> = {
        to: params.to,
        from: params.from || this.fromEmail,
        subject: params.subject,
        text: params.text,
        attachments: params.url
          ? [
              {
                path: params.url,
                filename: params.fileName || 'attachment',
              },
            ]
          : undefined,
      };
      if (params.cc !== undefined) mailOptions.cc = params.cc;
      if (params.bcc !== undefined) mailOptions.bcc = params.bcc;
      const replyTo = params.replyTo ?? this.options.defaultReplyTo;
      if (replyTo !== undefined) mailOptions.replyTo = replyTo;
      if (params.headers !== undefined) mailOptions.headers = params.headers;

      if (this.options.dryRun || this.options.sandboxMode) {
        this.logger.warn(
          `[${
            this.options.dryRun ? 'dry-run' : 'sandbox'
          }] Skipping SMTP delivery of URL attachment email`
        );
        const recipients = Array.isArray(params.to) ? params.to : [params.to];
        return {
          messageId: `<dry-run-${Date.now()}@nest-js-email-sendgrid>`,
          accepted: recipients,
          rejected: [],
          response: '250 dry-run: message not sent',
          envelope: { from: mailOptions.from, to: recipients },
        };
      }

      const result = await this.nodemailerTransport.sendMail(mailOptions);
      this.logger.log(
        `Email with URL attachment sent successfully to: ${maskEmailList(
          Array.isArray(params.to) ? params.to : [params.to],
          this.masking
        ).join(', ')}`
      );
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to send email with URL attachment: ${error.message}`
      );
      throw error;
    }
  }

  /**
   * Sends one email per recipient (SendGrid "personalizations") in as few API calls as
   * possible. Recipients never see each other, each can get their own dynamic template
   * data / subject / customArgs, and the list is automatically chunked to respect
   * SendGrid's limit of 1000 recipients per request.
   *
   * @example
   * const result = await sendgridService.sendBulkEmail<{ name: string }>({
   *   template: 'd-welcome',
   *   recipients: users.map((u) => ({ to: u.email, data: { name: u.name } })),
   *   categories: ['onboarding'],
   * });
   * // result => { total: 2500, batches: 3, succeeded: 2500, failed: [] }
   *
   * @param params - Shared email content plus the list of recipients
   * @returns Summary of the bulk send, including failed batches
   * @throws {BadRequestException} if no recipients/body is given or an address is invalid
   * @since 2.2.0
   */
  async sendBulkEmail<TData extends object = Record<string, any>>(
    params: BulkEmailParams<TData>
  ): Promise<BulkEmailResult> {
    const recipients = params.recipients ?? [];
    if (!recipients.length) {
      throw new BadRequestException('At least one recipient is required');
    }
    if (!params.template && !params.html && !params.text) {
      throw new BadRequestException(
        'One of template, html or text is required for sendBulkEmail'
      );
    }

    const from = params.from || this.fromEmail;
    if (!checkValidEmailList([from])) {
      throw new BadRequestException('Invalid sender email address');
    }

    const personalizations: PersonalizationData[] = recipients.map((r, i) => {
      const addresses = [
        ...toArray(r.to),
        ...toArray(r.cc),
        ...toArray(r.bcc),
      ];
      if (!toArray(r.to).length || !checkValidEmailList(addresses)) {
        throw new BadRequestException(
          `Invalid email address provided for recipient at index ${i}`
        );
      }
      const p: PersonalizationData = { to: r.to };
      if (r.cc !== undefined) p.cc = r.cc;
      if (r.bcc !== undefined) p.bcc = r.bcc;
      if (r.subject !== undefined) p.subject = r.subject;
      if (r.data !== undefined) {
        p.dynamicTemplateData = r.data as Record<string, any>;
      }
      if (r.customArgs !== undefined) p.customArgs = r.customArgs;
      if (r.headers !== undefined) p.headers = r.headers;
      if (r.sendAt !== undefined) p.sendAt = toUnixSeconds(r.sendAt);
      return p;
    });

    const batchSize = Math.max(
      1,
      Math.min(
        Math.floor(params.batchSize ?? SENDGRID_MAX_RECIPIENTS_PER_REQUEST),
        SENDGRID_MAX_RECIPIENTS_PER_REQUEST
      )
    );
    const batches = chunkPersonalizations(personalizations, batchSize);
    const attachments = await this.prepareAttachments(params);

    this.logger.log(
      `Sending bulk email to ${personalizations.length} recipient(s) in ${batches.length} batch(es)`
    );

    const result: BulkEmailResult = {
      total: personalizations.length,
      batches: batches.length,
      succeeded: 0,
      failed: [],
    };

    for (let index = 0; index < batches.length; index++) {
      const batch = batches[index];
      const body = params.template
        ? { templateId: params.template }
        : params.html
        ? { html: params.html }
        : { text: params.text as string };
      const msg: MailDataRequired = {
        from,
        personalizations: batch,
        ...body,
      };
      if (params.subject !== undefined) msg.subject = params.subject;
      if (params.template && params.data !== undefined) {
        msg.dynamicTemplateData = params.data as Record<string, any>;
      }
      if (params.template && params.html) msg.html = params.html;
      if (params.template && params.text) msg.text = params.text;
      if (attachments) msg.attachments = attachments;
      this.applyEnvelopeOptions(msg, params);

      try {
        await this.dispatch(msg);
        result.succeeded += batch.length;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Bulk email batch ${index + 1}/${batches.length} failed: ${message}`
        );
        if (params.stopOnError) throw error;
        result.failed.push({
          batchIndex: index,
          recipients: maskEmailList(
            batch.flatMap((p) => toArray(p.to as string | string[])),
            this.masking
          ),
          error: message,
          statusCode: getErrorStatusCode(error),
        });
      }
    }

    this.logger.log(
      `Bulk email finished: ${result.succeeded}/${result.total} recipient(s) succeeded`
    );
    return result;
  }

  /**
   * Returns the messages captured while `dryRun` mode is enabled (most recent last,
   * at most 500 kept). Useful for asserting on outgoing emails in tests.
   *
   * @example
   * const [msg] = sendgridService.getDryRunMessages();
   * expect(msg.templateId).toBe('d-welcome');
   *
   * @returns A copy of the captured SendGrid request payloads
   * @since 2.2.0
   */
  getDryRunMessages(): MailDataRequired[] {
    return [...this.dryRunMessages];
  }

  /**
   * Clears messages captured in `dryRun` mode.
   * @since 2.2.0
   */
  clearDryRunMessages(): void {
    this.dryRunMessages.length = 0;
  }

  /**
   * Applies the optional envelope fields (cc, bcc, replyTo, categories, customArgs,
   * sendAt, headers, asm, batchId, ipPoolName) to a message. Only fields that were
   * explicitly provided are set, so messages without them are unchanged.
   */
  private applyEnvelopeOptions(
    msg: MailDataRequired,
    params: Partial<
      Pick<
        EmailParams<object>,
        | 'cc'
        | 'bcc'
        | 'replyTo'
        | 'categories'
        | 'customArgs'
        | 'sendAt'
        | 'headers'
        | 'asm'
        | 'batchId'
        | 'ipPoolName'
      >
    >
  ): void {
    if (params.cc !== undefined) {
      if (!checkValidEmailList(toArray(params.cc))) {
        throw new BadRequestException('Invalid cc email address provided');
      }
      msg.cc = params.cc;
    }
    if (params.bcc !== undefined) {
      if (!checkValidEmailList(toArray(params.bcc))) {
        throw new BadRequestException('Invalid bcc email address provided');
      }
      msg.bcc = params.bcc;
    }
    const replyTo = params.replyTo ?? this.options.defaultReplyTo;
    if (replyTo !== undefined) {
      if (!checkValidEmailList([replyTo])) {
        throw new BadRequestException('Invalid replyTo email address provided');
      }
      msg.replyTo = replyTo;
    }
    if (params.categories !== undefined) msg.categories = params.categories;
    if (params.customArgs !== undefined) msg.customArgs = params.customArgs;
    if (params.sendAt !== undefined) msg.sendAt = toUnixSeconds(params.sendAt);
    if (params.headers !== undefined) msg.headers = params.headers;
    if (params.asm !== undefined) msg.asm = params.asm;
    if (params.batchId !== undefined) msg.batchId = params.batchId;
    if (params.ipPoolName !== undefined) msg.ipPoolName = params.ipPoolName;
  }

  /**
   * Sends a message through SendGrid honouring dryRun, sandboxMode and retry options.
   */
  private async dispatch(msg: MailDataRequired): Promise<void> {
    if (this.options.sandboxMode) {
      msg.mailSettings = {
        ...(msg.mailSettings ?? {}),
        sandboxMode: { enable: true },
      };
    }

    if (this.options.dryRun) {
      this.dryRunMessages.push(msg);
      if (this.dryRunMessages.length > DRY_RUN_BUFFER_LIMIT) {
        this.dryRunMessages.shift();
      }
      this.logger.log('[dry-run] Email not sent (dryRun mode is enabled)');
      return;
    }

    await withRetry(
      () => this.sgService.send(msg),
      this.retryOptions,
      (attempt, delayMs, error) => {
        const status = getErrorStatusCode(error);
        this.logger.warn(
          `SendGrid request failed${
            status ? ` with status ${status}` : ''
          }; retry ${attempt}/${this.retryOptions.retries} in ${delayMs}ms`
        );
      }
    );
  }

  /**
   * Initializes the SendGrid service with API key
   * @throws Error if initialization fails
   */
  onModuleInit() {
    try {
      this.logger.log('Initializing SendGrid service...');
      this.sgService = new MailService();
      this.sgService.setApiKey(this.options.apiKey);
      this.logger.log('SendGrid service initialized successfully');
    } catch (error) {
      this.logger.error('Failed to initialize SendGrid service:', error.stack);
      this.logger.error('Not able to initialize sendgrid service.');
      throw error;
    }
  }
}

/**
 * Interface for email parameters
 * @interface EmailParams
 * @property {string | string[]} to - Recipient email address or array of addresses
 * @property {string} [from] - Sender email address
 * @property {string} [template] - SendGrid template ID
 * @property {Record<string, any>} [data] - Dynamic template data
 * @property {string} [text] - Plain text content
 * @property {string} [fileName] - Attachment file name
 * @property {string} [url] - Attachment URL
 * @property {string} [html] - HTML content
 * @property {string} [subject] - Email subject
 * @property {Array<{ content: string | Buffer; filename: string; type: string; disposition?: string; contentId?: string; }>} [attachments] - Email attachments — content can be a base64 string or a raw Buffer (e.g. from Multer)
 */
export interface EmailParams<TData extends object = Record<string, any>> {
  /** Recipient email address or array of addresses */
  to: string | string[];
  /** Sender email address */
  from?: string;
  /** SendGrid template ID */
  template?: string;
  /** Dynamic template data. Use the generic parameter for type-safe template variables. */
  data?: TData;
  /** Plain text content */
  text?: string;
  /** Attachment file name */
  fileName?: string;
  /** Attachment URL */
  url?: string;
  /** HTML content */
  html?: string;
  /** Email subject */
  subject?: string;
  /** Email attachments */
  attachments?: Array<{
    /** Base64 string or raw Buffer — Buffer will be auto-converted to base64 */
    content: string | Buffer;
    filename: string;
    type: string;
    disposition?: string;
    contentId?: string;
  }>;
  /** CC recipient(s). @since 2.2.0 */
  cc?: string | string[];
  /** BCC recipient(s). @since 2.2.0 */
  bcc?: string | string[];
  /** Reply-To address (falls back to the `defaultReplyTo` module option). @since 2.2.0 */
  replyTo?: string;
  /** SendGrid categories for analytics (max 10). @since 2.2.0 */
  categories?: string[];
  /** Custom arguments, returned in SendGrid event webhooks. @since 2.2.0 */
  customArgs?: Record<string, string>;
  /**
   * Schedule the email: a `Date` or a UNIX timestamp in seconds
   * (SendGrid allows up to 72 hours in the future). @since 2.2.0
   */
  sendAt?: Date | number;
  /** Custom email headers. @since 2.2.0 */
  headers?: Record<string, string>;
  /** Unsubscribe group settings (SendGrid Advanced Suppression Manager). @since 2.2.0 */
  asm?: { groupId: number; groupsToDisplay?: number[] };
  /** SendGrid batch id (allows cancelling/pausing scheduled sends). @since 2.2.0 */
  batchId?: string;
  /** SendGrid IP pool name. @since 2.2.0 */
  ipPoolName?: string;
}
