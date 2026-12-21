import { ModuleMetadata, Provider, Type } from '@nestjs/common';

/**
 * Configuration options for SendGrid Module
 * @interface SendgridModuleOptions
 * @property {string} apiKey - SendGrid API key
 * @property {string} defaultFromEmail - Default sender email address
 * @property {boolean} [masking=false] - Enable/disable email masking in logs for privacy
 * @property {boolean} [isGlobal=false] - Make the module global (available throughout the application)
 */
export interface SendgridModuleOptions {
  apiKey: string;
  defaultFromEmail: string;
  masking?: boolean;
  isGlobal?: boolean;
  /**
   * Default Reply-To address applied to every email that does not set `replyTo` itself.
   * @since 2.2.0
   */
  defaultReplyTo?: string;
  /**
   * Enable SendGrid's native sandbox mode. Requests are sent to the SendGrid API and
   * validated (API key, payload, template id...) but **no email is delivered**.
   * Ideal for staging/CI. The SMTP-based `sendEmailWithUrlAttachment` is skipped
   * (not sent) while sandbox mode is on, because SMTP has no sandbox equivalent.
   * @default false
   * @since 2.2.0
   */
  sandboxMode?: boolean;
  /**
   * Dry-run mode: nothing is sent and no network call is made. Built messages are
   * logged and recorded in memory (see `SendgridService.getDryRunMessages()`), which
   * makes it ideal for unit/e2e tests and local development.
   * @default false
   * @since 2.2.0
   */
  dryRun?: boolean;
  /**
   * Retry failed SendGrid API calls on HTTP 429, 5xx and transient network errors
   * using exponential backoff with jitter (honours `Retry-After`). Disabled when
   * omitted; pass `{}` to enable with defaults (3 retries, 500ms initial delay).
   * @since 2.2.0
   */
  retry?: SendgridRetryOptions;
}

/**
 * Retry configuration for SendGrid API calls.
 * @since 2.2.0
 */
export interface SendgridRetryOptions {
  /** Maximum number of retries after the first attempt. @default 3 */
  retries?: number;
  /** Delay before the first retry, in milliseconds. @default 500 */
  initialDelayMs?: number;
  /** Upper bound for any single delay, in milliseconds. @default 10000 */
  maxDelayMs?: number;
  /** Exponential growth factor between retries. @default 2 */
  factor?: number;
}

export interface SendgridModuleOptionsFactory {
  createSendgridModuleOptions():
    | Promise<SendgridModuleOptions>
    | SendgridModuleOptions;
}

export interface SendgridModuleAsyncOptions
  extends Pick<ModuleMetadata, 'imports'> {
  /** Existing provider to use for creating S3ModuleOptions */
  useExisting?: Type<SendgridModuleOptionsFactory>;
  /** Class to instantiate for creating S3ModuleOptions */
  useClass?: Type<SendgridModuleOptionsFactory>;
  /** Factory function to create S3ModuleOptions */
  useFactory?: (
    ...args: any[]
  ) => Promise<SendgridModuleOptions> | SendgridModuleOptions;
  /** Injectable dependencies for the useFactory function */
  inject?: any[];
  /** Make the module global */
  isGlobal?: boolean;
}
