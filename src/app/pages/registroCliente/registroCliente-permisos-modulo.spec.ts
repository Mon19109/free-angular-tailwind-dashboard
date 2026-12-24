import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { ConsultaComerciosService } from '../../services/consulta-comercios.service';
import { RegistroClienteComponent } from './registroCliente.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';

describe('Permisos por módulo y perfil', () => {
  const ref = '11111111-1111-4111-8111-111111111111', doc = '33333333-3333-4333-8333-333333333333';
  let http: HttpTestingController;
  function setup(profile: number, origen: string, serverReadOnly = origen !== 'dashboard') {
    const params = new BehaviorSubject(convertToParamMap({ ref, origen }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }] });
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'getSessionValue').and.callFake(key => key === 'idPerfil' ? String(profile) : '2');
    spyOn(auth, 'getUserData').and.returnValue({ idRol: 2 });
    spyOn(auth, 'hasValidSession').and.returnValue(true);
    http = TestBed.inject(HttpTestingController);
    const c = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ success: true, commerce: { ref, status: '33', nameCommerce: 'Comercio' },
      navigation: {}, capabilities: { readOnlyInformation: serverReadOnly && profile !== 10 } });
    c.nodoSeleccionado = ref;
    Object.assign(c, { arbolServicio: [{ id: ref, nombre: 'Comercio', nivel: 'entidad', levelType: 4, hijos: [] }],
      cargandoCuentaComercio: false, cargandoDocumentosProspecto: false });
    c['consultarRelacionNodoBff']('documentos');
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true,
      documents: [{ ref: doc, name: 'Comprobante', documentType: '1', status: 'IN_REVIEW' }], internalObservations: 'Nota existente',
      permissions: { reviewDocuments: true, uploadDocuments: true, editInternalObservations: true, sendObservations: true,
        actaConstitutiva: true, selectedCommerceStatus: 33, registerClient: false } });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos/acta-constitutiva`).flush({ success: true, articlesOfIncorporation: 'Texto de Core' });
    return c;
  }
  afterEach(() => {
    for (const req of http.match(() => true)) if (!req.cancelled) req.flush({}, { status: 503, statusText: 'Unavailable' });
    http.verify();
  });
  for (const profile of [11, 12, 13]) for (const origen of ['consulta', '', 'desconocido']) {
    it(`${profile} ${origen || 'sin origen'}: consulta, descarga, acta copiable y ningún método de escritura`, () => {
      const c = setup(profile, origen);
      expect(c.perfilSoloConsulta).toBeTrue(); expect(c.documentacionSoloConsulta).toBeTrue();
      expect(c.mostrarActaConstitutiva).toBeTrue(); expect(c.actaBloqueada).toBeFalse();
      expect(c.textoActa).toBe('Texto de Core'); expect(c.ocultarObservacionesInternas).toBeTrue();
      expect(c.observacionesInternasMesaDigital).toBe('');
      expect(c.puedeEnviarCredenciales).toBeFalse(); expect(c.puedeCapturarLiquidacionConsulta).toBeFalse();
      c.editarDatosNodo(); c.guardarDatosNodo(); c.guardarInformacionActa(); c.guardarRevisionDocumentos();
      c.enviarNotificacionMesaDigital();
      http.expectNone(req => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method));
      const open = spyOn(window, 'open');
      c.verDocumentoProspecto({ numero: 1, nombre: 'Comprobante', obligatorio: true, archivoId: doc });
      expect(open).toHaveBeenCalledWith(`/api/comercios/${ref}/nodos/${ref}/documentos/${doc}/archivo`, '_blank', 'noopener,noreferrer');
      const fixture = TestBed.createComponent(StepDocumentosComponent);
      for (const [key, value] of Object.entries({ mostrarMesaDigital: true, mostrarActaConstitutiva: true,
        actaConstitutiva: c.textoActa, actaSoloLectura: true, soloConsulta: true,
        ocultarObservacionesInternas: c.ocultarObservacionesInternas, mostrarObservacionesConsulta: c.mostrarObservacionesConsultaBff }))
        fixture.componentRef.setInput(key, value);
      fixture.detectChanges();
      const element: HTMLElement = fixture.nativeElement;
      const field = element.querySelector<HTMLTextAreaElement>('#informacion-acta')!;
      expect(field.readOnly).toBeTrue(); expect(field.disabled).toBeFalse(); expect(field.value).toBe('Texto de Core');
      expect(element.textContent).not.toMatch(/Observaciones Internas|Guardar información|Agregar documento|Guardar revisión/);
      fixture.destroy();
    });
  }
  for (const profile of [11, 12]) it(`${profile}: origen dashboard manipulado no supera la capacidad de lectura del BFF`, () => {
    const c = setup(profile, 'dashboard', true);
    expect(c.perfilSoloConsulta).toBeTrue(); expect(c.puedeRevisarDocumentosBff).toBeFalse();
    expect(c.puedeSubirDocumentoBff).toBeFalse(); expect(c.puedeEditarFechaCatalogo).toBeFalse();
  });
  it('Dashboard 11 conserva revisión, carga, notas y acta; no datos generales ni credenciales', () => {
    const c = setup(11, 'dashboard');
    expect(c.perfilSoloConsulta).toBeFalse(); expect(c.puedeRevisarDocumentosBff).toBeTrue();
    expect(c.puedeSubirDocumentoBff).toBeTrue(); expect(c.puedeNotificarBff).toBeTrue();
    expect(c.ocultarObservacionesInternas).toBeFalse(); expect(c.observacionesInternasMesaDigital).toBe('Nota existente');
    expect(c.puedeEditarDatosNodo).toBeFalse(); expect(c.puedeEnviarCredenciales).toBeFalse();
    c.textoActa = 'Acta actualizada'; c.guardarInformacionActa();
    const request = http.expectOne(req => req.method === 'PUT' && req.url.endsWith('/acta-constitutiva'));
    expect(request.request.body).toEqual({ articlesOfIncorporation: 'Acta actualizada' });
    request.flush({}, { status: 502, statusText: 'Unavailable' });
  });
  it('Dashboard 12 oculta notas y bloquea guardado de comentarios sin enviarlas vacías', () => {
    const c = setup(12, 'dashboard');
    expect(c.ocultarObservacionesInternas).toBeTrue(); expect(c.puedeComentarPerfil12).toBeFalse();
    c.guardarRevisionDocumentos(); http.expectNone(req => req.method === 'PUT' || req.method === 'POST');
  });
  it('Dashboard 13 mantiene información en modo consulta', () => {
    const c = setup(13, 'dashboard');
    expect(c.perfilSoloConsulta).toBeTrue(); expect(c.puedeRevisarDocumentosBff).toBeFalse();
    expect(c.puedeSubirDocumentoBff).toBeFalse(); expect(c.puedeNotificarBff).toBeFalse();
  });
  it('búsquedas de cada módulo solicitan referencias por la ruta BFF correspondiente', () => {
    setup(10, 'dashboard');
    const service = TestBed.inject(ConsultaComerciosService);
    for (const modulo of ['consulta', 'dashboard'] as const) {
      service.buscarComercios({}, modulo).subscribe();
      const req = http.expectOne(`/api/comercios/buscar${modulo === 'dashboard' ? '-dashboard' : ''}`);
      expect(req.request.body.origen).toBeUndefined();
      req.flush({ success: true, commerces: [] });
    }
  });
});
