import { Injectable, Logger } from '@nestjs/common';
import { AccessToken, RoomServiceClient, WebhookReceiver } from 'livekit-server-sdk';
import { GrpcAppError } from '@circleup/common';
import { livekitApiKey, livekitApiSecret, livekitApiUrl, livekitUrl, tokenTtlSeconds } from '../config';
import { CallTypeValue, throwRpc } from './calls.types';

export interface LiveKitConnectionDetails {
  serverUrl: string;
  roomName: string;
  accessToken: string;
  expiresAt: Date;
}

export interface VerifiedWebhookEvent {
  event: string;
  roomName?: string;
  participantIdentity?: string;
}

export interface LiveKitPort {
  createRoom(roomName: string, maxParticipants: number): Promise<void>;
  issueJoinToken(params: { roomName: string; userId: string; callType: CallTypeValue; ttlSeconds?: number }): Promise<LiveKitConnectionDetails>;
  removeParticipant(roomName: string, userId: string): Promise<void>;
  deleteRoom(roomName: string): Promise<void>;
  verifyWebhook(rawBody: Buffer, authorizationHeader: string): Promise<VerifiedWebhookEvent>;
}

@Injectable()
export class LiveKitService implements LiveKitPort {
  private readonly logger = new Logger(LiveKitService.name);
  private readonly roomClient?: RoomServiceClient;
  private readonly webhookReceiver?: WebhookReceiver;

  constructor() {
    if (livekitApiKey && livekitApiSecret) {
      this.roomClient = new RoomServiceClient(livekitApiUrl, livekitApiKey, livekitApiSecret);
      this.webhookReceiver = new WebhookReceiver(livekitApiKey, livekitApiSecret);
    }
  }

  private requireCredentials(): { apiKey: string; apiSecret: string } {
    if (!livekitApiKey || !livekitApiSecret) {
      throwRpc(GrpcAppError.failedPrecondition('LiveKit credentials are not configured.'));
    }
    return { apiKey: livekitApiKey, apiSecret: livekitApiSecret };
  }

  async createRoom(roomName: string, maxParticipants: number): Promise<void> {
    if (!this.roomClient) return;
    try {
      await this.roomClient.createRoom({ name: roomName, maxParticipants, emptyTimeout: 300 });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(JSON.stringify({ msg: 'livekit_create_room_warning', roomName, error: message }));
    }
  }

  async issueJoinToken(params: {
    roomName: string;
    userId: string;
    callType: CallTypeValue;
    ttlSeconds?: number;
  }): Promise<LiveKitConnectionDetails> {
    const { apiKey, apiSecret } = this.requireCredentials();
    const ttl = params.ttlSeconds ?? tokenTtlSeconds;
    const expiresAt = new Date(Date.now() + ttl * 1000);
    const token = new AccessToken(apiKey, apiSecret, {
      identity: params.userId,
      ttl,
      metadata: JSON.stringify({ callType: params.callType }),
    });
    token.addGrant({
      room: params.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
    const accessToken = await token.toJwt();
    return {
      serverUrl: livekitUrl,
      roomName: params.roomName,
      accessToken,
      expiresAt,
    };
  }

  async removeParticipant(roomName: string, userId: string): Promise<void> {
    if (!this.roomClient) return;
    try {
      await this.roomClient.removeParticipant(roomName, userId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(JSON.stringify({ msg: 'livekit_remove_participant_warning', roomName, error: message }));
    }
  }

  async deleteRoom(roomName: string): Promise<void> {
    if (!this.roomClient) return;
    try {
      await this.roomClient.deleteRoom(roomName);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(JSON.stringify({ msg: 'livekit_delete_room_warning', roomName, error: message }));
    }
  }

  async verifyWebhook(rawBody: Buffer, authorizationHeader: string): Promise<VerifiedWebhookEvent> {
    if (!this.webhookReceiver) {
      throwRpc(GrpcAppError.failedPrecondition('LiveKit webhook verifier is not configured.'));
    }
    if (!authorizationHeader || !authorizationHeader.trim()) {
      throwRpc(GrpcAppError.unauthenticated('Missing LiveKit webhook authorization header.'));
    }
    try {
      const event = await this.webhookReceiver.receive(rawBody.toString('utf8'), authorizationHeader, false);
      return {
        event: event.event,
        roomName: event.room?.name,
        participantIdentity: event.participant?.identity,
      };
    } catch {
      throwRpc(GrpcAppError.unauthenticated('Invalid LiveKit webhook signature.'));
    }
  }
}
