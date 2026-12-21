import type { EmailParams } from '../sendgrid.service';

/**
 * A single recipient (personalization) of a bulk send.
 * Each recipient receives an individual copy of the email: recipients never see each other.
 * @since 2.2.0
 */
export interface BulkRecipient<TData extends object = Record<string, any>> {
  /** Recipient email address(es) for this personalization */
  to: string | string[];
  /** CC address(es) for this personalization */
  cc?: string | string[];
  /** BCC address(es) for this personalization */
  bcc?: string | string[];
  /** Per-recipient dynamic template data, deep-merged over the shared `data` */
  data?: Partial<TData>;
  /** Per-recipient subject override */
  subject?: string;
  /** Per-recipient custom args (returned in SendGrid event webhooks) */
  customArgs?: Record<string, string>;
  /** Per-recipient scheduled send time (Date or UNIX timestamp in seconds) */
  sendAt?: Date | number;
  /** Per-recipient headers */
  headers?: Record<string, string>;
}

/**
 * Parameters for `SendgridService.sendBulkEmail()`.
 * Shared fields (template/html/text, subject, attachments, categories...) apply to every
 * recipient; per-recipient fields live in `recipients`.
 * @since 2.2.0
 */
export interface BulkEmailParams<TData extends object = Record<string, any>>
  extends Omit<EmailParams<TData>, 'to' | 'cc' | 'bcc' | 'data'> {
  /** Dynamic template data shared by every recipient (merged with per-recipient `data`) */
  data?: Partial<TData>;
  /** The recipients. Automatically split into requests of at most `batchSize` recipients. */
  recipients: Array<BulkRecipient<TData>>;
  /**
   * Maximum number of recipients (to + cc + bcc) per SendGrid API request.
   * SendGrid allows at most 1000; larger values are clamped to 1000.
   * @default 1000
   */
  batchSize?: number;
  /**
   * Stop at the first failed batch and throw its error.
   * When `false` (default) remaining batches are still sent and failures are reported
   * in the returned `BulkEmailResult.failed` array.
   * @default false
   */
  stopOnError?: boolean;
}

/** A batch that failed during a bulk send. @since 2.2.0 */
export interface BulkEmailBatchFailure {
  /** Zero-based index of the failed batch */
  batchIndex: number;
  /** Primary (`to`) recipients of the failed batch */
  recipients: string[];
  /** Error message */
  error: string;
  /** HTTP status code returned by SendGrid, when available */
  statusCode?: number;
}

/** Result of `SendgridService.sendBulkEmail()`. @since 2.2.0 */
export interface BulkEmailResult {
  /** Number of personalizations (recipients entries) requested */
  total: number;
  /** Number of API requests (batches) made */
  batches: number;
  /** Number of personalizations in successful batches */
  succeeded: number;
  /** Details of failed batches (empty when everything succeeded) */
  failed: BulkEmailBatchFailure[];
}
