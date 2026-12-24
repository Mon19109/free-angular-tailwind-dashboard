import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { RegistroClienteComponent } from './registroCliente.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';

describe('Catálogo de Costos por perfil', () => {
  const ref = '11111111-1111-4111-8111-111111111111';
  let c: RegistroClienteComponent, http: HttpTestingController, perfil: number;
  beforeEach(() => {
    perfil = 10;
    const params = new BehaviorSubject(convertToParamMap({ ref, origen: 'dashboard' }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }] });
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'getSessionValue').and.callFake(key => key === 'idPerfil' ? String(perfil) : '2');
    spyOn(auth, 'getUserData').and.returnValue({ idRol: 2 });
    spyOn(auth, 'hasValidSession').and.returnValue(true);
    http = TestBed.inject(HttpTestingController);
    c = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ success: true, commerce: { ref, status: '19', nameCommerce: 'Comercio' }, navigation: {}, capabilities: {} });
    c.nodoSeleccionado = ref;
    Object.assign(c, { actaNodo: `${ref}:${ref}`, actaStatus: 19, documentosBffConsultados: true,
      revisionPermitidaBff: true, cargandoDocumentosProspecto: false, cargandoCuentaComercio: false,
      liquidacionConfirmadaCatalogo: { nodo: `${ref}:${ref}`, tipo: 'OTHER_BANK' },
      permisosPerfil12: { nodo: `${ref}:${ref}`, upload: true, date: true },
      documentosConfirmadosBffPorNodo: { [ref]: { legal: 'APPROVED', catalogo: 'IN_REVIEW' } } });
    c.documentosProspecto = [{ ref: 'legal', status: 'APPROVED', name: 'Acta' },
      { ref: 'catalogo', status: 'IN_REVIEW', documentType: 'CAT_COSTOS', name: 'CATÁLOGO DE COSTOS' }] as any;
  });
  afterEach(() => {
    for (const req of http.match(() => true)) if (!req.cancelled) req.flush({}, { status: 503, statusText: 'Unavailable' });
    http.verify();
  });
  it('perfil 10 consulta catálogo y fecha sin permitir su edición ni aprobación', () => {
    expect(c.catalogosConFecha).toEqual(['catalogo']);
    expect(c.puedeEditarFechaCatalogo).toBeFalse();
    c.capturarFechaCatalogo({ ref: 'catalogo', fecha: '2026-12-01' });
    c.actualizarEstatusDocumento({ archivoId: 'catalogo' } as any, 'APPROVED');
    expect(c.documentosProspecto[1].status).toBe('IN_REVIEW');
    http.expectNone(req => req.method === 'PUT');
    (c as any).consultarFechaCatalogo();
    http.expectOne(req => req.url.endsWith('/fecha-catalogo')).flush({ success: true, costCatalogUploadDate: '2026-12-02T17:51:00' });
    expect(c.fechasCatalogo['catalogo']).toBeTruthy();
  });
  it('perfil 10 no exige catálogo ni fecha; mantiene otros pendientes', () => {
    expect(c.mostrarCatalogoCostosPendiente).toBeFalse();
    expect(c.documentosNodoValidados(ref)).toBeTrue();
    c.documentosProspecto.pop();
    expect(c.documentosDisponiblesParaSubir.some(doc => doc.numero === 17)).toBeFalse();
    expect(c.estadoPaso('documentos')).toBe('Completado');
    c.documentosProspecto[0].status = 'IN_REVIEW';
    expect(c.documentosNodoValidados(ref)).toBeFalse();
  });
  it('perfil 10 excluye el catálogo del payload de revisión', () => {
    c.guardarRevisionDocumentos();
    const req = http.expectOne(req => req.method === 'PUT' && req.url.endsWith('/revision'));
    expect(req.request.body.documents).toEqual([{ ref: 'legal', status: 'APPROVED' }]);
    req.flush({}, { status: 502, statusText: 'Unavailable' });
  });
  it('perfil 12 conserva aviso, carga y fecha en 19 sin credenciales', () => {
    perfil = 12; c.documentosProspecto = [];
    expect(c.mostrarCatalogoCostosPendiente).toBeTrue();
    expect(c.documentosDisponiblesParaSubir.map(doc => doc.numero)).toEqual([17]);
    expect(c.puedeEditarFechaCatalogo).toBeTrue();
    expect(c.puedeSubirDocumentoBff).toBeTrue();
    expect(c.puedeEnviarCredenciales).toBeFalse();
    (c as any).actaStatus = 33;
    expect(c.puedeEditarFechaCatalogo).toBeFalse();
    expect(c.puedeSubirDocumentoBff).toBeFalse();
  });
  it('componente hijo bloquea solo catálogo y conserva su comportamiento predeterminado', () => {
    const child = new StepDocumentosComponent();
    const doc: any = { numero: 101, archivoId: 'catalogo', estatusRevision: 'IN_REVIEW' };
    child.documentos = [doc]; child.catalogosConFecha = ['catalogo']; child.catalogoSoloConsulta = true;
    child.mostrarAccionesAdministrativas = true; child.permitirRevision = true;
    const emit = spyOn(child.validarArchivo, 'emit');
    child.validarDocumento(doc, 'cumple');
    expect(emit).not.toHaveBeenCalled(); expect(child.documentosSinValidar).toBe(0);
    child.catalogoSoloConsulta = false;
    child.validarDocumento(doc, 'cumple'); expect(emit).toHaveBeenCalled();
  });
});
