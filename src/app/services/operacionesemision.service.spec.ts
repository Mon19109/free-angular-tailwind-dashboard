import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { OperacionesEmisionService } from './operacionesemision.service';

describe('OperacionesEmisionService', () => {
  it('consulta operaciones en la ruta del BFF con la cuenta y fechas seleccionadas', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(OperacionesEmisionService).enviarFormulario({
      cuenta: 'com.sub.onsigna.interno', estatus: '', tipoOperacion: '1,2,3,10008',
      fechaInicio: '2020-12-01', fechaFin: '2026-12-16'
    }).subscribe();
    const request = http.expectOne(req => req.url === '/api/operaciones-emision/cuentas/com.sub.onsigna.interno/operaciones');
    expect(request.request.params.get('dateInit')).toBe('2020-12-01');
    expect(request.request.params.get('dateFinish')).toBe('2026-12-16');
    request.flush({ content: [] });
    http.verify();
  });
});
