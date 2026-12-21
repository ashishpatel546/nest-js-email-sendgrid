# NestJS SendGrid Integration

A robust NestJS module for seamless SendGrid email integration, providing an easy-to-use interface for sending emails using SendGrid's API.

## Features

- 🚀 Easy integration with NestJS applications
- 📧 Support for template-based emails
- 🎨 Custom HTML and plain text emails
- ⚡ Type-safe email parameters
- 🔒 Secure API key configuration
- 🎭 Email masking support for secure logging
- 📎 URL-based attachments from any public cloud storage (AWS S3, Google Cloud Storage, Azure Blob, CDN links)
- 📂 File buffer attachments — send in-memory files (e.g. Multer uploads) directly as email attachments without writing to disk
- 👥 **Bulk send** with per-recipient personalization, automatically chunked to SendGrid's 1000-recipient limit _(new in 2.2.0)_
- 🧩 **Type-safe dynamic template data** via generics _(new in 2.2.0)_
- ⏰ **Scheduled send**, cc/bcc, reply-to, categories, custom args, headers, unsubscribe groups _(new in 2.2.0)_
- 🔁 **Automatic retries** with exponential backoff on 429 / 5xx _(new in 2.2.0)_
- 🧪 **Sandbox mode & dry-run mode** for staging, CI and unit tests — no real emails sent _(new in 2.2.0)_
- ✅ Supports NestJS 10 and 11

## Installation

```bash
npm install @sologence/nest-js-email-sendgrid
```

## Quick Start

1. Import the module in your `app.module.ts`. You can use either synchronous registration or async registration:

### Synchronous Registration

```typescript
import { SendgridModule } from '@sologence/nest-js-email-sendgrid';

@Module({
  imports: [
    SendgridModule.register({
      apiKey: 'YOUR_SENDGRID_API_KEY',
      defaultFromEmail: 'your@email.com',
      isGlobal: true, // optional, defaults to false
      masking: true, //to enable masking while logging the email default false
    }),
  ],
})
export class AppModule {}
```

### Asynchronous Registration

```typescript
import { SendgridModule } from '@sologence/nest-js-email-sendgrid';

@Module({
  imports: [
    SendgridModule.registerAsync({
      imports: [ConfigModule], // optional: import modules that are needed for config
      useFactory: async (configService: ConfigService) => ({
        apiKey: configService.get('SENDGRID_API_KEY'),
        defaultFromEmail: configService.get('SENDGRID_FROM_EMAIL'),
        isGlobal: true, // optional, defaults to false
        masking: true, //to enable masking while logging the email default false
      }),
      inject: [ConfigService], // optional: services to inject into useFactory
    }),
  ],
})
export class AppModule {}
```

2. Inject and use the service in your components:

```typescript
import { SendgridService } from '@sologence/nest-js-email-sendgrid';

@Injectable()
export class YourService {
  constructor(private readonly sendgridService: SendgridService) {}

  async sendWelcomeEmail(to: string) {
    await this.sendgridService.sendEmailFromTemplate({
      to,
      from: 'your@email.com', // optional, falls back to defaultFromEmail
      template: 'd-your-template-id',
      data: {
        name: 'John Doe',
      },
    });
  }
}
```

## API Reference

### SendgridService Methods

#### `sendEmailFromTemplate(params: EmailParams)`

Send emails using a SendGrid dynamic template. Attachments are **optional** — you can include them via the `attachments` array (base64 string or Buffer) or a public `url`, but they are not required.

```typescript
// Without attachments
await sendgridService.sendEmailFromTemplate({
  to: 'recipient@example.com',
  from: 'sender@example.com', // optional if defaultFromEmail is set
  subject: 'Welcome!',
  template: 'd-your-template-id',
  data: {
    name: 'John Doe',
  },
});

// With optional file attachment (base64 string or Buffer both accepted)
await sendgridService.sendEmailFromTemplate({
  to: 'recipient@example.com',
  subject: 'Welcome with attachment',
  template: 'd-your-template-id',
  data: { name: 'John Doe' },
  attachments: [
    {
      content: file.buffer, // Buffer or base64 string
      filename: file.originalname,
      type: file.mimetype,
    },
  ],
});
```

#### `sendEmailUsingFileAttachment(params: EmailParams)`

Dedicated method for sending emails where **one or more file attachments are required**. Throws a `BadRequestException` immediately if no attachments are provided.

This is the recommended method when your backend receives a file upload (e.g. via Multer/Swagger) and needs to forward it as an email attachment, because:

