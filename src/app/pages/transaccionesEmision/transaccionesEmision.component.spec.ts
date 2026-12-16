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
    it(`lista cuentas con nombre en ${formato}`, () => {
      const entidades = [
        { account: 'com.sub.onsigna.interno', name: 'Onsigna Interno', levelType: 3 },
        { account: 'otra.cuenta', name: 'Otra entidad' }
      ];
      http.expectOne('/api/operaciones-emision/catalogo-entidades')
        .flush(formato === 'lista' ? entidades : { [formato]: entidades });
      fixture.detectChanges();
      const select = fixture.nativeElement.querySelector('select[name="idEntidad"]') as HTMLSelectElement;
      expect(Array.from(select.options).map(option => option.value)).toEqual(['', 'com.sub.onsigna.interno', 'otra.cuenta']);
      expect(select.options[1].textContent?.trim()).toBe('Onsigna Interno');
      select.value = 'otra.cuenta';
      select.dispatchEvent(new Event('change'));
      expect(fixture.componentInstance.filtros.idEntidad).toBe('otra.cuenta');
    });
  }

  it('muestra el error de carga en la pantalla', () => {
    http.expectOne('/api/operaciones-emision/catalogo-entidades')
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
      http.expectOne('/api/operaciones-emision/catalogo-entidades').flush([]);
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
      http.expectOne('/api/operaciones-emision/catalogo-entidades').flush([]);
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
