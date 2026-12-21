import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { Observable, catchError, throwError } from 'rxjs';
import { toGrpcErrorPayload } from '@circleup/common';

/**
 * Translates GrpcAppError and unexpected exceptions into consistent NestJS RpcException payloads
 * without leaking internal stack traces or database details across gRPC boundaries.
 */
@Injectable()
export class GrpcErrorInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError(error => {
        if (error instanceof RpcException) {
          return throwError(() => error);
        }
        return throwError(() => new RpcException(toGrpcErrorPayload(error)));
      }),
    );
  }
}
