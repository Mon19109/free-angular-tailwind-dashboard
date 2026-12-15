import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { OperacionesEmisionService } from './operacionesemision.service';
import { TransaccionesEmisionService } from './transaccionesemision.service';
import { SaldosService } from './saldos.service';
import { TarjetaService } from './tarjeta.service';
import { UsuariosService } from './usuarios.service';

describe('Rutas de entidades y concentradoras de Emisión', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('operaciones, transacciones y saldos consultan entidades con la sesión del servidor', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('No leer IDs ni tokens del almacenamiento');
    for (const consultar of [
      () => TestBed.inject(OperacionesEmisionService).obtenerCuentas(),
      () => TestBed.inject(TransaccionesEmisionService).obtenerCuentas(),
      () => TestBed.inject(SaldosService).obtenerEntidades()
    ]) {
      consultar().subscribe(value => expect(value.map(item => item.account))
        .toEqual(['CUENTA-BOOLEANA']));
      const request = http.expectOne('/api/transacciones-emision/cuentas');
      expect(request.request.withCredentials).toBeTrue();
      expect(request.request.params.keys()).toEqual([]);
      expect(request.request.headers.has('Authorization')).toBeFalse();
      request.flush([
        { type: '4', active: true, account: 'CUENTA-BOOLEANA' },
        { type: '4', active: 1, account: 'CUENTA-NUMERICA' },
        { type: '4', active: '1', account: 'CUENTA-TEXTO' },
        { type: '4', active: 'true', account: 'CUENTA-TRUE-TEXTO' },
        { type: '4', active: 0, account: 'CUENTA-INACTIVA' },
        { type: '4', active: 2, account: 'CUENTA-OTRO-ESTADO' },
        { type: '4', active: null, account: 'CUENTA-NULA' },
        { type: '4', account: 'CUENTA-SIN-ESTADO' }
      ]);
    }
  });

  it('tarjeta y usuarios cargan las mismas entidades activas de niveles 4, 5 y 6 que operaciones', () => {
    const fixture = [
      { type: '4', active: true, sirioId: 'ENTIDAD', bundle: 'CUENTA' },
      { type: 5, active: true, sirioID: 'SUCURSAL' },
      { type: 6, active: true, idSirio: 'CAJA' },
      { type: 3, active: true, sirioId: 'OTRO-NIVEL' },
      { type: 4, active: false, sirioId: 'INACTIVA' }
    ];
    for (const consultar of [
      () => TestBed.inject(OperacionesEmisionService).obtenerCuentas(),
      () => TestBed.inject(TarjetaService).obtenerCuentas(),
      () => TestBed.inject(UsuariosService).obtenerEntidades()
    ]) {
      consultar().subscribe(value => expect(value).toEqual(fixture.slice(0, 3)));
      const request = http.expectOne('/api/transacciones-emision/cuentas');
      expect(request.request.withCredentials).toBeTrue();
      expect(request.request.headers.has('Authorization')).toBeFalse();
      request.flush({ rows: fixture });
    }
  });

  it('concentradoras usa las cuentas de reportes sin enviar sirioId del navegador', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('No leer IDs ni tokens del almacenamiento');
    TestBed.inject(OperacionesEmisionService).obtenerConcentratorAccounts().subscribe();
    const request = http.expectOne('/api/reportes/cuentas');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-Portal-Request')).toBe('1');
    expect(request.request.params.keys()).toEqual([]);
    expect(request.request.headers.has('Authorization')).toBeFalse();
    request.flush({ cuentas: [] });
  });

  it('rechaza formatos de entidades desconocidos', () => {
    TestBed.inject(TransaccionesEmisionService).obtenerCuentas().subscribe({
      next: () => fail('Se esperaba error de formato'),
      error: error => expect(error.message).toContain('Formato de entidades')
    });
    http.expectOne('/api/transacciones-emision/cuentas').flush({ success: true });
  });
});
