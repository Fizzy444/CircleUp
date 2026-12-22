import { Controller, Inject } from '@nestjs/common';
import { Metadata, status } from '@grpc/grpc-js';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { LocationService } from './location.service';

@Controller()
export class LocationController {
  constructor(@Inject(LocationService) private readonly location: LocationService) {}

  private async run<T>(operation: () => Promise<T>, fallbackMessage: string): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof RpcException) throw error;
      throw new RpcException({ code: status.INTERNAL, message: fallbackMessage });
    }
  }

  @GrpcMethod('LocationService', 'StartSharing')
  startSharing(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.location.startSharing(input, metadata), 'Unable to start location sharing.');
  }

  @GrpcMethod('LocationService', 'StopSharing')
  stopSharing(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.location.stopSharing(input, metadata), 'Unable to stop location sharing.');
  }

  @GrpcMethod('LocationService', 'UpdateLocation')
  updateLocation(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.location.updateLocation(input, metadata), 'Unable to update location.');
  }

  @GrpcMethod('LocationService', 'CreateMapPin')
  createMapPin(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.location.createMapPin(input, metadata), 'Unable to create map pin.');
  }

  @GrpcMethod('LocationService', 'ListVisibleLocations')
  listVisibleLocations(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.location.listVisibleLocations(input, metadata), 'Unable to list visible locations.');
  }

  @GrpcMethod('LocationService', 'GetActiveSharingSession')
  getActiveSharingSession(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.location.getActiveSharingSession(input, metadata), 'Unable to fetch active sharing session.');
  }

  @GrpcMethod('LocationService', 'ListMapPins')
  listMapPins(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.location.listMapPins(input, metadata), 'Unable to list map pins.');
  }

  @GrpcMethod('LocationService', 'DeleteMapPin')
  deleteMapPin(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(() => this.location.deleteMapPin(input, metadata), 'Unable to delete map pin.');
  }
}