- It makes the attachment intent explicit in your code
- It validates attachment presence upfront
- It accepts `Buffer` directly — no manual base64 conversion needed

**Supported attachment content formats:**

| Format          | Example                                    | Notes                               |
| --------------- | ------------------------------------------ | ----------------------------------- |
| `Buffer`        | `file.buffer` (Multer)                     | Auto-converted to base64 internally |
| `base64 string` | `fs.readFileSync(path).toString('base64')` | Used as-is                          |

**Supported email body types** (provide one):

| Body type         | Param               | Notes                           |
| ----------------- | ------------------- | ------------------------------- |
| SendGrid template | `template` + `data` | Dynamic template with variables |
| Custom HTML       | `html`              | Raw HTML string                 |
| Plain text        | `text`              | Plain text string               |

```typescript
// From a Multer file upload (e.g. via Swagger @ApiConsumes('multipart/form-data'))
@Post('send-with-file')
@UseInterceptors(FileInterceptor('file'))
async sendWithFile(@UploadedFile() file: Express.Multer.File) {
  await this.sendgridService.sendEmailUsingFileAttachment({
    to: 'recipient@example.com',
    subject: 'Your uploaded document',
    template: 'd-your-template-id',     // SendGrid template
    data: { name: 'John' },
    attachments: [{
      content: file.buffer,             // Buffer — auto-converted to base64 internally
      filename: file.originalname,
      type: file.mimetype,
    }],
  });
}

// With custom HTML body instead of a template
await sendgridService.sendEmailUsingFileAttachment({
  to: 'recipient@example.com',
  subject: 'Invoice attached',
  html: '<h1>Please find your invoice attached.</h1>',
  attachments: [{
    content: file.buffer,
    filename: 'invoice.pdf',
    type: 'application/pdf',
  }],
});

// Multiple attachments
await sendgridService.sendEmailUsingFileAttachment({
  to: ['user1@example.com', 'user2@example.com'],
  subject: 'Reports',
  text: 'Monthly reports attached.',
  attachments: [
    { content: report1Buffer, filename: 'report1.pdf', type: 'application/pdf' },
    { content: report2Buffer, filename: 'report2.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  ],
});
```

##### Parameters

| Parameter     | Type                  | Required | Description                                       |
| ------------- | --------------------- | -------- | ------------------------------------------------- |
| `to`          | `string \| string[]`  | Yes      | Recipient email address(es)                       |
| `from`        | `string`              | No       | Sender address (falls back to `defaultFromEmail`) |
| `subject`     | `string`              | Yes      | Email subject                                     |
| `attachments` | `Attachment[]`        | **Yes**  | At least one attachment required                  |
| `template`    | `string`              | No\*     | SendGrid template ID                              |
| `data`        | `Record<string, any>` | No       | Dynamic template variables                        |
| `html`        | `string`              | No\*     | Custom HTML body                                  |
| `text`        | `string`              | No\*     | Plain text body                                   |

\* Provide one of `template`, `html`, or `text` as the email body.

##### Attachment Object

| Property      | Type               | Required | Description                                           |
| ------------- | ------------------ | -------- | ----------------------------------------------------- |
| `content`     | `Buffer \| string` | Yes      | Raw Buffer (e.g. `file.buffer`) or base64 string      |
| `filename`    | `string`           | Yes      | Attachment file name (e.g. `file.originalname`)       |
| `type`        | `string`           | Yes      | MIME type (e.g. `file.mimetype`, `'application/pdf'`) |
| `disposition` | `string`           | No       | `'attachment'` (default) or `'inline'`                |
| `contentId`   | `string`           | No       | Content ID for inline attachments                     |

> **Choosing between `sendEmailFromTemplate` and `sendEmailUsingFileAttachment`:**
>
> - Use `sendEmailFromTemplate` when the email body is the primary concern and attachments are incidental/optional.
> - Use `sendEmailUsingFileAttachment` when the file attachment is the primary concern (e.g. forwarding an uploaded file). It enforces that attachments are present and accepts `Buffer` from in-memory uploads directly.

#### `sendEmailCustomHtmlBody(params: EmailParams)`

Send emails with custom HTML content. Attachments are optional.

```typescript
await sendgridService.sendEmailCustomHtmlBody({
  to: 'recipient@example.com',
  from: 'sender@example.com',
  subject: 'Hello',
  html: '<h1>Hello World!</h1>',
});
```

#### `sendEmailCustomText(params: EmailParams)`

Send plain text emails. Attachments are optional.

```typescript
await sendgridService.sendEmailCustomText({
  to: 'recipient@example.com',
  from: 'sender@example.com',
  subject: 'Hello',
  text: 'Hello World!',
});
```

