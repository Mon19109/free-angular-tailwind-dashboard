import { of, Subject, throwError } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../services/auth.service';
import { ReportesComponent } from './reportes.component';
import { ReportesService, TipoDescarga } from '../../services/reportes.service';
import { AccountBalanceResponse } from '../../services/dashboard.service';

describe('ReportesComponent BFF', () => {
  let component: ReportesComponent;
  let service: jasmine.SpyObj<ReportesService>;
  let perfil: string;
  beforeEach(() => {
    service = jasmine.createSpyObj<ReportesService>('ReportesService', ['buscar', 'buscarReporte', 'obtenerCuentas', 'obtenerSaldo', 'descargar', 'descargarArchivo', 'guardarArchivo']);
    perfil = '7';
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: { getSessionValue: () => perfil } }] });
    component = TestBed.runInInjectionContext(() => new ReportesComponent(service));
    component.cuentas = [{ id: 'sirio', texto: 'Cuenta Adquirente', guidComerce: 'guid' }];
    component.cuentaSeleccionada = 'sirio'; component.periodoSeleccionado = '2026 Octubre';
    service.buscar.and.returnValue(of({ rows: [] }));
    service.obtenerSaldo.and.returnValue(of({ success: true, virtualAccount: null, balance: null, customerNetworkBalance: null }));
  });
  afterEach(() => component.ngOnDestroy());
  it('requiere filtros y no inventa un tipo de cuenta', () => {
    component.cuentaSeleccionada = ''; component.consultar();
    expect(service.buscar).not.toHaveBeenCalled();
    component.cuentaSeleccionada = 'sirio'; component.cuentas[0].texto = 'Entidad'; component.consultar();
    expect(service.buscar).not.toHaveBeenCalled();
    expect(component.mensaje).toContain('no es compatible');
  });
  it('envía filtros del contrato y conserva los directorios conocidos', () => {
    service.buscar.and.returnValue(of({ rows: [{ name: 'EnRed' }, { name: 'Desconocido' }] }));
    component.consultar();
    expect(service.buscar).toHaveBeenCalledWith({ periodo: '2026 Octubre', tipoCuenta: 'Cuenta Adquirente', guid: 'guid', cuenta: 'sirio' });
    expect(component.reportes.map(r => r.id)).toEqual(['ESTADO_PDF', 'ESTADO_EXCEL', 'CORTE_DIA', 'DIARIO_TRANSACCIONES', 'TRANSACCIONES_SPLIT', 'EnRed']);
  });
  it('el cambio de periodo cancela resultados anteriores', () => {
    const pending = new Subject<{ rows: unknown }>(); service.buscar.and.returnValue(pending);
    component.consultar(); component.onPeriodoChange(); pending.next({ rows: [{ name: 'EnRed' }] });
    expect(component.reportes).toEqual([]); expect(component.cargando).toBeFalse();
  });
  it('no simula acceso cuando falta autorización o el BFF deniega', () => {
    for (const status of [401, 403, 503]) {
      service.buscar.and.returnValue(throwError(() => ({ status, error: { code: 'REPORTES_AUTHORIZATION_UNAVAILABLE' } })));
      component.consultar();
      expect(component.mostrarReportes).toBeFalse(); expect(component.reportes).toEqual([]);
      expect(component.mensaje).toContain('autorización');
      expect(service.descargar).not.toHaveBeenCalled();
    }
  });
  it('carga cuentas por idSirio y no inventa saldo ni CLABE', () => {
    service.obtenerCuentas.and.returnValue(of({ cuentas: [{ idSirio: 'cuenta', guidCommerce: 'guid-cuenta', name: 'Cuenta Emisión' }] }));
    component.cargarCuentas(); component.cuentaSeleccionada = 'cuenta'; component.onCuentaChange();
    expect(component.cuentas[0].id).toBe('cuenta'); expect(component.guidComerceSeleccionado).toBe('guid-cuenta');
    expect(component.clabe).toBe(''); expect(component.saldo).toBeNull();
    expect(service.obtenerSaldo).toHaveBeenCalledOnceWith();
  });
  it('envía la CLABE recibida al descargar el estado de cuenta', () => {
    service.obtenerSaldo.and.returnValue(of({ success: true, virtualAccount: 'clabe-prueba', balance: 150, customerNetworkBalance: null }));
    service.descargar.and.returnValue(of(new Blob(['pdf'])));
    component.onCuentaChange(); component.consultar(); component.verReporte(component.reportes[0]);
    expect(component.saldo).toBe(150);
    expect(service.descargar).toHaveBeenCalledWith('estado-pdf', { periodo: '2026 Octubre', cuenta: 'sirio', clabe: 'clabe-prueba' });
  });
  it('espera el saldo y descarta respuestas de cuentas anteriores', () => {
    const pending = new Subject<AccountBalanceResponse>();
    service.obtenerSaldo.and.returnValue(pending);
    component.onCuentaChange(); component.consultar();
    expect(component.cargandoSaldo).toBeTrue();
    expect(service.buscar).not.toHaveBeenCalled();
    component.cuentaSeleccionada = ''; component.onCuentaChange();
    pending.next({ success: true, virtualAccount: 'anterior', balance: 150, customerNetworkBalance: null });
    expect(component.clabe).toBe(''); expect(component.saldo).toBeNull();
    expect(component.cargandoSaldo).toBeFalse();
  });
  it('limpia el saldo anterior y permite reintentar después de un error', () => {
    component.clabe = 'anterior'; component.saldo = 10;
    service.obtenerSaldo.and.returnValue(throwError(() => ({ status: 500 })));
    component.onCuentaChange();
    expect(component.clabe).toBe(''); expect(component.saldo).toBeNull();
    expect(component.cargandoSaldo).toBeFalse(); expect(component.mensaje).toContain('reintentar');
    service.obtenerSaldo.and.returnValue(of({ success: true, virtualAccount: 'nueva', balance: 20, customerNetworkBalance: null }));
    component.onCuentaChange(); expect(component.clabe).toBe('nueva'); expect(component.mensaje).toBe('');
  });
  it('muestra entidades del árbol, sin enviar entitySonID a un endpoint que no lo acepta', () => {
    perfil = '8';
    service.obtenerCuentas.and.returnValue(of({ cuentas: [{ idSirio: 'entidad', guidCommerce: 'guid', name: 'Entidad', levelType: 4 }] }));
    component.ngOnInit(); component.entidadSeleccionada = 'entidad'; component.onEntidadChange();
    expect(component.entidades).toEqual([{ id: 'entidad', texto: 'Entidad' }]);
    expect(service.obtenerCuentas).toHaveBeenCalledOnceWith();
    expect(component.cuentas).toEqual([]); expect(component.mensaje).toContain('pendiente de integración');
  });
  it('descarga los cinco tipos soportados como Blob, usando la cuenta seleccionada', () => {
    const blob = new Blob(['contenido']); service.descargar.and.returnValue(of(blob)); component.consultar();
    const tipos: TipoDescarga[] = ['estado-pdf', 'estado-excel', 'transacciones', 'diario', 'split'];
    component.reportes.forEach((reporte, index) => {
      component.verReporte(reporte);
      expect(service.descargar).toHaveBeenCalledWith(tipos[index], { periodo: '2026 Octubre', cuenta: 'sirio', clabe: '' });
      expect(service.guardarArchivo).toHaveBeenCalledWith(blob, `${reporte.titulo}-2026 Octubre.${index === 0 ? 'pdf' : 'xlsx'}`);
    });
  });
  it('descarga un archivo del directorio por el BFF sin abrir la URL del proveedor', () => {
    const open = spyOn(window, 'open');
    const blob = new Blob(['xlsx']);
    const archivo = { key: 'folder/reporte.xlsx', name: 'reporte.xlsx', size: 4, url: 'https://proveedor.invalid/privado' };
    service.buscar.and.returnValue(of({ rows: [{ name: 'EnRed' }] }));
    service.buscarReporte.and.returnValue(of({ rows: [archivo] }));
    service.descargarArchivo.and.returnValue(of(blob));
    component.consultar();
    component.verReporte(component.reportes.find(r => r.id === 'EnRed')!);
    expect(service.descargarArchivo).toHaveBeenCalledWith({ periodo: '2026 Octubre', tipoCuenta: 'Cuenta Adquirente', guid: 'guid', cuenta: 'sirio' }, 'EnRed', archivo.key);
    expect(service.guardarArchivo).toHaveBeenCalledWith(blob, archivo.name);
    expect(open).not.toHaveBeenCalled();
    expect(component.abriendoReporte).toBe('');
  });
  it('permite elegir cuando hay varios archivos y limpia la seleccion al cambiar de periodo', () => {
    const rows = [{ key: 'folder/uno.xlsx', name: 'uno.xlsx', size: 4 }, { key: 'folder/dos.csv', name: 'dos.csv', size: 4 }];
    service.buscar.and.returnValue(of({ rows: [{ name: 'EnRed' }] }));
    service.buscarReporte.and.returnValue(of({ rows }));
    const blob = new Blob(['data']);
    service.descargarArchivo.and.returnValue(of(blob));
    component.consultar(); component.verReporte(component.reportes.find(r => r.id === 'EnRed')!);
    expect(service.descargarArchivo).not.toHaveBeenCalled();
    expect(component.archivosReporte).toEqual(rows);
    component.descargarArchivoReporte(rows[1]);
    expect(service.guardarArchivo).toHaveBeenCalledWith(blob, 'dos.csv');
    component.onPeriodoChange();
    expect(component.archivosReporte).toEqual([]);
  });
  it('muestra ausencia de archivos y errores sin simular una descarga', () => {
    service.buscar.and.returnValue(of({ rows: [{ name: 'EnRed' }] }));
    service.buscarReporte.and.returnValue(of({ rows: [] }));
    component.consultar(); const reporte = component.reportes.find(r => r.id === 'EnRed')!;
    component.verReporte(reporte);
    expect(component.mensaje).toContain('No hay archivos');
    expect(service.descargarArchivo).not.toHaveBeenCalled();
    service.buscarReporte.and.returnValue(throwError(() => new Error('denied')));
    component.verReporte(reporte);
    expect(component.mensaje).toContain('No fue posible descargar');
    expect(component.abriendoReporte).toBe('');
  });
});
