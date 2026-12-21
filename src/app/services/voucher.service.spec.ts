import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { VoucherService } from './voucher.service';

describe('VoucherService', () => {
  it('solicita el voucher por la ruta del BFF con el encabezado requerido', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(VoucherService).obtenerVoucher('referencia').subscribe();
    const request = http.expectOne('/api/voucher');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ reference: 'referencia' });
    expect(request.request.headers.get('X-Portal-Request')).toBe('1');
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ success: true, voucher: 'fixture' });
    http.verify();
  });
});
