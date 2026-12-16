import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { contratosGuard } from './contratos.guard';
describe('Contratos guard',()=>{
 for(const profile of [1,10,11,12])for(const session of [true,false])it(`perfil ${profile}, sesión ${session}`,async()=>{
  TestBed.configureTestingModule({providers:[{provide:AuthService,useValue:{validarSesion:()=>of({}),hasValidSession:()=>session,getSessionValue:()=>String(profile)}},
   {provide:Router,useValue:{createUrlTree:()=>'/denied'}}]});
  const result=await firstValueFrom(TestBed.runInInjectionContext(()=>contratosGuard({} as any,{} as any)) as any);
  expect(result).toBe(session&&[10,12].includes(profile)?true:'/denied');
 });
});
