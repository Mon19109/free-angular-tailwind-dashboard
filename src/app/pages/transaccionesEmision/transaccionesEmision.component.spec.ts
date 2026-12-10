import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TransaccionesEmisionComponent } from './transaccionesEmision.component';

describe('Selector de entidades de Transacciones Emisión', () => {
  let fixture: ComponentFixture<TransaccionesEmisionComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TransaccionesEmisionComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TransaccionesEmisionComponent);
    fixture.detectChanges();
    http.expectOne('/api/transacciones-emision/tipos-operacion').flush([]);
    http.expectOne('/api/transacciones-emision/status').flush([]);
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  for (const formato of ['lista', 'rows', 'content']) {
    it(`lista entidades activas con tipo numérico o texto en ${formato}`, () => {
      const entidades = [
        { sirioId: 'E1', name: 'Entidad uno', type: 4, active: true },
        { sirioId: 'E2', name: 'Entidad dos', type: '4', active: true },
        { sirioId: 'INACTIVA', name: 'Inactiva', type: 4, active: false },
        { bundle: 'SUCURSAL', bussinesName: 'Sucursal', type: 5, active: true },
        { bundle: 'CAJA', bussinesName: 'Caja', type: 6, active: true },
        { bundle: 'CAJA-INACTIVA', bussinesName: 'Caja inactiva', type: 6, active: false },
        { sirioId: 'ESTADO-CERO', type: 4, active: 0 },
        { sirioId: 'OTRO-ESTADO', type: 4, active: 2 },
        { sirioId: 'ESTADO-NUMERICO', type: 4, active: 1 },
      { sirioId: 'ESTADO-TEXTO', type: 4, active: '1' },
      { sirioId: 'TRUE-TEXTO', type: 4, active: 'true' },
        { sirioId: 'SIN-ESTADO', type: 4 },
        { sirioId: 'ESTADO-NULO', type: 4, active: null }
      ];
      http.expectOne('/api/transacciones-emision/cuentas')
        .flush(formato === 'lista' ? entidades : { [formato]: entidades });
      fixture.detectChanges();

      const select = fixture.nativeElement.querySelector('select[name="idEntidad"]') as HTMLSelectElement;
      expect(Array.from(select.options).map(option => option.value)).toEqual(['', 'E1', 'E2', 'SUCURSAL', 'CAJA']);
      expect(select.options[2].textContent).toContain('Entidad dos');
      expect(select.options[3].textContent).toContain('Sucursal');
      expect(select.options[4].textContent).toContain('Caja');
      select.value = 'E2';
      select.dispatchEvent(new Event('change'));
      expect(fixture.componentInstance.filtros.idEntidad).toBe('E2');
    });
  }

  it('muestra el error de carga en la pantalla', () => {
    http.expectOne('/api/transacciones-emision/cuentas')
      .flush({}, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();
    expect(fixture.componentInstance.cuentas).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('No se pudieron cargar las entidades.');
  });

  for (const [fechaInicio, fechaFin] of [
    ['fecha inválida', '2026-10-02 18:45'],
    ['2026-10-01 10:30', 'fecha inválida']
  ]) {
    it('bloquea la búsqueda si no puede interpretar las fechas', () => {
      http.expectOne('/api/transacciones-emision/cuentas').flush([]);
      const component = fixture.componentInstance;
      component.filtros.fechaInicio = fechaInicio;
      component.filtros.fechaFin = fechaFin;
      component.buscarTransacciones();
      http.expectNone('/api/transacciones-emision/buscar');
      expect(component.errorMessage).toContain('fechas válidas');
      expect(component.loading).toBeFalse();
    });
  }

  for (const [monto, esperado] of [['1,000.00', '1000.00'], [0, '0'], ['', '']] as const) {
    it(`envía monto=${esperado} sin separadores de presentación`, () => {
      http.expectOne('/api/transacciones-emision/cuentas').flush([]);
      const component = fixture.componentInstance;
      component.filtros.monto = monto;
      component.filtros.fechaInicio = '2026-10-01 10:30';
      component.filtros.fechaFin = '2026-10-02 18:45';
      component.buscarTransacciones();
      const req = http.expectOne('/api/transacciones-emision/buscar');
      expect(req.request.body.monto).toBe(esperado);
      expect(req.request.body.fechaInicio).toBe('2026-10-01 10:30');
      expect(req.request.body.fechaFin).toBe('2026-10-02 18:45');
      expect(component.filtros.monto).toBe(monto);
      req.flush({ content: [] });
    });
  }
});
