import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PagarLinkPagoService } from './pagarlinkpago.service';

describe('PagarLinkPagoService customer checkout', () => {
  it('sends the order UUID with the customer identifier to the BFF', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(PagarLinkPagoService);
    const http = TestBed.inject(HttpTestingController);
    service.obtenerCliente('CUSTOMER-1', 'ORDER-1').subscribe();
    const request = http.expectOne(req => req.url === '/api/pagar-linkpago/cliente');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('customerIdentifier')).toBe('CUSTOMER-1');
    expect(request.request.params.get('reference')).toBe('ORDER-1');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-Portal-Request')).toBe('1');
    request.flush({ merchanID: 'MERCHANT-1' });
    http.verify();
  });
});
