import { SessionRefreshService } from '../../services/session-refresh.service';
import { AuthService } from '../../services/auth.service';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { RegistroClienteComponent } from './registroCliente.component';

const ref = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const response = (selected = ref) => ({ success: true, commerce: { ref: selected, nameCommerce: 'Comercio real',
  businessName: 'Razón real', rfc: 'RFC', email: 'fixture@example.test', phoneNumber: '123', status: 'ACTIVO', nivel: 'Entidad' },
  navigation: { path: '/registro_cliente', actionLabel: 'Editar Comercio' }, capabilities: {} });

describe('Registro Cliente con contexto BFF', () => {
  let params: BehaviorSubject<any>;
  let http: HttpTestingController;
  let component: RegistroClienteComponent;
  beforeEach(() => {
    params = new BehaviorSubject(convertToParamMap({ ref, nodeID: 'ignorar', commerceID: 'ignorar' }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }
    ] });
    http = TestBed.inject(HttpTestingController);
    spyOn(localStorage, 'getItem').and.throwError('No leer storage');
    component = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
  });
  afterEach(() => {
    for (const request of http.match(req => /\/(pld|documentos)$/.test(req.url))) {
      if (!request.cancelled) request.flush({}, { status: 503, statusText: 'Unavailable' });
    }
    http.verify();
  });
  it('no reemplaza referencias durante una escritura; recupera al terminar sin repetirla', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    component.nodoSeleccionado = ref;
    (component as any).operacionContextoBff(() => TestBed.inject(HttpClient).put('/api/comercios/escritura-fixture', {})).subscribe();
    const write = http.expectOne('/api/comercios/escritura-fixture');
    TestBed.inject(SessionRefreshService).renovar().subscribe();
    http.expectOne('/api/auth/refresh').flush({ success: true, authenticated: true, expiresAt: Date.now() + 600000 });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({ success: true, valid: false, expiresAt: Date.now() - 1 });
    http.expectNone(r => r.url.endsWith('/renovar-contexto'));
    write.flush({ success: true });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({ success: true, valid: true, expiresAt: Date.now() + 600000 });
    http.expectNone('/api/comercios/escritura-fixture');
  });

  it('permite reintentar un error temporal de vigencia conservando captura', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response()); component.nodoSeleccionado = ref;
    component.datosForm.controls.nombreComercial.setValue('Sin guardar');
    (component as any).renovarContextoBff();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({}, { status: 503, statusText: 'Unavailable' });
    const action = jasmine.createSpy();
    (component as any).esperarContextoBff(action);
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({ success: true, valid: true, expiresAt: Date.now() + 600000 });
    expect(action).toHaveBeenCalledTimes(1);
    expect(component.datosForm.controls.nombreComercial.value).toBe('Sin guardar');
    expect((component as any).contextoIrrecuperable).toBeFalse();
  });

  it('referencias vigentes conservan pantalla y captura, sin POST de recuperación ni duplicados', fakeAsync(() => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    component.nodoSeleccionado = ref; component.seccionAbierta = 'documentos'; component.pasoActual = 3;
    component.observacionesClienteMesaDigital = 'Sin guardar';
    TestBed.inject(SessionRefreshService).renovar().subscribe();
    http.expectOne('/api/auth/refresh').flush({ success: true, authenticated: true, expiresAt: Date.now() + 600000 });
    (component as any).renovarContextoBff();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({ success: true, valid: true, expiresAt: Date.now() + 100 });
    http.expectNone(r => r.url.endsWith('/renovar-contexto'));
    expect(component.nodoSeleccionado).toBe(ref); expect(component.pasoActual).toBe(3);
    expect(component.seccionAbierta).toBe('documentos'); expect(component.observacionesClienteMesaDigital).toBe('Sin guardar');
    tick(126);
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({ success: true, valid: false, expiresAt: Date.now() - 1 });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/renovar-contexto`).flush({}, { status: 503, statusText: 'Unavailable' });
    expect(component.errorContexto).toBe(''); expect(component.observacionesClienteMesaDigital).toBe('Sin guardar');
    http.expectNone(() => true);
  }));

  for (const origen of ['consulta', 'dashboard']) it(`tras renovar conserva origen ${origen}, comercio y nodo sin repetir escrituras`, () => {
    Object.defineProperty(TestBed.inject(ActivatedRoute).snapshot, 'queryParamMap', { value: convertToParamMap({ ref, origen }), configurable: true });
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    component.nodoSeleccionado = other;
    const freshRef = '33333333-3333-4333-8333-333333333333';
    const freshNode = '44444444-4444-4444-8444-444444444444';
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.returnValue(Promise.resolve(true));
    TestBed.inject(SessionRefreshService).renovar().subscribe();
    http.expectOne('/api/auth/refresh').flush({ success: true, authenticated: true, expiresAt: Date.now() + 600000 });
    http.expectOne(`/api/comercios/${ref}/nodos/${other}/vigencia-contexto`).flush({ success: true, valid: false, expiresAt: Date.now() - 1 });
    const renewal = http.expectOne(`/api/comercios/${ref}/nodos/${other}/renovar-contexto`);
    expect(renewal.request.body).toEqual({});
    expect(renewal.request.withCredentials).toBeTrue();
    expect(renewal.request.headers.get('X-Portal-Request')).toBe('1');
    expect(renewal.request.headers.has('Authorization')).toBeFalse();
    expect(component.contextoBff?.commerce.ref).toBe(ref);
    component.seleccionarNodo({ id: ref, nombre: 'Otro nodo', nivel: 'entidad' });
    expect(component.nodoSeleccionado).toBe(other);
    component.seccionAbierta = 'documentos'; component.pasoActual = 3;
    component.observacionesClienteMesaDigital = 'Captura pendiente';
    component.emailNotificacionMesaDigital = 'manual@example.test';
    component.datosForm.controls.nombreComercial.setValue('Nombre editable');
    component.nodosColapsados = new Set([ref]);
    component.pasosCompletados = new Set([other + ":datos"]);
    const contextoDocumento = component.contextoCapturaDocumento;
    component.documentosProspecto = [{ ref: 'old-doc', name: 'Documento', documentType: '1', status: 'APPROVED' }];
    (component as any).documentosConfirmadosBffPorNodo[other] = { 'old-doc': 'PENDING' };
    renewal.flush({ success: true, commerce: { ref: freshRef }, selectedIndex: 1, referencesMap: { [ref]: freshRef, [other]: freshNode },
      tree: [{ ref: freshRef, levelType: 4, depth: 0 }, { ref: freshNode, levelType: 5, depth: 1 }] });
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ replaceUrl: true,
      queryParams: { ref: freshRef, nodeRef: freshNode, origen } }));
    params.next(convertToParamMap({ ref: freshRef, nodeRef: freshNode }));
    http.expectNone(`/api/comercios/${freshRef}/contexto`);
    http.expectNone(`/api/comercios/${freshRef}/arbol`);
    expect(component.nodoSeleccionado).toBe(freshNode);
    http.expectOne(`/api/comercios/${freshRef}/nodos/${freshNode}/documentos`).flush({ success: true, documents: [{ ref: 'new-doc', name: 'Documento', documentType: '1', status: 'PENDING' }], internalObservations: 'Servidor', permissions: { notificationEmail: 'server@example.test' } });
    expect(component.contextoCapturaDocumento).toBe(contextoDocumento);
    expect(component.nodosColapsados.has(freshRef)).toBeTrue();
    expect(component.pasosCompletados.has(freshNode + ":datos")).toBeTrue();
    expect(component.documentosProspecto[0].status).toBe('APPROVED');
    expect(component.documentosProspecto[0]['ref']).toBe('new-doc');
    expect(component.seccionAbierta).toBe('documentos'); expect(component.pasoActual).toBe(3);
    expect(component.observacionesClienteMesaDigital).toBe('Captura pendiente');
    expect(component.emailNotificacionMesaDigital).toBe('manual@example.test');
    expect(component.datosForm.controls.nombreComercial.value).toBe('Nombre editable');
    http.expectNone(r => r.method !== 'GET');
    http.expectNone('/api/comercios/buscar');
  });

  it('refresh fallido no recupera y referencia vencida bloquea sin reintentar escrituras', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const refresh = TestBed.inject(SessionRefreshService);
    refresh.renovar().subscribe({ error: () => undefined });
    http.expectOne('/api/auth/refresh').flush({}, { status: 503, statusText: 'Unavailable' });
    http.expectNone(r => r.url.endsWith('/renovar-contexto'));
    refresh.renovar().subscribe();
    http.expectOne('/api/auth/refresh').flush({ success: true, authenticated: true, expiresAt: Date.now() + 600000 });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({ success: true, valid: false, expiresAt: Date.now() - 1 });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/renovar-contexto`).flush(
      { code: 'COMERCIOS_REFERENCE_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    expect(component.contextoBff?.commerce.ref).toBe(ref);
    expect(component.errorContexto).toContain('ya no puede verificarse');
    component.guardarRevisionDocumentos(); component.enviarNotificacionMesaDigital(); component.registrarClienteProspecto();
    http.expectNone(() => true);
  });

  it('una recuperación tardía no sustituye otro comercio elegido durante el refresh', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.returnValue(Promise.resolve(true));
    TestBed.inject(SessionRefreshService).renovar().subscribe();
    http.expectOne('/api/auth/refresh').flush({ success: true, authenticated: true, expiresAt: Date.now() + 600000 });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({ success: true, valid: false, expiresAt: Date.now() - 1 });
    const renewal = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/renovar-contexto`);
    params.next(convertToParamMap({ ref: other }));
    http.expectOne(`/api/comercios/${other}/contexto`).flush(response(other));
    renewal.flush({ success: true, commerce: { ref: other }, tree: [{ ref: other }], selectedIndex: 0 });
    expect(navigate).not.toHaveBeenCalled();
    expect(component.contextoBff?.commerce.ref).toBe(other);
  });

  it('entrada sin ref no activa legacy ni usa IDs privados o almacenamiento local', () => {
    const pending = http.expectOne(`/api/comercios/${ref}/contexto`);
    params.next(convertToParamMap({ nodeID: other, commerceID: other, pldID: other, id: other }));
    expect(pending.cancelled).toBeTrue();
    (TestBed.inject(ActivatedRoute).snapshot as any).queryParamMap = params.value;
    const legacyEntry = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    expect(legacyEntry.modoContextoBff).toBeTrue();
    expect(legacyEntry.contextoBff).toBeNull();
    expect(legacyEntry.errorContexto).toContain('Referencia no válida');
    for (const method of ['consultarArbolEdicion', 'consultarCuentaComercio', 'consultarResultadoSiprelad', 'consultarDocumentosProspecto']) {
      (legacyEntry as any)[method]();
    }
    http.expectNone(() => true);
    expect(localStorage.getItem).not.toHaveBeenCalled();
    params.next(convertToParamMap({ ref: other }));
    for (const request of http.match(`/api/comercios/${other}/contexto`)) {
      expect(request.request.headers.has('Authorization')).toBeFalse();
      expect(request.request.params.keys()).toEqual([]);
      request.flush(response(other));
    }
    expect(legacyEntry.contextoBff?.commerce.ref).toBe(other);
  });
  it('reutiliza formularios con datos del contexto y no ejecuta servicios legacy', () => {
    const request = http.expectOne(`/api/comercios/${ref}/contexto`);
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.has('Authorization')).toBeFalse();
    expect(request.request.params.keys()).toEqual([]);
    request.flush(response());
    expect(component.datosForm.getRawValue().nombreComercial).toBe('Comercio real');
    expect(component.datosForm.getRawValue().razonSocial).toBe('Razón real');
    expect(component.datosForm.disabled).toBeTrue();
    expect(component.arbol).toEqual([]);
    expect(component.puedeEditarDatosNodo).toBeFalse();
    component.guardarDatosNodo();
    for (const method of ['consultarArbolEdicion', 'consultarCuentaComercio', 'consultarResultadoSiprelad', 'consultarDocumentosProspecto', 'guardarRevisionDocumentos']) {
      (component as any)[method]();
    }
    http.expectNone(request => !request.url.startsWith('/api/comercios/'));
    expect(localStorage.getItem).not.toHaveBeenCalled();
  });
  it('renderiza los formularios existentes sin iniciar peticiones legacy', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    fixture.componentInstance.seccionAbierta = 'datos';
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Comercio real');
    const values = Array.from(fixture.nativeElement.querySelectorAll('input')).map((input: any) => input.value);
    expect(values).toContain('Comercio real');
    expect(fixture.componentInstance.datosForm.controls.razonSocial.value).toBe('Razón real');
    fixture.componentInstance.datosForm.controls.tipoPersona.setValue('PM');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[formControlName="razonSocial"]').value).toBe('Razón real');
    expect(fixture.nativeElement.querySelector('.tree-panel')).toBeNull();
    expect(fixture.nativeElement.querySelector('.footer-actions')).toBeNull();
    http.expectNone(request => !/\/(pld|documentos)$/.test(request.url));
    expect(localStorage.getItem).not.toHaveBeenCalled();
  });
  it('carga y renderiza el árbol BFF con referencias opacas y sin servicios legacy', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    const req = http.expectOne(`/api/comercios/${ref}/arbol`);
    expect(req.request.method).toBe('GET');
    expect(req.request.withCredentials).toBeTrue();
    expect(req.request.headers.has('Authorization')).toBeFalse();
    expect(req.request.params.keys()).toEqual([]);
    req.flush({ success: true, tree: [
      { ref, name: 'Entidad real', levelType: 4, depth: 0, status: 1 },
      { ref: other, name: 'Sucursal real', levelType: 5, depth: 1, status: 1 }
    ] });
    const rootAccount = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`);
    rootAccount.flush({ code: 'COMERCIOS_ACCOUNT_IDENTITY_UNVERIFIED' }, { status: 503, statusText: 'Unavailable' });
    const screen = fixture.componentInstance;
    expect(screen.arbol[0].id).toBe(ref);
    expect(screen.arbol[0].hijos?.[0].id).toBe(other);
    expect(screen.arbol[0].hijos?.[0].nivel).toBe('sucursal');
    expect(screen.cargandoArbol).toBeFalse();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.tree-panel')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Entidad real');
    screen.seleccionarNodo(screen.arbol[0].hijos![0]);
    expect(screen.nodoSeleccionado).toBe(other);
    const account = http.expectOne(`/api/comercios/${ref}/nodos/${other}/informacion-general`);
    expect(account.request.withCredentials).toBeTrue();
    expect(account.request.headers.has('Authorization')).toBeFalse();
    expect(account.request.params.keys()).toEqual([]);
    account.flush({ code: 'COMERCIOS_ACCOUNT_IDENTITY_UNVERIFIED' }, { status: 503, statusText: 'Unavailable' });
    expect(screen.errorCuentaComercio).toContain('pertenencia');
    expect(screen.datosForm.getRawValue().rfc).toBe('');
    http.expectNone(request => !/\/(pld|documentos)$/.test(request.url));
    expect(localStorage.getItem).not.toHaveBeenCalled();
  });
  it('conserva árbol vacío y muestra errores BFF sin fallback', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [] });
    expect(component.arbol).toEqual([]);
    expect(component.errorArbol).toBe('');
    (component as any).consultarArbolEdicion();
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({}, { status: 502, statusText: 'Bad Gateway' });
    expect(component.arbol).toEqual([]);
    expect(component.errorArbol).not.toBe('');
    expect(component.cargandoArbol).toBeFalse();
  });
  it('cancela el árbol pendiente al cambiar de comercio', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    const tree = http.expectOne(`/api/comercios/${ref}/arbol`);
    params.next(convertToParamMap({ ref: other }));
    expect(tree.cancelled).toBeTrue();
    expect(component.arbol).toEqual([]);
    http.expectOne(`/api/comercios/${other}/contexto`).flush(response(other));
    expect(component.nodoSeleccionado).toBe('');
  });
  it('limpia el comercio anterior y no lo muestra si el siguiente contexto falla', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    params.next(convertToParamMap({ ref: other }));
    expect(component.contextoBff).toBeNull();
    expect(component.contextoSeleccionado.nombreComercial).toBe('');
    http.expectOne(`/api/comercios/${other}/contexto`).flush({}, { status: 403, statusText: 'Forbidden' });
    expect(component.contextoBff).toBeNull();
    expect(component.errorContexto).not.toBe('');
  });
  it('cancela respuestas anteriores y rechaza contextos de otra referencia', () => {
    const first = http.expectOne(`/api/comercios/${ref}/contexto`);
    params.next(convertToParamMap({ ref: other }));
    expect(first.cancelled).toBeTrue();
    http.expectOne(`/api/comercios/${other}/contexto`).flush(response(ref));
    expect(component.contextoBff).toBeNull();
    expect(component.errorContexto).not.toBe('');
    params.next(convertToParamMap({ ref: '' }));
    http.expectNone(request => !/\/(pld|documentos)$/.test(request.url));
  });
  it('selecciona entidad, sucursal y caja; cancela consultas anteriores y limpia los formularios', () => {
    const caja = '33333333-3333-4333-8333-333333333333';
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Entidad', levelType: 4, depth: 0 },
      { ref: other, name: 'Sucursal', levelType: 5, depth: 1 },
      { ref: caja, name: 'Caja', levelType: 6, depth: 2 }
    ] });
    const entidad = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`);
    const sucursal = component.arbol[0].hijos![0];
    component.datosForm.patchValue({ rfc: 'Anterior', nombreComercial: 'Anterior' });
    component.seleccionarNodo(sucursal);
    expect(entidad.cancelled).toBeTrue();
    expect(() => entidad.flush({ entityInfo: { nameCommerce: 'Tardío' } })).toThrow();
    expect(component.datosForm.getRawValue().rfc).toBe('');
    const solicitudSucursal = http.expectOne(`/api/comercios/${ref}/nodos/${other}/informacion-general`);
    component.seleccionarNodo(sucursal.hijos![0]);
    expect(solicitudSucursal.cancelled).toBeTrue();
    const solicitudCaja = http.expectOne(`/api/comercios/${ref}/nodos/${caja}/informacion-general`);
    expect(component.comercioForm.getRawValue().nivel).toBe('Caja');
    solicitudCaja.flush({ code: 'COMERCIOS_ACCOUNT_IDENTITY_UNVERIFIED' }, { status: 503, statusText: 'Unavailable' });
    expect((component as any).cuentaNodoActual).toBeNull();
    expect(component.datosForm.disabled).toBeTrue();
    expect(component.contextoSeleccionado.nombreComercial).toBe('Caja');
    http.expectNone(request => !request.url.startsWith('/api/comercios/'));
  });
  it('rechaza datos inesperados y conserva vacíos ante sesión expirada, permisos y referencias inválidas', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Entidad', levelType: 4, depth: 0 }
    ] });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ entityInfo: { nameCommerce: 'No autorizado' } });
    expect(component.datosForm.getRawValue().nombreComercial).toBe('');
    for (const status of [401, 403, 404, 502]) {
      component.seleccionarNodo(component.arbol[0]);
      http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({}, { status, statusText: 'Error' });
      expect(component.cargandoCuentaComercio).toBeFalse();
      expect(component.errorCuentaComercio).not.toBe('');
      expect((component as any).cuentaNodoActual).toBeNull();
    }
    component.seleccionarNodo({ id: other, nombre: 'Ajeno', nivel: 'caja' });
    http.expectNone(request => !/\/(pld|documentos)$/.test(request.url));
    component.seleccionarNodo(component.arbol[0]);
    const pending = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`);
    params.next(convertToParamMap({ ref: other }));
    expect(pending.cancelled).toBeTrue();
    http.expectOne(`/api/comercios/${other}/contexto`).flush({}, { status: 403, statusText: 'Forbidden' });
    expect(component.contextoBff).toBeNull();
    expect(component.cargandoCuentaComercio).toBeFalse();
  });

  it('pinta cuenta, contactos, domicilios, PLD y documentos autorizados sin llamadas legacy', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Entidad', levelType: 4, depth: 0 },
      { ref: other, name: 'Sucursal', levelType: 5, depth: 1 }
    ] });
    const root = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`);
    const oldPld = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`);
    const oldDocs = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`);
    component.seleccionarNodo(component.arbol[0].hijos![0]);
    expect(root.cancelled).toBeTrue(); expect(oldPld.cancelled).toBeTrue(); expect(oldDocs.cancelled).toBeTrue();
    const account = http.expectOne(`/api/comercios/${ref}/nodos/${other}/informacion-general`);
    expect(account.request.withCredentials).toBeTrue();
    expect(account.request.headers.has('Authorization')).toBeFalse();
    account.flush({ success: true, information: { nameCommerce: 'Sucursal real', businessName: 'Razón', rfc: 'RFC',
      email: 'fixture@example.test', fiscalRegime: '601', activityDescription: 'Actividad', businessActivityCode: '1234',
      contacts: [{ type: 1, name: 'Representante', address: { street: 'Calle', postalCode: '01000' } }],
      commerceAddress: [{ addressType: 'DF', roadName: 'Fiscal', postalCode: '02000' }] } });
    const data = component.datosForm.getRawValue();
    expect(data.nombreComercial).toBe('Sucursal real'); expect(data.nombreRepresentante).toBe('Representante');
    expect(data.calleRepresentante).toBe('Calle'); expect(data.nombreVialidad).toBe('Fiscal');
    expect(data.nombreVialidadComercial).toBe('Fiscal'); expect(data.actividad).toBe('Actividad');
    expect(component.comercioForm.getRawValue().nivel).toBe('Sucursal');
    expect(component.datosForm.disabled).toBeTrue();
    http.expectOne(`/api/comercios/${ref}/nodos/${other}/pld`).flush({ success: true, pld: [
      { nombre: 'Coincidencia', rfc: 'RFC', fechaRegistro: '2026-01-01', coincidenciaListas: 'Si', categoria: null, fuente: null }
    ] });
    http.expectOne(`/api/comercios/${ref}/nodos/${other}/documentos`).flush({ success: true, documents: [
      { ref: '33333333-3333-4333-8333-333333333333', name: 'Documento real', documentType: 'LEGAL', status: 'APPROVED' }
    ] });
    expect(component.resultadosSiprelad[0].nombre).toBe('Coincidencia');
    expect(component.documentosVisibles.length).toBe(1);
    expect(component.documentacionSoloConsulta).toBeTrue();
    expect(component.commerceID).toBe(''); expect(component.pldID).toBe('');
    http.expectNone(request => true);
  });
  it('muestra los cinco estados confirmados y envía credenciales solo con la ref', () => {
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    const contexts = http.match(`/api/comercios/${ref}/contexto`);
    expect(contexts.length).toBe(2);
    contexts[0].flush(response());
    contexts[1].flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Entidad real', levelType: 4, depth: 0 }
    ] });
    const info = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`);
    info.flush({ success: true, information: {
      tipoComercio: 'Empresa Grupo', nameCommerce: 'Comercio real', businessName: 'Razón real', rfc: 'ABCD123456EF7',
      personType: 'PF', name: 'Persona', patSurname: 'Apellido', matSurname: 'Materno', curp: 'CURP-REAL',
      fiscalRegime: '601', activityDescription: 'Actividad', businessLine: 'Giro',
      bussinesLineDescription: 'Descripción giro', businessActivityCode: '1234',
      dispersionAccount: 'NETWORK', hasPlatformAccess: true,
      commerceAddress: [
        { addressType: 'DF', postalCode: '01000', roadType: 'Calle', roadName: 'Fiscal', extNum: '1',
          district: 'Centro', location: 'Localidad', municipality: 'Municipio', federativeEntity: 'Estado' },
        { addressType: 'DC', postalCode: '01000', roadType: 'Calle', roadName: 'Comercial', extNum: '1',
          district: 'Centro', location: 'Localidad', municipality: 'Municipio', federativeEntity: 'Estado' }
      ]
    } });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({ success: true, pld: [] });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true, documents: [
      { ref: other, name: 'Acta', documentType: 'LEGAL', status: 'APPROVED' }
    ], permissions: { reviewDocuments: true, sendObservations: false, notificationEmail: null } });

    const view = fixture.componentInstance;
    expect(['comercio', 'datos', 'documentos', 'liquidacion', 'accesos']
      .every(id => view.estadoPaso(id as any) === 'Completado')).toBeTrue();
    expect(view.puedeEnviarCredenciales).toBeTrue();
    fixture.detectChanges();
    const button = Array.from(fixture.nativeElement.querySelectorAll('button'))
      .find((item: any) => item.textContent.trim() === 'Enviar credenciales') as HTMLButtonElement;
    expect(button).toBeTruthy();
    button.click(); fixture.detectChanges();
    expect(button.disabled).toBeTrue();
    const send = http.expectOne(`/api/comercios/${ref}/credenciales`);
    expect(send.request.method).toBe('POST');
    expect(send.request.body).toEqual({});
    expect(send.request.withCredentials).toBeTrue();
    expect(send.request.headers.get('X-Portal-Request')).toBe('1');
    expect(send.request.headers.has('Authorization')).toBeFalse();
    send.flush({ success: true, sent: true }); fixture.detectChanges();
    expect(view.credencialesEnviadas).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Credenciales enviadas correctamente.');
    view.enviarCredenciales();
    http.expectNone(`/api/comercios/${ref}/credenciales`);
  });

  it('no completa documentos ni habilita el envío con cambios de revisión locales', () => {
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    const contexts = http.match(`/api/comercios/${ref}/contexto`);
    contexts[0].flush(response());
    contexts[1].flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Entidad real', levelType: 4, depth: 0 }
    ] });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ success: true, information: {
      tipoComercio: 'Empresa Grupo', nameCommerce: 'Comercio real', businessName: 'Razón real', rfc: 'ABCD123456EF7',
      personType: 'PF', name: 'Persona', patSurname: 'Apellido', matSurname: 'Materno', curp: 'CURP-REAL',
      fiscalRegime: '601', activityDescription: 'Actividad', businessLine: 'Giro',
      bussinesLineDescription: 'Descripción giro', businessActivityCode: '1234',
      dispersionAccount: 'NETWORK', hasPlatformAccess: true,
      commerceAddress: [
        { addressType: 'DF', postalCode: '01000', roadType: 'Calle', roadName: 'Fiscal', district: 'Centro', location: 'Localidad', municipality: 'Municipio', federativeEntity: 'Estado' },
        { addressType: 'DC', postalCode: '01000', roadType: 'Calle', roadName: 'Comercial', district: 'Centro', location: 'Localidad', municipality: 'Municipio', federativeEntity: 'Estado' }
      ]
    } });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({ success: true, pld: [] });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true, documents: [
      { ref: other, name: 'Acta', documentType: 'LEGAL', status: 'IN_REVIEW' }
    ], permissions: { reviewDocuments: true, sendObservations: false, notificationEmail: null } });
    const view = fixture.componentInstance;
    expect(view.estadoPaso('documentos')).not.toBe('Completado');
    view.actualizarEstatusDocumento(view.documentosVisibles[0], 'APPROVED');
    expect(view.documentosNodoValidados(ref)).toBeFalse();
    expect(view.puedeEnviarCredenciales).toBeFalse();
    fixture.detectChanges();
    expect(Array.from(fixture.nativeElement.querySelectorAll('button'))
      .some((item: any) => item.textContent.trim() === 'Enviar credenciales')).toBeFalse();
  });
  it('caja omite documentos; vacío y 503 no simulan resultados', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Caja', levelType: 6, depth: 0 }
    ] });
    http.expectNone(`/api/comercios/${ref}/nodos/${ref}/documentos`);
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ success: true, information: {} });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({}, { status: 503, statusText: 'Unavailable' });
    expect(component.errorCuentaComercio).toContain('No hay información');
    expect(component.resultadoSiprelad).toContain('503');
    expect(component.documentosVisibles).toEqual([]);
  });

  it('conserva nombre público real y abre solamente el archivo BFF de la selección actual', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    component.nodoSeleccionado = ref;
    component.documentosProspecto = [{ ref: other, name: 'Acta constitutiva real.pdf', status: 'APPROVED' }];
    const doc = component.documentosVisibles[0];
    expect(doc.nombre).toBe('Acta constitutiva real.pdf');
    expect(doc.archivoUrl).toBe(`/api/comercios/${ref}/nodos/${ref}/documentos/${other}/archivo`);
    const open = spyOn(window, 'open');
    component.verDocumentoProspecto(doc);
    expect(open).toHaveBeenCalledWith(doc.archivoUrl, '_blank', 'noopener,noreferrer');
    component.documentosProspecto = [];
    open.calls.reset(); component.verDocumentoProspecto(doc);
    expect(open).not.toHaveBeenCalled();
    expect(localStorage.getItem).not.toHaveBeenCalled();
  });
  it('solo rol 2 ve revisión; no guarda validaciones locales como si fueran persistidas', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const auth = TestBed.inject(AuthService);
    for (const role of [2, 3, 4, 5, 6]) {
      auth.actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: role as any } });
      expect(component.puedeVerRevisionDocumental).toBe(role === 2);
      expect(component.documentacionSoloConsulta).toBeTrue();
      const doc = { numero: 1, nombre: 'Acta', obligatorio: false, estatusRevision: 'IN_REVIEW' as const };
      component.actualizarEstatusDocumento(doc, 'APPROVED');
      expect(doc.estatusRevision).toBe('IN_REVIEW');
    }
    auth.clearSession(); expect(component.puedeVerRevisionDocumental).toBeFalse();
    http.expectNone(request => true);
  });
  it('reutiliza resumen real de dispersión y distingue acceso false de ausencia', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    for (const [access, expected] of [[true, true], [false, false], [null, null]] as const) {
      (component as any).limpiarDetalleBff();
      (component as any).pintarCuentaComercio({ nameCommerce: 'Nodo', dispersionAccount: 'NETWORK', hasPlatformAccess: access }, 'Empresa Grupo');
      expect(component.opcionLiquidacionConsulta).toBe('En Red');
      expect(component.accesosDisponiblesBff).toBe(expected);
      expect(component.datosForm.disabled).toBeTrue();
    }
    (component as any).limpiarDetalleBff();
    (component as any).pintarCuentaComercio({ dispersionAccount: null, hasPlatformAccess: null }, 'Empresa Grupo');
    expect(component.opcionLiquidacionConsulta).toBe('');
    expect(component.accesosDisponiblesBff).toBeNull();
    http.expectNone(request => true);
  });

  it('no crea controles administrativos para roles distintos de 2 sin alterar prerregistro', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    fixture.componentInstance.nodoSeleccionado = ref;
    fixture.componentInstance.seccionAbierta = 'documentos';
    fixture.componentInstance.documentosProspecto = [{ ref: other, name: 'Documento real', status: 'IN_REVIEW' }];
    (fixture.componentInstance as any).observacionesInternasCargadasBff = true;
    const auth = TestBed.inject(AuthService);
    for (const role of [1, 3, 4, 5, 6, undefined, null, 'invalid', 2]) {
      auth.actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: role as any } });
      fixture.detectChanges();
      const group = fixture.nativeElement.querySelector('.mesa-switch');
      expect(!!group).toBe(role === 2 && !fixture.componentInstance.documentacionSoloConsulta);
      if (group) expect(group.querySelector('button').disabled).toBeTrue();
      expect(fixture.nativeElement.querySelectorAll('.mesa-table-head > span').length)
        .toBe(role === 2 && !fixture.componentInstance.documentacionSoloConsulta ? 5 : 4);
      if (role !== 2) {
        expect(fixture.nativeElement.querySelector('.mesa-register-action')).toBeNull();
        expect(fixture.nativeElement.querySelector('.mesa-observations')).toBeNull();
        expect(fixture.nativeElement.querySelector('.mesa-switch')).toBeNull();
      } else {
        expect(fixture.nativeElement.querySelector('input[type=email]').readOnly).toBeTrue();
      }
    }
  });

  it('distingue dispersión desconocida de vacía y conserva las tres etiquetas originales', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    for (const [value, label] of [['NETWORK', 'En Red'], ['OTHER_BANK', 'Otros Bancos'],
      ['OTHER_BANK_AND_NETWORK', 'Otros Bancos y En Red'], ['UNKNOWN', ''], ['', ''], [null, ''], [undefined, '']]) {
      (component as any).cuentaNodoActual = { dispersionAccount: value };
      (component as any).pintarCuentaComercio({ dispersionAccount: value }, 'Empresa Grupo');
      expect(component.opcionLiquidacionConsulta).toBe(label as string);
      expect(component.liquidacionDesconocida).toBe(value === 'UNKNOWN');
    }
    http.expectNone(request => true);
  });

  it('conserva las etiquetas originales sin añadir un botón de edición provisional', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const view = fixture.componentInstance;
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true,
      expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    view.seccionAbierta = 'liquidacion';
    (view as any).pintarCuentaComercio({ dispersionAccount: 'OTHER_BANK_AND_NETWORK', hasPlatformAccess: true }, 'Empresa Grupo');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Otros Bancos y En Red');
    expect(fixture.nativeElement.textContent).not.toContain('Editar cuenta de liquidación');
    expect(fixture.nativeElement.textContent).not.toContain('Consulta disponible; edición pendiente.');
    view.seccionAbierta = 'accesos';
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Este comercio cuenta con una cuenta registrada en la plataforma.');
    expect(fixture.nativeElement.textContent).toContain(view.usuariosAcceso[0].titulo);
    http.expectNone(request => true);
  });

  it('no ejecuta escrituras legacy ni simula guardados desde las acciones pendientes, incluso para rol 2', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const auth = TestBed.inject(AuthService);
    const modal = spyOn(component as any, 'mostrarModalRegistro');
    for (const role of [2, 3, 4, 5, 6]) {
      auth.actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: role as any } });
      const before = component.datosForm.getRawValue();
      component.editarDatosNodo();
      component.guardarDatosNodo();
      component.guardarRevisionDocumentos();
      component.enviarNotificacionMesaDigital();
      component.registrarClienteProspecto();
      component.finalizar();
      expect(component.editandoDatosNodo).toBeFalse();
      expect(component.datosForm.getRawValue()).toEqual(before);
      expect(component.datosForm.disabled).toBeTrue();
      expect(modal).not.toHaveBeenCalled();
      http.expectNone(request => true);
    }
  });

  it('mantiene las cinco columnas originales de PLD y sus seis campos públicos', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    fixture.componentInstance.seccionAbierta = 'documentos';
    fixture.componentInstance.resultadosSiprelad = [{ rfc: 'RFC-PRUEBA', nombre: 'Nombre de prueba',
      fechaRegistro: '2026-01-01', categoria: 'Categoría de prueba', fuente: 'Fuente de prueba', coincidenciaListas: 'Si' }];
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.siprelad-head span').length).toBe(5);
    const row = fixture.nativeElement.querySelector('.siprelad-row').textContent;
    for (const value of ['RFC-PRUEBA', 'Nombre de prueba', '2026-01-01', 'Categoría de prueba', 'Fuente de prueba', 'Sí']) {
      expect(row).toContain(value);
    }
    expect(fixture.nativeElement.querySelector('.mesa-observations')).toBeNull();
    http.expectNone(request => true);
  });

  it('edita con permiso BFF, manda solo cambios públicos y recarga el nodo', () => {
    const auth = TestBed.inject(AuthService);
    auth.actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [{ ref, name: 'Comercio', levelType: 4, depth: 0 }] });
    const result = { success: true, information: { nameCommerce: 'Anterior' }, permissions: { editInformation: true, editFields: ['nombreComercial'] } };
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush(result);
    expect(component.puedeEditarDatosNodo).toBeTrue();
    component.editarDatosNodo();
    component.datosForm.controls.nombreComercial.setValue('Nuevo');
    component.guardarDatosNodo();
    const write = http.expectOne(r => r.method === 'PUT');
    expect(write.request.body).toEqual({ cambios: { nombreComercial: 'Nuevo' } });
    expect(write.request.withCredentials).toBeTrue();
    expect(write.request.headers.get('X-Portal-Request')).toBe('1');
    expect(write.request.headers.has('Authorization')).toBeFalse();
    write.flush({ success: true });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ ...result, information: { nameCommerce: 'Nuevo' } });
    expect(component.datosForm.controls.nombreComercial.value).toBe('Nuevo');
    expect(component.editandoDatosNodo).toBeTrue();
  });

  it('no mezcla una respuesta de guardado con otro nodo ni concede edición por rol solo', () => {
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [{ ref, name: 'Entidad', levelType: 4, depth: 0 }, { ref: other, name: 'Sucursal', levelType: 5, depth: 1 }] });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ success: true, information: { nameCommerce: 'Entidad' }, permissions: { editInformation: true, editFields: ['nombreComercial'] } });
    component.editarDatosNodo(); component.datosForm.controls.nombreComercial.setValue('Cambio'); component.guardarDatosNodo();
    const write = http.expectOne(r => r.method === 'PUT');
    component.seleccionarNodo((component as any).buscarNodo(component.arbol, other));
    http.expectOne(`/api/comercios/${ref}/nodos/${other}/informacion-general`).flush({ success: true, information: { nameCommerce: 'Sucursal' }, permissions: { editInformation: false, editFields: [] } });
    write.flush({ success: true });
    expect(component.datosForm.controls.nombreComercial.value).toBe('Sucursal');
    expect(component.puedeEditarDatosNodo).toBeFalse();
    http.expectNone(r => r.url.endsWith('informacion-general'));
  });

  function cargarRevision(permissions = { reviewDocuments: true, sendObservations: true, notificationEmail: 'cuenta@example.test' }) {
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [{ ref, name: 'Entidad', levelType: 4, depth: 0 }] });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ success: true, information: { nameCommerce: 'Entidad' }, permissions: { editInformation: false, editFields: [], editUnavailableCode: 'COMERCIOS_WRITE_ACCOUNT_MISMATCH' } });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true,
      documents: [{ ref: other, name: 'Acta', status: 'IN_REVIEW' }], internalObservations: 'Nota existente', permissions });
  }

  it('carga un documento con multipart y referencias opacas, sin doble envío, y recarga la lista', () => {
    cargarRevision();
    const documento = component.documentosDisponiblesParaSubir.find(doc => doc.numero === 1)!;
    const archivo = new File(['%PDF-1.4\nfixture'], 'comprobante.pdf', { type: 'application/pdf' });
    expect(component.puedeSubirDocumentoBff).toBeTrue();
    component.subirDocumentoFaltante({ archivo, documento });
    component.subirDocumentoFaltante({ archivo, documento });
    const upload = http.expectOne(request => request.method === 'POST');
    expect(upload.request.url).toBe(`/api/comercios/${ref}/nodos/${ref}/documentos`);
    expect(upload.request.withCredentials).toBeTrue();
    expect(upload.request.headers.get('X-Portal-Request')).toBe('1');
    expect(upload.request.headers.has('Authorization')).toBeFalse();
    expect(upload.request.headers.has('Content-Type')).toBeFalse();
    const body = upload.request.body as FormData;
    expect(body.get('documentos')).toBe(JSON.stringify([{ numeroDocumento: 1 }]));
    expect(body.get('files')).toBe(archivo);
    expect(body.has('guid')).toBeFalse();
    expect(body.has('nodeID')).toBeFalse();
    upload.flush({ success: true, uploaded: 1 });
    expect(component.subiendoDocumento).toBeFalse();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true,
      documents: [{ ref: other, name: 'Comprobante de domicilio', documentType: 'COMP_DOM', status: 'IN_REVIEW' }],
      permissions: { reviewDocuments: true, sendObservations: false, notificationEmail: null } });
    expect(component.documentosProspecto.length).toBe(1);
    expect(component.documentosDisponiblesParaSubir.some(doc => doc.numero === 1)).toBeFalse();
  });

  for (const [numero, extension, mime] of [
    [16, 'pdf', 'application/pdf'],
    [17, 'xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12'],
    [18, 'pdf', 'application/pdf'],
  ] as const) it(`sube el nuevo documento ${numero} y lo retira de los disponibles`, () => {
    cargarRevision();
    const documento = component.documentosDisponiblesParaSubir.find(doc => doc.numero === numero)!;
    expect(documento).toBeDefined();
    component.subirDocumentoFaltante({ archivo: new File(['fixture'], `archivo.${extension}`, { type: mime }), documento });
    const upload = http.expectOne(request => request.method === 'POST');
    expect(upload.request.body.get('documentos')).toBe(JSON.stringify([{ numeroDocumento: numero }]));
    upload.flush({ success: true, uploaded: 1 });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true,
      documents: [{ ref: other, name: documento.nombre, status: 'IN_REVIEW' }],
      permissions: { reviewDocuments: true, sendObservations: false, notificationEmail: null } });
    expect(component.documentosDisponiblesParaSubir.some(doc => doc.numero === numero)).toBeFalse();
  });

  it('rechaza PDF para catálogo y XLSM para los nuevos documentos PDF', () => {
    cargarRevision();
    for (const numero of [16, 17, 18]) {
      const documento = component.documentosDisponiblesParaSubir.find(doc => doc.numero === numero)!;
      const archivo = numero === 17 ? new File(['%PDF-1.4'], 'archivo.pdf', { type: 'application/pdf' })
        : new File(['PK'], 'archivo.xlsm', { type: 'application/vnd.ms-excel.sheet.macroEnabled.12' });
      component.subirDocumentoFaltante({ archivo, documento });
      expect(component.mensajeCargaDocumento).toContain('válido');
    }
    http.expectNone(request => request.method === 'POST');
  });

  it('muestra Agregar documento solo al rol 2 con permiso y lectura válidos', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    component = fixture.componentInstance;
    cargarRevision(); component.seccionAbierta = 'documentos';
    for (const role of [2, 3, 1]) {
      TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: role } });
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent.includes('Agregar documento')).toBe(role === 2);
    }
  });

  for (const outcome of [403, 502, 'invalid', 'stale']) it(`carga documental: ${outcome} no confirma ni actualiza otro nodo`, () => {
    cargarRevision();
    component.subirDocumentoFaltante({ archivo: new File(['%PDF'], 'doc.pdf', { type: 'application/pdf' }), documento: component.documentosDisponiblesParaSubir[0] });
    const upload = http.expectOne(request => request.method === 'POST');
    if (outcome === 'stale') (component as any).limpiarDetalleBff();
    if (typeof outcome === 'number') upload.flush({}, { status: outcome, statusText: 'Unavailable' });
    else upload.flush(outcome === 'invalid' ? { success: true } : { success: true, uploaded: 1 });
    expect(component.mensajeCargaDocumento).not.toContain('correctamente');
    expect(component.subiendoDocumento).toBeFalse();
    http.expectNone(request => request.method === 'GET' && request.url.endsWith('/documentos'));
  });

  it('no carga documentos sin permiso ni archivos inválidos o tipos fuera del contrato', () => {
    cargarRevision();
    const documento = component.documentosDisponiblesParaSubir[0];
    for (const archivo of [new File([], 'vacio.pdf', { type: 'application/pdf' }), new File(['text'], 'texto.txt', { type: 'text/plain' })]) {
      component.subirDocumentoFaltante({ archivo, documento });
    }
    const archivo = new File(['%PDF'], 'doc.pdf', { type: 'application/pdf' });
    component.subirDocumentoFaltante({ archivo, documento: { ...documento, numero: 15 } });
    (component as any).revisionPermitidaBff = false;
    component.subirDocumentoFaltante({ archivo, documento });
    (component as any).revisionPermitidaBff = true;
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 3 } });
    component.subirDocumentoFaltante({ archivo, documento });
    http.expectNone(request => request.method === 'POST');
  });

  it('rechaza métodos administrativos con otro rol aunque conserve permisos BFF previos', () => {
    cargarRevision();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({ success: true, rows: [] });
    (component as any).edicionAutorizadaBff = true;
    (component as any).registroPermitidoBff = true;
    component.observacionesClienteMesaDigital = 'Comentario';
    const auth = TestBed.inject(AuthService);
    // Incluye valores malformados recibidos en tiempo de ejecución.
    for (const role of [1, 3, 4, 5, 6, undefined, null, 'invalid', [2]]) {
      auth.actualizarSesion({ success: true, authenticated: true,
        expiresAt: Date.now() + 60000, usuario: { idRol: role as any } });
      const doc = component.documentosVisibles[0];
      const before = doc.estatusRevision;
      component.actualizarEstatusDocumento(doc, 'APPROVED');
      component.editarDatosNodo();
      component.guardarDatosNodo();
      component.guardarRevisionDocumentos();
      component.enviarNotificacionMesaDigital();
      component.registrarClienteProspecto();
      component.finalizar();
      expect(doc.estatusRevision).toBe(before);
      expect(component.editandoDatosNodo).toBeFalse();
      expect(component.puedeVerRevisionDocumental).toBeFalse();
      http.expectNone(request => true);
    }
  });

  it('conserva notas existentes y persiste aprobación/rechazo con referencias, luego recarga', () => {
    cargarRevision();
    expect(component.codigoEdicionBff).toBe('COMERCIOS_WRITE_ACCOUNT_MISMATCH');
    expect(component.documentacionSoloConsulta).toBeFalse();
    const doc = component.documentosVisibles[0];
    component.actualizarEstatusDocumento(doc, 'APPROVED');
    component.actualizarEstatusDocumento(doc, 'REJECTED');
    component.guardarRevisionDocumentos();
    component.guardarRevisionDocumentos();
    const req = http.expectOne(r => r.method === 'PUT');
    expect(req.request.url).toBe(`/api/comercios/${ref}/nodos/${ref}/documentos/revision`);
    expect(req.request.body).toEqual({ documents: [{ ref: other, status: 'REJECTED' }], internalObservations: 'Nota existente' });
    expect(req.request.withCredentials).toBeTrue(); expect(req.request.headers.get('X-Portal-Request')).toBe('1');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({ success: true });
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true, documents: [{ ref: other, name: 'Acta', status: 'REJECTED' }], internalObservations: 'Nota existente', permissions: { reviewDocuments: true, sendObservations: true, notificationEmail: 'cuenta@example.test' } });
    expect(component.observacionesInternasMesaDigital).toBe('Nota existente');
    expect(component.documentosProspecto[0].status).toBe('REJECTED');
  });

  it('envía el correo editado y observaciones, evita duplicados y conserva el comentario ante error', () => {
    cargarRevision(); component.observacionesClienteMesaDigital = 'Revisar documento';
    component.emailNotificacionMesaDigital = 'no-enviar@example.test';
    component.enviarNotificacionMesaDigital(); component.enviarNotificacionMesaDigital();
    const req = http.expectOne(r => r.method === 'POST');
    expect(req.request.url).toBe(`/api/comercios/${ref}/nodos/${ref}/documentos/observaciones`);
    expect(req.request.body).toEqual({ observations: 'Revisar documento', email: 'no-enviar@example.test' });
    expect(req.request.headers.get('X-Portal-Request')).toBe('1'); expect(req.request.withCredentials).toBeTrue();
    req.flush({}, { status: 502, statusText: 'Backend error' });
    expect(component.observacionesClienteMesaDigital).toBe('Revisar documento');
    component.enviarNotificacionMesaDigital();
    http.expectOne(r => r.method === 'POST').flush({ success: true });
    expect(component.observacionesClienteMesaDigital).toBe('');
  });

  it('denegación BFF impide revisión y envío aunque el usuario sea rol 2', () => {
    cargarRevision({ reviewDocuments: false, sendObservations: false, notificationEmail: null as any });
    component.guardarRevisionDocumentos(); component.enviarNotificacionMesaDigital();
    expect(component.documentacionSoloConsulta).toBeTrue();
    http.expectNone(r => ['PUT', 'POST'].includes(r.method));
  });

  it('no borra notas ausentes del contrato y descarta respuestas de un contexto anterior', () => {
    cargarRevision(); component.observacionesClienteMesaDigital = 'Nota vieja'; component.enviarNotificacionMesaDigital();
    const req = http.expectOne(r => r.method === 'POST');
    (component as any).limpiarDetalleBff(); component.nodoSeleccionado = other;
    component.observacionesClienteMesaDigital = 'Nota nueva';
    req.flush({ success: true });
    expect(component.observacionesClienteMesaDigital).toBe('Nota nueva');
    expect(component.puedeRevisarDocumentosBff).toBeFalse();
    component.guardarRevisionDocumentos(); http.expectNone(r => r.method === 'PUT');
  });

  it('permite capturar correo vacío y rechaza formatos inválidos y cajas sin enviar', () => {
    cargarRevision({reviewDocuments:true,sendObservations:true,notificationEmail:null as any});
    component.observacionesClienteMesaDigital = 'Comentario';
    expect(component.puedeNotificarBff).toBeTrue();
    for (const email of ['', 'invalid', 'one@example.test,two@example.test', 'x\r\n@example.test', 'a'.repeat(65)+'@example.test', 'x@'+'a'.repeat(250)+'.com']) {
      component.emailNotificacionMesaDigital = email;
      component.enviarNotificacionMesaDigital();
      http.expectNone(r => r.method === 'POST');
    }
    component.emailNotificacionMesaDigital = 'nuevo@example.test';
    const nivel = spyOnProperty(component, 'nivelSeleccionado', 'get').and.returnValue('caja');
    component.enviarNotificacionMesaDigital(); http.expectNone(r => r.method === 'POST');
    nivel.and.returnValue('entidad');
    component.enviarNotificacionMesaDigital();
    const req = http.expectOne(r => r.method === 'POST');
    expect(req.request.body).toEqual({email:'nuevo@example.test',observations:'Comentario'});
    req.flush({success:true});
  });

  it('solo presenta filas y estadísticas confirmadas; distingue carga, vacío y errores', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({...response(),capabilities:{tree:true}});
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[{ref,name:'Entidad',levelType:4,depth:0}]});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({success:true,information:{nameCommerce:'Entidad'}});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({success:true,pld:[]});
    const view = fixture.componentInstance; view.seccionAbierta = 'documentos';
    const docsUrl = `/api/comercios/${ref}/nodos/${ref}/documentos`;
    fixture.detectChanges(); expect(view.estadoDocumentosBff).toBe('loading');
    expect(fixture.nativeElement.querySelector('.mesa-results')).toBeNull();
    http.expectOne(docsUrl).flush({success:true,documents:[
      {ref:'doc-a',name:'Acta real',status:'APPROVED'}, {ref:'doc-b',name:'Otro real',status:'REJECTED'},
      {ref:'doc-c',name:'Pendiente real',status:'IN_REVIEW'}, {ref:'doc-d',name:'Sin estado',status:null}]});
    fixture.detectChanges(); expect(view.documentosVisibles.length).toBe(4);
    expect(fixture.nativeElement.querySelectorAll('.mesa-row').length).toBe(4);
    const summary = fixture.nativeElement.querySelector('.mesa-results').textContent;
    expect(summary).toContain('Documentos Totales: 4'); expect(summary).toContain('Aprobados: 1');
    expect(summary).toContain('Rechazados: 1'); expect(summary).toContain('Pendientes: 1');
    for (const status of [400,401,403,404,500,502,503,0,-1]) {
      (view as any).consultarDocumentosProspecto(); fixture.detectChanges();
      expect(view.documentosVisibles).toEqual([]); expect(fixture.nativeElement.querySelector('.mesa-results')).toBeNull();
      const req = http.expectOne(docsUrl);
      if (status > 0) req.flush({}, {status,statusText:'Failure'});
      else if (status === 0) req.error(new ProgressEvent('timeout'));
      else req.flush({success:true,documents:[{}]});
      fixture.detectChanges(); expect(view.estadoDocumentosBff).toBe('error');
      expect(view.documentosVisibles).toEqual([]);
      expect(fixture.nativeElement.querySelector('.mesa-results')).toBeNull();
      expect(fixture.nativeElement.querySelector('.mesa-row')).toBeNull();
      expect(view.errorDocumentosProspecto).toBe(status === 403 ? 'No tienes autorización para consultar los documentos' : 'No fue posible consultar los documentos');
      expect(fixture.nativeElement.textContent).not.toContain('No hay documentos disponibles');
    }
    (view as any).consultarDocumentosProspecto(); http.expectOne(docsUrl).flush({success:true,documents:[]});
    fixture.detectChanges(); expect(view.estadoDocumentosBff).toBe('empty');
    expect(fixture.nativeElement.textContent).toContain('No hay documentos disponibles');
    expect(fixture.nativeElement.querySelector('.mesa-results')).toBeNull();
    expect(fixture.nativeElement.querySelector('.mesa-table')).toBeNull();
    expect(view.documentosVisibles).toEqual([]);
  });

  it('limpia documentos confirmados al cambiar de nodo y cancela la respuesta pendiente anterior', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({...response(),capabilities:{tree:true}});
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[
      {ref,name:'Entidad',levelType:4,depth:0},{ref:other,name:'Sucursal',levelType:5,depth:1}]});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({success:true,information:{nameCommerce:'Entidad'}});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,documents:[{ref:'doc',name:'Anterior',status:'APPROVED'}]});
    expect(component.documentosVisibles.length).toBe(1);
    component.seleccionarNodo(component.arbol[0].hijos![0]);
    expect(component.documentosVisibles).toEqual([]); expect(component.estadoDocumentosBff).toBe('loading');
    const pending = http.expectOne(`/api/comercios/${ref}/nodos/${other}/documentos`);
    const pendingAccount = http.expectOne(`/api/comercios/${ref}/nodos/${other}/informacion-general`);
    component.seleccionarNodo(component.arbol[0]);
    expect(pending.cancelled).toBeTrue(); expect(pendingAccount.cancelled).toBeTrue();
    expect(component.documentosVisibles).toEqual([]);
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({success:true,information:{nameCommerce:'Entidad'}});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,documents:[]});
    expect(component.documentosVisibles).toEqual([]); expect(component.estadoDocumentosBff).toBe('empty');
  });

  for (const outcome of [200,409,500,502,503,'network','timeout','false','invalid'] as const) {
    it(`notificación ${outcome}: popup correcto, sin mensajes técnicos, duplicados ni reintento automático`, () => {
      http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
      TestBed.inject(AuthService).actualizarSesion({success:true,authenticated:true,expiresAt:Date.now()+60000,usuario:{idRol:2}});
      const fixture=TestBed.createComponent(RegistroClienteComponent);
      http.expectOne(`/api/comercios/${ref}/contexto`).flush({...response(),capabilities:{tree:true}});
      http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[{ref,name:'Entidad',levelType:4,depth:0}]});
      http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({success:true,information:{nameCommerce:'Entidad'}});
      http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({success:true,pld:[]});
      http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,documents:[{ref:other,name:'Acta',status:'IN_REVIEW'}],
        permissions:{reviewDocuments:false,sendObservations:true,notificationEmail:'cuenta@example.test'}});
      const view=fixture.componentInstance;view.seccionAbierta='documentos';
      view.observacionesClienteMesaDigital='Comentario conservado';view.emailNotificacionMesaDigital='alternativo@example.test';
      const accountBefore=view.datosForm.getRawValue();
      fixture.detectChanges();
      const send=Array.from(fixture.nativeElement.querySelectorAll('button')).find((b:any)=>b.textContent.includes('Enviar Notificación')) as HTMLButtonElement;
      expect(send.disabled).toBeFalse();send.click();fixture.detectChanges();
      expect(send.disabled).toBeTrue();view.enviarNotificacionMesaDigital();
      const request=http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos/observaciones`);
      expect(request.request.body).toEqual({email:'alternativo@example.test',observations:'Comentario conservado'});
      if(outcome===200) request.flush({success:true});
      else if(typeof outcome==='number') request.flush({code:'COMERCIOS_REVIEW_UNAVAILABLE',message:'PRIVATE_PROVIDER_TEXT'},{status:outcome,statusText:'Failure'});
      else if(outcome==='network' || outcome==='timeout') request.error(new ProgressEvent(outcome==='network'?'error':'timeout'));
      else request.flush(outcome==='false'?{success:false}:{});
      fixture.detectChanges();
      const success=outcome===200;
      expect(view.modalRegistro).toEqual({visible:true,tipo:success?'success':'error',
        titulo:success?'Operación exitosa':'No fue posible enviar la notificación',
        mensaje:success?'Notificación enviada correctamente.':'Estamos teniendo complicaciones para atender tu solicitud. Por favor, inténtalo más tarde.'});
      const modal=fixture.nativeElement.querySelector('.registro-modal-backdrop');
      expect(!!modal.querySelector('.registro-modal-icon.error')).toBe(!success);
      expect(modal.querySelector('button').textContent.trim()).toBe(success?'OK':'Entendido');
      expect(fixture.nativeElement.textContent).not.toContain('COMERCIOS_REVIEW_UNAVAILABLE');
      expect(fixture.nativeElement.textContent).not.toContain('PRIVATE_PROVIDER_TEXT');
      expect(view.mensajeObservacionesCliente).toBe('');
      expect(view.enviandoNotificacionMesaDigital).toBeFalse();
      expect(view.observacionesClienteMesaDigital).toBe(success?'':'Comentario conservado');
      expect(view.datosForm.getRawValue()).toEqual(accountBefore);
      http.expectNone(r=>r.method==='POST');
      modal.querySelector('button').click();fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.registro-modal-backdrop')).toBeNull();
    });
  }

  for (const status of [200, 201, 400, 409, 422, 500]) for (const success of [true, false]) {
    for (const nested of [false, true]) {
      it(`popup de observaciones conserva mensaje público HTTP ${status}, success ${success}, anidado ${nested}`, () => {
        cargarRevision();
        component.observacionesClienteMesaDigital = 'Conservar borrador';
        const message = nested ? 'Error comunication.' : 'Operación procesada. ' + 'Revisa los documentos pendientes. '.repeat(15);
        component.enviarNotificacionMesaDigital();
        component.enviarNotificacionMesaDigital();
        const request = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos/observaciones`);
        request.flush({ success, ...(nested ? { error: { message } } : { message }) }, { status, statusText: 'Provider result' });
        const ok = status < 300 && success && !nested;
        expect(component.modalRegistro.visible).toBeTrue();
        expect(component.modalRegistro.tipo).toBe(ok ? 'success' : 'error');
        expect(component.modalRegistro.mensaje).toBe(message);
        expect(component.observacionesClienteMesaDigital).toBe(ok ? '' : 'Conservar borrador');
        expect(component.enviandoNotificacionMesaDigital).toBeFalse();
        http.expectNone(r => r.method === 'POST');
      });
    }
  }

  for (const status of ['APPROVED','REJECTED','IN_REVIEW']) {
    it(`notifica documentos ${status} sin permiso de revisión ni guardar borrador`, () => {
      cargarRevision({reviewDocuments:false,sendObservations:true,notificationEmail:'cuenta@example.test'});
      component.documentosProspecto[0].status=status;
      expect(component.puedeNotificarBff).toBeTrue();expect(component.puedeRevisarDocumentosBff).toBeFalse();
      component.observacionesClienteMesaDigital='Nota';component.enviarNotificacionMesaDigital();
      http.expectOne(r=>r.method==='POST').flush({success:true});
      http.expectNone(r=>r.method==='PUT');
    });
  }

  it('permite revisar con permiso BFF aunque no incluya observaciones internas', () => {
    cargarRevision();
    (component as any).consultarDocumentosProspecto();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true,
      documents: [{ ref: other, name: 'Acta', status: 'APPROVED' }],
      permissions: { reviewDocuments: true, sendObservations: false, notificationEmail: null } });
    expect(component.puedeRevisarDocumentosBff).toBeTrue();
    expect(component.puedeNotificarBff).toBeFalse();
    component.guardarRevisionDocumentos();
    const write = http.expectOne(r => r.method === 'PUT');
    expect(write.request.body).toEqual({documents:[{ref:other,status:'APPROVED'}],internalObservations:null});
    write.flush({success:false});
  });

  it('restaura controles y permite editar el destinatario autorizado sin modificar los datos del comercio', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    const view = fixture.componentInstance;
    view.seccionAbierta = 'documentos'; view.nodoSeleccionado = ref;
    view.documentosProspecto = [{ ref: other, name: 'Acta', status: 'IN_REVIEW' }];
    (view as any).revisionPermitidaBff = true; (view as any).notificacionPermitidaBff = true;
    (view as any).observacionesInternasCargadasBff = true;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.mesa-observations')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.mesa-switch button').disabled).toBeFalse();
    const input = fixture.nativeElement.querySelector('input[type=email]') as HTMLInputElement;
    expect(input.readOnly).toBeFalse();
    expect(input.maxLength).toBe(254);
    const before = view.datosForm.getRawValue();
    input.value = 'alternativo@example.test'; input.dispatchEvent(new Event('input'));
    expect(view.emailNotificacionMesaDigital).toBe('alternativo@example.test');
    expect(view.datosForm.getRawValue()).toEqual(before);
    expect(fixture.nativeElement.textContent).toContain('Guardar Borrador');
    expect(fixture.nativeElement.textContent).toContain('Enviar Notificación');
  });

  it('oculta campos administrativos de observaciones incluso con notas cargadas para otros roles', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 3 } });
    const view = fixture.componentInstance;
    view.seccionAbierta = 'documentos'; view.nodoSeleccionado = ref;
    view.observacionesInternasMesaDigital = 'Nota autorizada por el servidor';
    (view as any).observacionesInternasCargadasBff = true;
    fixture.detectChanges();
    const inputs = fixture.nativeElement.querySelectorAll('.mesa-observations input');
    expect(inputs.length).toBe(0);
    expect(fixture.nativeElement.querySelector('.mesa-observations')).toBeNull();
    expect(fixture.nativeElement.querySelector('.mesa-register-action')).toBeNull();
    view.guardarRevisionDocumentos(); view.enviarNotificacionMesaDigital();
    http.expectNone(r => ['PUT', 'POST'].includes(r.method));
    (view as any).limpiarDetalleBff(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.mesa-observations')).toBeNull();
  });

  for (const role of [2, '2', 3]) it(`edición directa autorizada para rol ${role} (${typeof role})`, () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: role as any } });
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [{ ref, name: 'Entidad', levelType: 4, depth: 0 }] });
    const view = fixture.componentInstance;
    view.alternarSeccion('datos');
    expect(view.datosForm.disabled).toBeTrue();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ success: true,
      information: { nameCommerce: 'Entidad' }, permissions: { editInformation: true, editFields: ['nombreComercial', 'correoComercial'] } });
    fixture.detectChanges();
    expect(view.editandoDatosNodo).toBe(Number(role) === 2);
    expect(view.datosForm.controls.correoComercial.enabled).toBe(Number(role) === 2);
    expect(view.datosForm.controls.razonSocial.disabled).toBeTrue();
    expect(fixture.nativeElement.textContent).not.toContain('Editar datos');
    if (Number(role) === 2) expect(fixture.nativeElement.textContent).toContain('Actualizar datos');
    http.expectNone(request => ['POST', 'PUT'].includes(request.method));
  });

  for (const outcome of ['persistido', 'anterior', 'error']) it(`verifica yCalleComercial mediante GET posterior: ${outcome}`, () => {
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [{ ref, name: 'Entidad', levelType: 4, depth: 0 }] });
    const result = (value: string) => ({ success: true, information: { nameCommerce: 'Entidad', commerceAddress: [{ addressType: 'DC', andStreet: value }] },
      permissions: { editInformation: true, editFields: ['yCalleComercial'] } });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush(result('calle 2'));
    const popup = spyOn(component as any, 'mostrarModalRegistro');
    component.datosForm.controls.yCalleComercial.setValue('calle 22');
    component.guardarDatosNodo();
    const write = http.expectOne(request => request.method === 'PUT');
    expect(write.request.body).toEqual({ cambios: { yCalleComercial: 'calle 22' } });
    write.flush({ success: true });
    expect(popup).not.toHaveBeenCalled();
    expect(component.datosForm.disabled).toBeTrue();
    const read = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`);
    if (outcome === 'error') read.flush({}, { status: 502, statusText: 'Unavailable' });
    else read.flush(result(outcome === 'persistido' ? 'calle 22' : 'calle 2'));
    if (outcome === 'persistido') {
      expect(component.hayCambiosNoConfirmados).toBeFalse();
      expect(popup).toHaveBeenCalledTimes(1);
      expect(component.datosForm.controls.yCalleComercial.value).toBe('calle 22');
    } else {
      expect(popup).not.toHaveBeenCalled();
      expect(component.mensajeActualizacionDatos).toContain('No fue posible confirmar');
      if (outcome === 'anterior') expect(component.datosForm.controls.yCalleComercial.value).toBe('calle 2');
      expect(component.hayCambiosNoConfirmados).toBeTrue();
      if (outcome === 'error') {
        component.recuperarCambiosNoConfirmados();
        expect(component.datosForm.disabled).toBeTrue();
        component.volverAConsultarGuardado();
        http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush(result('calle 2'));
      }
      component.recuperarCambiosNoConfirmados();
      expect(component.datosForm.controls.yCalleComercial.value).toBe('calle 22');
      expect(component.mensajeActualizacionDatos).toContain('No está confirmada');
      expect(popup).not.toHaveBeenCalled();
      component.guardarDatosNodo();
      const retry = http.expectOne(request => request.method === 'PUT');
      expect(retry.request.body).toEqual({ cambios: { yCalleComercial: 'calle 22' } });
      retry.flush({ success: true });
      http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush(result('calle 22'));
      expect(component.hayCambiosNoConfirmados).toBeFalse();
      expect(popup).toHaveBeenCalledTimes(1);
    }
    http.expectNone(request => request.method === 'PUT');
  });

  it('cancela la verificación y elimina la captura recuperable al cambiar de sucursal', () => {
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true, expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Entidad', levelType: 4, depth: 0 }, { ref: other, name: 'Sucursal', levelType: 5, depth: 1 }
    ] });
    const result = { success: true, information: { nameCommerce: 'Entidad' }, permissions: { editInformation: true, editFields: ['nombreComercial'] } };
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush(result);
    component.datosForm.controls.nombreComercial.setValue('Captura anterior');
    component.guardarDatosNodo();
    http.expectOne(request => request.method === 'PUT').flush({ success: true });
    const pending = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`);
    expect(component.hayCambiosNoConfirmados).toBeTrue();
    component.seleccionarNodo((component as any).buscarNodo(component.arbol, other));
    expect(pending.cancelled).toBeTrue();
    expect(component.hayCambiosNoConfirmados).toBeFalse();
    http.expectOne(`/api/comercios/${ref}/nodos/${other}/informacion-general`).flush({ ...result, information: { nameCommerce: 'Sucursal' } });
    component.recuperarCambiosNoConfirmados();
    expect(component.datosForm.controls.nombreComercial.value).toBe('Sucursal');
    http.expectNone(request => request.method === 'PUT');
  });

  it('muestra el motivo de destinatario denegado y lo limpia al cambiar de nodo', () => {
    cargarRevision();
    (component as any).consultarDocumentosProspecto();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true,
      documents: [{ ref: other, name: 'Acta', status: 'IN_REVIEW' }], internalObservations: 'Nota',
      permissions: { reviewDocuments: true, sendObservations: false, notificationEmail: null,
        notificationUnavailableCode: 'COMERCIOS_WRITE_ACCOUNT_MISMATCH' } });
    expect(component.codigoNotificacionBff).toBe('COMERCIOS_WRITE_ACCOUNT_MISMATCH');
    expect(component.puedeRevisarDocumentosBff).toBeTrue();
    expect(component.puedeNotificarBff).toBeFalse();
    (component as any).limpiarDetalleBff();
    expect(component.codigoNotificacionBff).toBe('');
  });

  it('guardar revisión consulta el estatus externo sin activar automáticamente aunque todos estén aprobados', () => {
    cargarRevision();
    component.actualizarEstatusDocumento(component.documentosVisibles[0], 'APPROVED');
    component.guardarRevisionDocumentos();
    http.expectOne(r => r.method === 'PUT').flush({success:true});
    http.expectNone(r => r.url.endsWith('/registrar'));
    expect(component.puedeRevisarDocumentosBff).toBeFalse();
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), commerce: {...response().commerce, status: 'EN_REVISION_DOCUMENTACION'} });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,
      documents:[{ref:other,name:'Acta',status:'APPROVED'}], internalObservations:null,
      permissions:{reviewDocuments:true,registerClient:true,sendObservations:false,notificationEmail:null}});
    expect(component.contextoBff?.commerce.status).toBe('EN_REVISION_DOCUMENTACION');
    expect(component.estatusDocumentalBff).toBe('30 - EN REVISIÓN DOCUMENTACIÓN');
    expect(component.mostrarRegistrarClienteDocumentos).toBeTrue();
    http.expectNone(r => r.method === 'POST');
  });

  for (const operation of ['review', 'register']) it(`${operation} conserva el estatus devuelto por el proveedor sin pedir otra escritura`, () => {
    cargarRevision();
    component.actualizarEstatusDocumento(component.documentosVisibles[0], 'APPROVED');
    (component as any).registroPermitidoBff = operation === 'register';
    if (operation === 'register') component.registrarClienteProspecto();
    else component.guardarRevisionDocumentos();
    const write = http.expectOne(r => r.method === (operation === 'register' ? 'POST' : 'PUT'));
    expect(write.request.body.idStatus).toBeUndefined();
    write.flush({success:true});
    const status = operation === 'register' ? '30' : '26';
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({...response(),commerce:{...response().commerce,status}});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,
      documents:[{ref:other,name:'Acta',status:'APPROVED'}],internalObservations:null,
      permissions:{reviewDocuments:true,registerClient:operation === 'register',sendObservations:false,notificationEmail:null}});
    expect(component.contextoBff?.commerce.status).toBe(status);
    http.expectNone(r => r.method === 'PUT' || r.method === 'POST');
  });

  for (const operation of ['REVIEW', 'REGISTER']) it(`recarga tras ${operation} parcial sin reintentar escrituras`, () => {
    cargarRevision();
    component.actualizarEstatusDocumento(component.documentosVisibles[0], 'APPROVED');
    (component as any).registroPermitidoBff = operation === 'REGISTER';
    if (operation === 'REGISTER') component.registrarClienteProspecto();
    else component.guardarRevisionDocumentos();
    http.expectOne(r => r.method === (operation === 'REGISTER' ? 'POST' : 'PUT')).flush(
      {success:false,code:`COMERCIOS_${operation}_PARTIALLY_COMPLETED`}, {status:502,statusText:'Partial'});
    expect(component.mensajeObservacionesCliente).toContain(operation === 'REGISTER' ? 'La activación se confirmó' : 'La revisión se guardó');
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,documents:[],internalObservations:null,
      permissions:{reviewDocuments:false,registerClient:false,sendObservations:false,notificationEmail:null}});
    http.expectNone(r => r.method === 'PUT' || r.method === 'POST');
  });

  it('registra explícitamente con referencias opacas y refresca el estatus confirmado', () => {
    cargarRevision();
    (component as any).registroPermitidoBff = true;
    expect(component.mostrarRegistrarClienteDocumentos).toBeTrue();
    component.actualizarEstatusDocumento(component.documentosVisibles[0], 'APPROVED');
    component.continuarDesdeDocumentos();
    http.expectNone(r => r.method === 'PUT');
    const registration = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/registrar`);
    expect(registration.request.method).toBe('POST');
    expect(registration.request.body).toEqual({});
    expect(registration.request.withCredentials).toBeTrue();
    expect(registration.request.headers.get('X-Portal-Request')).toBe('1');
    expect(registration.request.headers.has('Authorization')).toBeFalse();
    component.registrarClienteProspecto();
    http.expectNone(r => r.method === 'POST');
    registration.flush({success:true});
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), commerce: {...response().commerce, status: 'PENDIENTE_CUENTAS_LIQUIDACION'} });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,documents:[],internalObservations:null,
      permissions:{reviewDocuments:false,sendObservations:false,registerClient:false,notificationEmail:null}});
    expect(component.registrandoCliente).toBeFalse();
    expect(component.estatusDocumentalBff).toBe('31 - PENDIENTE CUENTAS LIQUIDACIÓN');
    expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
  });

  for (const status of [400, 409, 502]) {
    it(`no interpreta HTTP ${status} como duplicado ni muestra mensajes crudos o reintenta el registro`, () => {
      cargarRevision();
      (component as any).registroPermitidoBff = true;
      component.documentosProspecto[0].status = 'APPROVED';
      component.registrarClienteProspecto();
      const request = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/registrar`);
      request.flush({ success: false, code: 'COMERCIOS_REVIEW_UNAVAILABLE',
        message: 'PRIVATE_PROVIDER_MESSAGE', error: { message: 'PRIVATE_PROVIDER_MESSAGE' } },
        { status, statusText: 'Failure' });
      expect(component.registrandoCliente).toBeFalse();
      expect(component.mensajeObservacionesCliente).toContain('No fue posible registrar el cliente.');
      expect(component.mensajeObservacionesCliente).not.toContain('PRIVATE_PROVIDER_MESSAGE');
      expect(component.mensajeObservacionesCliente).not.toContain('ya cuenta');
      http.expectNone(r => r.method === 'POST');
    });
  }

  it('REGISTER 409/4002 reutiliza el popup de error con Aceptar sin navegar ni reintentar', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    TestBed.inject(AuthService).actualizarSesion({success:true,authenticated:true,expiresAt:Date.now()+60000,usuario:{idRol:2}});
    const fixture=TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({...response(),capabilities:{tree:true}});
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[{ref,name:'Entidad',levelType:4,depth:0}]});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({success:true,information:{nameCommerce:'Entidad'}});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({success:true,pld:[]});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,documents:[{ref:other,name:'Acta',status:'APPROVED'}],
      permissions:{reviewDocuments:true,sendObservations:false,registerClient:true,notificationEmail:null}});
    const navigate=spyOn(TestBed.inject(Router),'navigate');
    const navigateByUrl=spyOn(TestBed.inject(Router),'navigateByUrl');
    const view=fixture.componentInstance;
    view.registrarClienteProspecto();
    const req=http.expectOne(`/api/comercios/${ref}/nodos/${ref}/registrar`);
    const message='El prospecto ya cuenta con un enlace activo, verifique o reporte al Administrador.';
    req.flush({success:false,code:'4002',message},{status:409,statusText:'Conflict'});
    fixture.detectChanges();
    expect(view.modalRegistro).toEqual({visible:true,tipo:'error',titulo:'Error al registrar cliente',mensaje:message});
    const modal=fixture.nativeElement.querySelector('.registro-modal-backdrop');
    expect(modal.querySelector('.registro-modal-icon.error')).not.toBeNull();
    expect(modal.querySelector('h2').textContent).toBe('Error al registrar cliente');
    expect(modal.querySelector('p').textContent).toBe(message);
    const button=modal.querySelector('button');expect(button.textContent.trim()).toBe('Aceptar');
    expect(view.registrandoCliente).toBeFalse();
    expect(navigate).not.toHaveBeenCalled();expect(navigateByUrl).not.toHaveBeenCalled();
    http.expectNone(r=>r.method==='POST');
    button.click();fixture.detectChanges();expect(view.modalRegistro.visible).toBeFalse();
  });

  it('código desconocido o mensaje no aprobado no abre popup ni publica texto del proveedor', () => {
    cargarRevision();(component as any).registroPermitidoBff=true;component.documentosProspecto[0].status='APPROVED';
    for (const code of ['OTHER','4002']) {
      component.registrarClienteProspecto();
      http.expectOne(`/api/comercios/${ref}/nodos/${ref}/registrar`).flush({success:false,code,message:'PRIVATE_PROVIDER_TEXT'},{status:409,statusText:'Conflict'});
      expect(component.modalRegistro.visible).toBeFalse();
      expect(component.mensajeObservacionesCliente).not.toContain('PRIVATE_PROVIDER_TEXT');
      http.expectNone(r=>r.method==='POST');
    }
  });

  it('sin permiso de registro no activa, aunque se invoque el método directamente', () => {
    cargarRevision();
    component.registrarClienteProspecto();
    expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
    http.expectNone(r => r.method === 'POST');
  });

  it('Registrar es independiente de revisar/enviar y no escribe otra revisión innecesaria', () => {
    cargarRevision({reviewDocuments:false,sendObservations:false,notificationEmail:null as any});
    (component as any).registroPermitidoBff = true;
    component.documentosProspecto[0].status = 'APPROVED';
    expect(component.documentacionSoloConsulta).toBeFalse();
    expect(component.mostrarRegistrarClienteDocumentos).toBeTrue();
    expect(component.puedeFinalizarDocumentosBff).toBeTrue();
    component.continuarDesdeDocumentos();
    http.expectNone(r => r.method === 'PUT');
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/registrar`).flush({code:'COMERCIOS_REGISTER_DOCUMENTS_PENDING'}, {status:409,statusText:'Conflict'});
    expect(component.mensajeObservacionesCliente).toContain('COMERCIOS_REGISTER_DOCUMENTS_PENDING');
    expect(component.registrandoCliente).toBeFalse();
  });

  it('documentos rechazados pueden revisarse, pero no permiten registrar hasta aprobarlos', () => {
    cargarRevision(); (component as any).registroPermitidoBff = true;
    for (const status of ['REJECTED', 'IN_REVIEW']) {
      component.documentosProspecto[0].status = status;
      expect(component.puedeRevisarDocumentosBff).toBeTrue();
      expect(component.mostrarRegistrarClienteDocumentos).toBeTrue();
      expect(component.puedeFinalizarDocumentosBff).toBeFalse();
      component.registrarClienteProspecto(); component.continuarDesdeDocumentos();
      http.expectNone(r => ['PUT','POST'].includes(r.method));
    }
    component.actualizarEstatusDocumento(component.documentosVisibles[0], 'APPROVED');
    expect(component.puedeFinalizarDocumentosBff).toBeTrue();
    TestBed.inject(AuthService).actualizarSesion({success:true,authenticated:true,expiresAt:Date.now()+60000,usuario:{idRol:3}});
    expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
    expect(component.puedeFinalizarDocumentosBff).toBeFalse();
  });

  it('conserva la causa de configuración PLD sin presentar una consulta vacía exitosa', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({...response(),capabilities:{tree:true}});
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[{ref,name:'Entidad',levelType:4,depth:0}]});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({success:true,information:{nameCommerce:'Entidad'}});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({success:false,code:'COMERCIOS_PLD_CONFIG_UNAVAILABLE'}, {status:503,statusText:'Unavailable'});
    expect(component.resultadoSiprelad).toContain('COMERCIOS_PLD_CONFIG_UNAVAILABLE');
    expect(component.resultadosSiprelad).toEqual([]);
  });

  it('un rechazo de envío conserva observaciones y no cambia el diagnóstico de revisión', () => {
    cargarRevision(); component.observacionesClienteMesaDigital = 'Observación pendiente';
    component.codigoRevisionBff = 'COMERCIOS_REVIEW_ACTOR_UNAVAILABLE';
    component.enviarNotificacionMesaDigital();
    http.expectOne(r => r.method === 'POST').flush({code:'COMERCIOS_REVIEW_RECIPIENT_UNAVAILABLE'}, {status:422,statusText:'Unprocessable Entity'});
    expect(component.codigoNotificacionBff).toBe('COMERCIOS_REVIEW_RECIPIENT_UNAVAILABLE');
    expect(component.codigoRevisionBff).toBe('COMERCIOS_REVIEW_ACTOR_UNAVAILABLE');
    expect(component.observacionesClienteMesaDigital).toBe('Observación pendiente');
    expect(component.puedeNotificarBff).toBeFalse();
    expect(component.puedeRevisarDocumentosBff).toBeTrue();
  });

  it('mantiene visible el error BFF aunque la denegación oculte los controles de escritura', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    const fixture = TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    fixture.componentInstance.seccionAbierta = 'documentos';
    fixture.componentInstance.mensajeObservacionesCliente = 'No fue posible guardar la revisión. COMERCIOS_REVIEW_STATUS_FORBIDDEN';
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.mesa-register-action')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('COMERCIOS_REVIEW_STATUS_FORBIDDEN');
  });

  it('recarga permisos actuales tras un error documental, sin que PLD los bloquee', () => {
    cargarRevision({reviewDocuments:false,sendObservations:false,notificationEmail:null as any});
    (component as any).consultarDocumentosProspecto();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({}, {status:503,statusText:'Unavailable'});
    expect(component.puedeRevisarDocumentosBff).toBeFalse();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({code:'COMERCIOS_PLD_CONFIG_UNAVAILABLE'}, {status:503,statusText:'Unavailable'});
    (component as any).consultarDocumentosProspecto();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,
      documents:[{ref:other,name:'Acta',status:'IN_REVIEW'}],internalObservations:'Conservar',
      permissions:{reviewDocuments:true,sendObservations:true,notificationEmail:'cuenta@example.test'}});
    expect(component.errorDocumentosProspecto).toBe('');
    expect(component.puedeRevisarDocumentosBff).toBeTrue();
    expect(component.puedeNotificarBff).toBeTrue();
    expect(component.resultadoSiprelad).toContain('COMERCIOS_PLD_CONFIG_UNAVAILABLE');
    component.actualizarEstatusDocumento(component.documentosVisibles[0],'APPROVED');
    component.guardarRevisionDocumentos();
    const write=http.expectOne(r=>r.method==='PUT');
    expect(write.request.body.documents).toEqual([{ref:other,status:'APPROVED'}]);
    write.flush({success:false});
    component.observacionesClienteMesaDigital='Revisar'; component.enviarNotificacionMesaDigital();
    const send=http.expectOne(r=>r.method==='POST');
    expect(send.request.body).toEqual({observations:'Revisar',email:'cuenta@example.test'}); send.flush({success:true});
  });

  it('mantiene permisos independientes y los revoca al recargar, sin nodo o sin sesión', () => {
    cargarRevision({reviewDocuments:true,sendObservations:false,notificationEmail:null as any});
    expect(component.puedeRevisarDocumentosBff).toBeTrue(); expect(component.puedeNotificarBff).toBeFalse();
    (component as any).consultarDocumentosProspecto();
    expect(component.puedeRevisarDocumentosBff).toBeFalse();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,
      documents:[{ref:other,name:'Acta',status:'IN_REVIEW'}],internalObservations:null,
      permissions:{reviewDocuments:false,sendObservations:true,notificationEmail:'cuenta@example.test'}});
    expect(component.puedeRevisarDocumentosBff).toBeFalse(); expect(component.puedeNotificarBff).toBeTrue();
    component.guardarRevisionDocumentos(); http.expectNone(r=>r.method==='PUT');
    component.nodoSeleccionado=''; expect(component.puedeNotificarBff).toBeFalse();
    component.nodoSeleccionado=ref;
    TestBed.inject(AuthService).actualizarSesion({success:false,authenticated:false});
    expect(component.puedeNotificarBff).toBeFalse(); expect(component.puedeRevisarDocumentosBff).toBeFalse();
  });

  it('botones renderizados permiten clic y emiten únicamente los contratos BFF autorizados', () => {
    http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
    TestBed.inject(AuthService).actualizarSesion({success:true,authenticated:true,expiresAt:Date.now()+60000,usuario:{idRol:2}});
    const fixture=TestBed.createComponent(RegistroClienteComponent);
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({...response(),capabilities:{tree:true}});
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[{ref,name:'Entidad',levelType:4,depth:0}]});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({success:true,information:{nameCommerce:'Entidad'}});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/pld`).flush({code:'COMERCIOS_PLD_CONFIG_UNAVAILABLE'},{status:503,statusText:'Unavailable'});
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,
      documents:[{ref:other,name:'Acta',status:'IN_REVIEW'}],permissions:{reviewDocuments:true,sendObservations:true,notificationEmail:'cuenta@example.test'}});
    const view=fixture.componentInstance; view.seccionAbierta='documentos'; fixture.detectChanges();
    const buttons=fixture.nativeElement.querySelectorAll('.mesa-switch button');
    expect(buttons.length).toBe(2); expect(buttons[0].disabled).toBeFalse(); expect(buttons[1].disabled).toBeFalse();
    buttons[0].click(); buttons[1].click(); fixture.detectChanges();
    const find=(label:string):HTMLButtonElement => Array.from(fixture.nativeElement.querySelectorAll('button')).find((button:any)=>button.textContent.includes(label)) as HTMLButtonElement;
    const save=find('Guardar Borrador'); expect(save.disabled).toBeFalse(); save.click();
    const write=http.expectOne(r=>r.method==='PUT');
    expect(write.request.body).toEqual({documents:[{ref:other,status:'REJECTED'}],internalObservations:null});
    write.flush({success:false});
    view.observacionesClienteMesaDigital='Comentario autorizado'; fixture.detectChanges();
    const send=find('Enviar Notificación'); expect(send.disabled).toBeFalse(); send.click();
    const notification=http.expectOne(r=>r.method==='POST');
    expect(notification.request.body).toEqual({observations:'Comentario autorizado',email:'cuenta@example.test'}); notification.flush({success:true});
  });

  describe('Registrar Cliente desde revisión en estatus 26', () => {
    const revisionUrl = `/api/comercios/${ref}/nodos/${ref}/documentos/revision`;
    const registroUrl = `/api/comercios/${ref}/nodos/${ref}/registrar`;
    function listo(status = '26 - PROSPECTO_ADMIN') {
      cargarRevision();
      component.contextoBff!.commerce.status = status;
      component.actualizarEstatusDocumento(component.documentosVisibles[0], 'APPROVED');
    }
    it('actualiza inmediatamente al validar el último documento y revierte al rechazarlo', () => {
      cargarRevision(); component.contextoBff!.commerce.status = '26';
      expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
      component.actualizarEstatusDocumento(component.documentosVisibles[0], 'APPROVED');
      expect(component.mostrarRegistrarClienteDocumentos).toBeTrue();
      component.actualizarEstatusDocumento(component.documentosVisibles[0], 'REJECTED');
      expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
      http.expectNone(r => r.method === 'PUT' || r.method === 'POST');
    });
    it('envía PUT antes de POST, bloquea doble clic y usa el contexto confirmado al terminar', () => {
      listo();
      component.continuarDesdeDocumentos(); component.continuarDesdeDocumentos();
      const save = http.expectOne(revisionUrl);
      expect(save.request.body.documents).toEqual([{ ref: other, status: 'APPROVED' }]);
      expect(component.puedeFinalizarDocumentosBff).toBeFalse();
      http.expectNone(registroUrl);
      save.flush({ success: true });
      const register = http.expectOne(registroUrl);
      expect(register.request.method).toBe('POST');
      component.continuarDesdeDocumentos(); component.registrarClienteProspecto();
      http.expectNone(registroUrl); http.expectNone(revisionUrl);
      expect(component.registrandoCliente).toBeTrue();
      register.flush({ success: true });
      expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
      component.continuarDesdeDocumentos(); http.expectNone(registroUrl);
      http.expectOne(`/api/comercios/${ref}/contexto`).flush({ ...response(), commerce: { ...response().commerce, status: '31' } });
      http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true, documents: [], permissions: {} });
      expect(component.estatusDocumentalBff).toBe('31 - PENDIENTE CUENTAS LIQUIDACIÓN');
    });
    for (const businessFailure of [false, true]) {
      it(`guardado fallido conserva edición y no registra (negocio=${businessFailure})`, () => {
        listo(); component.continuarDesdeDocumentos();
        const save = http.expectOne(revisionUrl);
        if (businessFailure) save.flush({ success: false });
        else save.flush({ code: 'COMERCIOS_REVIEW_UNAVAILABLE' }, { status: 502, statusText: 'Failure' });
        expect(component.documentosProspecto[0].status).toBe('APPROVED');
        expect(component.mensajeObservacionesCliente).toBeTruthy();
        expect(component.guardandoRevisionDocumentos).toBeFalse();
        http.expectNone(registroUrl);
      });
    }
    it('error de registro no repite revisión ni muestra éxito', () => {
      listo(); const modal = spyOn<any>(component, 'mostrarModalRegistro');
      component.continuarDesdeDocumentos(); http.expectOne(revisionUrl).flush({ success: true });
      http.expectOne(registroUrl).flush({ code: 'COMERCIOS_REGISTER_UNAVAILABLE' }, { status: 502, statusText: 'Failure' });
      expect(component.mensajeObservacionesCliente).toContain('No fue posible registrar');
      expect(modal).not.toHaveBeenCalled();
      http.expectNone(r => r.method === 'PUT' || r.method === 'POST');
    });
    it('documento pendiente guarda únicamente la revisión', () => {
      cargarRevision(); component.contextoBff!.commerce.status = 'PROSPECTO_ADMIN';
      expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
      component.continuarDesdeDocumentos();
      http.expectOne(revisionUrl).flush({ success: false }); http.expectNone(registroUrl);
    });
    it('otro estatus conserva la acción de guardar sin registro automático', () => {
      listo('ACTIVO'); expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
      component.continuarDesdeDocumentos();
      http.expectOne(revisionUrl).flush({ success: false }); http.expectNone(registroUrl);
    });
    it('un nodo intermedio conserva la restricción de registro del BFF', () => {
      listo(); spyOnProperty(component, 'esUltimoNodoSeleccionado', 'get').and.returnValue(false);
      expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
      component.continuarDesdeDocumentos(); http.expectOne(revisionUrl).flush({ success: false });
      http.expectNone(registroUrl);
    });
    it('registro sin confirmación explícita no muestra éxito ni reintenta', () => {
      listo(); const modal = spyOn<any>(component, 'mostrarModalRegistro');
      component.continuarDesdeDocumentos(); http.expectOne(revisionUrl).flush({ success: true });
      http.expectOne(registroUrl).flush({ success: false });
      expect(component.mensajeObservacionesCliente).toBe('El registro no fue confirmado.');
      expect(modal).not.toHaveBeenCalled();
      http.expectNone(r => r.method === 'PUT' || r.method === 'POST');
    });
    it('lista vacía no habilita registro', () => {
      listo(); component.documentosProspecto = [];
      expect(component.mostrarRegistrarClienteDocumentos).toBeFalse();
      component.continuarDesdeDocumentos(); http.expectNone(registroUrl); http.expectNone(revisionUrl);
    });
  });

  describe('Cuenta de liquidación: tabla de cuentas enmascaradas', () => {
    const cuentas = [
      { institutionName: 'Institución A', account: '**************8016' },
      { institutionName: 'Institución B', account: '**************3179' },
      { institutionName: 'Institución C', account: '**************9999' }
    ];
    function mostrar(settlementAccounts: unknown) {
      http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
      const fixture = TestBed.createComponent(RegistroClienteComponent);
      http.expectOne(`/api/comercios/${ref}/contexto`).flush(response());
      const view = fixture.componentInstance;
      view.seccionAbierta = 'liquidacion'; view.nodoSeleccionado = ref;
      (view as any).cuentaNodoActual = { dispersionAccount: 'OTHER_BANK_AND_NETWORK', settlementAccounts };
      view.liquidacionForm.controls.cuentaFueraRed.setValue('otros-bancos-en-red');
      fixture.detectChanges();
      return { fixture, view, table: fixture.nativeElement.querySelector('table[aria-label="Cuentas de liquidación"]') as HTMLTableElement | null };
    }
    for (const count of [0, 1, 2, 3]) it(`muestra ${count} filas sin modificar el destino`, () => {
      const { fixture, table } = mostrar(cuentas.slice(0, count));
      expect(fixture.nativeElement.textContent).toContain('Destino de las liquidaciones: Otros Bancos y En Red');
      if (!count) { expect(table).toBeNull(); return; }
      expect(table!.querySelectorAll('tbody tr').length).toBe(count);
      expect(table!.querySelectorAll('th')[0].textContent).toBe('Institución bancaria');
      expect(table!.querySelectorAll('th')[1].textContent).toBe('Cuenta CLABE');
      cuentas.slice(0, count).forEach((cuenta, index) => {
        const row = table!.querySelectorAll('tbody tr')[index];
        expect(row.textContent).toContain(cuenta.institutionName); expect(row.textContent).toContain(cuenta.account);
      });
      expect(table!.querySelector('input,button,select')).toBeNull();
    });
    it('no muestra filas si no se reciben cuentas', () => { expect(mostrar(undefined).table).toBeNull(); });
    it('no renderiza cuentas completas ni datos malformados', () => {
      const { fixture, table } = mostrar([{ institutionName: 'Banco', account: '000000000000008016' }, null]);
      expect(table).toBeNull(); expect(fixture.nativeElement.textContent).not.toContain('000000000000008016');
    });
    it('al cambiar los datos del nodo no conserva cuentas anteriores', () => {
      const { fixture, view } = mostrar(cuentas);
      (view as any).cuentaNodoActual = { settlementAccounts: [] }; fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('table[aria-label="Cuentas de liquidación"]')).toBeNull();
    });
  });

});
