import { Controller, Inject } from '@nestjs/common';
import { Metadata, status } from '@grpc/grpc-js';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { CallsService } from './calls.service';

@Controller()
export class CallsController {
  constructor(@Inject(CallsService) private readonly calls: CallsService) {}

  private async run<T>(operation: () => Promise<T>, fallbackMessage: string): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof RpcException) throw error;
      throw new RpcException({ code: status.INTERNAL, message: fallbackMessage });
    }
  }

  @GrpcMethod('CallsService', 'StartCall')
  startCall(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.calls.startCall(input, metadata), 'Unable to start call.');
  }

  @GrpcMethod('CallsService', 'JoinCall')
  joinCall(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.calls.joinCall(input, metadata), 'Unable to join call.');
  }

  @GrpcMethod('CallsService', 'LeaveCall')
  leaveCall(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.calls.leaveCall(input, metadata), 'Unable to leave call.');
  }

  @GrpcMethod('CallsService', 'EndCall')
  endCall(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.calls.endCall(input, metadata), 'Unable to end call.');
  }

  @GrpcMethod('CallsService', 'GetCall')
  getCall(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.calls.getCall(input, metadata), 'Unable to load call.');
  }

  @GrpcMethod('CallsService', 'ListCalls')
  listCalls(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.calls.listCalls(input, metadata), 'Unable to list calls.');
  }

  @GrpcMethod('CallsService', 'ProcessLiveKitWebhook')
  processLiveKitWebhook(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.calls.processLiveKitWebhook(input, metadata), 'Unable to process LiveKit webhook.');
  }
}
