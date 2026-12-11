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
   preparar(tipo);expect(c.catalogosConFecha.length).toBe(1);
   (c as any).actaStatus=36;expect(c.catalogosConFecha).toEqual(['documento']);expect(c.puedeEditarFechaCatalogo).toBeFalse();
  });
 }
 for(const status of ['APPROVED','REJECTED','IN_REVIEW']) it(`fecha visible con catálogo ${status}, edición solo autorizada en 33`,()=>{
  preparar();c.documentosProspecto[0].status=status;
  spyOnProperty(c,'documentacionSoloConsulta','get').and.returnValue(false);
  spyOnProperty(c,'puedeRevisarDocumentosBff','get').and.returnValue(true);
  expect(c.catalogosConFecha).toEqual(['documento']);expect(c.puedeEditarFechaCatalogo).toBeTrue();
  (c as any).actaStatus=36;expect(c.catalogosConFecha).toEqual(['documento']);expect(c.puedeEditarFechaCatalogo).toBeFalse();
 });
 it('no muestra fecha sin documento, ante consulta fallida o evidencia de otro nodo',()=>{
  preparar();c.documentosProspecto=[];expect(c.catalogosConFecha).toEqual([]);
  preparar();(c as any).documentosBffConsultados=false;expect(c.catalogosConFecha).toEqual([]);
  preparar();c.nodoSeleccionado='otro';expect(c.puedeEditarFechaCatalogo).toBeFalse();
 });
 it('ignora modificaciones temporales de la cuenta y el formulario',()=>{
  preparar('NETWORK');(c as any).cuentaNodoActual={dispersionAccount:'OTHER_BANK'};
  expect(c.catalogosConFecha).toEqual(['documento']);expect(c.puedeEditarFechaCatalogo).toBeFalse();
 });
 for (const result of ['success','http','business','unconfirmed']) it(`guarda fecha con overlay y confirmación: ${result}`,()=>{
  preparar();spyOnProperty(c,'documentacionSoloConsulta','get').and.returnValue(false);
  spyOnProperty(c,'puedeRevisarDocumentosBff','get').and.returnValue(true);
  for(const r of http.match(()=>true)) if(!r.cancelled) r.flush({});
  jasmine.clock().install();jasmine.clock().mockDate(new Date(2026,11,3,9,12,34));
  try {
   c.capturarFechaCatalogo({ref:'documento',fecha:'12/10/2026'});
   c.capturarFechaCatalogo({ref:'documento',fecha:'12/10/2026'});
   expect(c.procesandoRevisionDocumental).toBeTrue();expect(c.fechasCatalogo['documento']).toBeUndefined();
   const request=http.expectOne(req=>req.method==='PUT' && req.url.endsWith('/fecha-catalogo'));
   expect(request.request.body).toEqual({costCatalogUploadDate:'2026-10-12T09:12:34'});
   if(result==='http')request.flush({}, {status:502,statusText:'Provider error'});
   else request.flush({success:result!=='business',costCatalogUploadDate:result==='unconfirmed'?null:request.request.body.costCatalogUploadDate});
   expect(c.procesandoRevisionDocumental).toBeFalse();
   expect((c as any).modalRegistro.tipo).toBe(result==='success'?'success':'error');
   if(result==='success') expect(c.fechasCatalogo['documento']).toBe('12/10/2026');
   else expect(c.fechasCatalogo['documento']).toBeUndefined();
   c.nodoSeleccionado='sucursal';expect(c.fechasCatalogo).toEqual({});
   expect((c as any).actaStatus).toBe(33);
  } finally {jasmine.clock().uninstall();}
 });
 it('recupera fecha del proveedor al recargar y no hereda entre nodos',()=>{
  preparar();(c as any).consultarFechaCatalogo();
  http.expectOne(req=>req.url.endsWith('/fecha-catalogo')).flush({success:true,costCatalogUploadDate:'2026-12-02T17:51:00'});
  expect(c.fechasCatalogo['documento']).toBe('02/12/2026');
  c.nodoSeleccionado='sucursal';expect(c.fechasCatalogo).toEqual({});
  c.nodoSeleccionado=ref;(c as any).consultarFechaCatalogo();
  http.expectOne(req=>req.url.endsWith('/fecha-catalogo')).flush({success:true,costCatalogUploadDate:null});
  expect(c.fechasCatalogo['documento']).toBe('');
 });
 it('rechaza fecha imposible sin escribir',()=>{
  preparar();spyOnProperty(c,'documentacionSoloConsulta','get').and.returnValue(false);
  spyOnProperty(c,'puedeRevisarDocumentosBff','get').and.returnValue(true);
  c.capturarFechaCatalogo({ref:'documento',fecha:'31/02/2026'});
  http.expectNone(req=>req.method==='PUT');expect((c as any).modalRegistro.tipo).toBe('error');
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
  input._flatpickr.setDate('12/10/2026',true);expect(input.value).toBe(''); // No confirmada por BFF.
  expect(input._flatpickr.config.dateFormat).toBe('d/m/Y');
  f.componentInstance.cargaPublica=true;f.detectChanges();expect(f.nativeElement.querySelector('#fecha-catalogo-0')).toBeNull();f.destroy();
 });
});