### New in v2.2.0

#### Type-safe dynamic template data

`EmailParams`, `sendEmailFromTemplate` and `sendEmailUsingFileAttachment` accept an optional generic so the compiler checks your template variables. Without the generic, everything behaves exactly as before (`Record<string, any>`).

```typescript
interface WelcomeTemplate {
  name: string;
  plan: 'free' | 'pro';
}

await sendgridService.sendEmailFromTemplate<WelcomeTemplate>({
  to: 'jane@example.com',
  template: 'd-welcome',
  data: { name: 'Jane', plan: 'pro' }, // ✅ type-checked
});
```

#### cc, bcc, reply-to, categories, custom args, scheduling

All SendGrid-based methods (`sendEmailFromTemplate`, `sendEmailCustomHtmlBody`, `sendEmailCustomText`, `sendEmailUsingFileAttachment`, `sendBulkEmail`) accept these optional fields. They are only added to the request when you set them.

```typescript
await sendgridService.sendEmailCustomHtmlBody({
  to: 'customer@example.com',
  cc: 'account-manager@example.com',
  bcc: ['audit@example.com'],
  replyTo: 'support@example.com',
  subject: 'Your invoice',
  html: '<p>Thanks for your order!</p>',
  categories: ['invoice'], // shows up in SendGrid stats
  customArgs: { orderId: '1234' }, // returned in event webhooks
  sendAt: new Date(Date.now() + 60 * 60 * 1000), // schedule (Date or UNIX seconds, max 72h ahead)
  headers: { 'X-Entity-Ref-ID': '1234' },
  asm: { groupId: 42 }, // unsubscribe group
});
```

| Field        | Type                       | Description                                                        |
| ------------ | -------------------------- | ------------------------------------------------------------------ |
| `cc`         | `string \| string[]`       | CC recipients (validated)                                          |
| `bcc`        | `string \| string[]`       | BCC recipients (validated)                                         |
| `replyTo`    | `string`                   | Reply-To address (falls back to the `defaultReplyTo` module option) |
| `categories` | `string[]`                 | SendGrid categories for analytics                                  |
| `customArgs` | `Record<string, string>`   | Custom args echoed back in event webhooks                          |
| `sendAt`     | `Date \| number`           | Scheduled send time (`Date` or UNIX timestamp in seconds)          |
| `headers`    | `Record<string, string>`   | Custom headers                                                     |
| `asm`        | `{ groupId, groupsToDisplay? }` | Unsubscribe group (Advanced Suppression Manager)              |
| `batchId`    | `string`                   | Batch id, lets you cancel/pause scheduled sends                    |
| `ipPoolName` | `string`                   | IP pool to send from                                               |

`sendEmailWithUrlAttachment` (SMTP) supports `cc`, `bcc`, `replyTo` and `headers`.

#### `sendBulkEmail(params: BulkEmailParams)`

Send one individual email per recipient using SendGrid personalizations — recipients never see each other, each one can get their own template data, subject and custom args, and large lists are automatically split into requests of at most 1000 recipients.

```typescript
const result = await sendgridService.sendBulkEmail<{ name: string; product: string }>({
  template: 'd-newsletter',
  data: { product: 'Widget Pro' }, // shared by everyone
  categories: ['newsletter'],
  recipients: users.map((u) => ({
    to: u.email,
    data: { name: u.firstName }, // merged with the shared data
    customArgs: { userId: String(u.id) },
  })),
});

// => { total: 2500, batches: 3, succeeded: 2500, failed: [] }
```

| Option        | Type                | Default | Description                                                                                 |
| ------------- | ------------------- | ------- | ------------------------------------------------------------------------------------------- |
| `recipients`  | `BulkRecipient[]`   | —       | `{ to, cc?, bcc?, data?, subject?, customArgs?, sendAt?, headers? }` per recipient          |
| `template` / `html` / `text` | `string` | — | Email body (one is required)                                                            |
| `batchSize`   | `number`            | `1000`  | Max recipients (to + cc + bcc) per API request (clamped to 1000)                            |
| `stopOnError` | `boolean`           | `false` | Throw on the first failed batch instead of continuing and reporting it in `result.failed`   |

All other `EmailParams` fields (`subject`, `from`, `attachments`, `categories`, `replyTo`, `sendAt`, ...) are shared by all recipients. Failed batches are reported with their (masked, if masking is on) recipients, error message and HTTP status code.

#### Automatic retries

