import { PollsController } from './polls/polls.controller';
import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { EventsModule } from './events/events.module';
@Module({ imports: [EventsModule], controllers: [HealthController, PollsController] })
export class AppModule {}
