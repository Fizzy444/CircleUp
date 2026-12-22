import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { Metadata } from '@grpc/grpc-js';
import {
  GrpcAppError,
  requireActorContext,
  toGrpcErrorPayload,
} from '@circleup/common';
import { PreferencesService } from './preferences.service';

function toRpcError(error: unknown): RpcException {
  if (error instanceof RpcException) return error;
  if (error instanceof GrpcAppError) {
    return new RpcException(error.toRpcPayload());
  }
  return new RpcException(toGrpcErrorPayload(error));
}

@Controller()
export class PreferencesController {
  constructor(@Inject(PreferencesService) private readonly preferences: PreferencesService) {}

  @GrpcMethod('NotificationsService', 'GetPreferences')
  async getPreferences(input: { userId?: unknown }, metadata: Metadata) {
    try {
      const actor = requireActorContext(metadata);
      return await this.preferences.getPreferences(actor, input);
    } catch (error) {
      throw toRpcError(error);
    }
  }

  @GrpcMethod('NotificationsService', 'UpdatePreference')
  async updatePreference(
    input: { channel?: unknown; category?: unknown; enabled?: unknown },
    metadata: Metadata,
  ) {
    try {
      const actor = requireActorContext(metadata);
      return await this.preferences.updatePreference(actor, input);
    } catch (error) {
      throw toRpcError(error);
    }
  }

  @GrpcMethod('NotificationsService', 'SetGuardianLock')
  async setGuardianLock(
    input: { userId?: unknown; channel?: unknown; category?: unknown; locked?: unknown; enabled?: unknown },
    metadata: Metadata,
  ) {
    try {
      const actor = requireActorContext(metadata);
      return await this.preferences.setGuardianLock(actor, input);
    } catch (error) {
      throw toRpcError(error);
    }
  }

  @GrpcMethod('NotificationsService', 'CheckPreference')
  async checkPreference(input: { userId?: unknown; channel?: unknown; category?: unknown }) {
    try {
      return await this.preferences.checkPreference(input);
    } catch (error) {
      throw toRpcError(error);
    }
  }
}
