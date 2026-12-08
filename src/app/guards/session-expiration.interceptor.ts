import { HttpClient, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, defer, of, switchMap, throwError } from 'rxjs';
import { SessionTimeoutService } from '../services/session-timeout.service';
import { SessionRefreshService } from '../services/session-refresh.service';
import { AuthService, PortalSession } from '../services/auth.service';

export const sessionExpirationInterceptor: HttpInterceptorFn = (request, next) => {
  const timeout = inject(SessionTimeoutService);
  const refresh = inject(SessionRefreshService);
  const auth = inject(AuthService);
  const http = inject(HttpClient);
  const refreshRequest = request.url === '/api/auth/refresh';
  const privada = request.url.startsWith('/api/comercios/') || request.url.startsWith('/api/account/') || request.url === '/api/auth/update-password';
  if (!privada && !refreshRequest) return next(request);
  // Nunca reenviar una escritura. Sólo posponer su primer envío durante la renovación.
  return defer(() => privada ? refresh.esperarRenovacion() : of(undefined)).pipe(switchMap(() => {
    const version = auth.getSessionVersion();
    return next(request).pipe(catchError(error => {
      const original = () => throwError(() => error);
      if (error.status !== 401 || version !== auth.getSessionVersion()) return original();
      if (refreshRequest) { timeout.informarVencimiento(); return original(); }
      // Un 401 del proveedor no prueba que la cookie del portal haya vencido.
      return refresh.esperarRenovacion().pipe(
        switchMap(() => version !== auth.getSessionVersion() ? of(null) : http.get<PortalSession>('/api/auth/me').pipe(
          catchError(check => of(check.status === 401 ? { authenticated: false } : null))
        )),
        catchError(() => of(null)),
        switchMap(session => {
          if (version === auth.getSessionVersion() && session?.authenticated === false) timeout.informarVencimiento();
          return original();
        })
      );
    }));
  }));
};
