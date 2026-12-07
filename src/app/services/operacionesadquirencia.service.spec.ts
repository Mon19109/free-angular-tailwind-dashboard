import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { cuentaAdquirencia, OperacionesAdquirenciaService } from './operacionesadquirencia.service';
import { AuthService } from './auth.service';

describe('Consulta de operaciones de adquirencia', () => {
  let service: OperacionesAdquirenciaService;
  let http: HttpTestingController;
  let stored: Array<[string, string | null]>;
  beforeEach(() => {
    stored = ['auth_session', 'acquiringId', 'issueId', 'validate'].map(key => [key, localStorage.getItem(key)]);
    stored.forEach(([key]) => localStorage.removeItem(key));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(OperacionesAdquirenciaService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    stored.forEach(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value));
  });

  it('prioriza idSirio y acepta account del PHP sin aceptar cero', () => {
    expect(cuentaAdquirencia({ idSirio: 'SIRIO', account: 'PHP' })).toBe('SIRIO');
    expect(cuentaAdquirencia({ idSirio: 0, account: 'PHP' })).toBe('PHP');
    expect(cuentaAdquirencia({ account: 0 })).toBe('');
  });

  it('envía cuenta, filtros múltiples y página con el contrato del PHP', () => {
    service.enviarFormulario({ idSirioConsulta: 'PHP-84', tipoOperacion: ['1', '10008'],
      estatus: ['15', '31'], fechaInicio: '2023-09-01 00:00', fechaFin: '2023-09-30 23:59'
    }, 2).subscribe();
    const req = http.expectOne(request => request.url === '/api/operaciones-adquirencia/cuentas/PHP-84/operaciones');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('type')).toBe('1,10008');
    expect(req.request.params.get('status')).toBe('15,31');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('size')).toBe('10');
    expect(req.request.params.get('dateInit')).toBe('2023-09-01 00:00');
    expect(req.request.params.get('dateFinish')).toBe('2023-09-30 23:59');
    req.flush({ operations: [] });
  });

  for (const [seleccion, cuenta, esperado] of [
    [{ cuenta: '83|SUB' }, 'SUB', ['83', '0', '0', '0']],
    [{ cuenta: '83|SUB', entidad: '84|ENT' }, 'ENT', ['83', '84', '0', '0']],
    [{ cuenta: '83|SUB', entidad: '84|ENT', sucursal: '85|SUC' }, 'SUC', ['83', '84', '85', '0']],
    [{ cuenta: '83|SUB', entidad: '84|ENT', sucursal: '85|SUC', caja: '86|CAJA' }, 'CAJA', ['83', '84', '85', '86']],
    [{ sucursal: '85|SUC' }, 'SUC', ['0', '0', '85', '0']]
  ] as const) {
    it(`envía la jerarquía separada y prioriza validate=${cuenta}`, () => {
      service.enviarFormulario({ ...seleccion, idSirioConsulta: 'ANTERIOR' }, 1).subscribe();
      const req = http.expectOne(request => request.url === `/api/operaciones-adquirencia/cuentas/${cuenta}/operaciones`);
      expect(['subafiliado', 'entidad', 'sucursal', 'caja'].map(campo => req.request.params.get(campo))).toEqual([...esperado]);
      expect(req.request.params.get('validate')).toBe(cuenta);
      expect(req.request.params.get('page')).toBe('1');
      req.flush({ operations: [] });
    });
  }

  it('no consulta emisión ni el GUID si falta la cuenta de adquirencia', () => {
    localStorage.setItem('issueId', 'EMISION');
    localStorage.setItem('validate', 'GUID');
    const error = jasmine.createSpy('error');
    service.enviarFormulario({}).subscribe({ error });
    expect(error).toHaveBeenCalled();
    http.expectNone(() => true);
  });

  it('usa la cuenta confirmada por el servidor e ignora valores legacy', () => {
    TestBed.inject(AuthService).actualizarSesion({
      success: true, authenticated: true, expiresAt: Date.now() + 60000,
      usuario: { idRol: 3, cuenta: 'ACTUAL' }
    });
    localStorage.setItem('auth_session', JSON.stringify({ acquiringId: 'OBSOLETA' }));
    localStorage.setItem('acquiringId', 'ANTERIOR');
    expect(service.obtenerCuentaSesion()).toBe('ACTUAL');
  });

  it('consulta todos los filtros desde la sesión del servidor sin nodeID público', () => {
    service.getSubafiliadoById().subscribe();
    service.getEntidades('').subscribe();
    service.getSucursales('').subscribe();
    service.getCajas('').subscribe();
    for (const nivel of [3, 4, 5, 6]) {
      const req = http.expectOne(`/api/operaciones-adquirencia/nodos/arbol?levels=${nivel}`);
      expect(req.request.withCredentials).toBeTrue();
      req.flush([]);
    }
  });

  it('consulta los niveles con las rutas propias de operaciones adquirencia', () => {
    service.getSubafiliados().subscribe();
    http.expectOne('/api/operaciones-adquirencia/nodos/arbol?levels=3').flush([]);
    service.getEntidades('83').subscribe();
    http.expectOne('/api/operaciones-adquirencia/nodos/83/arbol?levels=4').flush([]);
    service.getSucursales('84').subscribe();
    http.expectOne('/api/operaciones-adquirencia/nodos/84/arbol?levels=5').flush([]);
    service.getCajas('85').subscribe();
    http.expectOne('/api/operaciones-adquirencia/nodos/85/arbol?levels=6').flush([]);
  });
});
