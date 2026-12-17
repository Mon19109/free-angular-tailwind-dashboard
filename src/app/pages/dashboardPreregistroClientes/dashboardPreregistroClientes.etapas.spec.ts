import { TestBed } from '@angular/core/testing';
import { SessionRefreshService } from '../../services/session-refresh.service';
import { EMPTY, of } from 'rxjs';
import { DashboardPreregistroClientesComponent } from './dashboardPreregistroClientes.component';

describe('Dashboard: siete etapas con accesos 36',()=>{
 it('acción contractual exige perfil 13, nivel permitido, estatus 19 y contract booleano',()=>{
  TestBed.configureTestingModule({providers:[{provide:SessionRefreshService,useValue:{renovada$:EMPTY}}]});
  let profile='13', session=true;const router={navigate:jasmine.createSpy()};
  const auth={hasValidSession:()=>session,getSessionValue:()=>profile};
  const c:any=TestBed.runInInjectionContext(()=>new DashboardPreregistroClientesComponent(router as any,{buscarComercios:()=>of({success:true,commerces:[]})} as any,{} as any,auth as any));
  for(const p of ['13','10','12','11','1'])for(const status of ['19','PENDIENTE AUTORIZACIÓN CORE','34'])for(const contract of [false,true,null])for(const nivel of ['3','4','5','6','7','Subafiliado','Entidad','Sucursal','Caja','Operador',undefined]){
   profile=p;const row={ref:'root',statusOriginal:status,contract,nivel,nombreComercial:'Entidad',affiliation:true};
   expect(c.puedeRegistrarContrato(row)).toBe(p==='13'&&status!=='34'&&typeof contract==='boolean'&&['3','4','5','Subafiliado','Entidad','Sucursal'].includes(nivel as string));
  }
  profile='13';const row={ref:'root',nivel:'Entidad',statusOriginal:'19',contract:false,affiliation:false};
  expect(c.puedeRegistrarContrato({...row,ref:undefined})).toBeFalse();
  session=false;expect(c.puedeRegistrarContrato(row)).toBeFalse();session=true;
  c.ejecutarAccion('registroContrato',row);
  expect(router.navigate).toHaveBeenCalledWith(['/registro_contrato'],{queryParams:{ref:'root'}});
  expect(c.esPendienteAutorizacionCore('19')).toBeTrue();
 });
 it('conserva contract y affiliation booleanos y no interpreta ausentes como false',()=>{
  TestBed.configureTestingModule({providers:[{provide:SessionRefreshService,useValue:{renovada$:EMPTY}}]});
  const c:any=TestBed.runInInjectionContext(()=>new DashboardPreregistroClientesComponent({} as any,{buscarComercios:()=>of({success:true,commerces:[]})} as any,{} as any,{} as any));
  for(const value of [true,false,null,undefined,'false',0]) {
   const [row]=c.normalizarComerciosApi([{contract:value,affiliation:value,status:'19'}]);
   expect(row.contract).toBe(typeof value==='boolean'?value:null);
   expect(row.affiliation).toBe(typeof value==='boolean'?value:null);
  }
 });
 it('perfil 12 consulta y ofrece afiliación en todas las etapas',()=>{
  TestBed.configureTestingModule({providers:[{provide:SessionRefreshService,useValue:{renovada$:EMPTY}}]});
  const api={buscarComercios:()=>of({success:true,commerces:[]})};
  let perfil = '12';
  const auth={hasValidSession:()=>true,getSessionValue:(key:string)=>key==='idPerfil'?perfil:'3'};
  const router={navigate:jasmine.createSpy()};
  const c:any=TestBed.runInInjectionContext(()=>new DashboardPreregistroClientesComponent(router as any,api as any,{} as any,auth as any));
  expect(c.mostrarAcciones).toBeTrue();expect(c.puedeEditarInformacion).toBeTrue();
  for(const status of ['19','26','30','31','33','34','35','36']) {
   const row:any={ref:'root',statusOriginal:status,nivel:'Sucursal'};
   expect(c.puedeRegistrarAfiliacion(row)).toBeTrue();
   expect(c.etiquetaInformacion(row)).toBe('Consultar Comercio');
   expect(c.puedeInactivar(row)).toBeFalse();expect(c.puedeDarBaja()).toBeFalse();expect(c.puedeConsultarPassword(row)).toBeFalse();
  }
  expect(c.puedeRegistrarAfiliacion({statusOriginal:'19'})).toBeFalse();
  for (const otro of ['1', '10', '11']) {
   perfil = otro;
   expect(c.puedeRegistrarAfiliacion({ref:'root',statusOriginal:'19'})).toBeFalse();
   expect(c.puedeRegistrarAfiliacion({ref:'root',statusOriginal:'34'})).toBe(otro !== '11');
  }
 });
 it('contadores, filtros y etiquetas comparten equivalencias sin recuperar 25 ni mezclar 30/35',()=>{
  const api={buscarComercios:jasmine.createSpy().and.returnValue(of({success:true,commerces:[]}))};
  TestBed.configureTestingModule({ providers: [{ provide: SessionRefreshService, useValue: { renovada$: EMPTY } }] });
  const c:any=TestBed.runInInjectionContext(() => new DashboardPreregistroClientesComponent({} as any,api as any,{} as any,{} as any));
  const statuses=['26','30','35','31','33','36','PENDIENTE_ACCESOS_A_PLATAFORMA','34','PENDIENTE_FIRMA_CONTRATO','19','PENDIENTE_AUTORIZACION_CORE','25'];
  c.comercios=statuses.map((status,i)=>({idComercio:String(i),nivel:'Sucursal',nombreComercial:'Fixture',statusOriginal:status}));
  c.cargarTotalesPasos();
  expect(c.pasosPreregistro.length).toBe(7);
  const expected=[1,2,3,4,5,6,6,null,null,7,7,null];
  statuses.forEach((s,i)=>expect(c.obtenerPasoPorEstatus(s)).toBe(expected[i]));
  for(const step of c.pasosPreregistro){
   c.seleccionarPaso(step.paso);
   expect(c.resultados.length).toBe(expected.filter(n=>n===step.paso).length);
   expect(c.totalPaso(step.paso)).toBe(c.resultados.length);
  }
  expect(c.estatusDesdeComercioApi({status:'36'})).toBe('PENDIENTE ACCESOS A PLATAFORMA');
 expect(c.pasosPreregistro[6].status).toBe('19');
 expect(c.pasosPreregistro[6].nombre).toBe('PENDIENTE ENVÍO ACCESO A CLIENTE');
  expect(api.buscarComercios).toHaveBeenCalledTimes(1);
 });
});
