import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { RegistroClienteComponent } from './registroCliente.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';

describe('Perfil 12: carga y reemplazo exclusivo del catálogo', () => {
  const ref = '11111111-1111-4111-8111-111111111111';
  const newer = '22222222-2222-4222-8222-222222222222';
  let c: RegistroClienteComponent, http: HttpTestingController;
  const file = () => new File(['fixture'], 'costos.xlsm', { type: 'application/vnd.ms-excel.sheet.macroEnabled.12' });
  beforeEach(() => {
    const params = new BehaviorSubject(convertToParamMap({ ref, origen: 'dashboard' }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }] });
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'getSessionValue').and.callFake(key => key === 'idPerfil' ? '12' : '3');
    spyOn(auth, 'hasValidSession').and.returnValue(true);
    http = TestBed.inject(HttpTestingController);
    c = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ success: true, commerce: { ref, status: '19', nameCommerce: 'Comercio' }, navigation: {}, capabilities: {} });
    c.nodoSeleccionado = ref;
    Object.assign(c, { actaNodo: `${ref}:${ref}`, actaStatus: 19, documentosBffConsultados: true,
      arbolServicio: [{ id: ref, nombre: 'Comercio', nivel: 'entidad', levelType: 4, hijos: [] }],
      cargandoDocumentosProspecto: false, cargandoCuentaComercio: false,
      permisosPerfil12: { nodo: `${ref}:${ref}`, upload: true, date: true } });
  });
  afterEach(() => {
    for (const req of http.match(() => true)) if (!req.cancelled) req.flush({}, { status: 503, statusText: 'Unavailable' });
    http.verify();
  });
  for (const approved of [false, true]) it(`carga con catálogo aprobado=${approved} y vuelve a consultar el archivo`, () => {
    c.documentosProspecto = approved ? [{ ref, documentType: 'CAT_COSTOS', name: 'CATÁLOGO DE COSTOS', status: 'APPROVED' }] : [];
    const document = c.documentosOrdenados.find(doc => doc.numero === 17)!;
    expect(document).toBeDefined(); expect(c.puedeSubirDocumentoBff).toBeTrue();
    c.subirDocumentoFaltante({ archivo: file(), documento: document });
    const upload = http.expectOne(req => req.method === 'POST');
    expect(upload.request.url).toBe(`/api/comercios/${ref}/nodos/${ref}/documentos`);
    expect(upload.request.body.get('documentos')).toBe(JSON.stringify([{ numeroDocumento: 17 }]));
    upload.flush({ success: true, uploaded: 1 });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true,
      documents: [{ ref: newer, documentType: 'CAT_COSTOS', name: 'CATÁLOGO DE COSTOS', status: 'APPROVED' }],
      permissions: { uploadCostCatalog: true, selectedCommerceStatus: 19, editCostCatalogDate: true } });
    expect(c.documentosProspecto[0]['ref']).toBe(newer);
    http.expectNone(req => req.method === 'PUT' || req.method === 'POST');
  });
  it('invocar el método para otro documento no envía carga', () => {
    c.subirDocumentoFaltante({ archivo: file(), documento: c.documentos.find(doc => doc.numero === 1)! });
    http.expectNone(req => req.method === 'POST');
  });
  it('consulta o estatus ajeno conserva el bloqueo de carga', () => {
    Object.assign(c, { actaStatus: 33 });
    c.subirDocumentoFaltante({ archivo: file(), documento: c.documentos.find(doc => doc.numero === 17)! });
    expect(c.puedeSubirDocumentoBff).toBeFalse(); http.expectNone(req => req.method === 'POST');
  });
  it('fila aprobada conserva Ver y ofrece Actualizar, sin Agregar documento', () => {
    const fixture = TestBed.createComponent(StepDocumentosComponent);
    const child = fixture.componentInstance;
    child.mostrarMesaDigital = true; child.accionesRestringidas = true; child.permitirCargaCatalogo = true;
    child.documentos = [{ numero: 17, nombre: 'Catálogo', obligatorio: true, archivoId: ref, estatusRevision: 'APPROVED' },
      { numero: 1, nombre: 'Otro', obligatorio: true, archivoId: newer }];
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).toContain('Actualizar archivo'); expect(element.textContent).toContain('Ver');
    expect(element.textContent).not.toContain('Agregar documento');
    expect(element.querySelectorAll('input[type=file]').length).toBe(1);
    const emit = spyOn(child.subirDocumento, 'emit');
    const input = document.createElement('input'); Object.defineProperty(input, 'files', { value: [file()] });
    const event = new Event('change'); Object.defineProperty(event, 'target', { value: input });
    child.cargarCatalogo(event, child.documentos[1]); expect(emit).not.toHaveBeenCalled();
    child.cargarCatalogo(event, child.documentos[0]); expect(emit).toHaveBeenCalledTimes(1);
    child.permitirCargaCatalogo = false; fixture.detectChanges();
    expect(element.textContent).not.toContain('Actualizar archivo'); fixture.destroy();
  });
});
