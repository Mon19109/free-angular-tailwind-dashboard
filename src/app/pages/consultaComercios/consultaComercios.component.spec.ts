import { SessionRefreshService } from '../../services/session-refresh.service';
import { AuthService } from '../../services/auth.service';
import { TestBed } from '@angular/core/testing';
import { EMPTY, of, throwError } from 'rxjs';
import { ConsultaComerciosComponent } from './consultaComercios.component';
import { ConsultaComerciosService } from '../../services/consulta-comercios.service';
import { RecuperarCuentaService } from '../../services/recuperarCuenta.service';
import { Router } from '@angular/router';

const auth = { hasValidSession: () => true, getUserData: () => ({ idRol: 2 }) } as unknown as AuthService;

describe('Filtro de pendientes de revisión', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [{ provide: SessionRefreshService, useValue: { renovada$: EMPTY } }] }));
  function crear(statuses: unknown[], router = {} as Router): ConsultaComerciosComponent {
    const service = { buscarComercios: () => of({ commerces: statuses.map((status, index) => ({
      status: String(status), ref: `ref-${index}`, displayId: `COM.${index}`, nameCommerce: `Comercio ${index}`, nivel: 'Entidad', jerarquia: `Entidad ${index + 1}`
    })) }) };
    return TestBed.runInInjectionContext(() => new ConsultaComerciosComponent(router,
      service as unknown as ConsultaComerciosService, {} as RecuperarCuentaService, auth));
  }

  it('acepta textos con y sin acento y el código 27 numérico o texto', () => {
    const component = crear(['PENDIENTE_REVISIÓN', 'PENDIENTE_REVISION', 27, '27', 'ACTIVO', 'INACTIVO']);
    expect(component.hayPendientesRevision).toBeTrue();
    component.paginaActual = 3;
    component.seleccionarNivel('pendientes');
    expect(component.resultados.length).toBe(4);
    expect(component.resultados.every(item => item.estatus === 'Pendiente de revisión')).toBeTrue();
    expect(component.paginaActual).toBe(1);
    component.seleccionarNivel('todos');
    expect(component.resultados.length).toBe(6);
  });

  it('desactiva pendientes al seleccionar otro nivel y viceversa', () => {
    const component = crear([27, 'ACTIVO']);
    component.seleccionarNivel('entidad');
    component.seleccionarNivel('pendientes');
    expect(component.filtros.nivel).toBe('pendientes');
    expect(component.resultados.length).toBe(1);
    component.seleccionarNivel('entidad');
    expect(component.soloPendientesRevision).toBeFalse();
    expect(component.filtros.nivel).toBe('entidad');
    expect(component.resultados.length).toBe(2);
  });

  it('consulta el estatus CORE exacto y conserva filtros, búsqueda y paginación', () => {
    const records = [
      ...Array.from({ length: 12 }, (_, index) => ({
        status: 'PENDIENTE AUTORIZACIÓN CORE', ref: `ref-core-${index}`, displayId: `CORE-${index}`,
        nameCommerce: `Comercio ${index}`, nivel: 'Entidad', jerarquia: `Entidad ${index + 1}`
      })),
      { status: 'ACTIVO', ref: 'ref-active', displayId: 'ACTIVE-1', nameCommerce: 'Otro comercio', nivel: 'Entidad', jerarquia: 'Entidad 20' }
    ];
    const buscarComercios = jasmine.createSpy().and.callFake((filters: { status?: string }) => of({
      commerces: records.filter(record => !filters.status || record.status === filters.status)
    }));
    const router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    const component = TestBed.runInInjectionContext(() => new ConsultaComerciosComponent(router,
      { buscarComercios } as unknown as ConsultaComerciosService, {} as RecuperarCuentaService, auth));

      expect(component.nivelesVisibles.some(nivel => nivel.id === 'pendiente-core' && nivel.label === 'Pendiente autorización CORE')).toBeTrue();
    component.filtros.nombre = 'Comercio';
    component.seleccionarNivel('pendiente-core');

    expect(buscarComercios.calls.mostRecent().args[0].status).toBe('PENDIENTE AUTORIZACIÓN CORE');
    expect(buscarComercios.calls.mostRecent().args[0].nameCommerce).toBe('Comercio');
    expect(component.resultados.length).toBe(12);
    expect(component.resultados.every(row => row.estatus === 'PENDIENTE AUTORIZACIÓN CORE')).toBeTrue();
    component.ejecutarAccion('editarInformacion', component.resultados[0]);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/registro_cliente'], { queryParams: { ref: 'ref-core-0' } });
    component.cambiarPagina(2);
    expect(component.comerciosPaginados.length).toBe(2);
    component.busquedaTabla = 'Comercio 11';
    expect(component.resultadosFiltradosTabla.length).toBe(1);
    expect(component.puedeEditar(component.resultados[0])).toBeTrue();
  });

  it('no ofrece el botón si no hay pendientes y restablece el filtro al limpiar', () => {
    expect(crear(['ACTIVO', 'INACTIVO']).hayPendientesRevision).toBeFalse();
    const component = crear([27, 'ACTIVO']);
    component.seleccionarNivel('pendientes');
    component.limpiar();
    expect(component.soloPendientesRevision).toBeFalse();
    expect(component.resultados.length).toBe(2);
  });
  it('consulta por referencia y mantiene bloqueado el cambio de contraseña', () => {
    const router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    const service = jasmine.createSpyObj('Consulta', ['buscarComercios', 'consultarPasswordCaja']);
    service.buscarComercios.and.returnValue(of({ success: true, commerces: [] }));
    service.consultarPasswordCaja.and.returnValue(throwError(() => ({ status: 403, error: { code: 'COMERCIOS_PASSWORD_AUTHORIZATION_UNVERIFIED' } })));
    const recuperar = jasmine.createSpyObj('Recuperar', ['recuperarCuenta']);
    const component = TestBed.runInInjectionContext(() => new ConsultaComerciosComponent(router, service, recuperar, auth));
    const caja: any = { ref: 'ref-caja', guid: 'legacy-guid', nivel: 'Caja', estatus: 'Activo' };
    component.ejecutarAccion('editarInformacion', caja);
    component.ejecutarAccion('password', caja);
    component.modalPassword = caja;
    component.abrirCambioPassword();
    component.modalCambiarPassword = caja;
    component.nuevaPassword = component.confirmarPassword = 'FixtureOnly12!';
    component.guardarPassword();
    (component as any).consultarPasswordCaja(caja);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/registro_cliente'], { queryParams: { ref: 'ref-caja' } });
    expect(service.consultarPasswordCaja).toHaveBeenCalledWith('ref-caja');
    expect(component.errorPassword).toContain('autorización no disponible');
    expect(recuperar.recuperarCuenta).not.toHaveBeenCalled();
    expect(component.puedeEditarInformacion).toBeTrue();
    expect(component.puedeConsultarPassword(caja)).toBeTrue();
  });

  it('conserva jerarquía, búsqueda local, paginación y filas completas para ambas exportaciones', () => {
    const component = crear(Array(23).fill('ACTIVO'));
    expect(component.comerciosPaginados.length).toBe(10);
    component.cambiarPagina(3);
    expect(component.comerciosPaginados.length).toBe(3);
    const filas = (component as any).filasExportacion();
    expect(filas.length).toBe(23);
    expect(filas[0][0]).toBe('COM.0');
    expect(component.resultados[0].jerarquia).toBe('Entidad 1');
    component.filtros.entidad = '23';
    component.buscar();
    expect(component.resultados.length).toBe(1);
    expect(component.resultados[0].idComercio).toBe('COM.22');
    component.limpiar();
    component.busquedaTabla = 'Comercio 22';
    expect(component.resultadosFiltradosTabla.length).toBe(1);
    expect((component as any).filasExportacion().length).toBe(1);
  });

  it('inactivar y baja siguen siendo cambios locales sin servicios adicionales', () => {
    const component = crear(['ACTIVO']);
    const comercio = component.resultados[0];
    component.ejecutarAccion('inactivar', comercio);
    component.confirmarOperacion();
    expect(comercio.estatus).toBe('Inactivo');
    component.ejecutarAccion('baja', comercio);
    component.confirmarOperacion();
    expect(comercio.estatus).toBe('Baja definitiva');
  });

  it('conserva la matriz de acciones locales por rol y oculta la columna al rol 6', () => {
    const levels = ['Sub Afiliado', 'Entidad', 'Sucursal', 'Caja'];
    for (const role of [2, 3, 4, 5, 6]) {
      const roleAuth = { hasValidSession: () => true, getUserData: () => ({ idRol: role }) } as unknown as AuthService;
      const component = TestBed.runInInjectionContext(() => new ConsultaComerciosComponent({} as Router,
        { buscarComercios: () => of({ commerces: [] }) } as any, {} as RecuperarCuentaService, roleAuth));
      expect(component.mostrarAcciones).toBe(role !== 6);
      expect(component.puedeDarBaja()).toBe(role === 2);
      levels.forEach((nivel, index) => {
        expect(component.puedeInactivar({ nivel } as any)).toBe(index + 3 > role);
        expect(component.puedeConsultarPassword({ nivel } as any)).toBe([2, 3, 4, 5].includes(role) && nivel === 'Caja');
      });
      expect(component.puedeEditarInformacion).toBe(role !== 6);
    }
  });

  it('navega únicamente con ref y conserva etiquetas por rol', () => {
    for (const role of [2, 3, 4, 5, 6]) {
      const router = jasmine.createSpyObj<Router>('Router', ['navigate']);
      const component = TestBed.runInInjectionContext(() => new ConsultaComerciosComponent(router,
        { buscarComercios: () => of({ commerces: [] }) } as any, {} as RecuperarCuentaService,
        { hasValidSession: () => true, getUserData: () => ({ idRol: role }) } as unknown as AuthService));
      const row = { ref: 'opaque', guid: 'private', nodeID: 'private', correo: 'private' } as any;
      component.ejecutarAccion('editarInformacion', row);
      if (role === 6) expect(router.navigate).not.toHaveBeenCalled();
      else expect(router.navigate).toHaveBeenCalledOnceWith(['/registro_cliente'], { queryParams: { ref: 'opaque' } });
      expect(component.etiquetaInformacion(row)).toBe(role === 2 ? 'Editar Comercio' : 'Consultar Comercio');
    }
  });
  it('muestra error de BFF y limpia resultados sin fallback', () => {
    const buscarComercios = jasmine.createSpy().and.returnValue(throwError(() => ({ status: 502 })));
    const component = TestBed.runInInjectionContext(() => new ConsultaComerciosComponent({} as Router,
      { buscarComercios } as any, {} as RecuperarCuentaService, auth));
    expect(component.errorConsulta).toContain('No fue posible');
    expect(component.cargando).toBeFalse();
    expect(component.resultados).toEqual([]);
    expect(buscarComercios).toHaveBeenCalledTimes(1);
  });

  it('renderiza Consulta Contraseña y conserva bloqueado el modal de cambio', async () => {
    await TestBed.configureTestingModule({ imports: [ConsultaComerciosComponent], providers: [
      { provide: Router, useValue: {} }, { provide: AuthService, useValue: auth },
      { provide: RecuperarCuentaService, useValue: {} },
      { provide: ConsultaComerciosService, useValue: { buscarComercios: () => of({ success: true, commerces: [
        { ref: 'ref-caja', displayId: 'CAJA-1', nivel: 'Caja', jerarquia: 'Sucursal 2 / Caja 3', status: 'ACTIVO' }
      ] }) } }
    ] }).compileComponents();
    const fixture = TestBed.createComponent(ConsultaComerciosComponent);
    const component = fixture.componentInstance;
    component.accionesAbiertas = 'ref-caja';
    component.modalPassword = component.modalCambiarPassword = component.resultados[0];
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Editar Comercio');
    expect(text).toContain('Consulta Contraseña');
    expect(fixture.nativeElement.querySelectorAll('.modal-card.password').length).toBe(1);
    expect(text).not.toContain('Cambiar Contraseña');
    expect(text).toContain('Inactivar');
  });
});