Turn on retries for transient failures (HTTP 429, 5xx, connection resets). Uses exponential backoff with jitter and honours SendGrid's `Retry-After` header. 4xx errors are never retried. Retries are **off** unless you configure them.

```typescript
SendgridModule.register({
  apiKey: process.env.SENDGRID_API_KEY,
  defaultFromEmail: 'noreply@example.com',
  retry: { retries: 3, initialDelayMs: 500, maxDelayMs: 10_000 }, // or simply `retry: {}`
});
```

#### Sandbox mode and dry-run mode (testing)

- `sandboxMode: true` — requests go to SendGrid and are fully validated (API key, template id, payload), but **nothing is delivered**. Great for staging and CI smoke tests.
- `dryRun: true` — **no network call at all**. Messages are logged and kept in memory so you can assert on them in unit / e2e tests.

```typescript
// app.module.ts
SendgridModule.register({
  apiKey: process.env.SENDGRID_API_KEY,
  defaultFromEmail: 'noreply@example.com',
  dryRun: process.env.NODE_ENV === 'test',
  sandboxMode: process.env.NODE_ENV === 'staging',
});

// some.e2e-spec.ts
const sendgrid = app.get(SendgridService);
await request(app.getHttpServer()).post('/signup').send({ email: 'jane@example.com' });

const [mail] = sendgrid.getDryRunMessages();
expect(mail.templateId).toBe('d-welcome');
expect(mail.to).toBe('jane@example.com');
sendgrid.clearDryRunMessages();
```

> `sendEmailWithUrlAttachment` uses SMTP, which has no sandbox equivalent, so it is **skipped** (not sent) when either `sandboxMode` or `dryRun` is enabled, and resolves with a placeholder result.

### Sending Emails with URL Attachments

> **⚠ Breaking Change (v2.x):** The method `sendEmailWithS3Attachment` has been renamed to
> `sendEmailWithUrlAttachment` to better reflect its capability. It supports **any publicly
> accessible URL** — AWS S3, Google Cloud Storage, Azure Blob Storage, CDN links, or any
> direct HTTPS file link. Please update all existing usages of `sendEmailWithS3Attachment`.

The module supports sending emails with attachments fetched directly from any public URL using Nodemailer transport:

```typescript
// Inject the service
constructor(private readonly sendgridService: SendgridService) {}

// Send email with a URL-based attachment (S3, GCS, Azure, CDN, etc.)
await this.sendgridService.sendEmailWithUrlAttachment({
  to: 'recipient@example.com',
  from: 'sender@example.com', // optional if defaultFromEmail is set
  subject: 'Document Attached',
  text: 'Please find the attached document',
  url: 'https://your-bucket.s3.amazonaws.com/path/to/file', // or any public URL
  fileName: 'document.pdf' // optional, defaults to 'attachment'
});
```

#### URL Attachment Parameters

| Parameter | Type               | Required | Description                                             |
| --------- | ------------------ | -------- | ------------------------------------------------------- |
| to        | string \| string[] | Yes      | Recipient email address(es)                             |
| from      | string             | No       | Sender email address (falls back to defaultFromEmail)   |
| subject   | string             | Yes      | Email subject                                           |
| text      | string             | Yes      | Email body text                                         |
| url       | string             | Yes      | Full public URL to the file (S3, GCS, Azure, CDN, etc.) |
| fileName  | string             | No       | Custom filename for the attachment                      |

#### Response

The method returns a Promise that resolves to the Nodemailer send result object.

## Configuration Options

| Option             | Type                    | Default     | Description                                                                         |
| ------------------ | ----------------------- | ----------- | ----------------------------------------------------------------------------------- |
| `apiKey`           | `string`                | —           | Your SendGrid API key                                                               |
| `defaultFromEmail` | `string`                | —           | Default sender email address                                                        |
| `masking`          | `boolean`               | `false`     | Mask email addresses in logs                                                        |
| `isGlobal`         | `boolean`               | `false`     | Register the module globally                                                        |
| `defaultReplyTo`   | `string`                | —           | Default Reply-To for every email _(2.2.0)_                                           |
| `sandboxMode`      | `boolean`               | `false`     | SendGrid sandbox mode: validate but don't deliver _(2.2.0)_                          |
| `dryRun`           | `boolean`               | `false`     | Don't call SendGrid at all; record messages for tests _(2.2.0)_                      |
| `retry`            | `SendgridRetryOptions`  | disabled    | `{ retries?, initialDelayMs?, maxDelayMs?, factor? }` — retry 429/5xx _(2.2.0)_       |

The `SENDGRID_OPTIONS` injection token is exported, so you can read or override the resolved options in tests.

