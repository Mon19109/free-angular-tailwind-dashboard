import { TestBed } from '@angular/core/testing';
import { SessionRefreshService } from '../../services/session-refresh.service';
import { EMPTY, of } from 'rxjs';
import { DashboardPreregistroClientesComponent } from './dashboardPreregistroClientes.component';

describe('Dashboard: nueve etapas con accesos 36',()=>{
 it('contadores, filtros y etiquetas comparten equivalencias sin recuperar 25 ni mezclar 30/35',()=>{
  const api={buscarComercios:jasmine.createSpy().and.returnValue(of({success:true,commerces:[]}))};
  TestBed.configureTestingModule({ providers: [{ provide: SessionRefreshService, useValue: { renovada$: EMPTY } }] });
  const c:any=TestBed.runInInjectionContext(() => new DashboardPreregistroClientesComponent({} as any,api as any,{} as any,{} as any));
  const statuses=['26','30','35','31','33','36','PENDIENTE_ACCESOS_A_PLATAFORMA','34','PENDIENTE_FIRMA_CONTRATO','19','PENDIENTE_AUTORIZACION_CORE','25'];
  c.comercios=statuses.map((status,i)=>({idComercio:String(i),nivel:'Sucursal',nombreComercial:'Fixture',statusOriginal:status}));
  c.cargarTotalesPasos();
  expect(c.pasosPreregistro.length).toBe(9);
  const expected=[1,2,3,4,5,6,6,7,9,8,8,null];
  statuses.forEach((s,i)=>expect(c.obtenerPasoPorEstatus(s)).toBe(expected[i]));
  for(const step of c.pasosPreregistro){
   c.seleccionarPaso(step.paso);
   expect(c.resultados.length).toBe(expected.filter(n=>n===step.paso).length);
   expect(c.totalPaso(step.paso)).toBe(c.resultados.length);
  }
  expect(c.estatusDesdeComercioApi({status:'36'})).toBe('PENDIENTE ACCESOS A PLATAFORMA');
 expect(c.pasosPreregistro[7].status).toBe('19');
expect(c.pasosPreregistro[8].status).toBe('PENDIENTE_FIRMA_CONTRATO');
  expect(api.buscarComercios).toHaveBeenCalledTimes(1);
 });
});