describe('Consulta Contraseña: roles y nivel terminal', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [{ provide: SessionRefreshService, useValue: { renovada$: EMPTY } }] }));
  for (const role of [1, 2, 3, 4, 5, 6]) {
    it(`visibilidad y solicitud para rol ${role}`, () => {
      const service = jasmine.createSpyObj('Consulta', ['buscarComercios', 'consultarPasswordCaja']);
      service.buscarComercios.and.returnValue(of({ commerces: [{ ref: 'opaque-ref', nivel: 'terminal' }] }));
      service.consultarPasswordCaja.and.returnValue(of({ success: true, password: 'fixture' }));
      const component = TestBed.runInInjectionContext(() => new ConsultaComerciosComponent({} as Router, service, {} as RecuperarCuentaService,
        { hasValidSession: () => true, getUserData: () => ({ idRol: role }) } as unknown as AuthService));
      const caja = component.resultados[0];
      expect(caja.nivel).toBe('Caja');
      const allowed = [2, 3, 4, 5].includes(role);
      expect(component.puedeConsultarPassword(caja)).toBe(allowed);
      expect(component.puedeConsultarPassword({ ...caja, nivel: 'Sucursal' })).toBeFalse();
      component.ejecutarAccion('password', caja);
      expect(service.consultarPasswordCaja.calls.count()).toBe(allowed ? 1 : 0);
      expect(component.accionesInternasHabilitadas).toBeFalse();
    });
  }
});
