import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../services/auth.service';
import { SessionRefreshService } from '../services/session-refresh.service';
import { SessionTimeoutService } from '../services/session-timeout.service';
import { sessionExpirationInterceptor } from './session-expiration.interceptor';
import { authTokenInterceptor } from './auth-token.interceptor';

describe('Coordinación de sesión privada', () => {
  let http: HttpTestingController, client: HttpClient, auth: AuthService, refresh: SessionRefreshService;
  let timeout: { informarVencimiento: jasmine.Spy };
  const session = () => ({ success: true, authenticated: true, expiresAt: Date.now() + 600000, usuario: { idRol: 2 } });
  beforeEach(() => {
    timeout = { informarVencimiento: jasmine.createSpy() };
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([authTokenInterceptor, sessionExpirationInterceptor])),
      provideHttpClientTesting(), { provide: SessionTimeoutService, useValue: timeout }] });
    http = TestBed.inject(HttpTestingController); client = TestBed.inject(HttpClient);
    auth = TestBed.inject(AuthService); refresh = TestBed.inject(SessionRefreshService);
    auth.actualizarSesion(session());
  });
  afterEach(() => http.verify());
  it('publica autenticación antes del evento y coordina varias operaciones sin duplicar refresh ni escrituras', () => {
    const old = auth.getSessionVersion();
    refresh.renovada$.subscribe(() => expect(auth.getSessionVersion()).toBeGreaterThan(old));
    refresh.renovar().subscribe(); refresh.renovar().subscribe();
    client.get('/api/account/balance').subscribe();
    client.put('/api/comercios/fixture/nodos/node/informacion-general', { cambios: {} }).subscribe();
    http.expectNone('/api/account/balance'); http.expectNone(r => r.method === 'PUT');
    http.expectOne('/api/auth/refresh').flush(session());
    http.expectOne('/api/account/balance').flush({});
    const write = http.expectOne(r => r.method === 'PUT');
    expect(write.request.withCredentials).toBeTrue(); expect(write.request.headers.has('Authorization')).toBeFalse();
    write.flush({}); http.expectNone(r => r.method === 'PUT');
  });
  it('un 401 tardío no vence la sesión renovada ni repite la operación', () => {
    const failed = jasmine.createSpy();
    client.put('/api/comercios/fixture', {}).subscribe({ error: failed });
    const old = http.expectOne('/api/comercios/fixture');
    refresh.renovar().subscribe(); http.expectOne('/api/auth/refresh').flush(session());
    old.flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(failed).toHaveBeenCalledTimes(1); expect(timeout.informarVencimiento).not.toHaveBeenCalled();
    http.expectNone('/api/auth/me');
  });
  it('un 401 durante refresh espera su resultado y no invalida la sesión nueva', () => {
    client.get('/api/comercios/fixture').subscribe({ error: () => {} });
    const old = http.expectOne('/api/comercios/fixture');
    refresh.renovar().subscribe();
    old.flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(timeout.informarVencimiento).not.toHaveBeenCalled();
    http.expectOne('/api/auth/refresh').flush(session());
    expect(timeout.informarVencimiento).not.toHaveBeenCalled(); http.expectNone('/api/auth/me');
  });
  for (const status of [0, 503, 401]) it(`comprobación de vigencia con HTTP ${status}: sólo 401 confirma vencimiento`, () => {
    client.get('/api/comercios/fixture').subscribe({ error: () => {} });
    http.expectOne('/api/comercios/fixture').flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/auth/me').flush({}, { status, statusText: 'Unavailable' });
    expect(timeout.informarVencimiento.calls.count()).toBe(status === 401 ? 1 : 0);
  });
  it('401 del proveedor con sesión vigente conserva el portal y propaga el error original', () => {
    client.get('/api/comercios/fixture').subscribe({ error: error => expect(error.status).toBe(401) });
    http.expectOne('/api/comercios/fixture').flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne('/api/auth/me').flush(session()); expect(timeout.informarVencimiento).not.toHaveBeenCalled();
  });
  it('refresh tardío no restaura una sesión cerrada aunque llegue su respuesta', () => {
    const event = jasmine.createSpy(); refresh.renovada$.subscribe(event);
    refresh.renovar().subscribe({ error: () => {} });
    const request = http.expectOne('/api/auth/refresh'); auth.clearSession();
    request.flush(session());
    expect(auth.hasValidSession()).toBeFalse(); expect(event).not.toHaveBeenCalled();
  });
  it('cancelación no despacha operaciones pendientes y no intercepta seguimiento público', () => {
    refresh.renovar().subscribe({ error: () => {} });
    const pending = http.expectOne('/api/auth/refresh');
    client.post('/api/comercios/fixture', {}).subscribe({ error: () => {} });
    client.get('/api/seguimiento/fixture').subscribe(); http.expectOne('/api/seguimiento/fixture').flush({});
    refresh.cancelar(); expect(pending.cancelled).toBeTrue(); http.expectNone('/api/comercios/fixture');
  });
});
