import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OperacionesEmisionComponent } from './operacionesEmision.component';

describe('Selector de entidades de Operaciones Emisión', () => {
  let fixture: ComponentFixture<OperacionesEmisionComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OperacionesEmisionComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(OperacionesEmisionComponent);
    fixture.detectChanges();
    http.expectOne('/api/operaciones-emision/tipos-operacion').flush({ catOperationTypes: [] });
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  it('carga las cuentas de reportes y conserva idSirio al seleccionar', () => {
    const request = http.expectOne('/api/reportes/cuentas');
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-Portal-Request')).toBe('1');
    request.flush({ cuentas: [
      { idSirio: 'CUENTA-1', guidCommerce: 'guid-1', name: 'Cuenta Emisión' },
      { idSirio: 'CUENTA-2', guidCommerce: 'guid-2', name: 'Cuenta Adquirente' }
    ] });
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('select[formControlName="cuenta"]') as HTMLSelectElement;
    expect(Array.from(select.options).map(option => option.value)).toEqual(['', 'CUENTA-1', 'CUENTA-2']);
    expect(select.options[1].textContent).toContain('Cuenta Emisión');
    expect(select.options[2].textContent).toContain('Cuenta Adquirente');
    select.value = 'CUENTA-2';
    select.dispatchEvent(new Event('change'));
    expect(fixture.componentInstance.formulario.getRawValue().cuenta).toBe('CUENTA-2');
    http.expectNone('/api/operaciones-emision/cuentas');
    http.expectNone('/api/operaciones-emision/cuentas-concentradoras');
    http.expectNone('/api/transacciones-emision/cuentas');
  });

  it('muestra el error de carga de entidades', () => {
    http.expectOne('/api/reportes/cuentas')
      .flush({}, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();
    expect(fixture.componentInstance.entidades).toEqual([]);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent)
      .toContain('No se pudieron cargar las entidades.');
  });
});
