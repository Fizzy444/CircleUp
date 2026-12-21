import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import type { ActorContext } from '@circleup/common';
import { CurrentActor } from '../auth/grpc-auth.guard';
import { UsersService } from './users.service';

@Controller()
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @GrpcMethod('IdentityService', 'GetUser')
  getUser(input: { userId?: unknown }, @CurrentActor() actor: ActorContext) {
    return this.users.getUser(input, actor);
  }
}