## Error Handling

- Invalid input (bad recipient/sender/cc/bcc/replyTo addresses, missing attachments, invalid `sendAt`) throws a NestJS `BadRequestException` **before** any request is made.
- Errors returned by SendGrid are re-thrown unchanged (a `ResponseError` from `@sendgrid/mail` with `code` = HTTP status and `response.body` with details), after any configured retries.

```typescript
import { BadRequestException } from '@nestjs/common';

try {
  await sendgridService.sendEmailFromTemplate(params);
} catch (error) {
  if (error instanceof BadRequestException) {
    // invalid input
  } else if (error?.code === 401 || error?.code === 403) {
    // API key / sender identity problem
  } else {
    // other SendGrid / network error — error.response?.body has details
  }
}
```

## Migration Guide

### v2.1.x → v2.2.0

**No breaking changes.** All existing code keeps working without modification, and with no new options set the requests sent to SendGrid are identical to v2.1.x.

- New optional `EmailParams` fields: `cc`, `bcc`, `replyTo`, `categories`, `customArgs`, `sendAt`, `headers`, `asm`, `batchId`, `ipPoolName`.
- New optional module options: `defaultReplyTo`, `sandboxMode`, `dryRun`, `retry`.
- New methods: `sendBulkEmail()`, `getDryRunMessages()`, `clearDryRunMessages()`.
- `EmailParams<TData>` and the template methods accept an optional generic for typed template data (defaults to `Record<string, any>`).
- New exports: `SENDGRID_OPTIONS`, `SENDGRID_MAX_RECIPIENTS_PER_REQUEST`, `BulkEmailParams`, `BulkRecipient`, `BulkEmailResult`, `BulkEmailBatchFailure`, `SendgridRetryOptions`.
- Peer dependencies widened to support NestJS 10 **and** 11.

### v2.0.x → v2.1.x

**No breaking changes.** This is a backward-compatible feature release. All existing code continues to work without modification.

> `v2.1.1` is a documentation-only patch — no code changes from `v2.1.0`.

**New capabilities added:**

#### 1. `attachments[].content` now accepts `Buffer`

Previously only a base64 string was accepted. You can now pass a raw `Buffer` and the package converts it internally.

```typescript
// Before (v2.0.x) — manual conversion required
attachments: [
  {
    content: file.buffer.toString('base64'), // ← had to do this yourself
    filename: file.originalname,
    type: file.mimetype,
  },
];

// After (v2.1.0) — pass Buffer directly
attachments: [
  {
    content: file.buffer, // ← Buffer now accepted natively
    filename: file.originalname,
    type: file.mimetype,
  },
];
```

#### 2. New method: `sendEmailUsingFileAttachment()`

A dedicated method for attachment-first email flows. If you were using `sendEmailFromTemplate` to send file attachments, consider migrating to this method for clearer intent and upfront validation.

```typescript
// Before (v2.0.x)
await sendgridService.sendEmailFromTemplate({
  to: 'user@example.com',
  subject: 'Doc',
  template: 'd-xxx',
  attachments: [
    {
      content: file.buffer.toString('base64'),
      filename: 'doc.pdf',
      type: 'application/pdf',
    },
  ],
});

// After (v2.1.0) — recommended when attachment is the primary purpose
await sendgridService.sendEmailUsingFileAttachment({
  to: 'user@example.com',
  subject: 'Doc',
  template: 'd-xxx',
  attachments: [
    { content: file.buffer, filename: 'doc.pdf', type: 'application/pdf' },
  ],
});
```

> `sendEmailFromTemplate()` still works and still accepts attachments — migrating to `sendEmailUsingFileAttachment()` is recommended but not required.

---

### v1.x → v2.x

**Contains breaking changes.**

#### `sendEmailWithS3Attachment` renamed to `sendEmailWithUrlAttachment`

The method was renamed to reflect that it supports any public URL (S3, GCS, Azure Blob, CDN), not just AWS S3.

```typescript
// Before (v1.x)
await sendgridService.sendEmailWithS3Attachment({ ... });

// After (v2.x)
await sendgridService.sendEmailWithUrlAttachment({ ... });
```

The parameters and return value are identical — only the method name changed.

---

## Contributing

We welcome contributions! Please feel free to submit a Pull Request.

```bash
npm install
npm test        # jest unit tests (SendGrid is mocked — no emails are sent)
npm run build
```

## License

MIT License - see the [LICENSE](LICENSE) file for details.

## Support

For support, please create an issue in the GitHub repository or contact our support team.
