import 'reflect-metadata';
import { mockSend } from './mocks';
import { Injectable, Logger, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  SENDGRID_OPTIONS,
  SendgridModule,
  SendgridModuleOptions,
  SendgridModuleOptionsFactory,
  SendgridService,
} from '../src';

const options: SendgridModuleOptions = {
  apiKey: 'SG.test',
  defaultFromEmail: 'sender@example.com',
  dryRun: true,
};

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});

describe('SendgridModule', () => {
  it('register() provides SendgridService and options', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SendgridModule.register(options)],
    }).compile();
    await moduleRef.init();
    const service = moduleRef.get(SendgridService);
    expect(service).toBeInstanceOf(SendgridService);
    expect(moduleRef.get(SENDGRID_OPTIONS)).toEqual(options);
    await service.sendEmailCustomText({ to: 'a@example.com', text: 'x' });
    expect(mockSend).not.toHaveBeenCalled();
    expect(service.getDryRunMessages()).toHaveLength(1);
    await moduleRef.close();
  });

  it('registerAsync() with useFactory + inject', async () => {
    @Injectable()
    class ConfigService {
      get(key: string) {
        return key === 'KEY' ? 'SG.async' : 'from@example.com';
      }
    }
    @Module({ providers: [ConfigService], exports: [ConfigService] })
    class ConfigModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [
        SendgridModule.registerAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({
            apiKey: config.get('KEY'),
            defaultFromEmail: config.get('FROM'),
            dryRun: true,
          }),
        }),
      ],
    }).compile();
    await moduleRef.init();
    expect(moduleRef.get(SENDGRID_OPTIONS).apiKey).toBe('SG.async');
    const service = moduleRef.get(SendgridService);
    await service.sendEmailCustomText({ to: 'a@example.com', text: 'x' });
    expect(service.getDryRunMessages()[0].from).toBe('from@example.com');
    await moduleRef.close();
  });

  it('registerAsync() with useClass', async () => {
    @Injectable()
    class OptionsFactory implements SendgridModuleOptionsFactory {
      createSendgridModuleOptions() {
        return options;
      }
    }
    const moduleRef = await Test.createTestingModule({
      imports: [SendgridModule.registerAsync({ useClass: OptionsFactory })],
    }).compile();
    expect(moduleRef.get(SENDGRID_OPTIONS)).toEqual(options);
  });

  it('registerAsync() throws without a provider strategy', () => {
    expect(() => SendgridModule.registerAsync({})).toThrow('useClass is required');
  });
});
