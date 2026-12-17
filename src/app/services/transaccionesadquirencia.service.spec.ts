import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TransaccionesAdquirenciaService } from './transaccionesadquirencia.service';

describe('Transacciones Adquirencia: sesion del servidor', () => {
  let service: TransaccionesAdquirenciaService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(TransaccionesAdquirenciaService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  for (const [method, path] of [
    ['getEntidades', 'entidades'], ['getSucursales', 'sucursales'], ['getCajas', 'cajas']
  ] as const) {
    it(`${path}: permite que el BFF tome el nodo de sesion`, () => {
      service[method]().subscribe();
      const req = http.expectOne(`/api/transacciones-adquirencia/${path}`);
      expect(req.request.withCredentials).toBeTrue();
      expect(req.request.headers.get('X-Portal-Request')).toBe('1');
      expect(req.request.headers.has('Authorization')).toBeFalse();
      req.flush([]);
    });

    it(`${path}: conserva un nodo seleccionado explicitamente`, () => {
      service[method]('nodo/seleccionado').subscribe();
      http.expectOne(`/api/transacciones-adquirencia/${path}/nodo%2Fseleccionado`).flush([]);
    });
  }
  it('solicita el ticket a la ruta registrada en el BFF', () => {
    const ticket = { terminalId: 'T1', rrcext: '', authorizationNumber: '', authorizationId: '123', user: '', context: 'C1' };
    service.verTicket(ticket).subscribe();
    const req = http.expectOne('/api/transacciones-adquirencia/ticket');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(ticket);
    expect(req.request.withCredentials).toBeTrue();
    req.flush({ voucher: 'fixture' });
  });

  it('descarga las paginas por peticiones separadas y emite el listado completo una sola vez', () => {
    let result: any;
    let emissions = 0;
    service.buscarTransacciones({ fechaInicio: '2026-12-01T12:00' }).subscribe(value => { result = value; emissions++; });
    const first = http.expectOne('/api/transacciones-adquirencia/buscar');
    expect(first.request.body.page).toBe(0);
    expect(first.request.body.size).toBe(100);
    expect(first.request.body.paged).toBeTrue();
    expect(first.request.body.fechaInicio).toBe('2026-12-01 12:00');
    expect(first.request.withCredentials).toBeTrue();
    expect(first.request.headers.get('X-Portal-Request')).toBe('1');
    first.flush({ content: [{ idOperation: 1 }], last: false });
    expect(emissions).toBe(0);
    const second = http.expectOne('/api/transacciones-adquirencia/buscar');
    expect(second.request.body.page).toBe(1);
    second.flush({ content: [{ idOperation: 2 }], last: true });
    expect(emissions).toBe(1);
    expect(result.content.map((row: any) => row.idOperation)).toEqual([1, 2]);
    expect(result.totalElements).toBe(2);
  });

  it('rechaza paginas repetidas y no publica un listado parcial', () => {
    let failure: any;
    let emissions = 0;
    service.buscarTransacciones({}).subscribe({ next: () => emissions++, error: error => failure = error });
    http.expectOne('/api/transacciones-adquirencia/buscar').flush({ content: [{ idOperation: 1 }], last: false });
    http.expectOne('/api/transacciones-adquirencia/buscar').flush({ content: [{ idOperation: 1 }], last: false });
    expect(failure.code).toBe('ADQUIRENCIA_REPEATED_PAGE');
    expect(emissions).toBe(0);
  });

  it('detiene la descarga si falla una pagina, y conserva el error HTTP', () => {
    let failure: any;
    let emissions = 0;
    service.buscarTransacciones({}).subscribe({ next: () => emissions++, error: error => failure = error });
    http.expectOne('/api/transacciones-adquirencia/buscar').flush({ content: [{ idOperation: 1 }], last: false });
    http.expectOne('/api/transacciones-adquirencia/buscar').flush('<html>504</html>', { status: 504, statusText: 'Gateway Timeout' });
    expect(failure.status).toBe(504);
    expect(emissions).toBe(0);
  });

  it('cancela la peticion activa al cancelar la suscripcion', () => {
    const subscription = service.buscarTransacciones({}).subscribe();
    const request = http.expectOne('/api/transacciones-adquirencia/buscar');
    subscription.unsubscribe();
    expect(request.cancelled).toBeTrue();
  });

  it('mantiene el limite de registros de las exportaciones', () => {
    let failure: any;
    service.buscarTransacciones({}).subscribe({ error: error => failure = error });
    http.expectOne('/api/transacciones-adquirencia/buscar').flush({
      content: Array.from({ length: 10001 }, (_, idOperation) => ({ idOperation })), last: true
    });
    expect(failure.code).toBe('ADQUIRENCIA_RESULT_LIMIT');
  });
});
