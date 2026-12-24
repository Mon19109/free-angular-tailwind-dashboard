import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting,HttpTestingController} from '@angular/common/http/testing';
import {ActivatedRoute,convertToParamMap,provideRouter} from '@angular/router';
import {BehaviorSubject} from 'rxjs';
import {AuthService} from '../../services/auth.service';
import {RegistroClienteComponent} from './registroCliente.component';
import {StepDocumentosComponent} from '../preRegistro/components/documentos/step-documentos.component';

describe('Perfil 11 operaciones documentales',()=>{
 const ref='11111111-1111-4111-8111-111111111111';let c:RegistroClienteComponent,http:HttpTestingController;
 beforeEach(()=>{
  const params=new BehaviorSubject(convertToParamMap({ref, origen:'dashboard'}));
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),
   {provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:params.value},queryParamMap:params}}]});
  const auth=TestBed.inject(AuthService);spyOn(auth,'getSessionValue').and.callFake(key=>key==='idPerfil'?'11':'3');
  spyOn(auth,'hasValidSession').and.returnValue(true);http=TestBed.inject(HttpTestingController);
  c=TestBed.runInInjectionContext(()=>new RegistroClienteComponent());
  http.expectOne(`/api/comercios/${ref}/contexto`).flush({success:true,commerce:{ref,status:'33',nameCommerce:'Comercio'},navigation:{},capabilities:{}});
  c.nodoSeleccionado=ref;Object.assign(c,{actaNodo:`${ref}:${ref}`,actaStatus:33,actaPermitida:true,documentosBffConsultados:true,
   revisionPermitidaBff:true,notificacionPermitidaBff:true,cargandoDocumentosProspecto:false,cargandoCuentaComercio:false,
   liquidacionConfirmadaCatalogo:{nodo:`${ref}:${ref}`,tipo:'OTHER_BANK'}});
 });
 afterEach(()=>{for(const r of http.match(()=>true))if(!r.cancelled)r.flush({}, {status:503,statusText:'Unavailable'});http.verify();});
 for(const status of [19,26,30,31,33,34,35,36]) it(`documentos habilitados y administración bloqueada en ${status}`,()=>{
  (c as any).actaStatus=status;
  expect(c.documentacionSoloConsulta).toBeFalse();expect(c.puedeRevisarDocumentosBff).toBeTrue();
  expect(c.puedeSubirDocumentoBff).toBeTrue();expect(c.puedeNotificarBff).toBeTrue();expect(c.mostrarActaConstitutiva).toBeTrue();
  expect(c.puedeEditarDatosNodo).toBeFalse();expect(c.mostrarEditarDatosNodo).toBeFalse();expect(c.puedeEditarFechaCatalogo).toBeFalse();
  expect(c.mostrarRegistrarClienteDocumentos).toBeFalse();expect(c.puedeEnviarCredenciales).toBeFalse();expect(c.puedeCapturarLiquidacionConsulta).toBeFalse();
 });
 for(const outcome of ['existing','empty','error','invalid']) it(`acta ${outcome}: sin popup automático y guardado solo con lectura confirmada`,()=>{
  const modal=spyOn(c as any,'mostrarModalRegistro');(c as any).consultarInformacionActa();(c as any).consultarInformacionActa();
  const req=http.expectOne(r=>r.url.endsWith('/acta-constitutiva'));
  if(outcome==='error')req.flush({}, {status:502,statusText:'Provider error'});
  else req.flush(outcome==='invalid'?{success:false}:{success:true,articlesOfIncorporation:outcome==='empty'?'':'Acta original'});
  expect(modal).not.toHaveBeenCalled();expect(c.actaBloqueada).toBe(['error','invalid'].includes(outcome));
  if(['error','invalid'].includes(outcome)){
   expect(c.mensajeConsultaActa11).toContain('acta constitutiva');c.textoActa='No sobrescribir';c.guardarInformacionActa();http.expectNone(r=>r.method==='PUT');
   c.reintentarConsultaActa11();http.expectOne(r=>r.url.endsWith('/acta-constitutiva')).flush({success:true,articlesOfIncorporation:'Acta recuperada'});
   expect(c.textoActa).toBe('Acta recuperada');expect(c.actaBloqueada).toBeFalse();expect(c.mensajeConsultaActa11).toBe('');
  }else expect(c.textoActa).toBe(outcome==='empty'?'':'Acta original');
 });
 it('guardar acta explícitamente conserva el popup de resultado',()=>{
  (c as any).consultarInformacionActa();http.expectOne(r=>r.url.endsWith('/acta-constitutiva')).flush({success:true,articlesOfIncorporation:''});
  const modal=spyOn(c as any,'mostrarModalRegistro');c.textoActa='Texto nuevo';c.guardarInformacionActa();
  const req=http.expectOne(r=>r.method==='PUT'&&r.url.endsWith('/acta-constitutiva'));expect(req.request.body).toEqual({articlesOfIncorporation:'Texto nuevo'});
  req.flush({success:true,informationSaved:true,statusChanged:false,idStatus:33});expect(modal).toHaveBeenCalled();
 });
 it('no copia respuesta ni error del acta a otro nodo',()=>{
  (c as any).consultarInformacionActa();const req=http.expectOne(r=>r.url.endsWith('/acta-constitutiva'));
  c.nodoSeleccionado='otra';req.flush({}, {status:502,statusText:'Provider error'});
  expect(c.mensajeConsultaActa11).toBe('');expect(c.textoActa).toBe('');expect(c.mostrarActaConstitutiva).toBeFalse();expect(c.actaBloqueada).toBeTrue();
 });
 it('limpieza de nodo revoca todos los permisos documentales anteriores',()=>{
  (c as any).limpiarDetalleBff();expect(c.puedeRevisarDocumentosBff).toBeFalse();expect(c.puedeNotificarBff).toBeFalse();
  expect(c.puedeSubirDocumentoBff).toBeFalse();expect(c.mostrarActaConstitutiva).toBeFalse();
 });
 it('permite aprobación y borrador sin notificación implícita',()=>{
  c.documentosProspecto=[{ref:'doc',status:'IN_REVIEW'} as any];const doc:any={archivoId:'doc'};
  c.actualizarEstatusDocumento(doc,'APPROVED');expect(c.documentosProspecto[0].status).toBe('APPROVED');
  c.observacionesInternasMesaDigital='Nota';c.guardarRevisionDocumentos();
  const req=http.expectOne(r=>r.method==='PUT'&&r.url.endsWith('/revision'));
  expect(req.request.body.documents).toEqual([{ref:'doc',status:'APPROVED'}]);expect(req.request.body.internalObservations).toBe('Nota');
  http.expectNone(r=>r.url.endsWith('/observaciones'));req.flush({}, {status:502,statusText:'Provider error'});
 });
 it('activa cierre MD solo con progreso confirmado del árbol y nodo validado',()=>{
  (c as any).actaStatus=35;spyOn(c as any,'documentosNodoValidados').and.returnValue(true);
  c.progresoMD={canRegister:false,nextRef:null,nodes:[]} as any;expect(c.accionRevisionMD).toBeNull();
  c.progresoMD!.canRegister=true;expect(c.accionRevisionMD).toBe('Registrar');
  c.continuarRevisionMD();const req=http.expectOne(r=>r.method==='POST'&&r.url.endsWith('/documentos/registrar'));
  req.flush({}, {status:409,statusText:'Pending documents'});expect((c as any).actaStatus).toBe(35);
 });
});
describe('Perfil 11 interfaz documental compartida',()=>{
 it('muestra acciones documentales, reintento discreto y etiqueta Finalizar revisión',()=>{
  TestBed.configureTestingModule({imports:[StepDocumentosComponent]});const f=TestBed.createComponent(StepDocumentosComponent);
  Object.assign(f.componentInstance,{mostrarMesaDigital:true,mostrarActaConstitutiva:true,guardandoActa:true,
   mensajeConsultaActa:'No fue posible consultar el acta',permitirAgregarDocumento:true,documentosDisponibles:[{numero:1,nombre:'INE'}],
   flujoRevisionMD:true,accionRevisionMD:'Registrar',cierreDocumental:true});f.detectChanges();
  const el:HTMLElement=f.nativeElement;expect(el.textContent).toContain('Finalizar revisión');expect(el.textContent).toContain('Enviar Notificación');
  expect(el.textContent).toContain('Guardar Borrador');expect(el.querySelector('input[type=email]')).not.toBeNull();
  const retry=spyOn(f.componentInstance.reintentarConsultaActa,'emit');
  Array.from(el.querySelectorAll('button')).find(b=>b.textContent?.includes('Reintentar consulta'))!.click();expect(retry).toHaveBeenCalled();
  expect(Array.from(el.querySelectorAll('button')).find(b=>b.textContent?.includes('Guardar información'))!.disabled).toBeTrue();
 });
});
