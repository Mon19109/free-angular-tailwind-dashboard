import { SessionRefreshService } from '../../services/session-refresh.service';
import { AuthService } from '../../services/auth.service';
import { TestBed } from '@angular/core/testing';
import { EMPTY, of, throwError } from 'rxjs';
import { ConsultaComerciosComponent } from './consultaComercios.component';
import { ConsultaComerciosService } from '../../services/consulta-comercios.service';
import { RecuperarCuentaService } from '../../services/recuperarCuenta.service';
import { Router } from '@angular/router';

const auth = { hasValidSession: () => true, getSessionValue: () => null, getUserData: () => ({ idRol: 2 }) } as unknown as AuthService;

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
    expect(component.resultados.map(item => item.estatus)).toEqual(['PENDIENTE_REVISIÓN', 'PENDIENTE_REVISION', '27', '27']);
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

  it('excluye pendientes de autorización CORE incluso en su filtro anterior', () => {
    const component = crear(['PENDIENTE AUTORIZACIÓN CORE', '19', 'ACTIVO']);
    expect(component.resultados.map(row => row.estatus)).toEqual(['ACTIVO']);
    component.seleccionarNivel('pendiente-core');
    expect(component.resultados.some(row => row.estatus !== 'ACTIVO')).toBeFalse();
    expect(component.resumen.comercios).toBeLessThanOrEqual(1);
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
    expect(router.navigate).toHaveBeenCalledOnceWith(['/registro_cliente'], { queryParams: { ref: 'ref-caja', origen: 'consulta' } });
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
      const roleAuth = { hasValidSession: () => true, getSessionValue: () => null, getUserData: () => ({ idRol: role }) } as unknown as AuthService;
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
        { hasValidSession: () => true, getSessionValue: () => null, getUserData: () => ({ idRol: role }) } as unknown as AuthService));
      const row = { ref: 'opaque', guid: 'private', nodeID: 'private', correo: 'private' } as any;
      component.ejecutarAccion('editarInformacion', row);
      if (role === 6) expect(router.navigate).not.toHaveBeenCalled();
      else expect(router.navigate).toHaveBeenCalledOnceWith(['/registro_cliente'], { queryParams: { ref: 'opaque', origen: 'consulta' } });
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
        { ref: 'ref-caja', displayId: 'CAJA-1', nivel: 'Caja', jerarquia: 'Sucursal 2 / Caja 3', status: 'ACTIVO' },
        { ref: 'ref-oculto', displayId: 'OCULTO-36', nameCommerce: 'Comercio excluido', nivel: 'Caja', status: '36' }
      ] }) } }
    ] }).compileComponents();
    const fixture = TestBed.createComponent(ConsultaComerciosComponent);
    const component = fixture.componentInstance;
    component.accionesAbiertas = 'ref-caja';
    component.modalPassword = component.modalCambiarPassword = component.resultados[0];
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).not.toContain('Comercio excluido');
    expect(text).not.toContain('OCULTO-36');
    expect(component.resumen.cajas).toBe(1);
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
        { hasValidSession: () => true, getSessionValue: () => null, getUserData: () => ({ idRol: role }) } as unknown as AuthService));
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

