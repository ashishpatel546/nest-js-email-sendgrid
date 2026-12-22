# Changelog

All notable changes to this project are documented in this file.
This project follows [Semantic Versioning](https://semver.org/).

## [2.2.1] - 2026-12-22

### Fixed

- With `masking: true`, a malformed recipient address (for example `"not-an-email"`, no `@`) made the send methods throw a `TypeError` while writing the log line, before validation ran. They now reject with `BadRequestException` (HTTP 400) as they do with masking off. Malformed values are logged as `***`. Masking of valid addresses is unchanged.

## [2.2.0] - 2026-12-21

No breaking changes. With no new options set, requests sent to SendGrid are identical to 2.1.x.

### Added

- `sendBulkEmail()` — one email per recipient via SendGrid personalizations, with shared + per-recipient template data, subject, customArgs, sendAt and headers. Automatically chunked to SendGrid's limit of 1000 recipients per request; failed batches are reported (or thrown with `stopOnError`).
- Typed dynamic template data: `EmailParams<TData>`, `sendEmailFromTemplate<TData>()`, `sendEmailUsingFileAttachment<TData>()` (generic defaults to `Record<string, any>`).
- New optional `EmailParams` fields: `cc`, `bcc`, `replyTo`, `categories`, `customArgs`, `sendAt` (`Date` or UNIX seconds), `headers`, `asm`, `batchId`, `ipPoolName`. cc/bcc/replyTo are validated.
- New module options:
  - `defaultReplyTo` — default Reply-To address.
  - `sandboxMode` — SendGrid sandbox mode (validated, not delivered). SMTP URL-attachment emails are skipped in this mode.
  - `dryRun` — no network calls; messages recorded in memory, readable via `getDryRunMessages()` / `clearDryRunMessages()`.
  - `retry` — retry on HTTP 429/5xx and transient network errors with exponential backoff + jitter, honouring `Retry-After`. Disabled by default.
- New exports: `SENDGRID_OPTIONS` token, `SENDGRID_MAX_RECIPIENTS_PER_REQUEST`, `BulkEmailParams`, `BulkRecipient`, `BulkEmailResult`, `BulkEmailBatchFailure`, `SendgridRetryOptions`.
- Jest unit test suite (`npm test`).

### Changed

- Peer dependencies widened: `@nestjs/common` / `@nestjs/core` `^10.0.0 || ^11.0.0`.
- Published package no longer includes `dist/tsconfig.tsbuildinfo` (smaller install).
- README: corrected the Quick Start example (`template`/`data`), the configuration table and the error-handling section.

## [2.1.2] - docs

- Documentation and migration guide updates.

## [2.1.0]

- `attachments[].content` accepts a `Buffer`.
- New `sendEmailUsingFileAttachment()` method.

## [2.0.0]

- **Breaking:** `sendEmailWithS3Attachment` renamed to `sendEmailWithUrlAttachment`.
