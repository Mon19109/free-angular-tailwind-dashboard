import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { RegistroClienteComponent } from './registroCliente.component';
const root='11111111-1111-4111-8111-111111111111';
const child='22222222-2222-4222-8222-222222222222';
const network='33333333-3333-4333-8333-333333333333';
describe('Revisión bancaria 33: progreso autorizado por nodo',()=>{
 let c:any, api:any;
 const progress=(ref=root,next:string|null=child,last=false)=>({rootStatus:33,selectedApproved:true,selectedIsLast:last,nextRef:next,canRegister:last,
  nodes:[{ref:root,name:'Padre',pending:[],requiresBankReview:true},{ref:child,name:'Sucursal bancaria',pending:[],requiresBankReview:true},{ref:network,name:'Sucursal NETWORK',pending:[],requiresBankReview:false}]});
 beforeEach(()=>{
  const params=new BehaviorSubject(convertToParamMap({ref:root}));
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),{provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:params.value},queryParamMap:params}}]});
  c=TestBed.runInInjectionContext(()=>new RegistroClienteComponent());
  const context={success:true,commerce:{ref:root,status:'33',nameCommerce:'Padre'},navigation:{},capabilities:{}};
  TestBed.inject(HttpTestingController).expectOne(`/api/comercios/${root}/contexto`).flush(context);
  Object.assign(c,{nodoSeleccionado:root,actaNodo:`${root}:${root}`,actaStatus:33,revisionPermitidaBff:true,
    documentosProspecto:[{ref:'doc',status:'APPROVED'}],progresoMD:progress(),cargandoDocumentosProspecto:false});
  c.arbolServicio=[{id:root,nombre:'Padre',nivel:'entidad',hijos:[{id:child,nombre:'Bancaria',nivel:'sucursal',hijos:[{id:'box',nombre:'Caja',nivel:'caja'}]},
    {id:network,nombre:'NETWORK',nivel:'sucursal'}]}];
  spyOnProperty(c,'puedeVerRevisionDocumental','get').and.returnValue(true);
  spyOnProperty(c,'esPerfilConsulta11','get').and.returnValue(false);
  spyOn(c,'consultarCuentaComercio');spyOn(c,'consultarResultadoSiprelad');spyOn(c,'consultarDocumentosProspecto');
  api=c.contextoService;spyOn(api,'consultarContexto').and.returnValue(of(context));
 });
 afterEach(()=>TestBed.inject(HttpTestingController).verify());
 it('último bancario confirmado por BFF, aunque la última sucursal física sea NETWORK',()=>{
  c.nodoSeleccionado=child;c.actaNodo=`${root}:${child}`;c.progresoMD=progress(child,null,true);
  expect(c.esUltimoNodoSeleccionado).toBeTrue();expect(c.textoFinalizarDocumentos).toBe('Guardar revisión');
  c.progresoMD=null;expect(c.esUltimoNodoSeleccionado).toBeFalse();expect(c.puedeFinalizarDocumentosBff).toBeFalse();
 });
 it('padre bancario intermedio guarda su revisión, avanza por nextRef y mantiene Documentos',()=>{
  const save=spyOn(api,'guardarRevisionNodo').and.returnValue(of({success:true,statusChanged:false,idStatus:33,reviewProgress:progress(),message:'Revisión guardada. Continúa.'}));
  c.continuarDesdeDocumentos();expect(save).toHaveBeenCalledOnceWith(root,root,[{ref:'doc',status:'APPROVED'}],null,false);
  expect(c.nodoSeleccionado).toBe(child);expect(c.seccionAbierta).toBe('documentos');expect(c.modalRegistro.titulo).toBe('Revisión guardada');
 });
 it('nodo NETWORK sin documentos navega sin escribir revisión ni heredar datos',()=>{
  c.progresoMD.nodes[0].requiresBankReview=false;c.documentosProspecto=[];
  const save=spyOn(api,'guardarRevisionNodo');expect(c.puedeFinalizarDocumentosBff).toBeTrue();
  c.continuarDesdeDocumentos();expect(c.nodoSeleccionado).toBe(child);expect(save).not.toHaveBeenCalled();
 });
 it('último con pendientes anteriores regresa al padre según progreso, sin anunciar cambio de estatus',()=>{
  c.nodoSeleccionado=child;c.actaNodo=`${root}:${child}`;
  const p=progress(child,root,true);c.progresoMD=p;p.canRegister=false;(p.nodes[0].pending as number[])=[17];
  spyOn(api,'guardarRevisionNodo').and.returnValue(of({success:true,statusChanged:false,idStatus:33,reviewProgress:p,message:'Pendiente Catálogo en Padre'}));
  c.continuarDesdeDocumentos();expect(c.nodoSeleccionado).toBe(root);expect(c.seccionAbierta).toBe('documentos');
  expect(c.modalRegistro.mensaje).toContain('Padre');expect(c.modalRegistro.titulo).toBe('Revisión guardada');
 });
 it('permite regresar al último bancario tras corregir el padre sin visitar NETWORK',()=>{
  c.progresoMD=progress();c.seleccionarSiguienteNodoArbol();expect(c.nodoSeleccionado).toBe(child);expect(c.seccionAbierta).toBe('documentos');
 });
 for(const result of [{success:true,statusChanged:true,idStatus:36},{success:true,statusChanged:false,idStatus:36},{success:true,statusChanged:true,idStatus:33}])
 it(`modal de estatus exige confirmación conjunta ${result.statusChanged}/${result.idStatus}`,()=>{
  spyOn(api,'guardarRevisionNodo').and.returnValue(of({...result,reviewProgress:progress()}));
  c.continuarDesdeDocumentos();expect(c.modalRegistro.titulo==='Estatus actualizado').toBe(result.statusChanged&&result.idStatus===36);
 });
 it('respuesta sin progreso no permite avanzar ni sustituye error por éxito completo',()=>{
  spyOn(api,'guardarRevisionNodo').and.returnValue(of({success:true,statusChanged:false,idStatus:33}));
  c.continuarDesdeDocumentos();expect(c.nodoSeleccionado).toBe(root);expect(c.modalRegistro.tipo).toBe('error');expect(c.progresoMD).toBeNull();
 });
 it('sin permisos no escribe ni navega',()=>{
  c.revisionPermitidaBff=false;const save=spyOn(api,'guardarRevisionNodo');c.continuarDesdeDocumentos();expect(save).not.toHaveBeenCalled();expect(c.nodoSeleccionado).toBe(root);
 });
 it('consulta tardía de otro nodo no navega ni muestra éxito',()=>{
  const pending=new Subject<any>();spyOn(api,'guardarRevisionNodo').and.returnValue(pending);
  c.continuarDesdeDocumentos();c.nodoSeleccionado=network;pending.next({success:true,statusChanged:true,idStatus:36});pending.complete();
  expect(c.nodoSeleccionado).toBe(network);expect(c.modalRegistro.titulo).not.toBe('Estatus actualizado');
 });
 it('otro estatus conserva navegación física existente',()=>{
  c.actaStatus=30;c.nodoSeleccionado=child;c.actaNodo=`${root}:${child}`;
  expect(c.esUltimoNodoSeleccionado).toBeFalse();c.seleccionarSiguienteNodoArbol();expect(c.nodoSeleccionado).toBe(network);expect(c.seccionAbierta).toBe('comercio');
 });
 for(const last of [false,true]) it(`separa avanzar de finalizar: último bancario=${last}`,()=>{
  c.nodoSeleccionado=child;c.actaNodo=`${root}:${child}`;c.progresoMD=progress(child,last?null:network,last);
  const save=spyOn(api,'guardarRevisionNodo').and.returnValue(of({success:true,statusChanged:false,idStatus:33,reviewProgress:c.progresoMD}));
  c.continuarDesdeDocumentos();expect(save.calls.mostRecent().args[4]).toBe(last);
 });
 it('Guardar Borrador en último bancario nunca solicita finalización',()=>{
  c.nodoSeleccionado=child;c.actaNodo=`${root}:${child}`;c.progresoMD=progress(child,null,true);
  const save=spyOn(api,'guardarRevisionNodo').and.returnValue(of({success:true,statusChanged:false,idStatus:33,reviewProgress:c.progresoMD}));
  c.guardarRevisionDocumentos();expect(save.calls.mostRecent().args[4]).toBeFalse();expect(c.nodoSeleccionado).toBe(child);
 });
 it('otra sucursal pendiente no bloquea Siguiente cuando el nodo actual está aprobado',()=>{
  c.progresoMD.nodes[1].pending=[14,17];c.progresoMD.canRegister=false;
  const save=spyOn(api,'guardarRevisionNodo').and.returnValue(of({success:true,statusChanged:false,idStatus:33,reviewProgress:c.progresoMD}));
  expect(c.puedeFinalizarDocumentosBff).toBeTrue();c.continuarDesdeDocumentos();
  expect(save.calls.mostRecent().args[4]).toBeFalse();expect(c.nodoSeleccionado).toBe(child);expect(c.seccionAbierta).toBe('documentos');
 });

 for(const status of [34,36]) for(const last of [false,true]) it(`guardar y avanzar ${status}, último=${last}: bandera false y Documentos abierto`,()=>{
  c.actaStatus=status;c.nodoSeleccionado=last?network:child;c.actaNodo=`${root}:${c.nodoSeleccionado}`;
  c.seccionAbierta='documentos';
  c.arbolServicio[0].hijos.splice(1,0,{id:'terminal',nivel:'referenciador',levelType:7,nombre:'Terminal'});
  spyOnProperty(c,'mostrarRegistrarClienteDocumentos','get').and.returnValue(false);
  const request=spyOn(api,'guardarRevisionNodo').and.returnValue(of({success:true}));
  c.continuarDesdeDocumentos();expect(request.calls.mostRecent().args[4]).toBeFalse();
  expect(c.nodoSeleccionado).toBe(network);expect(c.seccionAbierta).toBe('documentos');expect(c.modalRegistro.titulo).not.toBe('Estatus actualizado');
 });

});
