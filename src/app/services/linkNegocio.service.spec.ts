import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { LinkNegocioService } from './linkNegocio.service';

describe('LinkNegocioService', () => {
  it('consulta el negocio en la ruta registrada por el BFF', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(LinkNegocioService).obtenerNegocio('SUB5514573451').subscribe();
    const req = http.expectOne(request => request.url === '/api/linkNegocio/businessLink');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('sirioId')).toBe('SUB5514573451');
    req.flush({ success: true });
    http.verify();
  });

  it('crea la orden en la ruta del BFF con el encabezado requerido', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(LinkNegocioService).addLink({ emailComer: 'comercio@example.test', monto: 10,
      sirio: 'SUB1', nombre: 'Ana', apaterno: 'Lopez', amaterno: 'Diaz', email: 'ana@example.test',
      telefono: '1234567890', orderingAccount: 'cuenta', concepto: 'Compra' }).subscribe();
    const req = http.expectOne('/api/linkNegocio/order');
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('X-Portal-Request')).toBe('1');
    req.flush({ success: true });
    http.verify();
  });
});
