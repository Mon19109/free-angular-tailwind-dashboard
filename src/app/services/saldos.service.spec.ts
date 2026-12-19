import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ResultadoDetalleSaldos, SaldosService } from './saldos.service';

describe('Paginación de saldos', () => {
  let service: SaldosService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(SaldosService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('reúne las páginas antes de entregar los resultados', () => {
    let result: ResultadoDetalleSaldos | undefined;
    service.getTodosDetalleSaldo('EMI.1').subscribe(rows => result = rows);
    const page = (number: number) => http.expectOne(req => req.url === '/api/saldos/detalle/EMI.1' &&
      req.params.get('page') === String(number) && req.params.get('size') === '100');
    page(0).flush({ entities: Array.from({ length: 10 }, (_, id) => ({ id })), totalElements: 23 });
    expect(result).toBeUndefined();
    page(1).flush({ entities: Array.from({ length: 10 }, (_, id) => ({ id: id + 10 })), totalElements: 23 });
    page(2).flush({ entities: [{ id: 20 }, { id: 21 }, { id: 22 }], totalElements: 23 });
    expect(result?.entities.map(row => row.id)).toEqual(Array.from({ length: 23 }, (_, id) => id));
  });

  it('conserva las filas si el proveedor repite una pagina', () => {
    let result: ResultadoDetalleSaldos | undefined;
    service.getTodosDetalleSaldo('EMI.1').subscribe(value => result = value);
    const rows = Array.from({ length: 10 }, (_, id) => ({ id }));
    http.expectOne(req => req.params.get('page') === '0').flush({ entities: rows });
    http.expectOne(req => req.params.get('page') === '1').flush({ entities: rows });
    expect(result).toEqual({ entities: rows, incompleto: true });
  });

  it('acepta los resultados en content devueltos por el proveedor de saldos', () => {
    let result: ResultadoDetalleSaldos | undefined;
    service.getTodosDetalleSaldo('EMI.1').subscribe(rows => result = rows);
    http.expectOne(req => req.params.get('page') === '0').flush({ content: [{ id: 'entidad-1' }], totalElements: 1 });
    expect(result).toEqual({ entities: [{ id: 'entidad-1' }], incompleto: false });
  });
});
