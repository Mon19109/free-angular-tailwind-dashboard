import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { SeguimientoProspectoService } from '../../services/seguimiento-prospecto.service';
import { RegistroProspectoClienteComponent } from './registroProspectoCliente.component';

describe('Seguimiento: carga y continuación documental',()=>{
 let c:any, api:any;
 const event={archivo:new File(['%PDF-123'], 'archivo.pdf',{type:'application/pdf'}),documento:{numero:1,nombre:'Prueba',obligatorio:false}};
 beforeEach(()=>{
  api=jasmine.createSpyObj('Seguimiento',['subirDocumentoNodo','consultarDocumentos','finalizarDocumentosNodo']);
  api.finalizarDocumentosNodo.and.returnValue(of({success:true,statusChanged:false,idStatus:35}));
  api.consultarDocumentos.and.returnValue(of({success:true,documents:[]}));
  TestBed.configureTestingModule({providers:[provideHttpClient(),{provide:ActivatedRoute,useValue:{}},{provide:SeguimientoProspectoService,useValue:api}]});
  c=TestBed.runInInjectionContext(()=>new RegistroProspectoClienteComponent());
  c.enlaceAutorizado=true;c.nodoSeleccionado='s1';
  c.arbol=[{id:'s1',nombre:'Uno',nivel:'sucursal',levelType:5,hijos:[{id:'caja',nivel:'caja',levelType:6}]},{id:'s2',nombre:'Dos',nivel:'sucursal',levelType:5},{id:'s3',nombre:'Tres',nivel:'sucursal',levelType:5}];
 });
 it('muestra carga inmediata, evita duplicados y refresca el estado real sin aprobar',async()=>{
  const pending=new Subject<any>();api.subirDocumentoNodo.and.returnValue(pending);
  api.consultarDocumentos.and.returnValue(of({success:true,documents:[{ref:'doc',name:'archivo.pdf',status:'IN_REVIEW'}]}));
  const upload=c.subirDocumentoPublico(event);expect(c.subiendoDocumentoPublico).toBeTrue();
  await c.subirDocumentoPublico(event);await upload;
  expect(api.subirDocumentoNodo).toHaveBeenCalledTimes(1);
  expect(api.finalizarDocumentosNodo).not.toHaveBeenCalled();
  pending.next({success:true});pending.complete();
  expect(c.subiendoDocumentoPublico).toBeFalse();expect(c.modalDocumentoPublico).toBe('exito');
  expect(c.documentosProspecto[0].status).toBe('IN_REVIEW');
 });
 for(const tipo of ['http','negocio','excepcion']) it(`cierra carga y muestra error: ${tipo}`,async()=>{
  if(tipo==='excepcion') api.subirDocumentoNodo.and.callFake(()=>{throw new Error('Error');});
  else api.subirDocumentoNodo.and.returnValue(tipo==='http'?throwError(()=>({status:500})):of({success:false}));
  await c.subirDocumentoPublico(event);
  expect(c.subiendoDocumentoPublico).toBeFalse();expect(c.modalDocumentoPublico).toBe('error');
 });
 it('avanza en orden al pendiente, omite cajas y aprobados y no sube archivos',async()=>{
  api.consultarDocumentos.and.callFake((id:string)=>of({success:true,documents:id==='s2'?[{status:'APPROVED'}]:[{status:'REJECTED'}]}));
  const select=spyOn(c,'seleccionarNodo');
  await c.continuarDocumentosPublicos();
  expect(api.consultarDocumentos.calls.allArgs()).toEqual([['s2'],['s3']]);
  expect(select).toHaveBeenCalledOnceWith('s3');expect(c.seccionInformativaAbierta).toBe('documentos');
  expect(api.subirDocumentoNodo).not.toHaveBeenCalled();
 });
 it('bloquea navegación durante carga y conserva paso y estatus al terminar',async()=>{
  const select=spyOn(c,'seleccionarNodo'); c.subiendoDocumentoPublico=true;
  await c.continuarDocumentosPublicos();expect(api.consultarDocumentos).not.toHaveBeenCalled();
  c.subiendoDocumentoPublico=false;c.estatusPublico=33;c.pasoActivo='liquidacion';
  api.consultarDocumentos.and.returnValue(of({success:true,documents:[{status:'APPROVED'}]}));
  await c.continuarDocumentosPublicos();expect(select).not.toHaveBeenCalled();
  expect(c.estatusPublico).toBe(33);expect(c.pasoActivo).toBe('liquidacion');
 });
 it('no navega si falla la consulta',async()=>{
  api.consultarDocumentos.and.returnValue(throwError(()=>({status:500})));
  const select=spyOn(c,'seleccionarNodo');await c.continuarDocumentosPublicos();
  expect(select).not.toHaveBeenCalled();expect(c.buscandoNodoDocumental).toBeFalse();expect(c.modalDocumentoPublico).toBe('error');
 });
 it('selecciona realmente el siguiente nodo y carga su tabla mediante el flujo existente',async()=>{
  spyOn(c,'consultarCuentaNodoPublico');
  api.consultarDocumentos.and.returnValue(of({success:true,documents:[{ref:'doc2',name:'Dos.pdf',status:'IN_REVIEW'}]}));
  await c.continuarDocumentosPublicos();
  expect(c.nodoSeleccionado).toBe('s2');
  expect(c.documentosProspecto[0].id).toBe('doc2');
  expect(c.documentosProspecto[0].status).toBe('IN_REVIEW');
  expect(c.seccionInformativaAbierta).toBe('documentos');
  expect(api.subirDocumentoNodo).not.toHaveBeenCalled();
 });

 it('cierra el resultado y limpia su mensaje con el mecanismo del popup existente',()=>{
  for (const estado of ['exito','error']) {
   c.modalDocumentoPublico=estado;c.mensajeDocumentoPublico='Mensaje';
   c.cerrarModalDocumentoPublico();
   expect(c.modalDocumentoPublico).toBeNull();expect(c.mensajeDocumentoPublico).toBe('');
  }
 });

 for (const tipo of ['ENTIDAD AGRUPADORA CON AUDITOR','ENTIDAD AGRUPADORA CON SUPERVISOR']) {
  it(`${tipo}: solo navega a sucursal, sin finalizar y sin permitir carga`,async()=>{
   c.arbol=[{id:'root',nivel:'entidad',levelType:4,hijos:c.arbol}];c.nodoSeleccionado='root';
   c.cuentaComercio={commerceType:tipo};
   const select=spyOn(c,'seleccionarNodo');
   expect(c.padreAgrupadorSeleccionado).toBeTrue();expect(c.permiteCargaPublica).toBeFalse();
   await c.continuarDocumentosPublicos();
   expect(select).toHaveBeenCalledOnceWith('s1');expect(c.seccionInformativaAbierta).toBe('documentos');
   expect(api.finalizarDocumentosNodo).not.toHaveBeenCalled();expect(api.consultarDocumentos).not.toHaveBeenCalled();
   expect(c.modalDocumentoPublico).toBeNull();
  });
 }
 it('individual: finaliza con la referencia seleccionada y Aceptar solo navega una vez',async()=>{
  api.finalizarDocumentosNodo.and.returnValue(of({success:true,statusChanged:true,idStatus:35}));
  const select=spyOn(c,'seleccionarNodo');
  await c.continuarDocumentosPublicos();
  expect(api.finalizarDocumentosNodo).toHaveBeenCalledOnceWith('s1');
  expect(c.modalDocumentoPublico).toBe('exito-documentacion');expect(select).not.toHaveBeenCalled();
  await c.continuarDocumentosPublicos();
  await c.cerrarModalDocumentoPublico();await c.cerrarModalDocumentoPublico();
  expect(api.finalizarDocumentosNodo).toHaveBeenCalledTimes(1);expect(select).toHaveBeenCalledOnceWith('s2');
  expect(c.enlaceAutorizado).toBeTrue();
 });
 for (const status of [26,30,31,33,34,35,36]) it(`estatus ${status} sin cambio: navega sin popup y conserva permisos`,async()=>{
  c.estatusPublico=status;api.finalizarDocumentosNodo.and.returnValue(of({success:true,statusChanged:false,idStatus:status}));
  spyOn(c,'seleccionarNodo');await c.continuarDocumentosPublicos();
  expect(c.modalDocumentoPublico).toBeNull();expect(c.permiteCargaPublica).toBeTrue();expect(c.enlaceAutorizado).toBeTrue();
 });
 it('solo muestra éxito de transición cuando el estatus confirmado es 35',async()=>{
  api.finalizarDocumentosNodo.and.returnValue(of({success:true,statusChanged:true,idStatus:31}));
  spyOn(c,'seleccionarNodo');await c.continuarDocumentosPublicos();expect(c.modalDocumentoPublico).toBeNull();
 });
 for (const error of [{status:409,error:{code:'SEGUIMIENTO_COMPLETION_UNCONFIRMED'}},{status:502}]) {
  it(`error real ${error.status}: muestra error, conserva enlace y no navega`,async()=>{
   api.finalizarDocumentosNodo.and.returnValue(throwError(()=>error));const select=spyOn(c,'seleccionarNodo');
   await c.continuarDocumentosPublicos();expect(c.modalDocumentoPublico).toBe('error');expect(select).not.toHaveBeenCalled();
   expect(c.enlaceAutorizado).toBeTrue();expect(c.buscandoNodoDocumental).toBeFalse();
  });
 }
 it('doble clic durante finalización no duplica la petición',async()=>{
  const pending=new Subject<any>();api.finalizarDocumentosNodo.and.returnValue(pending);
  const first=c.continuarDocumentosPublicos();await c.continuarDocumentosPublicos();
  expect(api.finalizarDocumentosNodo).toHaveBeenCalledTimes(1);
  pending.next({success:true,statusChanged:true,idStatus:35});pending.complete();await first;
 });
 it('una respuesta de negocio no exitosa nunca navega como si hubiera terminado',async()=>{
  api.finalizarDocumentosNodo.and.returnValue(of({success:false,statusChanged:false,idStatus:35}));
  const select=spyOn(c,'seleccionarNodo');await c.continuarDocumentosPublicos();
  expect(c.modalDocumentoPublico).toBe('error');expect(select).not.toHaveBeenCalled();
 });
 it('aceptar una respuesta de un nodo abandonado no cambia el nodo actual',async()=>{
  api.finalizarDocumentosNodo.and.returnValue(of({success:true,statusChanged:true,idStatus:35}));
  await c.continuarDocumentosPublicos();c.nodoSeleccionado='s3';
  const select=spyOn(c,'seleccionarNodo');await c.cerrarModalDocumentoPublico();expect(select).not.toHaveBeenCalled();
 });
 for (const agrupadora of [true,false]) it(`integral tres sucursales y cajas, agrupadora=${agrupadora}`,async()=>{
  c.arbol=[{id:'root',nombre:'Raíz',nivel:'entidad',levelType:4,hijos:c.arbol}];
  c.nodoSeleccionado='root';c.cuentaComercio={commerceType:agrupadora?'ENTIDAD AGRUPADORA CON AUDITOR':'Entidad'};
  spyOn(c,'seleccionarNodo').and.callFake((id:any)=>{c.nodoSeleccionado=id;});
  api.subirDocumentoNodo.and.returnValue(of({success:true}));
  let status=30, updates=0;
  api.finalizarDocumentosNodo.and.callFake(()=>{const changed=status===30;if(changed){status=35;updates++;}return of({success:true,statusChanged:changed,idStatus:status});});
  await c.continuarDocumentosPublicos();
  if(!agrupadora) await c.cerrarModalDocumentoPublico();
  expect(c.nodoSeleccionado).toBe('s1');
  for(const id of ['s1','s2','s3']) {
   expect(c.nodoSeleccionado).toBe(id);expect(c.permiteCargaPublica).toBeTrue();
   await c.subirDocumentoPublico(event);expect(c.modalDocumentoPublico).toBe('exito');await c.cerrarModalDocumentoPublico();
   await c.continuarDocumentosPublicos();
   if(c.modalDocumentoPublico==='exito-documentacion') await c.cerrarModalDocumentoPublico();
   expect(c.enlaceAutorizado).toBeTrue();
  }
  expect(updates).toBe(1);expect(api.subirDocumentoNodo).toHaveBeenCalledTimes(3);
  expect(c.nodoSeleccionado).toBe('s3');expect(c.modalDocumentoPublico).toBeNull();
  expect(api.finalizarDocumentosNodo.calls.allArgs().flat()).not.toContain('caja');
 });

});