describe('Consulta de Comercios: exclusión exclusiva de estatus de prerregistro', () => {
  const excluidos = [
    [19, 'PENDIENTE AUTORIZACIÓN CORE'], [25, 'PROSPECTO_CLIENTE'], [26, 'PROSPECTO_ADMIN'],
    [29, 'ONBOARDING'], [30, 'EN REVISIÓN DOCUMENTACIÓN'], [31, 'PENDIENTE CUENTAS LIQUIDACIÓN'],
    [33, 'EN VALIDACIÓN CARTA Y CARÁTULA EDC'], [34, 'PENDIENTE DE AFILIACIÓN'],
    [35, 'EN VALIDACIÓN DOCUMENTACIÓN MD'], [36, 'PENDIENTE ACCESOS A PLATAFORMA']
  ] as const;
  const niveles = ['Sub Afiliado', 'Entidad', 'Sucursal', 'Caja'];
  const row = (status: unknown, nivel = 'Entidad', id = 'visible') => ({
    status, nivel, ref: id, displayId: id, nameCommerce: `Nombre ${id}`, rfc: `RFC${id}`,
    email: `${id}@example.invalid`, jerarquia: nivel
  });
  beforeEach(() => TestBed.configureTestingModule({ providers: [
    { provide: SessionRefreshService, useValue: { renovada$: EMPTY } }
  ] }));
  function crear(records: ReturnType<typeof row>[]) {
    const buscarComercios = jasmine.createSpy('buscarComercios').and.returnValue(of({success:true, commerces:records}));
    const component = TestBed.runInInjectionContext(() => new ConsultaComerciosComponent({} as Router,
      {buscarComercios} as unknown as ConsultaComerciosService, {} as RecuperarCuentaService, auth));
    return {component, buscarComercios};
  }
  for (const [code, label] of excluidos) {
    for (const status of [code, String(code), label, `  ${label.toLowerCase().replace(/ /g, '_')}  `]) {
      it(`excluye ${JSON.stringify(status)} antes de contadores, páginas y exportación`, () => {
        const records = [row(status, 'Entidad', 'oculto'), row('ACTIVO')];
        const {component} = crear(records);
        expect(component.comercios.map(r => r.idComercio)).toEqual(['visible']);
        expect(component.resumen).toEqual({comercios:1, entidades:1, sucursales:0, cajas:0});
        expect(component.comerciosPaginados.map(r => r.idComercio)).toEqual(['visible']);
        expect((component as any).filasExportacion().map((r: string[]) => r[0])).toEqual(['visible']);
        expect(records.length).toBe(2); // No muta la respuesta compartida.
      });
    }
  }
  for (const nivel of ['todos', 'sub-afiliado', 'entidad', 'sucursal', 'caja', 'pendientes'] as const) {
    it(`excluye los diez estatus en el nivel ${nivel} y conserva pendientes 27`, () => {
      const records = niveles.flatMap(n => [row('ACTIVO',n,`activo-${n}`), row(27,n,`revision-${n}`),
        ...excluidos.flatMap(([code,label]) => [row(code,n,`oculto-${code}-${n}`), row(label,n,`texto-${code}-${n}`)])]);
      const {component} = crear(records);
      component.seleccionarNivel(nivel);
      const expected = records.filter(r => (r.status === 'ACTIVO' || r.status === 27)
        && (nivel === 'todos' || nivel === 'pendientes' || component.normalizarNivel(r.nivel) === nivel)
        && (nivel !== 'pendientes' || r.status === 27));
      expect(component.resultados.map(r=>r.idComercio)).toEqual(expected.map(r=>r.displayId));
      expect(component.resumen.comercios).toBe(expected.length);
      for (const [key, name] of [['entidades','Entidad'], ['sucursales','Sucursal'], ['cajas','Caja']] as const) {
        expect(component.resumen[key]).toBe(expected.filter(r=>r.nivel===name).length);
      }
    });
  }
  for (const campo of ['nombre','rfc','correo'] as const) {
    it(`no reintroduce excluidos con búsqueda remota por ${campo}`, () => {
      const {component,buscarComercios} = crear([]);
      buscarComercios.and.returnValue(of({success:true,commerces:[row('ACTIVO'), ...excluidos.map(([code])=>row(code))]}));
      component.filtros[campo] = 'visible'; component.buscar();
      expect(component.resultados.length).toBe(1);
      const apiKey = {nombre:'nameCommerce',rfc:'rfc',correo:'email'}[campo];
      expect(buscarComercios.calls.mostRecent().args[0][apiKey]).toBe('visible');
    });
  }
  for (const campo of ['displayId','nameCommerce','rfc','email'] as const) {
    it(`búsqueda local por ${campo} no encuentra ninguno de los diez estatus excluidos`, () => {
      const hidden = excluidos.map(([code])=>row(code,'Entidad',`oculto-${code}`));
      const {component} = crear([...hidden, row('ACTIVO')]);
      for (const r of hidden) {
        component.busquedaTabla = r[campo]; component.cambiarPagina(1);
        expect(component.resultadosFiltradosTabla).toEqual([]);
        expect(component.comerciosPaginados).toEqual([]);
        expect((component as any).filasExportacion()).toEqual([]);
      }
      component.busquedaTabla = row('ACTIVO')[campo];
      expect(component.resultadosFiltradosTabla.length).toBe(1);
    });
  }
  it('mantiene los demás códigos y estatus desconocidos sin alterar sus etiquetas', () => {
    const codes = Array.from({length:41}, (_,i)=>i).filter(code=>!excluidos.some(([excluded])=>excluded===code));
    const statuses = [...codes, 'ACTIVO', 'INACTIVO', 'PENDIENTE_REVISIÓN', 'PENDIENTE FIRMA CONTRATO', 'OTRO', '', null];
    const {component} = crear(statuses.map((status,i)=>row(status,'Entidad',`id-${i}`)));
    expect(component.resultados.length).toBe(statuses.length);
    expect(component.resultados.map(r=>r.estatus)).toEqual(statuses.map(s=>String(s ?? '') || 'Sin estatus'));
  });
  it('reconoce alias históricos y claves Status/STATUS sin filtrar el servicio compartido', () => {
    const aliases = ['ACCESO_A_CLIENTE','PROSPECTO_A_CLIENTE','EN_VALIDACION_DOCUMENTACION',
      'EN_VALIDACION_CARTA_CARATULA_EDC_Y_CATALOGOS','EN_VALIDACION_CARTA,_CARATULA_EDC_Y_CATALOGOS'];
    const records = aliases.map(s=>row(s));
    const {component,buscarComercios} = crear(records);
    expect(component.resultados).toEqual([]);
    buscarComercios.and.returnValue(of({commerces:[{Status:'19'}, {STATUS:36}, row('ACTIVO')]}));
    component.buscar(); expect(component.resultados.length).toBe(1);
    expect(records.length).toBe(aliases.length);
  });
  it('pagina y exporta solo permitidos; ajusta página tras refresco con menos resultados', () => {
    const visible = Array.from({length:23}, (_,i)=>row('ACTIVO','Entidad',`id-${i}`));
    const {component,buscarComercios} = crear([...excluidos.map(([code])=>row(code)), ...visible]);
    expect(component.totalPaginas).toBe(3); expect(component.comerciosPaginados.length).toBe(10);
    component.cambiarPagina(3); expect(component.comerciosPaginados.length).toBe(3);
    expect((component as any).filasExportacion().length).toBe(23);
    buscarComercios.and.returnValue(of({commerces:visible.map((r,i)=>i<12?r:{...r,status:'36'})}));
    component.buscar(true);
    expect(component.totalPaginas).toBe(2); expect(component.paginaActual).toBe(2);
    expect(component.comerciosPaginados.length).toBe(2);
    expect((component as any).filasExportacion().length).toBe(12);
    buscarComercios.and.returnValue(of({commerces:excluidos.map(([code])=>row(code))}));
    component.buscar(true);
    expect(component.totalPaginas).toBe(1); expect(component.paginaActual).toBe(1);
    expect(component.resumen.comercios).toBe(0); expect((component as any).filasExportacion()).toEqual([]);
  });
});
