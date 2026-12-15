import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, ActivatedRouteSnapshot, convertToParamMap, provideRouter, Router, RouterStateSnapshot } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject, firstValueFrom, Observable, of } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { SessionTimeoutService } from '../services/session-timeout.service';
import { AuthGuard } from './auth.guard';
import { dashboardPreregistroClientesGuard } from './dashboard-preregistro-clientes.guard';
import { RegistroClienteComponent } from '../pages/registroCliente/registroCliente.component';
import { StepDocumentosComponent } from '../pages/preRegistro/components/documentos/step-documentos.component';

describe('Perfil 12 navegación', () => {
  beforeEach(() => TestBed.configureTestingModule({providers: [provideRouter([]),
    {provide: SessionTimeoutService, useValue: {mostrarModal: () => false}},
    {provide: AuthService, useValue: {validarSesion: () => of({authenticated: true, usuario: {idPerfil: 12, idRol: 3}}),
      hasValidSession: () => true, getSessionValue: (key: string) => key === 'idPerfil' ? 12 : 3}}
  ]}));
  for (const path of ['dashboard_preregistro_clientes', 'registro_cliente', 'registro_afiliacion', 'dashboard', 'consulta_comercios', 'usuarios']) {
    it(`guard padre e hijo: ${path}`, async () => {
      const route = {data: {roles: [2]}, routeConfig: {path}} as unknown as ActivatedRouteSnapshot;
      const guard = TestBed.inject(AuthGuard);
      const expected = ['dashboard_preregistro_clientes', 'registro_cliente', 'registro_afiliacion'].includes(path);
      for (const result of [guard.canActivate(route, {} as RouterStateSnapshot), guard.canActivateChild(route, {} as RouterStateSnapshot)]) {
        const decision = await firstValueFrom(result);
        if (expected) expect(decision).toBeTrue();
        else expect(TestBed.inject(Router).serializeUrl(decision as any)).toBe('/dashboard_preregistro_clientes');
      }
    });
  }
  for (const path of ['dashboard_preregistro_clientes', 'registro_afiliacion']) it(`guard específico admite ${path} sin exigir rol 2`, async () => {
    const result = TestBed.runInInjectionContext(() => dashboardPreregistroClientesGuard({routeConfig:{path}} as any, {} as any));
    expect(await firstValueFrom(result as Observable<unknown>)).toBeTrue();
  });
});

