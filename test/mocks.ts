export const mockSend = jest.fn();
export const mockSetApiKey = jest.fn();
export const mockSendMail = jest.fn();

jest.mock('@sendgrid/mail', () => ({
  MailService: jest.fn().mockImplementation(() => ({
    setApiKey: mockSetApiKey,
    send: mockSend,
  })),
}));

jest.mock('nodemailer', () => ({
  createTransport: jest.fn().mockImplementation(() => ({
    sendMail: mockSendMail,
  })),
}));
