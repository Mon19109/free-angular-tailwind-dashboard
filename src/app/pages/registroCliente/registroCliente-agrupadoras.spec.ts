import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { RegistroClienteComponent } from './registroCliente.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';
const ref='11111111-1111-4111-8111-111111111111';
describe('Revisión interna de padre agrupador',()=>{
 let c:any,http:HttpTestingController;
 beforeEach(()=>{
  const params=new BehaviorSubject(convertToParamMap({ref}));
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),{provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:params.value},queryParamMap:params}}]});
  http=TestBed.inject(HttpTestingController);c=TestBed.runInInjectionContext(()=>new RegistroClienteComponent());
  http.expectOne(`/api/comercios/${ref}/contexto`).flush({success:true,commerce:{ref,status:'35',nameCommerce:'Comercio'},navigation:{},capabilities:{}});
  c.nodoSeleccionado=ref;Object.assign(c,{actaNodo:`${ref}:${ref}`,actaStatus:35,actaPermitida:true,padreExentoDocumentacionBff:true,revisionPermitidaBff:true});
  spyOnProperty(c,'esPerfilConsulta11','get').and.returnValue(false);spyOnProperty(c,'puedeVerRevisionDocumental','get').and.returnValue(true);
 });
 afterEach(()=>{for(const r of http.match(()=>true))if(!r.cancelled)r.flush({});http.verify();});
 for(const status of [26,30,31,33,34,35,36,19]) it(`permite notificar al padre sin documentos en estatus ${status}`,()=>{
  c.actaStatus=status;c.contextoBff.commerce.status=String(status);
  c.notificacionPermitidaBff=true;c.documentosProspecto=[];
  expect(c.puedeNotificarBff).toBeTrue();
  c.enviandoNotificacionMesaDigital=true;expect(c.puedeNotificarBff).toBeFalse();
 });
 it('conserva documentos históricos y acta, sin exigir su aprobación inicial',()=>{
  c.documentosProspecto=[{ref:'old',name:'Histórico',status:'REJECTED'}];
  expect(c.documentacionInicialExenta).toBeTrue();expect(c.documentosNodoValidados(ref)).toBeTrue();
  expect(c.mostrarActaConstitutiva).toBeTrue();expect(c.puedeSubirDocumentoBff).toBeFalse();
  expect(c.documentosProspecto.length).toBe(1);
  c.actaStatus=33;expect(c.documentacionInicialExenta).toBeFalse();expect(c.documentosNodoValidados(ref)).toBeFalse();
 });
 it('permite continuar desde raíz sin habilitar registro prematuro',()=>{
  c.progresoMD={rootStatus:35,selectedApproved:true,canRegister:false,nextRef:'child',nodes:[{ref,name:'Padre',pending:[]},{ref:'child',name:'Sucursal',pending:[1]}]};
  expect(c.accionRevisionMD).toBe('Continuar');
  const child={id:'child',nivel:'sucursal',nombre:'Sucursal',hijos:[]};
  spyOn(c,'buscarNodo').and.returnValue(child);const select=spyOn(c,'seleccionarNodo');
  c.continuarPadreAgrupador();expect(select).toHaveBeenCalledWith(child);
  http.expectNone(r=>r.method==='POST'||r.method==='PUT');
 });
 it('la exención no procede por nombre local ni se arrastra a otra selección',()=>{
  c.padreExentoDocumentacionBff=false;expect(c.documentacionInicialExenta).toBeFalse();
  c.padreExentoDocumentacionBff=true;c.nodoSeleccionado='otro';expect(c.documentacionInicialExenta).toBeFalse();
 });
 it('oculta acciones documentales del padre pero conserva Guardar información legal',()=>{
  const f=TestBed.createComponent(StepDocumentosComponent);
  Object.assign(f.componentInstance,{mostrarMesaDigital:true,mostrarAccionesAdministrativas:true,mostrarActaConstitutiva:true,documentacionInicialExenta:true});
  f.detectChanges();const text=f.nativeElement.textContent;
  expect(text).toContain('Guardar información');expect(text).not.toContain('Guardar revisión');f.destroy();
 });
});
