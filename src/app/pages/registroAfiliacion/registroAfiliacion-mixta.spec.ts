import { TestBed, ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { RegistroAfiliacionComponent } from './registroAfiliacion.component';

describe('Afiliación: navegación entre nodos aplicables pendientes', () => {
  let fixture: ComponentFixture<RegistroAfiliacionComponent>, c: RegistroAfiliacionComponent, http: HttpTestingController;
  const empty = {success:true,name:'Nodo',affiliations:[],revision:'r',writeBlocked:false,message:''};
  const saved = {...empty,affiliations:[{id:1,processor:'AMEX',number:'1',businessLine:'2'}, {id:2,processor:'PROSA',number:'3',businessLine:'4'}]};
  const nodeUrl = (i:number) => `/api/comercios/n0/afiliaciones?nodeRef=n${i}`;
  const progress = (required:boolean[], done:number[]=[]) => ({success:true,treeRevision:'v',
    nodes:required.map((requiresAffiliation,index)=>({index,requiresAffiliation,complete:requiresAffiliation&&done.includes(index)})),
    complete:required.every((v,i)=>!v||done.includes(i)),canFinalize:required.some(Boolean)&&required.every((v,i)=>!v||done.includes(i)),
    finalized:false,transitionPending:false});
  beforeEach(async()=>{
    await TestBed.configureTestingModule({imports:[RegistroAfiliacionComponent],providers:[provideRouter([]),provideHttpClient(),provideHttpClientTesting(),
      {provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:convertToParamMap({ref:'n0'})}}}]}).compileComponents();
    http=TestBed.inject(HttpTestingController);fixture=TestBed.createComponent(RegistroAfiliacionComponent);c=fixture.componentInstance;
  });
  afterEach(()=>{http.verify();fixture.destroy();});
  function start(required:boolean[], done:number[]=[], selectedIndex=0) {
    fixture.detectChanges();
    http.expectOne('/api/comercios/n0/arbol?contexto=afiliaciones').flush({success:true,commerce:{ref:'n0'},selectedIndex,treeRevision:'v',tree:required.map((_,i)=>({
      ref:`n${i}`,name:`Nodo ${i}`,levelType:i===0?4:i===required.length-1?6:5,depth:i===0?0:1,status:required[i]||i===required.length-1?34:19}))});
    http.expectOne('/api/comercios/n0/afiliaciones/progreso').flush(progress(required,done));
  }
  function fill(){c.afiliacionAmex='1';c.giroAmex='2';c.afiliacionProsa='3';c.giroProsa='4';}
  for(const required of [[true,true,true,false],[true,false,true,false],[true,true,false,false],[true,false,false,false]]) {
    it(`recorre únicamente pendientes ${required}, aunque el último nodo físico no aplique`,()=>{
      start(required);
      const pending=required.map((_,i)=>i).filter(i=>required[i]);
      expect(c.arbol[0].hijos.length).toBe(required.length-1);
      for(const [position,i] of pending.entries()) {
        expect(c.nodoSeleccionado).toBe(`n${i}`);
        http.expectOne(nodeUrl(i)).flush(empty);fill();c.guardar();
        const write=http.expectOne(nodeUrl(i));expect(write.request.method).toBe('POST');
        const p=progress(required,pending.slice(0,position+1));
        const last=position===pending.length-1;
        write.flush({...saved,progress:{...p,canFinalize:false,finalized:last}});
        expect(c.finalizado).toBe(last);
        if(!last)c.cerrarResultado();
      }
      expect(c.puedeGuardar).toBeFalse();
      http.expectNone(r=>r.url.includes('updateData')||r.url.endsWith('/finalizar'));
    });
  }
  it('reanuda entidad y sucursal ya afiliadas; permite consultar datos existentes sin repetir alta',()=>{
    start([true,true,true,false],[0,1],1);
    expect(c.nodoSeleccionado).toBe('n2');http.expectOne(nodeUrl(2)).flush(empty);
    expect(c.afiliacionCompletada(c.arbol[0])).toBeTrue();
    expect(c.afiliacionCompletada(c.arbol[0].hijos[0])).toBeTrue();
    c.seleccionarNodo(c.arbol[0].hijos[0]);expect(c.nodoSeleccionado).toBe('n1');http.expectOne(nodeUrl(1)).flush(saved);
    http.expectNone(r=>r.method!=='GET');
  });
  it('todas confirmadas muestra datos existentes y finaliza sin volver a registrar',()=>{
    start([true,true,true,false],[0,1,2]);http.expectOne(nodeUrl(0)).flush(saved);fixture.detectChanges();
    expect(c.puedeFinalizar).toBeTrue();expect(c.puedeGuardar).toBeFalse();
    c.finalizar();c.finalizar();
    http.expectOne('/api/comercios/n0/afiliaciones/finalizar').flush({...progress([true,true,true,false],[0,1,2]),canFinalize:false,finalized:true});
    expect(c.finalizado).toBeTrue();http.expectNone(r=>r.url.includes('?nodeRef='));
  });
  it('ninguno requiere: muestra etiquetas sin afiliados ni transición nueva',()=>{
    start([false,false,false,false]);fixture.detectChanges();
    expect(c.puedeGuardar).toBeFalse();expect(c.puedeFinalizar).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('Ningún nodo requiere afiliación');
    expect(fixture.nativeElement.querySelectorAll('.tree-node').length).toBe(4);
    expect(fixture.nativeElement.querySelectorAll('.documentos-validados-mark').length).toBe(0);
    c.guardar();c.finalizar();http.expectNone(r=>true);
  });
  it('última afiliación fallida conserva captura sin navegar, finalizar ni reenviar',()=>{
    start([true,false,false,false]);http.expectOne(nodeUrl(0)).flush(empty);fill();c.guardar();
    http.expectOne(nodeUrl(0)).flush({}, {status:502,statusText:'Error'});
    c.cerrarResultado();c.guardar();c.finalizar();
    expect(c.nodoSeleccionado).toBe('n0');expect(c.finalizado).toBeFalse();expect(c.afiliacionAmex).toBe('1');
    http.expectOne('/api/comercios/n0/afiliaciones/progreso').flush(progress([true,false,false,false]));
    http.expectOne(nodeUrl(0)).flush({...empty,writeBlocked:true,message:'Escritura no confirmada'});
    expect(c.afiliacionAmex).toBe('1'); http.expectNone(r=>true);
  });
  it('progreso sin aplicabilidad confirmada no habilita escrituras',()=>{
    fixture.detectChanges();http.expectOne('/api/comercios/n0/arbol?contexto=afiliaciones').flush({success:true,commerce:{ref:'n0'},selectedIndex:0,treeRevision:'v',tree:[{ref:'n0',name:'Raíz',levelType:5,depth:0,status:34}]});
    http.expectOne('/api/comercios/n0/afiliaciones/progreso').flush({...progress([true]),nodes:[{index:0,complete:false}]});
    expect(c.resultado?.exito).toBeFalse();fill();c.guardar();http.expectNone(r=>true);
  });
  it('botón dorado Guardar y continuar, verde Guardar y finalizar y ausencia de botones técnicos',()=>{
    start([true,true,false]);http.expectOne(nodeUrl(0)).flush(empty);fixture.detectChanges();
    const button=()=>fixture.nativeElement.querySelector('.afiliacion-actions .accion-continuar') as HTMLButtonElement;
    expect(button().textContent).toContain('Guardar y continuar');expect(button().disabled).toBeTrue();
    fill();fixture.detectChanges();expect(button().disabled).toBeFalse();
    for(const dark of [false,true]) {
      document.documentElement.classList.toggle('dark',dark);fixture.detectChanges();
      expect(getComputedStyle(button()).backgroundColor).toBe('rgb(213, 166, 67)');
    }
    document.documentElement.classList.remove('dark');
    c.progreso=progress([true,true,false],[1]);fixture.detectChanges();
    const finish=fixture.nativeElement.querySelector('.accion-finalizar');
    expect(finish.textContent).toContain('Guardar y finalizar');expect(getComputedStyle(finish).backgroundColor).toBe('rgb(21, 128, 61)');
    const text=fixture.nativeElement.textContent;
    for(const label of ['Consultar progreso','Consultar nuevamente','Actualizar datos','Verificar finalización'])expect(text).not.toContain(label);
  });
  it('afiliación registrada: actualizar azul solo con cambios y Siguiente sin escribir',()=>{
    start([true,true,false]);http.expectOne(nodeUrl(0)).flush(saved);
    c.progreso=progress([true,true,false],[0]);fixture.detectChanges();
    const update=()=>fixture.nativeElement.querySelector('.accion-editar') as HTMLButtonElement;
    expect(fixture.nativeElement.textContent).toContain('Afiliación registrada');expect(update().disabled).toBeTrue();
    c.giroAmex='otro';fixture.detectChanges();expect(update().disabled).toBeFalse();
    expect(getComputedStyle(update()).backgroundColor).toBe('rgb(29, 78, 216)');
    expect((fixture.nativeElement.querySelector('.accion-siguiente') as HTMLButtonElement).disabled).toBeTrue();
    c.giroAmex='2';fixture.detectChanges();c.siguiente();http.expectOne(nodeUrl(1)).flush(empty);
    expect(c.nodoSeleccionado).toBe('n1');http.expectNone(r=>r.method==='POST'||r.method==='PUT');
  });
  it('cascada bloqueada conserva datos confirmados y no ofrece nueva captura ni éxito global',()=>{
    start([true,false,false]);http.expectOne(nodeUrl(0)).flush(empty);fill();c.guardar();
    http.expectOne(nodeUrl(0)).flush({...saved,progress:{...progress([true,false,false],[0]),canFinalize:false,message:'Rama con nodos en otras etapas'}});
    expect(c.resultado?.exito).toBeFalse();expect(c.finalizado).toBeFalse();expect(c.afiliacionAmex).toBe('1');
    c.cerrarResultado();http.expectOne('/api/comercios/n0/afiliaciones/progreso').flush({...progress([true,false,false],[0]),canFinalize:false,message:'Rama con nodos en otras etapas'});
    http.expectOne(nodeUrl(0)).flush(saved);fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Afiliación registrada');expect(c.puedeFinalizar).toBeFalse();
    http.expectNone(r=>r.method!=='GET');
  });

});
