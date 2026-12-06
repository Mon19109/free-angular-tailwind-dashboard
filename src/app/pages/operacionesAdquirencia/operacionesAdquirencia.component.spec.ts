import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../services/auth.service';
import { of, Subject } from 'rxjs';
import { OperacionesAdquirenciaComponent } from './operacionesAdquirencia.component';
import { OperacionesAdquirenciaService } from '../../services/operacionesadquirencia.service';

describe('Niveles de Operaciones adquirencia', () => {
  let component: OperacionesAdquirenciaComponent;
  let service: jasmine.SpyObj<OperacionesAdquirenciaService>;
  let originalUrl: string;
  let stored: Array<[string, string | null]>;
  beforeEach(() => {
    originalUrl = window.location.href;
    window.history.replaceState(null, '', window.location.pathname);
    stored = ['nodeID', 'idRol', 'auth_session'].map(key => [key, localStorage.getItem(key)]);
    localStorage.removeItem('auth_session');
    localStorage.setItem('nodeID', '83');
    localStorage.setItem('idRol', '3');
    service = jasmine.createSpyObj('OperacionesAdquirenciaService', [
      'getSubafiliadoById', 'getSubafiliados', 'getEntidades', 'getSucursales', 'getCajas',
      'obtenerTiposOperacion', 'obtenerStatus', 'enviarFormulario', 'obtenerCuentaSesion'
    ]);
    service.obtenerCuentaSesion.and.returnValue('SESION-83');
    service.getSubafiliados.and.returnValue(of([]));
    service.getSubafiliadoById.and.returnValue(of([{ idNode: 83, levelType: 3, name: 'Subafiliado' }]));
    service.getEntidades.and.returnValue(of([{ idNode: 84, levelType: 4 }]));
    service.getSucursales.and.returnValue(of([{ idNode: 85, levelType: 5 }]));
    service.getCajas.and.returnValue(of([{ idNode: 86, levelType: 6 }]));
    service.obtenerTiposOperacion.and.returnValue(of({ catOperationTypes: [] }));
    service.obtenerStatus.and.returnValue(of([]));
    service.enviarFormulario.and.returnValue(of({ operations: [{ id: 1 }], totalItems: 21 }));
    TestBed.configureTestingModule({ imports: [OperacionesAdquirenciaComponent], providers: [
      { provide: AuthService, useValue: { getSessionValue: (key: string) => ({ nodeID: '83', idRol: '3' } as Record<string, string>)[key] ?? null } },
      { provide: OperacionesAdquirenciaService, useValue: service }
    ] });
    component = TestBed.createComponent(OperacionesAdquirenciaComponent).componentInstance;
    component.ngOnInit();
  });
  afterEach(() => {
    window.history.replaceState(null, '', originalUrl);
    stored.forEach(([key, value]) => {
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  });
  });

  it('concentra los tres avisos vacíos en un único mensaje', () => {
    service.getEntidades.and.returnValue(of([]));
    service.getSucursales.and.returnValue(of([]));
    service.getCajas.and.returnValue(of([]));
    component.formulario.patchValue({ cuenta: '83' });
    expect(component.mensajeNiveles).toBe('No se encontraron entidades, sucursales ni cajas para el nodo seleccionado.');
    service.getEntidades.and.returnValue(of([{ idNode: 84, levelType: 4 }]));
    component.formulario.patchValue({ cuenta: '83' });
    expect(component.mensajeNiveles).toBe('No se encontraron sucursales ni cajas para el nodo seleccionado.');
  });

  it('admite únicamente subafiliados con levelType 3, sin inferir niveles ausentes', () => {
    service.getSubafiliadoById.and.returnValue(of([
      { idNode: 83, levelType: 3 }, { idNode: 84, levelType: 4 },
      { idNode: 85, levelType: 5 }, { idNode: 86, levelType: 6 },
      { idNode: 87 }, { idNode: 88, level: 3 },
    ]));
    component.cargarSubafiliados();
    expect(component.cuentas.map(nodo => nodo.idNode)).toEqual([83]);
  });

  it('consulta los cuatro niveles al iniciar desde el subafiliado', () => {
    expect(service.getSubafiliadoById).toHaveBeenCalledTimes(1);
    expect(service.getEntidades).toHaveBeenCalledOnceWith('83');
    expect(service.getSucursales).toHaveBeenCalledOnceWith('83');
    expect(service.getCajas).toHaveBeenCalledOnceWith('83');
    expect(component.sucursales.length).toBe(1);
    expect(component.cajas.length).toBe(1);
  });

  it('carga filtros sin nodeID público y consulta la cuenta del subafiliado seleccionado', () => {
    spyOn(TestBed.inject(AuthService), 'getSessionValue').and.callFake(key => key === 'idRol' ? '3' : null);
    service.obtenerCuentaSesion.and.returnValue('');
    service.getSubafiliadoById.and.returnValue(of([{ idNode: 83, levelType: 3, account: 'SUB-83' }]));
    service.getEntidades.calls.reset();
    service.getSucursales.calls.reset();
    service.getCajas.calls.reset();
    const pagina = TestBed.createComponent(OperacionesAdquirenciaComponent).componentInstance;
    pagina.ngOnInit();
    expect(service.getEntidades).toHaveBeenCalledWith('');
    expect(service.getSucursales).toHaveBeenCalledWith('');
    expect(service.getCajas).toHaveBeenCalledWith('');
    expect(pagina.cuentas.length).toBe(1);
    expect(pagina.entidades.length).toBe(1);
    expect(pagina.sucursales.length).toBe(1);
    expect(pagina.cajas.length).toBe(1);
    pagina.formulario.patchValue({ fechaInicio: '2023-09-01 00:00', fechaFin: '2023-09-30 23:59' });
    pagina.onSubmit();
    expect(pagina.fechaErrorMensaje).toBe('');
    expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe('SUB-83');
  });

  it('consulta el árbol al iniciar sin esperar la respuesta de subafiliados ni duplicar llamadas', () => {
    const pendientes = new Subject<any>();
    service.getSubafiliadoById.and.returnValue(pendientes);
    service.getEntidades.calls.reset();
    service.getSucursales.calls.reset();
    service.getCajas.calls.reset();
    const nuevaPagina = TestBed.createComponent(OperacionesAdquirenciaComponent).componentInstance;

    nuevaPagina.ngOnInit();

    expect(service.getEntidades).toHaveBeenCalledOnceWith('83');
    expect(service.getSucursales).toHaveBeenCalledOnceWith('83');
    expect(service.getCajas).toHaveBeenCalledOnceWith('83');
    expect(nuevaPagina.cuentas).toEqual([]);
    expect(nuevaPagina.entidades.length).toBe(1);

    pendientes.next([{ idNode: 83, levelType: 3 }]);
    pendientes.complete();

    expect(nuevaPagina.cuentas.length).toBe(1);
    expect(service.getEntidades).toHaveBeenCalledTimes(1);
    expect(service.getSucursales).toHaveBeenCalledTimes(1);
    expect(service.getCajas).toHaveBeenCalledTimes(1);
  });

  it('carga sucursales y cajas de la entidad, y restaura el alcance del padre al deseleccionar', () => {
    component.formulario.patchValue({ entidad: '84' });
    expect(service.getSucursales.calls.mostRecent().args).toEqual(['84']);
    expect(service.getCajas.calls.mostRecent().args).toEqual(['84']);
    component.formulario.patchValue({ sucursal: '85' });
    expect(service.getCajas.calls.mostRecent().args).toEqual(['85']);
    component.formulario.patchValue({ sucursal: '' });
    expect(service.getCajas.calls.mostRecent().args).toEqual(['84']);
    component.formulario.patchValue({ entidad: '' });
    expect(service.getSucursales.calls.mostRecent().args).toEqual(['83']);
    expect(service.getCajas.calls.mostRecent().args).toEqual(['83']);
  });

  it('muestra solo levelType 4, 5 y 6 en su selector aunque los endpoints devuelvan todo el árbol', () => {
    const arbol = { idNode: 83, levelType: 3, children: [
      { idNode: 84, levelType: 4, children: [
        { idNode: 85, levelType: 5, children: [{ idNode: 86, levelType: 6 }] }
      ] }, { idNode: 99 }, { idNode: 100, levelType: 7 }
    ] };
    service.getEntidades.and.returnValue(of(arbol));
    service.getSucursales.and.returnValue(of(arbol));
    service.getCajas.and.returnValue(of(arbol));
    component.formulario.patchValue({ cuenta: '83' });
    expect(component.entidades.map(n => n.idNode)).toEqual([84]);
    expect(component.sucursales.map(n => n.idNode)).toEqual([85]);
    expect(component.cajas.map(n => n.idNode)).toEqual([86]);
  });

  it('cambiar entidad elimina la caja anterior y consulta la cuenta de la nueva entidad', () => {
    component.entidades = [{ idNode: 84, levelType: 4, idSirio: 'ENT84' },
      { idNode: 94, levelType: 4, idSirio: 'ENT94' }];
    component.formulario.patchValue({ entidad: '84', sucursal: '85', caja: '86' }, { emitEvent: false });
    component.formulario.patchValue({ entidad: '94', fechaInicio: '2023-09-01 00:00', fechaFin: '2023-09-30 23:59' });
    expect(component.formulario.getRawValue().sucursal).toBe('');
    expect(component.formulario.getRawValue().caja).toBe('');
    expect(service.getSucursales.calls.mostRecent().args).toEqual(['94']);
    expect(service.getCajas.calls.mostRecent().args).toEqual(['94']);
    component.onSubmit();
    expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe('ENT94');
  });

  it('descarta respuestas anteriores al cambiar de entidad', () => {
    const anterior = new Subject<any>();
    service.getSucursales.and.returnValue(anterior);
    component.formulario.patchValue({ entidad: '84' });
    service.getSucursales.and.returnValue(of([{ idNode: 99, levelType: 5 }]));
    component.formulario.patchValue({ entidad: '88' });
    anterior.next([{ idNode: 85, levelType: 5 }]);
    expect(component.sucursales).toEqual([{ idNode: 99, levelType: 5 }]);
  });
  for (const [campo, id, cuenta] of [
    ['cuenta', '83', 'SUB-83'], ['entidad', '84', 'ENT-84'],
    ['sucursal', '85', 'SUC-85'], ['caja', '86', 'CAJA-86']
  ]) {
    it(`consulta la entidad o subafiliado al seleccionar ${campo} y conserva filtros al paginar`, () => {
      component.rolId = '2';
      component.cuentas = [{ idNode: 83, idSirio: 'SUB-83', account: '0' }];
      component.entidades = [{ idNode: 84, idSirio: 'ENT-84', account: '0' }];
      component.sucursales = [{ idNode: 85, idSirio: 'SUC-85', account: '0' }];
      component.cajas = [{ idNode: 86, idSirio: 'CAJA-86', account: '0' }];
      component.formulario.patchValue({ cuenta: '83', entidad: ['sucursal', 'caja'].includes(campo) ? '84' : '', sucursal: '', caja: '',
        fechaInicio: '2023-09-01 00:00', fechaFin: '2023-09-30 23:59', [campo]: id
      }, { emitEvent: false });
      component.onSubmit();
      expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe(cuenta);
      expect(service.enviarFormulario.calls.mostRecent().args[1]).toBe(0);
      component.formulario.patchValue({ fechaInicio: '2024-01-01 00:00' }, { emitEvent: false });
      component.cambiarPagina(2);
      expect(service.enviarFormulario.calls.mostRecent().args[0].fechaInicio).toBe('2023-09-01 00:00');
      expect(service.enviarFormulario.calls.mostRecent().args[1]).toBe(1);
      expect(component.paginaActual).toBe(2);
      expect(component.totalRegistros).toBe(21);
    });
  }

  it('un administrador puede seleccionar el subafiliado y cargar sus niveles', () => {
    component.rolId = '2';
    service.getSubafiliados.and.returnValue(of({ contextResponse: [
      { idNode: 90, levelType: 3, name: 'Subafiliado', account: 'SUB90' } as any
    ] }));
    service.getSubafiliadoById.and.returnValue(of([
      { idNode: 90, levelType: 3, name: 'Subafiliado', account: 'SUB90' }
    ]));
    component.cargarSubafiliados();
    expect(component.formulario.getRawValue().cuenta).toBe('');
    component.formulario.patchValue({ cuenta: '90' });
    expect(service.getEntidades.calls.mostRecent().args).toEqual(['90']);
    expect(service.getSucursales.calls.mostRecent().args).toEqual(['90']);
    expect(service.getCajas.calls.mostRecent().args).toEqual(['90']);
  });

  it('extrae entidades del árbol sin mostrar el subafiliado como entidad', () => {
    service.getEntidades.and.returnValue(of({ idNode: 90, levelType: 3, children: [
      { idNode: 91, levelType: 4, name: 'Entidad', account: 'ENT91' },
      { idNode: 92, levelType: 5, name: 'Sucursal' }
    ] }));
    component.formulario.get('cuenta')?.enable({ emitEvent: false });
    component.formulario.patchValue({ cuenta: '90' });
    expect(component.entidades.map(item => item.idNode)).toEqual([91]);
  });

  it('rechaza una selección sin idSirio en lugar de consultar entities/0', () => {
    component.rolId = '2';
    component.entidades = [{ idNode: 258, account: '0', levelType: 4 }];
    component.formulario.patchValue({ entidad: '258', fechaInicio: '2023-09-01 00:00',
      fechaFin: '2023-09-30 23:59' }, { emitEvent: false });
    component.onSubmit();
    expect(service.enviarFormulario).not.toHaveBeenCalled();
    expect(component.fechaErrorMensaje).toContain('idSirio');
  });

  it('muestra los filtros del nivel del rol y sus descendientes como Transacciones adquirencia', () => {
    for (const [rol, visibles] of [
      ['2', ['cuenta', 'entidad', 'sucursal', 'caja']],
      ['3', ['cuenta', 'entidad', 'sucursal', 'caja']],
      ['4', ['entidad', 'sucursal', 'caja']],
      ['5', ['sucursal', 'caja']], ['6', ['caja']], ['0', []]
    ] as Array<[string, string[]]>) {
      component.rolId = rol;
      for (const campo of ['cuenta', 'entidad', 'sucursal', 'caja']) {
        expect(component.mostrarFiltro(campo)).withContext(`${rol}: ${campo}`).toBe(visibles.includes(campo));
      }
    }
  });

  it('acepta account de los nodos PHP cuando no existe idSirio', () => {
    component.entidades = [{ idNode: 84, account: 'PHP-84' }];
    component.formulario.patchValue({ entidad: '84', fechaInicio: '2023-09-01 00:00',
      fechaFin: '2023-09-30 23:59' }, { emitEvent: false });
    component.onSubmit();
    expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe('PHP-84');
  });

  it('usa acquiringId de sesión para el nodo propio sin cuenta en el árbol', () => {
    component.formulario.patchValue({ fechaInicio: '2023-09-01 00:00',
      fechaFin: '2023-09-30 23:59' }, { emitEvent: false });
    component.onSubmit();
    expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe('SESION-83');
  });

  it('habilita el nivel propio y bloquea los niveles superiores como Transacciones adquirencia', () => {
    for (const [rol, bloqueados] of [
      ['2', []], ['3', []], ['4', ['cuenta']],
      ['5', ['cuenta', 'entidad']], ['6', ['cuenta', 'entidad', 'sucursal']]
    ] as Array<[string, string[]]>) {
      component.rolId = rol;
      (component as any).aplicarBloqueosSesion();
      for (const campo of ['cuenta', 'entidad', 'sucursal', 'caja']) {
        expect(component.formulario.get(campo)?.disabled).toBe(bloqueados.includes(campo));
      }
    }
  });

  it('rechaza fechas inválidas sin consultar el servicio', () => {
    component.formulario.patchValue({ fechaInicio: 'fecha inválida', fechaFin: '2023-09-30 23:59' });
    component.onSubmit();
    expect(service.enviarFormulario).not.toHaveBeenCalled();
    expect(component.fechaErrorMensaje).toContain('fechas válidas');
  });

  it('restaura enlaces PHP sin exigir el parámetro nodoSesion de Angular', () => {
    const params = new URLSearchParams({ type: '1,10008', status: '15,31', page: '2',
      dateInit: '2023-09-01 00:00', dateFinish: '2023-09-30 23:59',
      subafiliado: '83', entidad: '0', sucursal: '0', caja: '0', validate: 'CUENTA-PHP' });
    window.history.replaceState(null, '', '?' + params);
    (component as any).restaurarBusqueda();
    expect(service.enviarFormulario.calls.mostRecent().args[1]).toBe(1);
    expect(component.formulario.getRawValue().entidad).toBe('');
    expect(component.formulario.getRawValue().tipoOperacion).toEqual(['1', '10008']);
    expect(component.paginaActual).toBe(2);
  });

  it('limpiar vacía filtros, resultados y URL sin volver a consultar', () => {
    component.formulario.patchValue({ fechaInicio: '2023-09-01 00:00', fechaFin: '2023-09-30 23:59' });
    component.onSubmit();
    service.enviarFormulario.calls.reset();
    component.formulario.patchValue({ clasificacion: '22', tipoOperacion: ['10'] });
    component.limpiarFormulario();
    expect(component.formulario.getRawValue()).toEqual({
      cuenta: '', entidad: '', sucursal: '', caja: '', clasificacion: '',
      tipoOperacion: ['10007', '1', '10008'], estatus: ['15', '31', '27'],
      fechaInicio: '', fechaFin: ''
    });
    expect(component.operaciones).toEqual([]);
    expect(component.consultaRealizada).toBeFalse();
    expect(component.totalRegistros).toBeNull();
    expect(component.paginaActual).toBe(1);
    expect(window.location.search).toBe('');
    component.cambiarPagina(2);
    expect(service.enviarFormulario).not.toHaveBeenCalled();
  });

  it('limpiar cancela la consulta pendiente y descarta sus resultados', () => {
    const pendiente = new Subject<any>();
    service.enviarFormulario.and.returnValue(pendiente);
    component.formulario.patchValue({ fechaInicio: '2023-09-01 00:00', fechaFin: '2023-09-30 23:59' });
    component.onSubmit();
    component.limpiarFormulario();
    pendiente.next({ content: [{ id: 1 }], totalElements: 1 });
    expect(component.buscando()).toBeFalse();
    expect(component.operaciones).toEqual([]);
    expect(component.consultaRealizada).toBeFalse();
    expect(service.enviarFormulario).toHaveBeenCalledTimes(1);
  });

  it('no exige subafiliado cuando se selecciona un nivel inferior', () => {
    component.entidades = [{ idNode: 84, account: 'ENT-84' }];
    component.formulario.patchValue({ cuenta: '', entidad: '84', fechaInicio: '2023-09-01 00:00',
      fechaFin: '2023-09-30 23:59' }, { emitEvent: false });
    component.onSubmit();
    expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe('ENT-84');
  });

  it('abre el detalle con la referencia de liquidación sin filtros agregados', () => {
    component.verTicket({ type: 10008, numericReference: 'LIQ-7', status: 31 });
    expect(component.liquidacionSeleccionada).toEqual({ referencia: 'LIQ-7', filtros: {} });
  });

  it('conserva segmentos vacíos al extraer el concepto del comprobante PHP', () => {
    component.verTicket({ type: 1, description: 'origen||Concepto correcto', amount: 10 });
    expect(component.comprobanteOperacion.concepto).toBe('Concepto correcto');
  });

  it('prioriza la cuenta de caja sobre sucursal, entidad y subafiliado', () => {
    component.entidades = [{ idNode: 1662, levelType: 4, idSirio: 'SUB1651662' }];
    component.sucursales = [{ idNode: 3539, levelType: 5, idSirio: 'SUB16516623539' }];
    component.cajas = [{ idNode: 4130, levelType: 6, idSirio: 'SUB165166235394130' }];
    component.formulario.patchValue({ entidad: '1662', sucursal: '3539', caja: '4130',
      fechaInicio: '2012-09-05 12:00', fechaFin: '2026-09-29 12:00' }, { emitEvent: false });
    component.onSubmit();
    expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe('SUB165166235394130');
    component.cambiarPagina(2);
    expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe('SUB165166235394130');
  });

  it('forma valores idNode|cuenta y conserva el nodo cero', () => {
    expect(component.valorNodo({ idSirio: 55, idNode: 0 })).toBe('0|55');
    expect(component.valorNodo({ idNode: 83 })).toBe('83');
  });

  it('mantiene cuentas distintas con el mismo nodo y usa la cuenta seleccionada al consultar', () => {
    component.rolId = '2';
    service.getEntidades.and.returnValue(of([
      { idNode: 84, idSirio: 'ENT-A', levelType: 4 },
      { idNode: 84, idSirio: 'ENT-B', levelType: 4 }
    ]));
    component.formulario.patchValue({ cuenta: '83|SUB' });
    expect(component.entidades.length).toBe(2);
    expect(service.getEntidades.calls.mostRecent().args).toEqual(['83']);
    component.formulario.patchValue({ entidad: '84|ENT-B', fechaInicio: '2023-09-01 00:00', fechaFin: '2023-09-30 23:59' });
    expect(service.getSucursales.calls.mostRecent().args).toEqual(['84']);
    expect(service.getCajas.calls.mostRecent().args).toEqual(['84']);
    component.onSubmit();
    expect(service.enviarFormulario.calls.mostRecent().args[0].idSirioConsulta).toBe('ENT-B');
  });

  it('preselecciona la entidad del rol 4 aunque el nodo de sesión no sea público', () => {
    component.rolId = '4';
    service.getEntidades.and.returnValue(of([{ idNode: 84, idSirio: 'ENT-84', levelType: 4 }]));
    component.cargarSubafiliados();
    expect(component.formulario.getRawValue().entidad).toBe('84|ENT-84');
    (component as any).aplicarBloqueosSesion();
    expect(component.formulario.get('entidad')?.enabled).toBeTrue();
  });

  it('renderiza solamente los selects del rol de sesión con los valores de cada nivel', () => {
    let rol = '2';
    spyOn(TestBed.inject(AuthService), 'getSessionValue').and.callFake(key =>
      key === 'idRol' ? rol : key === 'nodeID' ? '83' : null);
    service.getSubafiliados.and.returnValue(of([{ idNode: 83, idSirio: 'SUB', levelType: 3 }]));
    service.getSubafiliadoById.and.returnValue(of([{ idNode: 83, idSirio: 'SUB', levelType: 3 }]));
    service.getEntidades.and.returnValue(of([{ idNode: 84, idSirio: 'ENT', levelType: 4 }]));
    service.getSucursales.and.returnValue(of([{ idNode: 85, idSirio: 'SUC', levelType: 5 }]));
    service.getCajas.and.returnValue(of([{ idNode: 86, idSirio: 'CAJA', levelType: 6 }]));
    const valores: Record<string, string> = { cuenta: '83|SUB', entidad: '84|ENT', sucursal: '85|SUC', caja: '86|CAJA' };
    for (const [idRol, visibles] of [
      ['2', ['cuenta', 'entidad', 'sucursal', 'caja']],
      ['3', ['cuenta', 'entidad', 'sucursal', 'caja']],
      ['4', ['entidad', 'sucursal', 'caja']], ['5', ['sucursal', 'caja']], ['6', ['caja']]
    ] as Array<[string, string[]]>) {
      rol = idRol;
      const fixture = TestBed.createComponent(OperacionesAdquirenciaComponent);
      fixture.detectChanges();
      for (const campo of Object.keys(valores)) {
        const select: HTMLSelectElement | null = fixture.nativeElement.querySelector(`select[formcontrolname="${campo}"]`);
        expect(!!select).withContext(`${rol}: ${campo}`).toBe(visibles.includes(campo));
        if (select) expect(Array.from(select.options).map(option => option.value)).toContain(valores[campo]);
      }
      fixture.destroy();
    }
  });

});
