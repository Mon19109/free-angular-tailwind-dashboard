import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpHeaders, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { archivoAdicionalValido, DOCUMENTOS_ADICIONALES, FORMATOS_CATALOGO_COSTOS } from './documentos-adicionales';
import { StepDocumentosComponent } from '../../pages/preRegistro/components/documentos/step-documentos.component';
import { RegistroClienteComponent } from '../../pages/registroCliente/registroCliente.component';
import { RegistroProspectoClienteComponent } from '../../pages/registroProspectoCliente/registroProspectoCliente.component';
import { AuthService } from '../../services/auth.service';
import { SeguimientoProspectoService } from '../../services/seguimiento-prospecto.service';

const catalogo = { numero: 17, nombre: 'CATÁLOGO DE COSTOS', obligatorio: false };
const ref = '11111111-1111-4111-8111-111111111111';
const nuevo = '22222222-2222-4222-8222-222222222222';
const excel = (extension: string, mime: string, bytes = new Uint8Array([80, 75, 3, 4])) =>
  new File([bytes], `costos.${extension}`, { type: mime });

describe('Catálogo Excel: validación y selectores', () => {
  for (const formato of FORMATOS_CATALOGO_COSTOS) {
    it(`acepta ${formato.extension} con extensión/MIME mixtos o MIME ausente`, () => {
      expect(archivoAdicionalValido(excel(formato.extension.toUpperCase(), formato.mime.toUpperCase()), 17)).toBeTrue();
      expect(archivoAdicionalValido(excel(formato.extension, ''), 17)).toBeTrue();
    });
    for (const numero of [1, 16, 18]) it(`rechaza ${formato.extension} para documento ${numero}`, () => {
      expect(archivoAdicionalValido(excel(formato.extension, formato.mime), numero)).toBeFalse();
    });
    it(`rechaza ${formato.extension} vacío, mayor de 10 MB o con MIME incompatible`, () => {
      expect(archivoAdicionalValido(excel(formato.extension, formato.mime, new Uint8Array()), 17)).toBeFalse();
      expect(archivoAdicionalValido(excel(formato.extension, formato.mime, new Uint8Array(10 * 1024 * 1024 + 1)), 17)).toBeFalse();
      expect(archivoAdicionalValido(excel(formato.extension, 'application/pdf'), 17)).toBeFalse();
      const other = FORMATOS_CATALOGO_COSTOS.find(item => item.extension !== formato.extension)!;
      expect(archivoAdicionalValido(excel(formato.extension, other.mime), 17)).toBeFalse();
    });
  }
  it('selectores de adicional, fila perfil 12 y general ofrecen ambos formatos', () => {
    const fixture = TestBed.createComponent(StepDocumentosComponent), c = fixture.componentInstance;
    c.documentosDisponibles = DOCUMENTOS_ADICIONALES; c.tipoDocumentoNuevo = 17;
    expect(c.ayudaDocumentoNuevo).toBe('Formato XLSM o XLSX.');
    for (const formato of FORMATOS_CATALOGO_COSTOS) {
      expect(c.formatosDocumentoNuevo).toContain(`.${formato.extension}`);
      expect(c.formatosDocumentoNuevo).toContain(formato.mime);
      expect(c.formatosArchivo(catalogo)).toContain(`.${formato.extension}`);
    }
    c.mostrarMesaDigital = true; c.permitirCargaCatalogo = true; c.accionesRestringidas = true;
    c.documentos = [{ ...catalogo, archivoId: ref, estatusRevision: 'APPROVED' }];
    c.mensajeCargaDocumento = 'Documento subido correctamente.'; fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('input[type=file]')?.getAttribute('accept')).toBe('.xlsm,.xlsx');
    expect(element.textContent).toContain('Actualizar archivo');
    expect(element.textContent).not.toContain('Documento subido correctamente.');
    expect(element.textContent).not.toContain('Agregar documento'); fixture.destroy();
  });
});

