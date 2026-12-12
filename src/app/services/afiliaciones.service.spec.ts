import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AfiliacionesService } from './afiliaciones.service';

describe('AfiliacionesService: contrato de progreso y confirmación',()=>{
  let api: AfiliacionesService, http: HttpTestingController;
  const progress={success:true,treeRevision:'v',nodes:[{index:0,requiresAffiliation:true,complete:false},{index:1,requiresAffiliation:false,complete:false}],
    complete:false,canFinalize:false,finalized:false,transitionPending:false};
  const affiliations=[{id:1,processor:'AMEX' as const,number:'001',businessLine:'002'},{id:2,processor:'PROSA' as const,number:'003',businessLine:'004'}];
  const response={success:true,name:'Entidad',affiliations,revision:'r',writeBlocked:false,message:'',progress};
  beforeEach(()=>{TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});api=TestBed.inject(AfiliacionesService);http=TestBed.inject(HttpTestingController);});
  afterEach(()=>http.verify());
  for(const nodes of [
    [{index:0,complete:false}],
    [{index:0,requiresAffiliation:false,complete:true}],
    [{index:2,requiresAffiliation:true,complete:false}]
  ])it('rechaza progreso sin aplicabilidad confirmada o índices válidos '+JSON.stringify(nodes),()=>{
    const next=jasmine.createSpy(),error=jasmine.createSpy();api.progreso('ref').subscribe({next,error});
    http.expectOne('/api/comercios/ref/afiliaciones/progreso').flush({...progress,nodes});
    expect(next).not.toHaveBeenCalled();expect(error).toHaveBeenCalled();
  });
  for(const flag of ['finalized','canFinalize'])it(`no acepta ${flag} sin participantes`,()=>{
    const next=jasmine.createSpy(),error=jasmine.createSpy();api.progreso('ref').subscribe({next,error});
    http.expectOne('/api/comercios/ref/afiliaciones/progreso').flush({...progress,nodes:[{index:0,requiresAffiliation:false,complete:false}],complete:true,[flag]:true});
    expect(next).not.toHaveBeenCalled();expect(error).toHaveBeenCalled();
  });
  it('acepta participantes confirmados después de34 a19 sin marcar cajas como afiliadas',()=>{
    const next=jasmine.createSpy();api.progreso('ref').subscribe(next);
    const expected={...progress,nodes:[{...progress.nodes[0],complete:true},progress.nodes[1]],complete:true,finalized:true};
    http.expectOne('/api/comercios/ref/afiliaciones/progreso').flush(expected);expect(next).toHaveBeenCalledWith(expected);
  });
  it('POST utiliza referencia, cookie y CSRF; confirma valores de ambos procesadores',()=>{
    const values=affiliations.map(({id,...value})=>value),next=jasmine.createSpy();
    api.guardar('root','POST',values,'r','child').subscribe(next);
    const req=http.expectOne('/api/comercios/root/afiliaciones?nodeRef=child');
    expect(req.request.withCredentials).toBeTrue();expect(req.request.headers.get('X-Portal-Request')).toBe('1');
    expect(req.request.body).toEqual({affiliations:values,revision:'r'});expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush(response);expect(next).toHaveBeenCalledWith(response);
  });
  it('PUT conserva IDs; no acepta confirmaciones con IDs cambiados',()=>{
    const next=jasmine.createSpy(),error=jasmine.createSpy();api.guardar('root','PUT',affiliations,'r','child').subscribe({next,error});
    const req=http.expectOne('/api/comercios/root/afiliaciones?nodeRef=child');expect(req.request.method).toBe('PUT');expect(req.request.body.affiliations).toEqual(affiliations);
    req.flush({...response,affiliations:affiliations.map(row=>({...row,id:row.id+10}))});expect(next).not.toHaveBeenCalled();expect(error).toHaveBeenCalled();
  });
});
