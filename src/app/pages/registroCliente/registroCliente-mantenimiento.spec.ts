import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { RegistroClienteComponent } from './registroCliente.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';

describe('Mantenimiento activo: permisos efectivos y aislamiento', () => {
  const ref = '11111111-1111-4111-8111-111111111111';
  let c: RegistroClienteComponent, http: HttpTestingController, perfil: number;
  beforeEach(() => {
    perfil = 10;
    const params = new BehaviorSubject(convertToParamMap({ ref }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }] });
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'getSessionValue').and.callFake(key => key === 'idPerfil' ? String(perfil) : '2');
    spyOn(auth, 'getUserData').and.returnValue({ idRol: 2 });
    spyOn(auth, 'hasValidSession').and.returnValue(true);
    http = TestBed.inject(HttpTestingController);
    c = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ success: true, commerce: { ref, status: 'ACTIVO', nameCommerce: 'Histórico' }, navigation: {}, capabilities: {} });
    c.nodoSeleccionado = ref;
    Object.assign(c, { arbolServicio: [{ id: ref, nombre: 'Histórico', nivel: 'sucursal', levelType: 5, hijos: [] }],
      cargandoCuentaComercio: false, cargandoDocumentosProspecto: false });
  });
  afterEach(() => {
    for (const request of http.match(() => true)) if (!request.cancelled) request.flush({}, { status: 503, statusText: 'Unavailable' });
    http.verify();
  });
  function documentos(allowed = true) {
    c['consultarRelacionNodoBff']('documentos');
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true, documents: [], internalObservations: null,
      permissions: { activeMaintenance: allowed, reviewDocuments: allowed, uploadDocuments: allowed,
        editInternalObservations: allowed, selectedCommerceStatus: 0, sendObservations: false, registerClient: false, notificationEmail: null } });
  }
  function informacion(information: Record<string, unknown>, editInformation = false) {
    c['consultarCuentaNodoBff']();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ success: true,
      information, permissions: { activeMaintenance: true, editInformation, editFields: editInformation ? ['nombreComercial'] : [] } });
  }
  for (const profile of [10, 11, 12, 13]) it(`perfil ${profile}: datos mínimos, null, 0 y false se muestran sin exigir edición`, () => {
    perfil = profile;
    informacion({ nameCommerce: null, businessName: 'Razón disponible', rfc: 'AAA010101AAA', idActivity: 0, phoneNumber: 0, businessLine: false,
      businessActivityCode: 0, hasPlatformAccess: false, commerceAddress: [{ addressType: 'DF', extNum: 0, intNum: null }],
      contacts: [{ type: 1, name: 'Representante' }] });
    const datos = c.datosForm.getRawValue();
    expect(c.errorCuentaComercio).toBe(''); expect(c.puedeEditarDatosNodo).toBeFalse();
    expect(datos.nombreComercial).toBe(''); expect(datos.razonSocial).toBe('Razón disponible');
    expect(datos.tipoPersona).toBe(''); expect(datos.actividad).toBe(''); expect(datos.actividadId).toBe('0');
    expect(datos.nombre).toBe(''); expect(datos.nombreRepresentante).toBe('Representante');
    expect(datos.telefono).toBe('0'); expect(datos.giroComercial).toBe('false'); expect(datos.mcc).toBe('0');
    expect(datos.numeroExterior).toBe('0'); expect(datos.numeroInterior).toBe('');
    expect(datos.numeroExteriorComercial).toBe(''); expect(c.accesosRegistrados).toBeFalse();
    http.expectNone(request => request.method === 'PUT');
  });
  it('respuesta autorizada vacía no reutiliza campos anteriores ni el nombre del árbol', () => {
    informacion({ nameCommerce: 'Anterior', rfc: 'AAA010101AAA' });
    informacion({});
    expect(c.errorCuentaComercio).toBe('');
    expect(c.datosForm.controls.nombreComercial.value).toBe('');
    expect(c.datosForm.controls.rfc.value).toBe('');
    expect(c.comercioForm.controls.tipoComercio.value).toBe('');
  });
  it('una respuesta tardía del padre no reemplaza los datos parciales de la sucursal', () => {
    c['consultarCuentaNodoBff']();
    const previous = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`);
    c.nodoSeleccionado = '22222222-2222-4222-8222-222222222222';
    c.datosForm.controls.nombreComercial.setValue('Sucursal');
    previous.flush({ success: true, information: { nameCommerce: 'Padre' }, permissions: { activeMaintenance: true } });
    expect(c.datosForm.controls.nombreComercial.value).toBe('Sucursal');
    expect(c.mantenimientoActivoBff).toBeFalse();
  });
  for (const profile of [10]) it(`perfil ${profile}: permite captura documental vacía con permisos del BFF, sin notificar ni credenciales`, () => {
    perfil = profile; documentos();
    expect(c.mantenimientoActivoBff).toBeTrue();
    expect(c.puedeSubirDocumentoBff).toBeTrue();
    expect(c.puedeRevisarDocumentosBff).toBeTrue();
    expect(c.puedeNotificarBff).toBeFalse();
    expect(c.puedeEnviarCredenciales).toBeFalse();
    expect(c.flujoRevisionMD).toBeFalse(); expect(c.flujoRevisionBancaria).toBeFalse();
  });
  it('el perfil local y la etiqueta ACTIVO no conceden permisos', () => {
    documentos(false);
    expect(c.mantenimientoActivoBff).toBeFalse(); expect(c.puedeSubirDocumentoBff).toBeFalse(); expect(c.puedeRevisarDocumentosBff).toBeFalse();
  });
  for (const profile of [1, 9, 14]) it(`perfil ${profile}: no obtiene la modalidad de mantenimiento`, () => {
    perfil = profile;
    Object.assign(c, { mantenimientoRefBff: ref });
    expect(c.mantenimientoActivoBff).toBeFalse();
  });
  for (const profile of [11, 12, 13]) it(`perfil ${profile}: consulta activa sin controles ni métodos de escritura`, () => {
    perfil = profile;
    informacion({ nameCommerce: 'Solo consulta' }, true);
    documentos(); // Incluso una respuesta con permisos de escritura no amplía el perfil local.
    expect(c.mantenimientoSoloConsultaBff).toBeTrue();
    expect(c.datosForm.disabled).toBeTrue();
    expect(c.mostrarEditarDatosNodo).toBeFalse(); expect(c.puedeEditarDatosNodo).toBeFalse();
    expect(c.puedeRevisarDocumentosBff).toBeFalse(); expect(c.puedeSubirDocumentoBff).toBeFalse();
    expect(c.puedeComentarPerfil12).toBeFalse(); expect(c.puedeFinalizarDocumentosBff).toBeFalse();
    expect(c.puedeEditarFechaCatalogo).toBeFalse(); expect(c.puedeEnviarCredenciales).toBeFalse();
    expect(c.puedeNotificarBff).toBeFalse(); expect(c.documentacionSoloConsulta).toBeTrue();
    c.editarDatosNodo(); c.guardarDatosNodo(); c.guardarRevisionDocumentos(); c.guardarInformacionActa();
    c.capturarFechaCatalogo({ ref: 'doc', fecha: '2026-12-23' });
    c.subirDocumentoFaltante({ archivo: new File(['%PDF'], 'test.pdf', { type: 'application/pdf' }),
      documento: { numero: 1, nombre: 'Documento', obligatorio: true } });
    http.expectNone(request => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method));

    const fixture = TestBed.createComponent(StepDocumentosComponent);
    fixture.componentRef.setInput('mantenimientoActivo', c.mantenimientoActivoBff);
    fixture.componentRef.setInput('soloConsulta', c.documentacionSoloConsulta);
    fixture.componentRef.setInput('mostrarMesaDigital', true);
    fixture.componentRef.setInput('mostrarActaConstitutiva', true);
    fixture.componentRef.setInput('mostrarObservacionesConsulta', true);
    fixture.componentRef.setInput('documentos', [{ numero: 1, nombre: 'Documento', obligatorio: true, archivoId: 'doc' }]);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const buttons = Array.from(root.querySelectorAll('button')).map(button => button.textContent?.trim());
    expect(buttons.join(' ')).not.toMatch(/Guardar|Actualizar|Agregar|Válido|No válido|Enviar/);
    expect(root.querySelector<HTMLTextAreaElement>('#informacion-acta')?.readOnly).toBeTrue();
    expect(Array.from(root.querySelectorAll('textarea')).every(field => field.readOnly || field.disabled)).toBeTrue();
    fixture.destroy();
  });
  it('muestra Guardar cambios y oculta notificación y observaciones al cliente solo en mantenimiento', () => {
    const fixture = TestBed.createComponent(StepDocumentosComponent);
    fixture.componentRef.setInput('mantenimientoActivo', true);
    fixture.componentRef.setInput('mostrarMesaDigital', true);
    fixture.componentRef.setInput('textoFinalizar', 'Guardar cambios');
    fixture.detectChanges();
    const text = () => fixture.nativeElement.textContent as string;
    expect(text()).toContain('Guardar cambios');
    expect(text()).toContain('Observaciones Internas');
    expect(text()).not.toContain('Enviar Notificación');
    expect(text()).not.toContain('Observaciones al Cliente');
    fixture.componentRef.setInput('mantenimientoActivo', false);
    fixture.detectChanges();
    expect(text()).toContain('Enviar Notificación');
    expect(text()).toContain('Observaciones al Cliente');
    fixture.destroy();
  });
  it('los permisos de mantenimiento no se transfieren al cambiar de nodo', () => {
    documentos(); c.nodoSeleccionado = '22222222-2222-4222-8222-222222222222';
    expect(c.mantenimientoActivoBff).toBeFalse();
  });
  it('información incompleta permite editar únicamente el campo cambiado aunque falle Documentos', () => {
    c['consultarCuentaNodoBff']();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({ success: true,
      information: { nameCommerce: 'Histórico', rfc: null, contacts: null, commerceAddress: null },
      permissions: { activeMaintenance: true, editInformation: true, editFields: ['nombreComercial'] } });
    c['consultarRelacionNodoBff']('documentos');
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({}, { status: 502, statusText: 'Bad Gateway' });
    expect(c.puedeEditarDatosNodo).toBeTrue(); expect(c.errorDocumentosProspecto).toBeTruthy();
    c.datosForm.controls.nombreComercial.setValue('Completado');
    c.guardarDatosNodo();
    const write = http.expectOne(request => request.method === 'PUT' && request.url.endsWith('/informacion-general'));
    expect(write.request.body).toEqual({ cambios: { nombreComercial: 'Completado' } });
    write.flush({}, { status: 502, statusText: 'Bad Gateway' });
  });
  it('error real de información general no concede edición ni se presenta como cuenta vacía', () => {
    c['consultarCuentaNodoBff']();
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/informacion-general`).flush({}, { status: 502, statusText: 'Bad Gateway' });
    expect(c.puedeEditarDatosNodo).toBeFalse(); expect(c.errorCuentaComercio).toBeTruthy();
  });
  for (const failure of [false, true]) it(`guardar notas confirma por GET sin transiciones ni reintentos; error=${failure}`, () => {
    documentos(); c.observacionesInternasMesaDigital = 'Nota interna';
    c.guardarRevisionDocumentos();
    const write = http.expectOne(request => request.method === 'PUT' && request.url.endsWith('/revision'));
    expect(write.request.body.finalizarRevision).toBeFalse();
    expect(write.request.body.internalObservations).toBe('Nota interna');
    write.flush({ success: true, activeMaintenance: true, statusChanged: false, idStatus: 0 });
    const read = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`);
    if (failure) read.flush({}, { status: 502, statusText: 'Bad Gateway' });
    else read.flush({ success: true, documents: [], internalObservations: 'Nota interna',
      permissions: { activeMaintenance: true, reviewDocuments: true, uploadDocuments: true, selectedCommerceStatus: 0 } });
    expect(c.modalRegistro.tipo).toBe(failure ? 'error' : 'success');
    http.expectNone(request => request.method === 'PUT' || request.url.endsWith('/registrar') || request.url.endsWith('/observaciones'));
  });
});