describe('Catálogo Excel: perfil 12', () => {
  let c: RegistroClienteComponent, http: HttpTestingController;
  beforeEach(() => {
    const params = new BehaviorSubject(convertToParamMap({ ref, origen: 'dashboard' }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }] });
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'getSessionValue').and.callFake(key => key === 'idPerfil' ? '12' : '3');
    spyOn(auth, 'hasValidSession').and.returnValue(true);
    http = TestBed.inject(HttpTestingController);
    c = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ success: true, commerce: { ref, status: '19' }, navigation: {}, capabilities: {} });
    c.nodoSeleccionado = ref;
    Object.assign(c, { actaNodo: `${ref}:${ref}`, actaStatus: 19, documentosBffConsultados: true,
      arbolServicio: [{ id: ref, nombre: 'Entidad', nivel: 'entidad', levelType: 4, hijos: [] }],
      cargandoCuentaComercio: false, cargandoDocumentosProspecto: false,
      permisosPerfil12: { nodo: `${ref}:${ref}`, upload: true, date: true } });
    c.documentosProspecto = [{ ref, documentType: 'CAT_COSTOS', name: catalogo.nombre, status: 'APPROVED' }];
  });
  afterEach(() => { for (const req of http.match(() => true)) if (!req.cancelled) req.flush({}, { status: 503, statusText: 'Unavailable' }); http.verify(); });
  for (const formato of FORMATOS_CATALOGO_COSTOS) it(`reemplaza ${formato.extension}, refresca y conserva una sola fila`, () => {
    const file = excel(formato.extension, formato.mime);
    c.subirDocumentoFaltante({ archivo: file, documento: catalogo });
    const upload = http.expectOne(req => req.method === 'POST');
    expect(upload.request.body.get('files').name).toBe(file.name);
    expect(upload.request.body.get('documentos')).toBe(JSON.stringify([{ numeroDocumento: 17 }]));
    upload.flush({ success: true, uploaded: 1 });
    http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({ success: true,
      documents: [{ ref: nuevo, documentType: 'CAT_COSTOS', name: catalogo.nombre, status: 'APPROVED' }],
      permissions: { uploadCostCatalog: true, selectedCommerceStatus: 19 } });
    for (const req of http.match(request => request.url.endsWith('/acta-constitutiva')))
      req.flush({ success: true, articlesOfIncorporation: '' });
    for (const req of http.match(request => request.url.endsWith('/fecha-catalogo')))
      req.flush({ success: true, costCatalogUploadDate: null });
    expect(c.documentosOrdenados.filter(doc => doc.numero === 17).length).toBe(1);
    expect(c.modalRegistro.visible).toBeTrue();
    http.expectNone(req => ['POST', 'PUT'].includes(req.method));
    const open = spyOn(window, 'open');
    c.verDocumentoProspecto({ ...catalogo, archivoId: nuevo });
    expect(open).toHaveBeenCalledWith(`/api/comercios/${ref}/nodos/${ref}/documentos/${nuevo}/archivo`, '_blank', 'noopener,noreferrer');
  });
});

describe('Catálogo Excel: seguimiento público', () => {
  let c: RegistroProspectoClienteComponent, api: jasmine.SpyObj<SeguimientoProspectoService>;
  beforeEach(() => {
    api = jasmine.createSpyObj('seguimiento', ['subirDocumentoNodo', 'consultarDocumentos', 'descargarCatalogoNodo']);
    api.subirDocumentoNodo.and.returnValue(of({ success: true }));
    api.consultarDocumentos.and.returnValue(of({ success: true, documents: [] }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), { provide: ActivatedRoute, useValue: {} },
      { provide: SeguimientoProspectoService, useValue: api }] });
    c = TestBed.runInInjectionContext(() => new RegistroProspectoClienteComponent());
    Object.assign(c, { enlaceAutorizado: true, nodoSeleccionado: ref,
      arbol: [{ id: ref, nombre: 'Entidad', nivel: 'entidad', levelType: 4, hijos: [] }] });
  });
  for (const formato of FORMATOS_CATALOGO_COSTOS) {
    it(`carga ${formato.extension} con firma ZIP`, async () => {
      const archivo = excel(formato.extension, formato.mime);
      await c.subirDocumentoPublico({ archivo, documento: catalogo });
      expect(api.subirDocumentoNodo).toHaveBeenCalledWith(ref, 17, archivo);
    });
    it(`rechaza ${formato.extension} sin firma ZIP`, async () => {
      await c.subirDocumentoPublico({ archivo: excel(formato.extension, formato.mime, new Uint8Array([1, 2, 3])), documento: catalogo });
      expect(api.subirDocumentoNodo).not.toHaveBeenCalled(); expect(c.mensajeDocumentoPublico).toContain('XLSM o XLSX');
    });
    it(`descarga ${formato.extension} conservando Content-Type y nombre UTF-8 del BFF`, fakeAsync(() => {
      const blob = new Blob(['file'], { type: formato.mime });
      const nombre = `Tarifas México.${formato.extension}`;
      api.descargarCatalogoNodo.and.returnValue(of(new HttpResponse({ body: blob,
        headers: new HttpHeaders({ 'Content-Type': formato.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nombre)}` }) })));
      spyOn(URL, 'createObjectURL').and.returnValue('blob:test'); spyOn(URL, 'revokeObjectURL');
      let downloaded = '';
      spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function(this: HTMLAnchorElement) { downloaded = this.download; });
      c.verDocumentoProspecto({ ...catalogo, archivoId: nuevo });
      expect(downloaded).toBe(nombre); expect(URL.createObjectURL).toHaveBeenCalledWith(blob); tick(60000);
    }));
  }
});
