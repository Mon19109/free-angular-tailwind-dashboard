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
    const request = http.expectOne('/api/operaciones-emision/entidades');
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ rows: [
      { account: 'CUENTA-1', name: 'Entidad uno', type: '4', active: true },
      { bundle: 'CUENTA-2', businessName: 'Entidad dos', type: 4, active: true },
      { idSirio: 'SIRIO-3', name: 'Entidad tres', type: 4, active: true },
      { account: 'INACTIVA', type: 4, active: false },
      { bundle: 'SUCURSAL', bussinesName: 'Sucursal', type: 5, active: true },
      { bundle: 'CAJA', bussinesName: 'Caja', type: 6, active: true },
      { bundle: 'CAJA-INACTIVA', type: 6, active: false },
      { bundle: 'ESTADO-CERO', type: 4, active: 0 },
      { bundle: 'OTRO-ESTADO', type: 4, active: 2 },
      { bundle: 'ESTADO-NUMERICO', type: 4, active: 1 },
      { bundle: 'ESTADO-TEXTO', type: 4, active: '1' },
      { bundle: 'TRUE-TEXTO', type: 4, active: 'true' },
      { bundle: 'SIN-ESTADO', type: 4 },
      { bundle: 'ESTADO-NULO', type: 4, active: null }
    ] });
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('select[formControlName="cuenta"]') as HTMLSelectElement;
    expect(Array.from(select.options).map(option => option.value)).toEqual(['', 'CUENTA-1', 'CUENTA-2', 'SIRIO-3', 'SUCURSAL', 'CAJA']);
    expect(select.options[2].textContent).toContain('Entidad dos');
    expect(select.options[4].textContent).toContain('Sucursal');
    expect(select.options[5].textContent).toContain('Caja');
    select.value = 'CUENTA-2';
    select.dispatchEvent(new Event('change'));
    expect(fixture.componentInstance.formulario.getRawValue().cuenta).toBe('CUENTA-2');
    http.expectNone('/api/operaciones-emision/cuentas');
    http.expectNone('/api/operaciones-emision/cuentas-concentradoras');
  });

  it('incluye los niveles activos del arbol de la sesion', () => {
    http.expectOne('/api/operaciones-emision/entidades').flush({ nodes: [{ levelType: 3, children: [
      { levelType: 4, status: 0, idSirio: 'EMI.ENTIDAD', name: 'Entidad' },
      { levelType: 5, active: true, entitySonID: 'EMI.SUCURSAL', name: 'Sucursal' },
      { levelType: 6, active: false, idSirio: 'INACTIVA' }
    ] }] });
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('select[formControlName="cuenta"]') as HTMLSelectElement;
    expect(Array.from(select.options).map(option => option.value)).toEqual(['', 'EMI.ENTIDAD', 'EMI.SUCURSAL']);
  });

  it('muestra el error de carga de entidades', () => {
    http.expectOne('/api/operaciones-emision/entidades')
      .flush({}, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();
    expect(fixture.componentInstance.entidades).toEqual([]);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent)
      .toContain('No se pudieron cargar las entidades.');
  });
});
