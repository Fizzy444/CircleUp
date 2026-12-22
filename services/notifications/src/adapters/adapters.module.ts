import { Global, Logger, Module } from '@nestjs/common';
import { MockEmailAdapter, SmtpEmailAdapter } from './email.adapter';
import { EMAIL_ADAPTER, SMS_ADAPTER } from './notification-adapter.types';
import { MockSmsAdapter } from './sms.adapter';

@Global()
@Module({
  providers: [
    {
      provide: EMAIL_ADAPTER,
      useFactory: () => {
        const mode = (process.env.EMAIL_ADAPTER ?? '').trim().toLowerCase();
        if (mode === 'mock') {
          new Logger('AdaptersModule').log('Using MockEmailAdapter (EMAIL_ADAPTER=mock).');
          return new MockEmailAdapter();
        }
        return new SmtpEmailAdapter();
      },
    },
    {
      provide: SMS_ADAPTER,
      useFactory: () => {
        new Logger('AdaptersModule').log('Using MockSmsAdapter for SMS delivery.');
        return new MockSmsAdapter();
      },
    },
  ],
  exports: [EMAIL_ADAPTER, SMS_ADAPTER],
})
export class AdaptersModule {}
