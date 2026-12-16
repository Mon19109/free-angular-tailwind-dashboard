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

  it('carga entidades y conserva la cuenta al seleccionar', () => {
    const request = http.expectOne('/api/operaciones-emision/catalogo-entidades');
    expect(request.request.withCredentials).toBeTrue();
    request.flush([
      { idStatus: 100, idSirio: 'SUB145', account: 'com.sub.onsigna.interno', levelType: 3,
        idNode: 65, name: 'Onsigna Interno', depth: 0 },
      { account: 'otra.cuenta', name: 'Otra entidad' }
    ]);
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('select[formControlName="cuenta"]') as HTMLSelectElement;
    expect(Array.from(select.options).map(option => option.value)).toEqual(['', 'com.sub.onsigna.interno', 'otra.cuenta']);
    expect(select.options[1].textContent?.trim()).toBe('Onsigna Interno');
    select.value = 'com.sub.onsigna.interno';
    select.dispatchEvent(new Event('change'));
    expect(fixture.componentInstance.formulario.getRawValue().cuenta).toBe('com.sub.onsigna.interno');
    http.expectNone('/api/operaciones-emision/cuentas');
    http.expectNone('/api/operaciones-emision/cuentas-concentradoras');
  });

  it('muestra el error de carga de entidades', () => {
    http.expectOne('/api/operaciones-emision/catalogo-entidades')
      .flush({}, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();
    expect(fixture.componentInstance.entidades).toEqual([]);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent)
      .toContain('No se pudieron cargar las entidades.');
  });
});
