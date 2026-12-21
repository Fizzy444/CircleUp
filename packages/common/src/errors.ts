import type { UUID } from './identifiers';

export const GrpcStatusCode = {
  OK: 0,
  CANCELLED: 1,
  UNKNOWN: 2,
  INVALID_ARGUMENT: 3,
  DEADLINE_EXCEEDED: 4,
  NOT_FOUND: 5,
  ALREADY_EXISTS: 6,
  PERMISSION_DENIED: 7,
  RESOURCE_EXHAUSTED: 8,
  FAILED_PRECONDITION: 9,
  ABORTED: 10,
  OUT_OF_RANGE: 11,
  UNIMPLEMENTED: 12,
  INTERNAL: 13,
  UNAVAILABLE: 14,
  DATA_LOSS: 15,
  UNAUTHENTICATED: 16,
} as const;

export type GrpcStatusCode = (typeof GrpcStatusCode)[keyof typeof GrpcStatusCode];

export interface GrpcErrorPayload {
  code: GrpcStatusCode;
  message: string;
  requestId?: UUID;
}

export const SAFE_CLIENT_ERROR_CODES: ReadonlySet<GrpcStatusCode> = new Set<GrpcStatusCode>([
  GrpcStatusCode.INVALID_ARGUMENT,
  GrpcStatusCode.NOT_FOUND,
  GrpcStatusCode.ALREADY_EXISTS,
  GrpcStatusCode.PERMISSION_DENIED,
  GrpcStatusCode.RESOURCE_EXHAUSTED,
  GrpcStatusCode.FAILED_PRECONDITION,
  GrpcStatusCode.ABORTED,
  GrpcStatusCode.OUT_OF_RANGE,
  GrpcStatusCode.UNIMPLEMENTED,
  GrpcStatusCode.UNAUTHENTICATED,
]);

export class GrpcAppError extends Error {
  readonly code: GrpcStatusCode;
  readonly requestId?: UUID;

  constructor(code: GrpcStatusCode, message: string, requestId?: UUID) {
    super(message);
    this.name = 'GrpcAppError';
    this.code = code;
    this.requestId = requestId;
  }

  toRpcPayload(): GrpcErrorPayload {
    return this.requestId
      ? { code: this.code, message: this.message, requestId: this.requestId }
      : { code: this.code, message: this.message };
  }

  static invalidArgument(message: string, requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.INVALID_ARGUMENT, message, requestId);
  }

  static unauthenticated(message = 'Authentication is required.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.UNAUTHENTICATED, message, requestId);
  }

  static permissionDenied(message = 'You do not have permission to perform this action.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.PERMISSION_DENIED, message, requestId);
  }

  static notFound(message = 'Resource not found.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.NOT_FOUND, message, requestId);
  }

  static alreadyExists(message = 'Resource already exists.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.ALREADY_EXISTS, message, requestId);
  }

  static failedPrecondition(message: string, requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.FAILED_PRECONDITION, message, requestId);
  }

  static aborted(message: string, requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.ABORTED, message, requestId);
  }

  static resourceExhausted(message = 'Rate limit or quota exceeded.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.RESOURCE_EXHAUSTED, message, requestId);
  }

  static unavailable(message = 'Service temporarily unavailable.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.UNAVAILABLE, message, requestId);
  }

  static deadlineExceeded(message = 'Request deadline exceeded.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.DEADLINE_EXCEEDED, message, requestId);
  }

  static unimplemented(message = 'Operation is not implemented.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.UNIMPLEMENTED, message, requestId);
  }

  static internal(message = 'Service temporarily unavailable.', requestId?: UUID): GrpcAppError {
    return new GrpcAppError(GrpcStatusCode.INTERNAL, message, requestId);
  }
}

function isValidGrpcStatusCode(value: unknown): value is GrpcStatusCode {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= GrpcStatusCode.CANCELLED &&
    value <= GrpcStatusCode.UNAUTHENTICATED
  );
}

export function extractGrpcErrorCode(error: unknown): GrpcStatusCode {
  if (error instanceof GrpcAppError) {
    return error.code;
  }
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { code?: unknown; getError?: () => unknown };
    if (isValidGrpcStatusCode(candidate.code)) {
      return candidate.code;
    }
    if (typeof candidate.getError === 'function') {
      const inner = candidate.getError();
      if (typeof inner === 'object' && inner !== null) {
        const innerCode = (inner as { code?: unknown }).code;
        if (isValidGrpcStatusCode(innerCode)) {
          return innerCode;
        }
      }
    }
  }
  return GrpcStatusCode.INTERNAL;
}

export function extractGrpcErrorMessage(error: unknown): string | undefined {
  if (error instanceof GrpcAppError) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { details?: unknown; message?: unknown; getError?: () => unknown };
    if (typeof candidate.getError === 'function') {
      const inner = candidate.getError();
      if (typeof inner === 'object' && inner !== null) {
        const innerMessage = (inner as { message?: unknown }).message;
        if (typeof innerMessage === 'string' && innerMessage.trim()) {
          return innerMessage;
        }
      }
    }
    if (typeof candidate.details === 'string' && candidate.details.trim()) {
      return candidate.details;
    }
    if (typeof candidate.message === 'string' && candidate.message.trim()) {
      return candidate.message;
    }
  }
  return undefined;
}

export function toGrpcErrorPayload(
  error: unknown,
  fallbackMessage = 'Service temporarily unavailable.',
  requestId?: UUID,
): GrpcErrorPayload {
  const code = extractGrpcErrorCode(error);
  const rawMessage = extractGrpcErrorMessage(error);
  const message =
    code === GrpcStatusCode.INTERNAL && !(error instanceof GrpcAppError)
      ? fallbackMessage
      : rawMessage ?? fallbackMessage;
  return requestId ? { code, message, requestId } : { code, message };
}

export function toSafeClientError(
  error: unknown,
  requestId?: UUID,
  fallbackMessage = 'Service temporarily unavailable.',
): GrpcErrorPayload {
  const code = extractGrpcErrorCode(error);
  const exposeDetails = SAFE_CLIENT_ERROR_CODES.has(code);
  const rawMessage = exposeDetails ? extractGrpcErrorMessage(error) : undefined;
  const message = rawMessage ?? (exposeDetails ? 'Request rejected.' : fallbackMessage);
  return requestId ? { code, message, requestId } : { code, message };
}

/**
 * Retry policy from docs/grpc-contracts.md:
 * Retry only transient UNAVAILABLE when the request is read-only or protected by an idempotency key.
 */
export function isRetryableGrpcError(error: unknown, options: { idempotent: boolean }): boolean {
  if (!options.idempotent) {
    return false;
  }
  return extractGrpcErrorCode(error) === GrpcStatusCode.UNAVAILABLE;
}
