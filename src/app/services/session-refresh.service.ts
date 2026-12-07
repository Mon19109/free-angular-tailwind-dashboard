import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, Subject, tap, finalize, shareReplay, map, of, takeUntil, switchMap, throwError } from 'rxjs';
import { PortalSession } from './auth.service';
export interface SessionRefreshResponse extends PortalSession { message?: string; }
@Injectable({ providedIn: 'root' })
export class SessionRefreshService {
  private readonly http = inject(HttpClient);
  private readonly renovada = new Subject<void>();
  readonly renovada$ = this.renovada.asObservable();
  private readonly cancelada = new Subject<void>();
  cancelar(): void { this.cancelada.next(); }
  private enCurso?: Observable<SessionRefreshResponse>;
  esperarRenovacion(): Observable<void> {
    return this.enCurso ? this.enCurso.pipe(map(result => {
      if (!result?.success || !result.authenticated || !Number.isFinite(result.expiresAt) || result.expiresAt! <= Date.now()) throw new Error('Sesión no renovada');
    })) : of(undefined);
  }
  renovar(): Observable<SessionRefreshResponse> {
    if (this.enCurso) return this.enCurso;
    this.enCurso = this.http.post<SessionRefreshResponse>('/api/auth/refresh', {}).pipe(
      takeUntil(this.cancelada.pipe(switchMap(() => throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Session expired' }))))),
      tap(result => {
        if (result?.success === true && result.authenticated === true &&
            Number.isFinite(result.expiresAt) && result.expiresAt! > Date.now()) this.renovada.next();
      }),
      finalize(() => this.enCurso = undefined),
      shareReplay({ bufferSize: 1, refCount: true })
    );
    return this.enCurso;
  }
}