describe('Perfil 12 documentos internos', () => {
  const ref = '11111111-1111-4111-8111-111111111111';
  let c: RegistroClienteComponent, http: HttpTestingController;
  beforeEach(() => {
    const params = new BehaviorSubject(convertToParamMap({ref}));
    TestBed.configureTestingModule({providers:[provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      {provide: ActivatedRoute, useValue:{snapshot:{queryParamMap:params.value},queryParamMap:params}}]});
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'getSessionValue').and.callFake((key: string) => key === 'idPerfil' ? '12' : '3');
    spyOn(auth, 'hasValidSession').and.returnValue(true);
    http = TestBed.inject(HttpTestingController);
    c = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({success:true,commerce:{ref,status:'33',nameCommerce:'Comercio'},navigation:{},capabilities:{}});
    c.nodoSeleccionado = ref;
    Object.assign(c, {actaNodo:`${ref}:${ref}`, actaStatus:33, documentosBffConsultados:true,
      cargandoDocumentosProspecto:false, cargandoCuentaComercio:false, permisosPerfil12:{nodo:`${ref}:${ref}`,upload:true,notes:true,date:true},
      liquidacionConfirmadaCatalogo:{nodo:`${ref}:${ref}`,tipo:'OTHER_BANK'}, revisionPermitidaBff:false});
  });
  afterEach(() => {for (const req of http.match(() => true)) if (!req.cancelled) req.flush({}, {status:503,statusText:'Unavailable'}); http.verify();});
  it('33 permite carga, fecha y notas aunque reviewDocuments sea false', () => {
    expect(c.puedeSubirDocumentoBff).toBeTrue(); expect(c.puedeComentarPerfil12).toBeTrue();
    expect(c.puedeEditarFechaCatalogo).toBeTrue(); expect(c.documentacionSoloConsulta).toBeFalse();
    expect(c.puedeRevisarDocumentosBff).toBeFalse(); expect(c.puedeNotificarBff).toBeFalse();
    expect(c.puedeFinalizarDocumentosBff).toBeFalse(); expect(c.mostrarRegistrarClienteDocumentos).toBeFalse();
    expect(c.puedeEditarDatosNodo).toBeFalse(); expect(c.mostrarEditarDatosNodo).toBeFalse();
    expect(c.puedeEnviarCredenciales).toBeFalse();
    expect(c.documentosDisponiblesParaSubir.map(doc=>doc.numero)).toEqual([17]);
    c.documentosProspecto = [{ref:'catalogo',name:'CATÁLOGO DE COSTOS',documentType:'CAT_COSTOS',status:'IN_REVIEW'} as any];
    expect(c.documentosDisponiblesParaSubir).toEqual([]);
  });
  for (const status of [19,26,30,31,34,35,36]) it(`estatus ${status} solo consulta`, () => {
    (c as any).actaStatus = status;
    expect(c.puedeSubirDocumentoBff).toBeFalse();expect(c.puedeComentarPerfil12).toBeFalse();
    expect(c.puedeEditarFechaCatalogo).toBeFalse();expect(c.documentacionSoloConsulta).toBeTrue();
  });
  for (const scenario of ['node','loading','error','reset']) it(`revoca permisos ante ${scenario}`, () => {
    if (scenario === 'node') c.nodoSeleccionado = 'otra-sucursal';
    if (scenario === 'loading') c.cargandoDocumentosProspecto = true;
    if (scenario === 'error') c.errorDocumentosProspecto = 'Proveedor no disponible';
    if (scenario === 'reset') (c as any).limpiarDetalleBff();
    expect(c.puedeSubirDocumentoBff).toBeFalse();expect(c.puedeComentarPerfil12).toBeFalse();expect(c.puedeEditarFechaCatalogo).toBeFalse();
  });
  it('handlers no aprueban documentos ni guardan información general', () => {
    const doc:any = {archivoId:'doc',numero:17,estatusRevision:'IN_REVIEW'};
    c.documentosProspecto = [{ref:'doc',status:'IN_REVIEW'} as any];
    c.actualizarEstatusDocumento(doc, 'APPROVED');c.guardarDatosNodo();
    expect(c.documentosProspecto[0].status).toBe('IN_REVIEW');
    http.expectNone(req => req.method === 'PUT');
  });
  it('comentarios envía exclusivamente notas, lista vacía y finalizarRevision false', () => {
    spyOn(c as any,'consultarDocumentosProspecto');
    c.observacionesInternasMesaDigital = 'Nota interna'; c.guardarRevisionDocumentos();
    const req = http.expectOne(req => req.method === 'PUT' && req.url.endsWith('/revision'));
    expect(req.request.body).toEqual({documents:[],internalObservations:'Nota interna',finalizarRevision:false});
    req.flush({success:true,statusChanged:false,idStatus:33});
    expect((c as any).consultarDocumentosProspecto).toHaveBeenCalledTimes(1);
    http.expectNone(req => req.method === 'POST');
  });
  it('respuesta tardía de comentarios no actualiza otro nodo', () => {
    const refresh = spyOn(c as any,'consultarDocumentosProspecto');
    c.observacionesInternasMesaDigital = 'Nota'; c.guardarRevisionDocumentos();
    const req = http.expectOne(req => req.method === 'PUT' && req.url.endsWith('/revision'));
    c.nodoSeleccionado = 'otra-sucursal';req.flush({success:true});expect(refresh).not.toHaveBeenCalled();
  });
});

describe('Perfil 12 componente documental renderizado', () => {
  for (const empty of [true,false]) it(`acciones autorizadas con listado vacío=${empty}`, () => {
    TestBed.configureTestingModule({imports:[StepDocumentosComponent]});
    const fixture = TestBed.createComponent(StepDocumentosComponent), c = fixture.componentInstance;
    const doc = {numero:17,nombre:'CATÁLOGO DE COSTOS',obligatorio:false,archivoId:'doc'};
    Object.assign(c,{mostrarMesaDigital:true,accionesRestringidas:true,permitirRevision:false,permitirNotificacion:false,
      permitirComentariosInternos:true,permitirAgregarDocumento:true,notificacionIndependiente:true,
      estadoConsultaDocumentos:empty?'empty':'ready',documentos:empty?[]:[doc],documentosDisponibles:[doc]});
    fixture.detectChanges();
    const element:HTMLElement=fixture.nativeElement;
    expect(element.querySelector('.mesa-switch')).toBeNull();expect(element.querySelector('input[type=email]')).toBeNull();
    const buttons=()=>Array.from(element.querySelectorAll('button'));
    expect(buttons().some(b=>/Notificar|Finalizar|Guardar Borrador|Registrar Cliente/.test(b.textContent||''))).toBeFalse();
    const save=spyOn(c.guardarBorrador,'emit');
    buttons().find(b=>b.textContent?.includes('Guardar comentarios internos'))!.click();expect(save).toHaveBeenCalled();
    buttons().find(b=>b.textContent?.includes('Agregar documento'))!.click();fixture.detectChanges();
    const select=element.querySelector('select')!;
    expect(Array.from(select.options).map(o=>o.value)).toEqual(['0','17']);
    select.value='17';select.dispatchEvent(new Event('change'));fixture.detectChanges();
    expect(element.querySelector('input[type=file]')?.getAttribute('accept')).toContain('.xlsm');
  });
});
