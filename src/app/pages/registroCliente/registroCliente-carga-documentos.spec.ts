import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject, BehaviorSubject } from 'rxjs';
import { RegistroClienteComponent } from './registroCliente.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';
const ref='11111111-1111-4111-8111-111111111111';
describe('Carga administrativa y orden visual de documentos',()=>{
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


 const documento={numero:17,nombre:'CATÁLOGO DE COSTOS',obligatorio:false};
 const archivo=new File(['contenido'],'costos.xlsm');
 function prepararCarga() {
  c.cargandoCuentaComercio=false;c.cargandoDocumentosProspecto=false;
  spyOnProperty(c,'puedeSubirDocumentoBff','get').and.returnValue(true);
  spyOnProperty(c,'documentosDisponiblesParaSubir','get').and.returnValue([documento]);
 }
 for(const outcome of ['success','business','http','exception']) it(`carga ${outcome}: procesamiento real, sin duplicados y modal final`,()=>{
  prepararCarga();const pending=new Subject<any>();
  const service=spyOn((c as any).contextoService,'subirDocumentoNodo');
  const refresh=spyOn(c as any,'consultarDocumentosProspecto');
  if(outcome==='exception') service.and.throwError('fallo síncrono');else service.and.returnValue(pending);
  c.subirDocumentoFaltante({archivo,documento});
  if(outcome!=='exception') {
   expect(c.procesandoRevisionDocumental).toBeTrue();expect(c.subiendoDocumento).toBeTrue();
   c.subirDocumentoFaltante({archivo,documento});expect(service).toHaveBeenCalledTimes(1);
   if(outcome==='http') pending.error({status:502});else {pending.next({success:outcome==='success',uploaded:1});pending.complete();}
  }
  expect(c.procesandoRevisionDocumental).toBeFalse();expect(c.subiendoDocumento).toBeFalse();
  expect(c.modalRegistro.visible).toBeTrue();expect(c.modalRegistro.tipo).toBe(outcome==='success'?'success':'error');
  if(outcome==='success'){expect(c.modalRegistro.titulo).toBe('Documento cargado correctamente');expect(refresh).toHaveBeenCalledTimes(1);}
  else expect(refresh).not.toHaveBeenCalled();
 });
 it('no inicia carga si el formato es inválido',()=>{
  prepararCarga();const service=spyOn((c as any).contextoService,'subirDocumentoNodo');
  c.subirDocumentoFaltante({archivo:new File(['x'],'costos.pdf'),documento});
  expect(service).not.toHaveBeenCalled();expect(c.procesandoRevisionDocumental).toBeFalse();
 });
 for(const failure of [false,true]) it(`mantiene procesamiento durante consulta posterior; fallo=${failure}`,()=>{
  prepararCarga();const upload=new Subject<any>(),read=new Subject<any>();
  spyOn((c as any).contextoService,'subirDocumentoNodo').and.returnValue(upload);
  spyOn(c as any,'consultarDocumentosProspecto').and.callFake(()=>{
   (c as any).consultaDuranteOperacion(()=>read).subscribe({error:()=>{(c as any).mostrarModalRegistro('error','Verificación pendiente','No se pudo consultar');}});
  });
  c.subirDocumentoFaltante({archivo,documento});upload.next({success:true,uploaded:1});upload.complete();
  expect(c.procesandoRevisionDocumental).toBeTrue();
  if(failure)read.error({status:502});else read.complete();
  expect(c.procesandoRevisionDocumental).toBeFalse();expect(c.modalRegistro.tipo).toBe(failure?'error':'success');
 });
 for(const type of ['CAT_COSTOS','17','nombre']) it(`catálogo ${type} al final, estable, sin mutar el origen y con calendario adyacente`,()=>{
  const docs:any[]=[{ref:'costos',name:'CATÁLOGO DE COSTOS',documentType:type==='nombre'?'':type,status:'IN_REVIEW'},
   {ref:'carta',name:'Carta',documentType:'CARTA_LIQUIDACION',status:'APPROVED'},
   {ref:'pld',name:'PLD',documentType:'EV_ADI_PLD',status:'IN_REVIEW'}];
  c.documentosProspecto=docs;
  Object.assign(c,{documentosBffConsultados:true,liquidacionConfirmadaCatalogo:{nodo:`${ref}:${ref}`,tipo:'OTHER_BANK'}});
  const original=JSON.stringify(docs);
  expect(c.documentosOrdenados.map(d=>d.archivoId)).toEqual(['carta','pld','costos']);
  expect(c.documentosProspecto).toBe(docs);expect(JSON.stringify(docs)).toBe(original);
  const f=TestBed.createComponent(StepDocumentosComponent);
  Object.assign(f.componentInstance,{mostrarMesaDigital:true,documentos:c.documentosOrdenados,catalogosConFecha:c.catalogosConFecha,fechasCatalogo:{costos:'02/12/2026'}});
  f.detectChanges();const rows=f.nativeElement.querySelectorAll('.mesa-row');
  expect(rows[rows.length-1].textContent).toContain('CATÁLOGO DE COSTOS');
  expect(rows[rows.length-1].nextElementSibling.textContent).toContain('Fecha de aprobación del Catálogo de Costos');
  expect(rows[rows.length-1].nextElementSibling.querySelector('input').value).toBe('02/12/2026');
  c.nodoSeleccionado='otro';c.documentosProspecto=[docs[2],docs[0],docs[1]];
  expect(c.documentosOrdenados.map(d=>d.archivoId)).toEqual(['pld','carta','costos']);
  f.destroy();
 });
});
