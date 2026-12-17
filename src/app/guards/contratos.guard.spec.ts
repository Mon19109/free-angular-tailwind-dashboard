import { TestBed } from '@angular/core/testing';
import { Router, ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { contratosGuard } from './contratos.guard';
import { AuthGuard } from './auth.guard';
import { SessionTimeoutService } from '../services/session-timeout.service';
describe('Contratos guard',()=>{
for(const profile of [1,10,11,12,13])for(const session of [true,false])it(`perfil ${profile}, sesión ${session}`,async()=>{
  TestBed.configureTestingModule({providers:[{provide:AuthService,useValue:{validarSesion:()=>of({}),hasValidSession:()=>session,getSessionValue:()=>String(profile)}},
   {provide:Router,useValue:{createUrlTree:()=>'/denied'}}]});
  const result=await firstValueFrom(TestBed.runInInjectionContext(()=>contratosGuard({} as any,{} as any)) as any);
 expect(result).toBe(session && profile === 13 ? true : '/denied');
 });
});
describe('Contratos guard padre',()=>{
 for(const profile of [12,13])it(`perfil ${profile} en acceso directo y ruta hija`,async()=>{
  TestBed.configureTestingModule({providers:[
   {provide:AuthService,useValue:{validarSesion:()=>of({authenticated:true,usuario:{idPerfil:profile,idRol:2}}),hasValidSession:()=>true}},
   {provide:SessionTimeoutService,useValue:{mostrarModal:()=>false}},
   {provide:Router,useValue:{createUrlTree:()=>'/denied'}}]});
  const guard=TestBed.inject(AuthGuard);
  const route={routeConfig:{path:'registro_contrato'},data:{roles:[2,3,4,5]}} as unknown as ActivatedRouteSnapshot;
  for(const result of [guard.canActivate(route,{} as RouterStateSnapshot),guard.canActivateChild(route,{} as RouterStateSnapshot)]){
   expect(await firstValueFrom(result)).toBe(profile===13?true:'/denied' as any);
  }
 });
});
