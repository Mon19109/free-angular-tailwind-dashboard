import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { RegistroClienteComponent } from './registroCliente.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';
const ref='11111111-1111-4111-8111-111111111111';
describe('Fecha de Catálogo de Costos',()=>{
 let c:RegistroClienteComponent, http:HttpTestingController;
 beforeEach(()=>{
  const params=new BehaviorSubject(convertToParamMap({ref}));
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),{provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:params.value},queryParamMap:params}}]});
  http=TestBed.inject(HttpTestingController);
  c=TestBed.runInInjectionContext(()=>new RegistroClienteComponent());
  http.expectOne(`/api/comercios/${ref}/contexto`).flush({success:true,commerce:{ref,status:'30',nameCommerce:'Comercio'},navigation:{},capabilities:{}});
  c.nodoSeleccionado=ref;
  Object.assign(c,{actaNodo:`${ref}:${ref}`,actaStatus:33,actaPermitida:true});
 });
 afterEach(()=>{for(const req of http.match(()=>true))if(!req.cancelled)req.flush({}, {status:503,statusText:'Unavailable'});http.verify();});

 function preparar(tipo = 'OTHER_BANK', status = 33) {
  Object.assign(c, {actaStatus:status, documentosBffConsultados:true, cargandoDocumentosProspecto:false,
   liquidacionConfirmadaCatalogo:{nodo:`${ref}:${c.nodoSeleccionado}`,tipo}});
  c.documentosProspecto=[{ref:'documento',name:'CATÁLOGO DE COSTOS',documentType:'CAT_COSTOS',status:'IN_REVIEW'} as any];
 }
 for(const tipo of ['OTHER_BANK','OTHER_BANK_AND_NETWORK','NETWORK']) {
  it(`usa liquidación confirmada ${tipo} y estatus 33`,()=>{
   preparar(tipo);expect(c.catalogosConFecha.length).toBe(tipo==='NETWORK'?0:1);
   (c as any).actaStatus=36;expect(c.catalogosConFecha).toEqual([]);
  });
 }
 it('no muestra fecha sin documento, ante consulta fallida o evidencia de otro nodo',()=>{
  preparar();c.documentosProspecto=[];expect(c.catalogosConFecha).toEqual([]);
  preparar();(c as any).documentosBffConsultados=false;expect(c.catalogosConFecha).toEqual([]);
  preparar();c.nodoSeleccionado='otro';expect(c.catalogosConFecha).toEqual([]);
 });
 it('ignora modificaciones temporales de la cuenta y el formulario',()=>{
  preparar('NETWORK');(c as any).cuentaNodoActual={dispersionAccount:'OTHER_BANK'};
  expect(c.catalogosConFecha).toEqual([]);
 });
 it('captura y modifica fechas por documento y nodo sin solicitudes ni cambios de estatus',()=>{
  preparar();spyOnProperty(c,'documentacionSoloConsulta','get').and.returnValue(false);
  spyOnProperty(c,'puedeRevisarDocumentosBff','get').and.returnValue(true);
  // Terminar solicitudes iniciales antes de observar la captura puramente local.
  for(const r of http.match(()=>true)) if(!r.cancelled) r.flush({});
  expect(c.fechasCatalogo).toEqual({});
  c.capturarFechaCatalogo({ref:'documento',fecha:'12/10/2026'});
  c.capturarFechaCatalogo({ref:'documento',fecha:'13/10/2026'});
  expect(c.fechasCatalogo['documento']).toBe('13/10/2026');
  c.nodoSeleccionado='sucursal';expect(c.fechasCatalogo).toEqual({});
  c.nodoSeleccionado=ref;expect(c.fechasCatalogo['documento']).toBe('13/10/2026');
  expect(c.fechasCatalogo['otro-documento']).toBeUndefined();
  expect((c as any).actaStatus).toBe(33);http.expectNone(()=>true);
 });
 it('una carga XLSM fallida no agrega el documento ni muestra calendario ni cambia estatus',()=>{
  preparar();c.documentosProspecto=[];c.cargandoCuentaComercio=false;
  const documento={numero:17,nombre:'CATÁLOGO DE COSTOS',obligatorio:false};
  spyOnProperty(c,'puedeSubirDocumentoBff','get').and.returnValue(true);
  spyOnProperty(c,'documentosDisponiblesParaSubir','get').and.returnValue([documento]);
  c.subirDocumentoFaltante({archivo:new File(['contenido'],'catalogo.xlsm'),documento});
  const r=http.expectOne(req=>req.method==='POST' && req.url.endsWith('/documentos'));
  r.flush({}, {status:502,statusText:'Provider error'});
  expect(c.catalogosConFecha).toEqual([]);expect(c.documentosProspecto).toEqual([]);
  expect((c as any).actaStatus).toBe(33);http.expectNone(req=>req.method==='PUT');
 });
 it('respeta consulta sin permiso de edición',()=>{
  preparar();spyOnProperty(c,'documentacionSoloConsulta','get').and.returnValue(true);
  c.capturarFechaCatalogo({ref:'documento',fecha:'12/10/2026'});expect(c.fechasCatalogo).toEqual({});
 });
 it('muestra calendario vacío bajo documento existente, formato español y nunca en público',()=>{
  preparar();const f=TestBed.createComponent(StepDocumentosComponent);
  Object.assign(f.componentInstance,{mostrarMesaDigital:true,documentos:c.documentosVisibles,catalogosConFecha:c.catalogosConFecha});
  f.detectChanges();const input=f.nativeElement.querySelector('#fecha-catalogo-0');
  expect(input).not.toBeNull();expect(input.value).toBe('');
  input._flatpickr.setDate('12/10/2026',true);expect(input.value).toBe('12/10/2026');
  expect(input._flatpickr.config.dateFormat).toBe('d/m/Y');
  f.componentInstance.cargaPublica=true;f.detectChanges();expect(f.nativeElement.querySelector('#fecha-catalogo-0')).toBeNull();f.destroy();
 });
});
