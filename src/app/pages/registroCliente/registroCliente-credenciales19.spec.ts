import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting,HttpTestingController} from '@angular/common/http/testing';
import {ActivatedRoute,provideRouter,convertToParamMap} from '@angular/router';
import {BehaviorSubject} from 'rxjs';
import {AuthService} from '../../services/auth.service';
import {RegistroClienteComponent} from './registroCliente.component';
const ref='11111111-1111-4111-8111-111111111111',child='22222222-2222-4222-8222-222222222222';
describe('Credenciales en 19: decisión documental del árbol confirmada por BFF',()=>{
 let c:any,http:HttpTestingController;
 beforeEach(()=>{
  const params=new BehaviorSubject(convertToParamMap({ref}));
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),
   {provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:params.value},queryParamMap:params}}]});
  http=TestBed.inject(HttpTestingController);
  TestBed.inject(AuthService).actualizarSesion({success:true,authenticated:true,expiresAt:Date.now()+60000,usuario:{idRol:2}});
  c=TestBed.runInInjectionContext(()=>new RegistroClienteComponent());
  http.expectOne(`/api/comercios/${ref}/contexto`).flush({success:true,commerce:{ref,status:'19',nameCommerce:'Agrupadora'},navigation:{},capabilities:{}});
  c.arbolServicio=[{id:ref,nombre:'Agrupadora',nivel:'entidad',status:19,hijos:[{id:child,nombre:'Sucursal',nivel:'sucursal',status:19,hijos:[]}]}];
  c.nodoSeleccionado=ref;
  spyOn(c,'pasoTerminado').and.callFake((id:string)=>id!=='documentos');
 });
 afterEach(()=>http.verify());
 function documents(eligible:boolean,rows:any[]=[]){
  c.consultarRelacionNodoBff('documentos');
  http.expectOne(`/api/comercios/${ref}/nodos/${ref}/documentos`).flush({success:true,documents:rows,permissions:{
   reviewDocuments:true,sendObservations:true,notificationEmail:'cliente@example.test',selectedCommerceStatus:19,
   credentialsEligible:eligible,credentialsDocumentsApproved:eligible}});
 }
 for(const rows of [[],[{ref:'doc',name:'Acta',status:'APPROVED'}]]) it('agrupadora aprobada habilita incluso sin documentos del padre; conserva POST y evita doble envío',()=>{
  documents(true,rows);expect(c.puedeEnviarCredenciales).toBeTrue();expect(c.estadoPaso('documentos')).toBe('Completado');
  expect(c.documentacionInicialExenta).toBeFalse(); // No se extiende la exención de los pasos iniciales.
  c.enviarCredenciales();c.enviarCredenciales();
  const send=http.expectOne(`/api/comercios/${ref}/credenciales`);expect(send.request.body).toEqual({});
  send.flush({success:true,sent:true});expect(c.credencialesEnviadas).toBeTrue();expect(c.puedeEnviarCredenciales).toBeFalse();
 });
 for(const where of ['padre','sucursal']) for(const status of ['IN_REVIEW','REJECTED']) it(`${where} ${status} bloquea aunque los otros pasos se vean completos`,()=>{
  documents(false,where==='padre'?[{ref:'doc',name:'Acta',status}]:[]);
  expect(c.puedeEnviarCredenciales).toBeFalse();c.enviarCredenciales();http.expectNone(r=>r.method==='POST');
 });
 it('ausencia de confirmación no autoriza; otro estatus o selección de sucursal tampoco',()=>{
  expect(c.puedeEnviarCredenciales).toBeFalse();documents(true);
  c.arbolServicio[0].status=34;expect(c.puedeEnviarCredenciales).toBeFalse();
  c.arbolServicio[0].status=19;c.nodoSeleccionado=child;expect(c.puedeEnviarCredenciales).toBeFalse();
 });
 it('no ignora una revisión local pendiente de guardar',()=>{
  documents(true,[{ref:'doc',name:'Acta',status:'APPROVED'}]);
  c.documentosProspecto[0].status='REJECTED';expect(c.puedeEnviarCredenciales).toBeFalse();
 });
 it('conserva permisos de sesión y el bloqueo mientras consulta documentos',()=>{
  documents(true);c.cargandoDocumentosProspecto=true;expect(c.puedeEnviarCredenciales).toBeFalse();
  c.cargandoDocumentosProspecto=false;TestBed.inject(AuthService).clearSession();expect(c.puedeEnviarCredenciales).toBeFalse();
 });
});
