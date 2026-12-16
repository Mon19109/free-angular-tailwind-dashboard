import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { RegistroClienteComponent } from './registroCliente.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';

describe('Perfil 12 acta de solo lectura', () => {
  const ref = '11111111-1111-4111-8111-111111111111';
  let c: RegistroClienteComponent, http: HttpTestingController;
  beforeEach(() => {
    const params = new BehaviorSubject(convertToParamMap({ ref }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }] });
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'getSessionValue').and.callFake(key => key === 'idPerfil' ? '12' : '2');
    spyOn(auth, 'hasValidSession').and.returnValue(true);
    http = TestBed.inject(HttpTestingController);
    c = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ success: true, commerce: { ref, status: '19', nameCommerce: 'Comercio' }, navigation: {}, capabilities: {} });
    c.nodoSeleccionado = ref;
    Object.assign(c, { actaNodo: `${ref}:${ref}`, actaStatus: 19, actaPermitida: false });
  });
  afterEach(() => {
    for (const req of http.match(() => true)) if (!req.cancelled) req.flush({}, { status: 503, statusText: 'Unavailable' });
    http.verify();
  });
  for (const texto of ['Acta del nodo', '']) it(`consulta sin permiso de escritura: ${texto || 'vacía'}`, () => {
    expect(c.mostrarActaConstitutiva).toBeTrue();
    (c as any).consultarInformacionActa();
    const req = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos/acta-constitutiva`);
    expect(req.request.method).toBe('GET');
    req.flush({ success: true, articlesOfIncorporation: texto });
    expect(c.textoActa).toBe(texto); expect(c.actaBloqueada).toBeFalse();
    c.textoActa = 'Intento de escritura'; c.guardarInformacionActa();
    http.expectNone(req => req.method === 'PUT' || req.method === 'POST');
  });
  it('descarta respuestas tardías y revoca lectura al limpiar el nodo', () => {
    (c as any).consultarInformacionActa();
    const req = http.expectOne(r => r.url.endsWith('/acta-constitutiva'));
    (c as any).limpiarDetalleBff(); c.nodoSeleccionado = 'otra-sucursal';
    req.flush({ success: true, articlesOfIncorporation: 'Del nodo anterior' });
    expect(c.textoActa).toBe(''); expect(c.mostrarActaConstitutiva).toBeFalse();
  });
  it('no presenta error del proveedor como acta vacía confirmada', () => {
    spyOn(c as any, 'mostrarModalRegistro');
    (c as any).consultarInformacionActa();
    http.expectOne(r => r.url.endsWith('/acta-constitutiva')).flush({}, { status: 502, statusText: 'Unavailable' });
    expect(c.actaBloqueada).toBeTrue();
  });
  it('renderiza acta de lectura, oculta etiqueta cliente y guardar, conserva fecha y notas', () => {
    const fixture = TestBed.createComponent(StepDocumentosComponent), child = fixture.componentInstance;
    Object.assign(child, { mostrarMesaDigital: true, mostrarAccionesAdministrativas: true, accionesRestringidas: true,
      mostrarActaConstitutiva: true, actaConstitutiva: '', permitirComentariosInternos: true,
      estadoConsultaDocumentos: 'ready', documentos: [{ numero: 17, archivoId: 'catalogo', nombre: 'Catálogo' }],
      catalogosConFecha: ['catalogo'], permitirEditarFechaCatalogo: true });
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).not.toContain('Observaciones al Cliente');
    expect(element.textContent).toContain('Observaciones Internas');
    expect(element.textContent).not.toContain('Guardar información');
    const acta = element.querySelector<HTMLTextAreaElement>('#informacion-acta')!;
    expect(acta.readOnly).toBeTrue(); expect(acta.value).toBe('');
    expect(acta.placeholder).toBe('');
    child.actaConstitutiva = 'Texto recuperado de Core'; fixture.detectChanges();
    expect(acta.value).toBe('Texto recuperado de Core');
    expect(element.querySelector('app-date-picker')).not.toBeNull();
    child.accionesRestringidas = false; fixture.detectChanges();
    expect(element.textContent).toContain('Observaciones al Cliente');
    expect(element.textContent).toContain('Guardar información'); expect(acta.readOnly).toBeFalse();
  });
});
