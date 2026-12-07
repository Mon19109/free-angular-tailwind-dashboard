import { TestBed, ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { RegistroAfiliacionComponent } from './registroAfiliacion.component';
import { SessionRefreshService } from '../../services/session-refresh.service';

describe('Afiliaciones: indicadores confirmados y renovación de contexto', () => {
  let fixture: ComponentFixture<RegistroAfiliacionComponent>, component: RegistroAfiliacionComponent, http: HttpTestingController;
  const refs = [0,1,2,3].map(i => `11111111-1111-4111-8111-11111111111${i}`);
  const next = [0,1,2,3].map(i => `22222222-2222-4222-8222-22222222222${i}`);
  const base = (ref=refs[0]) => `/api/comercios/${ref}`;
  const nodeUrl = (ref=refs[0], node=refs[0]) => `${base(ref)}/afiliaciones?nodeRef=${node}`;
  const tree = (ids=refs) => ({success:true,commerce:{ref:ids[0]},treeRevision:'v1',selectedIndex:0,tree:ids.map((ref,i)=>({ref,name:`Nodo ${i}`,levelType:[4,5,6,7][i],depth:i,status:34}))});
  const progress = {success:true,treeRevision:'v1',nodes:refs.map((_,index)=>({index,complete:index<3})),complete:false,canFinalize:false,finalized:false,transitionPending:false};
  const saved = {success:true,name:'Nodo',revision:'saved-revision',writeBlocked:false,message:'',affiliations:[
    {id:1,processor:'AMEX',number:'001',businessLine:'002'}, {id:2,processor:'PROSA',number:'003',businessLine:'004'}]};
  beforeEach(async () => {
    await TestBed.configureTestingModule({imports:[RegistroAfiliacionComponent],providers:[provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
      {provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:convertToParamMap({ref:refs[0]})}}}]}).compileComponents();
    http=TestBed.inject(HttpTestingController);fixture=TestBed.createComponent(RegistroAfiliacionComponent);component=fixture.componentInstance;
    spyOn(TestBed.inject(Router),'navigate').and.resolveTo(true);
    fixture.detectChanges();http.expectOne(`${base()}/arbol?contexto=afiliaciones`).flush(tree());
    http.expectOne(`${base()}/afiliaciones/progreso`).flush(progress);http.expectOne(nodeUrl()).flush(saved);fixture.detectChanges();
  });
  afterEach(()=>{http.verify();fixture.destroy();});
  function refresh() { TestBed.inject(SessionRefreshService).renovar().subscribe({error:()=>{}}); }
  function refreshed() {http.expectOne('/api/auth/refresh').flush({success:true,authenticated:true,expiresAt:Date.now()+600000});}
  function restore(index=0) {
    const inspect=http.expectOne(`${base()}/nodos/${refs[index]}/vigencia-contexto`);inspect.flush({success:true,valid:false,expiresAt:Date.now()-1});
    const renew=http.expectOne(`${base()}/nodos/${refs[index]}/renovar-contexto`);expect(renew.request.body).toEqual({});
    renew.flush({...tree(next),selectedIndex:index});http.expectOne(`${base(next[0])}/arbol?contexto=afiliaciones`).flush(tree(next));fixture.detectChanges();
  }
  it('indicadores provienen del progreso al entrar, permanecen sin selección y usan el estilo verde claro/oscuro',()=>{
    const nodes=fixture.nativeElement.querySelectorAll('.tree-node');expect(nodes.length).toBe(4);
    expect(nodes[0].classList.contains('validated')).toBeTrue();expect(nodes[1].querySelector('.fa-circle-check')).not.toBeNull();
    expect(nodes[3].querySelector('.fa-circle-check')).toBeNull();component.afiliacionAmex='solo captura';fixture.detectChanges();expect(nodes[3].classList.contains('validated')).toBeFalse();
    const dark=document.documentElement.classList.contains('dark');
    try {document.documentElement.classList.remove('dark');fixture.detectChanges();expect(getComputedStyle(nodes[1]).backgroundColor).toBe('rgb(236, 253, 243)');
      document.documentElement.classList.add('dark');fixture.detectChanges();expect(getComputedStyle(nodes[1]).backgroundColor).toBe('rgba(34, 197, 94, 0.16)');
    } finally {document.documentElement.classList.toggle('dark',dark);}
  });
  it('renovar conserva comercio, sucursal, captura sin guardar, progreso y panel; GET y PUT usan referencias nuevas',()=>{
    component.seleccionarNodo(component.arbol[0].hijos[0]);http.expectOne(nodeUrl(refs[0],refs[1])).flush(saved);
    component.afiliacionAmex='borrador';component.arbolMinimizado=true;component.nodosColapsados.add(refs[1]);
    refresh();refreshed();restore(1);
    expect(component.nodoSeleccionado).toBe(next[1]);expect(component.referenciaComercio).toBe(next[0]);expect(component.afiliacionAmex).toBe('borrador');
    expect(component.cambiosPendientes).toBeTrue();expect(component.arbolMinimizado).toBeTrue();expect(component.nodosColapsados.has(next[1])).toBeTrue();
    expect(component.afiliacionCompletada(component.arbol[0])).toBeTrue();expect(component.puedeGuardar).toBeTrue();
    component.guardar();const write=http.expectOne(nodeUrl(next[0],next[1]));expect(write.request.method).toBe('PUT');expect(write.request.body.revision).toBe('saved-revision');
    write.flush({...saved,affiliations:saved.affiliations.map(n=>n.processor==='AMEX'?{...n,number:'borrador'}:n),progress});component.resultado=null;
    component.consultar();http.expectOne(nodeUrl(next[0],next[1])).flush(saved);expect(component.verificado).toBeTrue();
  });
  it('consulta iniciada durante refresh espera renovación y referencias antes de enviar GET',()=>{
    refresh();component.consultar();http.expectNone(nodeUrl());refreshed();restore();
    http.expectOne(nodeUrl(next[0],next[0])).flush(saved);expect(component.verificado).toBeTrue();
  });
  it('guardado iniciado durante refresh espera y se envía una sola vez',()=>{
    component.afiliacionAmex='nuevo';refresh();component.guardar();component.guardar();http.expectNone(nodeUrl());refreshed();restore();
    const write=http.expectOne(nodeUrl(next[0],next[0]));expect(write.request.method).toBe('PUT');
    write.flush({...saved,affiliations:saved.affiliations.map(n=>n.processor==='AMEX'?{...n,number:'nuevo'}:n),progress});expect(component.resultado?.exito).toBeTrue();
  });
  it('refresh durante PUT no cancela ni repite escritura; retiene referencias hasta confirmar y luego recupera contexto',()=>{
    component.afiliacionAmex='nuevo';component.guardar();const write=http.expectOne(nodeUrl());refresh();refreshed();
    http.expectOne(`${base()}/nodos/${refs[0]}/vigencia-contexto`).flush({success:true,valid:true,expiresAt:Date.now()+1000});
    http.expectNone(r=>r.url.endsWith('/renovar-contexto'));expect(write.cancelled).toBeFalse();
    write.flush({...saved,affiliations:saved.affiliations.map(n=>n.processor==='AMEX'?{...n,number:'nuevo'}:n),progress});
    http.expectOne(`${base()}/nodos/${refs[0]}/renovar-contexto`).flush(tree(next));http.expectOne(`${base(next[0])}/arbol?contexto=afiliaciones`).flush(tree(next));
    expect(component.afiliacionAmex).toBe('nuevo');expect(component.resultado?.exito).toBeTrue();http.expectNone(r=>r.method==='PUT');
  });
  it('refresh fallido bloquea la consulta en espera, conserva captura y no intenta recuperar ni escribir',()=>{
    component.afiliacionAmex='borrador';refresh();component.guardar();http.expectOne('/api/auth/refresh').flush({}, {status:401,statusText:'Unauthorized'});
    expect(component.afiliacionAmex).toBe('borrador');expect(component.puedeGuardar).toBeFalse();http.expectNone(r=>true);
  });
  it('referencia revocada falla cerrado; conserva formulario sin auto repetir renovación',()=>{
    component.afiliacionAmex='borrador';refresh();refreshed();
    http.expectOne(`${base()}/nodos/${refs[0]}/vigencia-contexto`).flush({}, {status:404,statusText:'Not found'});
    expect(component.afiliacionAmex).toBe('borrador');expect(component.puedeGuardar).toBeFalse();http.expectNone(r=>true);
  });
  it('una escritura incierta elimina indicadores no confirmados y nunca se reenvía automáticamente',()=>{
    component.afiliacionAmex='incierto';component.guardar();http.expectOne(nodeUrl()).flush({}, {status:502,statusText:'Error'});fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.documentos-validados-mark').length).toBe(0);http.expectNone(r=>r.method==='PUT');
  });
  it('cargarArbol espera refresh antes de consultar la estructura',()=>{
    refresh();component.cargarArbol();http.expectNone(`${base()}/arbol?contexto=afiliaciones`);
    refreshed();http.expectOne(`${base()}/nodos/${refs[0]}/vigencia-contexto`).flush({success:true,valid:true,expiresAt:Date.now()+1000});
    http.expectOne(`${base()}/arbol?contexto=afiliaciones`).flush(tree());
    http.expectOne(`${base()}/nodos/${refs[0]}/renovar-contexto`).flush(tree(next));
    http.expectOne(`${base(next[0])}/arbol?contexto=afiliaciones`).flush(tree(next));
    http.expectOne(`${base(next[0])}/afiliaciones/progreso`).flush(progress);http.expectOne(nodeUrl(next[0],next[0])).flush(saved);
  });
  it('fallo temporal de vigencia permite reintentar conservando borrador y sin escribir afiliaciones',()=>{
    component.afiliacionAmex='borrador';refresh();refreshed();
    http.expectOne(`${base()}/nodos/${refs[0]}/vigencia-contexto`).flush({}, {status:503,statusText:'Unavailable'});
    expect(component.errorRecuperacion).toBeTrue();expect(component.afiliacionAmex).toBe('borrador');
    component.reintentarContexto();http.expectOne(`${base()}/nodos/${refs[0]}/renovar-contexto`).flush(tree(next));
    http.expectOne(`${base(next[0])}/arbol?contexto=afiliaciones`).flush(tree(next));
    expect(component.errorRecuperacion).toBeFalse();expect(component.puedeGuardar).toBeTrue();expect(component.afiliacionAmex).toBe('borrador');http.expectNone(r=>r.url.endsWith('/afiliaciones'));
  });
  it('GET del árbol falla tras renovar referencias: reintenta solo GET, no duplica el POST de recuperación',()=>{
    component.giroAmex='borrador';refresh();refreshed();
    http.expectOne(`${base()}/nodos/${refs[0]}/vigencia-contexto`).flush({success:true,valid:false,expiresAt:Date.now()-1});
    http.expectOne(`${base()}/nodos/${refs[0]}/renovar-contexto`).flush(tree(next));
    http.expectOne(`${base(next[0])}/arbol?contexto=afiliaciones`).flush({}, {status:502,statusText:'Unavailable'});
    expect(component.errorRecuperacion).toBeTrue();
    component.seleccionarNodo(component.arbol[0].hijos[0]);expect(component.nodoSeleccionado).toBe(refs[0]);http.expectNone(r=>true);
    component.reintentarContexto();
    http.expectOne(`${base(next[0])}/arbol?contexto=afiliaciones`).flush(tree(next));
    http.expectNone(r=>r.method==='POST');expect(component.giroAmex).toBe('borrador');expect(component.puedeGuardar).toBeTrue();
  });
  it('terminal pendiente pasa a verde inmediatamente al confirmar guardado y conserva verde sin selección',()=>{
    component.seleccionarNodo(component.arbol[0].hijos[0].hijos[0].hijos[0]);http.expectOne(nodeUrl(refs[0],refs[3])).flush({...saved,affiliations:[]});
    component.afiliacionAmex='001';component.giroAmex='002';component.afiliacionProsa='003';component.giroProsa='004';
    fixture.detectChanges();expect(fixture.nativeElement.querySelectorAll('.tree-node.validated').length).toBe(3);
    component.guardar();http.expectOne(nodeUrl(refs[0],refs[3])).flush({...saved,progress:{...progress,nodes:progress.nodes.map(n=>({...n,complete:true})),complete:true,canFinalize:true}});
    fixture.detectChanges();expect(fixture.nativeElement.querySelectorAll('.tree-node.validated').length).toBe(4);expect(fixture.nativeElement.querySelectorAll('.documentos-validados-mark').length).toBe(4);
    component.cerrarResultado();component.seleccionarNodo(component.arbol[0]);http.expectOne(nodeUrl()).flush(saved);
    fixture.detectChanges();expect(fixture.nativeElement.querySelectorAll('.tree-node.validated').length).toBe(4);
  });

});
