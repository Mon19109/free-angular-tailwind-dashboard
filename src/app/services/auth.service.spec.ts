import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';
import { authTokenInterceptor } from './auth-token.interceptor';

describe('AuthService con BFF', () => {
  let auth: AuthService;
  let http: HttpTestingController;
  const active = () => ({ success: true, authenticated: true, expiresAt: Date.now() + 600000, usuario: { idRol: 2, mail: 'operador@example.test' } });
  beforeEach(() => {
    localStorage.setItem('auth_session', 'credencial-legacy');
    localStorage.setItem('preregistro.draft', 'conservar');
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([authTokenInterceptor])), provideHttpClientTesting()] });
    auth = TestBed.inject(AuthService); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { http.verify(); localStorage.removeItem('preregistro.draft'); });
  it('lee rol y perfil del servidor sin consultar storage y descarta valores al cerrar', () => {
    auth.actualizarSesion({ ...active(), usuario: { idRol: 3, idPerfil: 8, mail: 'actual@example.test' } });
    const local = spyOn(localStorage, 'getItem').and.throwError('No consultar almacenamiento');
    const session = spyOn(sessionStorage, 'getItem').and.throwError('No consultar almacenamiento');
    expect(auth.getSessionValue('idRol')).toBe('3');
    expect(auth.getSessionValue('idPerfil')).toBe('8');
    expect(auth.getSessionValue('email')).toBe('actual@example.test');
    expect(auth.getSessionValue('nodeID')).toBeNull();
    const user = auth.getUserData();
    user.idRol = 2;
    expect(auth.getSessionValue('idRol')).toBe('3');
    auth.clearSession();
    expect(auth.getSessionValue('idRol')).toBeNull();
    expect(local).not.toHaveBeenCalled();
    expect(session).not.toHaveBeenCalled();
  });
  it('no expone datos del usuario después de vencer la sesión', () => {
    const now = Date.now();
    spyOn(Date, 'now').and.returnValue(now);
    auth.actualizarSesion({ ...active(), expiresAt: now + 1000 });
    expect(auth.getSessionValue('idRol')).toBe('2');
    (Date.now as jasmine.Spy).and.returnValue(now + 1000);
    expect(auth.getSessionValue('idRol')).toBeNull();
    expect(auth.getUserData()).toEqual({});
  });
  it('conserva el modelo, rol y perfil de /me únicamente en memoria', () => {
    const local = spyOn(localStorage, 'setItem');
    const session = spyOn(sessionStorage, 'setItem');
    auth.validarSesion().subscribe();
    http.expectOne('/api/auth/me').flush({ ...active(), usuario: {
      idUser: 7, idBusinessModel: 3, idRol: 3, idPerfil: 1, nodeID: 'no-conservar', accessToken: 'no-conservar'
    } });
    expect(auth.getUserData()).toEqual({ idUser: 7, idBusinessModel: 3, idRol: 3, idPerfil: 1 });
    expect(local).not.toHaveBeenCalled();
    expect(session).not.toHaveBeenCalled();
  });
  it('elimina credenciales legacy sin borrar el prerregistro', () => {
    expect(localStorage.getItem('auth_session')).toBeNull();
    expect(localStorage.getItem('preregistro.draft')).toBe('conservar');
  });
  it('login no autentica hasta recibir confirmación SMS del servidor', () => {
    auth.searchAccount('a@example.test', 'contraseña-prueba', '1', '2').subscribe();
    const login = http.expectOne('/api/auth/login');
    expect(login.request.method).toBe('POST');
    expect(login.request.headers.get('X-Portal-Request')).toBe('1');
    expect(login.request.headers.has('Authorization')).toBeFalse();
    expect(login.request.withCredentials).toBeTrue();
    login.flush({ success: true, os: 1, oft: '12' });
    expect(auth.hasValidSession()).toBeFalse();
    auth.completeSmsValidation();
    expect(auth.hasValidSession()).toBeFalse();
    auth.validateSmsToken('123456').subscribe();
    const sms = http.expectOne('/api/auth/verify-sms');
    expect(sms.request.body).toEqual({ tokenSms: '123456' });
    sms.flush(active());
    expect(auth.hasValidSession()).toBeTrue();
    expect(auth.getToken()).toBeNull(); expect(auth.getRefreshToken()).toBeNull();
    expect(localStorage.getItem('auth_session')).toBeNull();
  });
  it('no autentica con success sin authenticated ni con SMS rechazado', () => {
    auth.validateSmsToken('123').subscribe();
    http.expectOne('/api/auth/verify-sms').flush({ success: true });
    expect(auth.hasValidSession()).toBeFalse();
    auth.validateSmsToken('123').subscribe({ error: () => undefined });
    http.expectOne('/api/auth/verify-sms').flush({ success: false }, { status: 400, statusText: 'Invalid' });
    expect(auth.hasValidSession()).toBeFalse();
  });
  it('restaura /me en memoria y descarta campos ajenos al contrato', () => {
    auth.validarSesion().subscribe(); auth.validarSesion().subscribe();
    http.expectOne('/api/auth/me').flush({ ...active(), accessToken: 'no-conservar', usuario: { ...active().usuario, refreshToken: 'no-conservar' } });
    expect(auth.hasValidSession()).toBeTrue();
    expect(auth.getUserData().refreshToken).toBeUndefined();
    expect(localStorage.getItem('token')).toBeNull();
  });
  it('rechaza sesiones vencidas y errores de /me', () => {
    auth.validarSesion().subscribe();
    http.expectOne('/api/auth/me').flush({ ...active(), expiresAt: Date.now() - 1 });
    expect(auth.hasValidSession()).toBeFalse();
    auth.validarSesion().subscribe();
    http.expectOne('/api/auth/me').flush({}, { status: 503, statusText: 'Unavailable' });
    expect(auth.hasValidSession()).toBeFalse();
  });
  for (const fallo of [false, true]) it(`/me tardío ${fallo ? 'fallido' : 'exitoso'} conserva la sesión renovada también para los guards`, () => {
    auth.actualizarSesion(active()); let result: any;
    auth.validarSesion().subscribe(value => result = value); const old = http.expectOne('/api/auth/me');
    const renewed = { ...active(), expiresAt: Date.now() + 900000 };
    auth.actualizarSesion(renewed);
    if (fallo) old.flush({}, { status: 401, statusText: 'Unauthorized' });
    else old.flush({ success: false, authenticated: false });
    expect(result.authenticated).toBeTrue(); expect(result.expiresAt).toBe(renewed.expiresAt);
    expect(auth.hasValidSession()).toBeTrue();
  });
  it('una respuesta /me anterior al logout no reactiva la sesión', () => {
    auth.actualizarSesion(active());
    auth.validarSesion().subscribe(); const me = http.expectOne('/api/auth/me');
    auth.logout().subscribe(); http.expectOne('/api/auth/logout').flush({ success: true });
    me.flush(active()); expect(auth.hasValidSession()).toBeFalse();
  });
  it('no afirma cerrar la sesión servidor si logout falla', () => {
    auth.actualizarSesion(active()); let failed = false;
    auth.logout().subscribe({ error: () => failed = true });
    http.expectOne('/api/auth/logout').flush({}, { status: 503, statusText: 'Unavailable' });
    expect(failed).toBeTrue();
  });
  it('el interceptor retira Authorization en BFF y no altera prerregistro ni terceros', () => {
    const client = TestBed.inject(HttpClient);
    client.put('/api/auth/update-password', {}, { headers: { Authorization: 'Bearer prueba' } }).subscribe();
    const req = http.expectOne('/api/auth/update-password');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    expect(req.request.headers.get('X-Portal-Request')).toBe('1'); req.flush({ success: true });
    for (const url of ['/preregistro/registro-completo', 'https://example.test/endpoint']) {
      client.post(url, {}).subscribe(); const publicReq = http.expectOne(url);
      expect(publicReq.request.headers.has('X-Portal-Request')).toBeFalse();
      expect(publicReq.request.withCredentials).toBeFalse(); publicReq.flush({});
    }
  });
});
