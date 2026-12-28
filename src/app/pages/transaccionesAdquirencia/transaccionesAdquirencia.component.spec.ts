import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../services/auth.service';
import { of, Subject, throwError } from 'rxjs';
import { TransaccionesAdquirenciaComponent } from './transaccionesAdquirencia.component';
import { TransaccionesAdquirenciaService } from '../../services/transaccionesadquirencia.service';

describe('Filtros de Transacciones Adquirencia', () => {
  let component: TransaccionesAdquirenciaComponent;
  let service: jasmine.SpyObj<TransaccionesAdquirenciaService>;

  beforeEach(() => {
    service = jasmine.createSpyObj('TransaccionesAdquirenciaService', [
      'getSubafiliados', 'getSubafiliadoById', 'getEntidades', 'getSucursales', 'getCajas',
      'getOperaciones', 'getEstadosTransaccion', 'buscarTransacciones', 'verTicket'
    ]);
    service.getSubafiliados.and.returnValue(of([]));
    service.getSubafiliadoById.and.returnValue(of([]));
    service.getOperaciones.and.returnValue(of({ catTransactionTypes: [] }));
    service.getEstadosTransaccion.and.returnValue(of({ catResponseCodes: [] }));
    service.buscarTransacciones.and.returnValue(of([]));
    for (const method of [service.getEntidades, service.getSucursales, service.getCajas]) method.and.returnValue(of([]));
    TestBed.configureTestingModule({ providers: [{ provide: TransaccionesAdquirenciaService, useValue: service },
      { provide: AuthService, useValue: { getSessionValue: () => null } }] });
    component = TestBed.runInInjectionContext(() => new TransaccionesAdquirenciaComponent());
    component.rolId = '2';
  });

  it('descarga el Base64 del ticket como PDF', () => {
    const pdf = btoa('%PDF-1.7\nfixture');
    service.verTicket.and.returnValue(of({ voucher: pdf }));
    const blobUrl = spyOn(URL, 'createObjectURL').and.returnValue('blob:ticket');
    spyOn(window, 'setTimeout').and.returnValue(1);
    const click = spyOn(HTMLAnchorElement.prototype, 'click');
    component.verTicket({ idOperation: 123, authorizationId: 'other', authorizationRrcext: 'RRC', rrcext: 'other', status: 'APROBADO', transactiontype: 'Venta', contextID: 99, terminalID: 77 } as any);
    expect(service.verTicket).toHaveBeenCalledWith(jasmine.objectContaining({ context: 99, terminalId: 77, authorizationId: 123, rrcext: 'RRC' }));
    expect(blobUrl).toHaveBeenCalled();
    expect((blobUrl.calls.mostRecent().args[0] as Blob).type).toBe('application/pdf');
    expect(click).toHaveBeenCalled();
  });

  it('rechaza un contenido que no sea PDF', () => {
    service.verTicket.and.returnValue(of({ voucher: btoa('no es pdf') }));
    const blobUrl = spyOn(URL, 'createObjectURL');
    component.verTicket({ idOperation: 123, status: 'APROBADO', transactiontype: 'Venta' } as any);
    expect(blobUrl).not.toHaveBeenCalled();
    expect(component.errorMessage()).toContain('inválido');
  });

  it('explica cuando la operacion no esta aprobada o su autorizacion caduco', () => {
    component.verTicket({ status: 'RECHAZADA' } as any);
    expect(component.errorMessage()).toContain('ventas y devoluciones aprobadas');
    service.verTicket.and.returnValue(throwError(() => ({ status: 403 })));
    component.verTicket({ idOperation: 123, statusDescription: 'Aprobada', transactiontype: 'Venta' } as any);
    expect(component.errorMessage()).toContain('Vuelve a consultar');
  });

  it('muestra ticket para ventas o devoluciones aprobadas y links pagados', () => {
    for (const [transactiontype, status, expected] of [
      ['Venta', 'Aprobada', true], ['Devolución', 'Aprobada', true],
      ['Venta', 'Rechazada', false], ['Devolución', 'Pendiente', false],
      ['Link de pago', 'Pagado', true], ['Link de pago', 'Aprobada', false],
      ['Transferencia', 'Aprobada', false]
    ] as const) {
      expect(component.puedeVerTicket({ transactiontype, status } as any)).toBe(expected);
    }
  });

  it('consulta los cinco servicios al iniciar y conserva el subafiliado de la sesion', () => {
    spyOn(TestBed.inject(AuthService), 'getSessionValue').and.callFake(key =>
      ({ idRol: '3', idContext: '83', nodeID: 'sub-sesion' } as Record<string, string>)[key] ?? null
    );
    service.getSubafiliados.and.returnValue(of([{ idNode: 'otro', levelType: 3 }]));
    service.getSubafiliadoById.and.returnValue(of([{ idSirio: '55', idNode: 'sub-sesion', levelType: 3 }]));

    component.ngOnInit();

    expect(service.getSubafiliados).toHaveBeenCalledTimes(1);
    expect(service.getSubafiliadoById).toHaveBeenCalledTimes(1);
    expect(service.getEntidades).toHaveBeenCalledOnceWith('sub-sesion');
    expect(service.getSucursales).toHaveBeenCalledOnceWith('sub-sesion');
    expect(service.getCajas).toHaveBeenCalledOnceWith('sub-sesion');
    expect(component.filtros.subafiliado).toBe('55|sub-sesion');
    expect(service.buscarTransacciones).toHaveBeenCalledTimes(1);
  });

  it('forma idSirio|idNode con los valores del catalogo, incluido el nodo cero', () => {
    for (const idSirio of [55, 1457, 3451, 4111]) {
      expect(component.valorNodo({ idSirio, idNode: 646 })).toBe(`${idSirio}|646`);
    }
    expect(component.valorNodo({ idSirio: 55, idNode: 0 })).toBe('55|0');
    expect(component.valorNodo({ idNode: 646 })).toBe('646');
  });

  it('conserva la seleccion completa cuando dos cuentas comparten idNode', () => {
    service.getEntidades.and.returnValue(of([
      { idSirio: 1000, idNode: 646, levelType: 4 },
      { idSirio: 1457, idNode: 646, levelType: 4 }
    ]));
    component.filtros.entidad = '1457|646';
    component.cargarEntidades('root');
    expect(component.filtros.entidad).toBe('1457|646');
  });

  it('conserva el catalogo general aunque falle la consulta del subafiliado de sesion', () => {
    service.getSubafiliados.and.returnValue(of([{ idNode: 'sub', levelType: 3 }]));
    service.getSubafiliadoById.and.returnValue(throwError(() => new Error('Sin subafiliado')));

    component.cargarSubafiliados();

    expect(component.subafiliados().map(item => item.idNode)).toEqual(['sub']);
  });

  for (const [inicio, fin] of [
    ['2025-01-01 00:00', '2025-02-01 00:00'],
    ['2025-04-01 00:00', '2025-05-01 00:00'],
    ['2025-02-01 00:00', '2025-03-01 00:00'],
    ['2024-02-01 00:00', '2024-03-01 00:00'],
    ['2025-01-31 12:00', '2025-02-28 12:00'],
    ['2024-01-31 12:00', '2024-02-29 12:00'],
    ['2025-12-15 12:00', '2026-01-15 12:00']
  ]) {
    it(`permite un mes calendario desde ${inicio} hasta ${fin} y rechaza un minuto adicional`, () => {
      component.filtros.fechaInicio = inicio;
      component.filtros.fechaFin = fin;
      expect(component.validarFechas()).toBeTrue();
      const exceso = new Date(fin.replace(' ', 'T'));
      exceso.setMinutes(exceso.getMinutes() + 1);
      component.filtros.fechaFin = (component as any).formatearFechaFiltro(exceso);
      expect(component.validarFechas()).toBeFalse();
      expect(component.errorMessage()).toContain('un mes calendario');
    });
  }

  it('permite consultar enero completo incluyendo la última hora del día 31', () => {
    component.filtros.fechaInicio = '2025-01-01 00:00';
    component.filtros.fechaFin = '2025-01-31 23:59';
    expect(component.validarFechas()).toBeTrue();
  });

  it('consulta un mismo día conservando las horas y admite una respuesta vacía', () => {
    component.filtros.fechaInicio = '2026-12-01 00:00';
    component.filtros.fechaFin = '2026-12-01 12:30';
    service.buscarTransacciones.and.returnValue(of({ content: [], totalElements: 0 }));
    component.buscarTransacciones();
    expect(service.buscarTransacciones).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      fechaInicio: '2026-12-01 00:00', fechaFin: '2026-12-01 12:30'
    }));
    expect(component.errorMessage()).toBe('');
    expect(component.transacciones()).toEqual([]);
    expect(component.loading()).toBeFalse();
  });

  it('muestra la causa conocida de un 502 sin exponer el mensaje del proveedor', () => {
    component.filtros.fechaInicio = '2026-12-01 00:00';
    component.filtros.fechaFin = '2026-12-01 12:30';
    service.buscarTransacciones.and.returnValue(throwError(() => ({
      status: 502, error: { code: 'ADQUIRENCIA_OPERATIONS_FORMAT_INVALID', message: 'detalle privado' }
    })));
    component.buscarTransacciones();
    expect(component.errorMessage()).toContain('formato no reconocido');
    expect(component.errorMessage()).not.toContain('detalle privado');
    expect(component.loading()).toBeFalse();
  });

  it('inicializa hoy a medianoche y hoy con la hora actual', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2026, 11, 9, 12, 30, 45));
      component.filtros.fechaInicio = '';
      component.filtros.fechaFin = '';
      component.inicializarFechas();
      expect(component.filtros.fechaInicio).toBe('2026-12-09 00:00');
      expect(component.filtros.fechaFin).toBe('2026-12-09 12:30');
      expect(component.validarFechas()).toBeTrue();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('descarta niveles distintos y nodos sin levelType explícito', () => {
    const tree = { idNode: 'sub', levelType: 3, children: [
      { idNode: 'entidad', levelType: 4, children: [
        { idNode: 'sucursal', levelType: 5, children: [{ idNode: 'caja', levelType: 6 }] },
      ] }, { idNode: 'desconocido' }, { idNode: 'otro', levelType: 7 },
    ] };
    service.getEntidades.and.returnValue(of(tree));
    service.getSucursales.and.returnValue(of(tree));
    service.getCajas.and.returnValue(of(tree));
    component.filtros.subafiliado = 'sub';
    component.onSubafiliadoChange();
    expect(component.entidades().map(item => item.idNode)).toEqual(['entidad']);
    expect(component.sucursales().map(item => item.idNode)).toEqual(['sucursal']);
    expect(component.cajas().map(item => item.idNode)).toEqual(['caja']);
  });

  it('consulta sucursales y cajas de la entidad y después solo cajas de la sucursal', () => {
    component.filtros = { subafiliado: '55|sub', entidad: '1457|entidad', sucursal: 'anterior', caja: 'anterior' };
    component.onEntidadChange();
    expect(component.filtros.sucursal).toBe('');
    expect(component.filtros.caja).toBe('');
    expect(service.getSucursales).toHaveBeenCalledOnceWith('entidad');
    expect(service.getCajas).toHaveBeenCalledOnceWith('entidad');
    component.filtros.sucursal = '3451|sucursal';
    component.onSucursalChange();
    expect(service.getCajas.calls.mostRecent().args).toEqual(['sucursal']);
    component.filtros.sucursal = '';
    component.onSucursalChange();
    expect(service.getCajas.calls.mostRecent().args).toEqual(['entidad']);
  });

  it('ignora respuestas atrasadas de la entidad anterior', () => {
    const anterior = new Subject<any>();
    service.getCajas.and.returnValue(anterior);
    component.filtros.entidad = 'entidad-anterior';
    component.onEntidadChange();
    service.getCajas.and.returnValue(of([{ idNode: 'caja-nueva', levelType: 6 }]));
    component.filtros.entidad = 'entidad-nueva';
    component.onEntidadChange();
    anterior.next([{ idNode: 'caja-anterior', levelType: 6 }]);
    expect(component.cajas().map(item => item.idNode)).toEqual(['caja-nueva']);
  });
});
