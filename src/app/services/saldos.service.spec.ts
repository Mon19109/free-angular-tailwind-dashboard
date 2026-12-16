import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SaldosService } from './saldos.service';

describe('SaldosService', () => {
  it('consulta cuentas y entidades por las rutas de saldos con la sesión', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(SaldosService);
    const http = TestBed.inject(HttpTestingController);
    service.obtenerCuentas().subscribe(result => expect(result.accounts.length).toBe(1));
    const cuentas = http.expectOne('/api/orden-pago/cuentas');
    expect(cuentas.request.withCredentials).toBeTrue();
    cuentas.flush({ accounts: [{ idSirio: 'EMI' }] });
    service.obtenerEntidades().subscribe(result => expect(result.map(row => row.bundle)).toEqual(['EMI.SUB1']));
    const entidades = http.expectOne('/api/saldos/entidades');
    expect(entidades.request.withCredentials).toBeTrue();
    entidades.flush([{ type: 4, active: true, bundle: 'EMI.SUB1' }, { type: 4, active: false, bundle: 'OTRA' }]);
    http.verify();
  });
});

