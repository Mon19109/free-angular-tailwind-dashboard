import { TestBed, ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { RegistroAfiliacionComponent } from './registroAfiliacion.component';
import { AfiliacionesResponse } from '../../services/afiliaciones.service';

describe('RegistroAfiliacionComponent integrado con HTTP BFF', () => {
  let fixture: ComponentFixture<RegistroAfiliacionComponent>;
  let component: RegistroAfiliacionComponent;
  let http: HttpTestingController;
  const url = '/api/comercios/referencia-opaca/afiliaciones?nodeRef=referencia-opaca';
  const empty: AfiliacionesResponse = { success: true, name: 'Entidad raíz', affiliations: [], revision: 'revision', writeBlocked: false, message: '' };
  const existing: AfiliacionesResponse = { ...empty, affiliations: [
    { id: 20, processor: 'PROSA', number: '0012', businessLine: '0070' },
    { id: 10, processor: 'AMEX', number: '0034', businessLine: '0080' }
  ] };
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [RegistroAfiliacionComponent], providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ ref: 'referencia-opaca' }) } } }
    ] }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RegistroAfiliacionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    http.expectOne('/api/comercios/referencia-opaca/arbol?contexto=afiliaciones').flush({success:true,commerce:{ref:'referencia-opaca'},selectedIndex:0,tree:[
      {ref:'referencia-opaca',name:'Entidad raíz',levelType:4,depth:0,status:34},
      {ref:'sucursal',name:'Sucursal',levelType:5,depth:1,status:34},
      {ref:'caja',name:'Caja',levelType:6,depth:2,status:34}
    ]});
    fixture.detectChanges();
  });
  afterEach(() => { http.verify(); fixture.destroy(); });
  function initial(response = empty) { http.expectOne(url).flush(response); fixture.detectChanges(); }
  function fill() {
    component.afiliacionAmex = '0034'; component.giroAmex = '0080';
    component.afiliacionProsa = '0012'; component.giroProsa = '0070';
    fixture.detectChanges();
  }
  it('consulta con referencia y cookies; bloquea mientras carga y muestra nombre raíz del BFF', () => {
    expect(fixture.nativeElement.textContent).toContain('Consultando afiliaciones...');
    expect(fixture.nativeElement.querySelector('input').disabled).toBeTrue();
    const req = http.expectOne(url); expect(req.request.method).toBe('GET'); expect(req.request.withCredentials).toBeTrue();
    req.flush(empty); fixture.detectChanges();
    expect(component.nombreComercio).toBe('Entidad raíz');
    expect(fixture.nativeElement.querySelector('app-processing-overlay')).toBeNull();
    expect(component.afiliacionAmex).toBe(''); expect(component.puedeGuardar).toBeFalse();
  });
  it('mapea IDs y campos por procesador independientemente del orden', () => {
    initial(existing); expect(component.afiliacionProsa).toBe('0012'); expect(component.giroAmex).toBe('0080');
    component.afiliacionAmex = '0099'; component.guardar();
    const req = http.expectOne(url); expect(req.request.method).toBe('PUT');
    expect(req.request.body.affiliations).toEqual([
      { id: 10, processor: 'AMEX', number: '0099', businessLine: '0080' },
      { id: 20, processor: 'PROSA', number: '0012', businessLine: '0070' }
    ]);
    fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('Actualizando afiliaciones...');
    req.flush({ ...existing, affiliations: existing.affiliations.map(row => row.processor === 'AMEX' ? { ...row, number: '0099' } : row) }); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Actualización exitosa');
    expect(fixture.nativeElement.querySelector('.resultado-icono.exito')).not.toBeNull();
  });
  it('POST sin IDs, sin tokens, conserva ceros, evita doble clic y después usa PUT', () => {
    initial(); fill(); component.guardar(); component.guardar(); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Guardando afiliaciones...');
    expect(fixture.nativeElement.querySelector('input').disabled).toBeTrue();
    const req = http.expectOne(url); expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('X-Portal-Request')).toBe('1');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    expect(req.request.body.affiliations[0]).toEqual({ processor: 'AMEX', number: '0034', businessLine: '0080' });
    expect(component.procesando).toBeTrue();
    req.flush(existing); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Registro exitoso');
    expect(fixture.nativeElement.textContent).toContain('Las afiliaciones se guardaron correctamente');
    expect(component.procesando).toBeFalse();
    component.resultado = null; component.afiliacionAmex = '0007'; component.guardar();
    const update = http.expectOne(url); expect(update.request.method).toBe('PUT'); update.flush({ ...existing, affiliations: existing.affiliations.map(row => row.processor === 'AMEX' ? { ...row, number: '0007' } : row) });
  });
  it('una sola afiliación informa limitación y no permite escritura', () => {
    initial({ ...existing, affiliations: [existing.affiliations[0]], writeBlocked: true, message: 'No se confirman operaciones parciales' });
    fill(); component.guardar(); http.expectNone(url);
    expect(component.bloqueado).toBeTrue(); expect(fixture.nativeElement.textContent).toContain('No se confirman operaciones parciales');
  });
  for (const status of [400, 403, 500]) it(`error HTTP ${status}: cierra overlay, X roja y conserva captura`, () => {
    initial(); fill(); component.guardar();
    http.expectOne(url).flush({ message: 'No fue posible verificar el guardado' }, { status, statusText: 'Error' });
    fixture.detectChanges();
    expect(component.afiliacionAmex).toBe('0034'); expect(component.giroProsa).toBe('0070');
    expect(component.procesando).toBeFalse(); expect(component.puedeGuardar).toBeFalse();
    expect(fixture.nativeElement.querySelector('.resultado-icono.error')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-processing-overlay')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('No fue posible verificar el guardado');
    component.resultado = null; component.consultar();
    const get = http.expectOne(url); expect(get.request.method).toBe('GET'); get.flush(existing);
    expect(component.verificado).toBeTrue();
  });
  it('confirmación incompleta conserva datos capturados y no muestra éxito', () => {
    initial(); fill(); component.guardar();
    http.expectOne(url).flush({ ...existing, affiliations: [existing.affiliations[0]] });
    expect(component.resultado?.exito).toBeFalse(); expect(component.afiliacionAmex).toBe('0034');
    expect(component.procesando).toBeFalse();
  });
  it('fallo GET no habilita alta ni muestra éxito', () => {
    http.expectOne(url).flush({}, { status: 502, statusText: 'Error' }); fixture.detectChanges();
    fill(); component.guardar(); http.expectNone(url);
    expect(component.verificado).toBeFalse(); expect(component.resultado?.exito).toBeFalse();
  });
  it('respuesta de negocio fallida y respuesta inválida no se aceptan como éxito', () => {
    initial(); fill(); component.guardar();
    http.expectOne(url).flush({ success: false });
    expect(component.resultado?.exito).toBeFalse(); expect(component.afiliacionAmex).toBe('0034');
    component.resultado = null; component.consultar();
    http.expectOne(url).flush({ ...empty, affiliations: [{ processor: 'OTRO' }] });
    expect(component.verificado).toBeFalse(); expect(component.procesando).toBeFalse();
  });
  it('consulta caja de forma independiente y guarda su referencia, sin usar la sucursal', () => {
    initial(existing);const caja=component.arbol[0].hijos[0].hijos[0];
    component.seleccionarNodo(caja);expect(component.afiliacionAmex).toBe('');expect(component.nombreComercio).toBe('Caja');
    const nodeUrl='/api/comercios/referencia-opaca/afiliaciones?nodeRef=caja';
    http.expectOne(nodeUrl).flush({...empty,name:'Caja'});fill();component.guardar();
    const req=http.expectOne(nodeUrl);expect(req.request.method).toBe('POST');expect(req.request.body.affiliations[0].id).toBeUndefined();
    req.flush({...existing,name:'Caja'});component.resultado=null;
    component.seleccionarNodo(component.arbol[0]);http.expectOne(url).flush(existing);
    expect(component.nombreComercio).toBe('Entidad raíz');expect(component.afiliacionAmex).toBe('0034');
  });
  it('cancela la consulta anterior al cambiar de nodo y no conserva IDs ni valores del padre', () => {
    const old=http.expectOne(url);
    component.seleccionarNodo(component.arbol[0].hijos[0]);expect(old.cancelled).toBeTrue();
    http.expectOne('/api/comercios/referencia-opaca/afiliaciones?nodeRef=sucursal').flush({...empty,name:'Sucursal'});
    expect(component.nombreComercio).toBe('Sucursal');expect(component.afiliacionAmex).toBe('');expect(component.verificado).toBeTrue();
  });
  it('advierte cambios pendientes, permite cancelar y descartar sin enviar escrituras', () => {
    initial(existing);component.afiliacionAmex='cambio';component.seleccionarNodo(component.arbol[0].hijos[0]);
    expect(component.nodoPendiente?.ref).toBe('sucursal');expect(component.nodoSeleccionado).toBe('referencia-opaca');http.expectNone(r=>true);
    component.nodoPendiente=null;expect(component.afiliacionAmex).toBe('cambio');
    component.seleccionarNodo(component.arbol[0].hijos[0]);component.confirmarCambioNodo();
    http.expectOne('/api/comercios/referencia-opaca/afiliaciones?nodeRef=sucursal').flush({...empty,name:'Sucursal'});
    expect(component.afiliacionAmex).toBe('');
  });
  it('minimiza panel y ramas conservando formulario y selección, sin consultas; estilos claro y oscuro', () => {
    initial(existing);component.afiliacionAmex='sin guardar';
    const dark=document.documentElement.classList.contains('dark');
    try {
      document.documentElement.classList.remove('dark');fixture.detectChanges();
      const light=getComputedStyle(fixture.nativeElement.querySelector('.tree-panel')).backgroundImage;
      document.documentElement.classList.add('dark');fixture.detectChanges();
      expect(getComputedStyle(fixture.nativeElement.querySelector('.tree-panel')).backgroundImage).not.toBe(light);
      expect(fixture.nativeElement.querySelectorAll('.tree-node').length).toBe(3);
      component.alternarNodo('sucursal');fixture.detectChanges();expect(fixture.nativeElement.querySelectorAll('.tree-node').length).toBe(2);
      fixture.nativeElement.querySelector('.tree-collapse-btn').click();fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.tree-list')).toBeNull();expect(fixture.nativeElement.querySelector('.tree-collapsed-card').textContent).toContain('Entidad raíz');
      fixture.nativeElement.querySelector('.tree-collapse-btn').click();fixture.detectChanges();
      expect(component.afiliacionAmex).toBe('sin guardar');expect(component.nodoSeleccionado).toBe('referencia-opaca');http.expectNone(r=>true);
    } finally {document.documentElement.classList.toggle('dark',dark);}
  });

  for(const level of [5,4,3]) it(`representa el paquete con raíz ${level}, ramas y cajas; selecciona el nodo de entrada`,()=>{
    initial();const tree:any[]=[];
    const add=(level:number,depth:number)=>{
      tree.push({ref:'nodo-'+tree.length,name:'Nodo '+tree.length,levelType:level,depth,status:34});
      if(level<6){add(level+1,depth+1);if(level===3||level===4)add(level+1,depth+1);}
    };
    add(level,0);component.cargarArbol();
    http.expectOne('/api/comercios/referencia-opaca/arbol?contexto=afiliaciones').flush({success:true,commerce:{ref:tree[0].ref},tree,selectedIndex:tree.length-1});
    expect(component.nodoSeleccionado).toBe(tree.at(-1).ref);expect(component.afiliacionAmex).toBe('');
    http.expectOne('/api/comercios/nodo-0/afiliaciones?nodeRef='+tree.at(-1).ref).flush({...empty,name:tree.at(-1).name});
    fixture.detectChanges();expect(fixture.nativeElement.querySelectorAll('.tree-node').length).toBe(tree.length);
    expect(fixture.nativeElement.querySelectorAll('.fa-cash-register').length).toBe(tree.filter(n=>n.levelType===6).length);
    expect(component.arbol[0].levelType).toBe(level);
  });

});
