import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { RegistroContratoComponent } from './registroContrato.component';
import { Subject, of } from 'rxjs';
import { SessionRefreshService } from '../../services/session-refresh.service';
import { ContratosService, CAMPOS_FECHAS_CONTRATO } from '../../services/contratos.service';
import { DatePickerComponent } from '../../shared/components/form/date-picker/date-picker.component';
import { By } from '@angular/platform-browser';
const ref='11111111-1111-4111-8111-111111111111', child='22222222-2222-4222-8222-222222222222';
const url=`/api/comercios/${ref}/nodos/${ref}/contrato`;
const fields = () => ({
  dispatchDate1: '2026-06-13',
  dispatchDate2: null,
  dispatchDate3: null,
  contractSignatureDate: null,
  observations: 'Original'
});

const emptyFields = () => ({
  dispatchDate1: null,
  dispatchDate2: null,
  dispatchDate3: null,
  contractSignatureDate: null,
  observations: null
});

const response = (data = fields()) => ({
  success: true,
  exists: true,
  canEdit: true,
  canCreate: false,
  revision: 'a'.repeat(64),
  fields: data
});

const missingResponse = (canCreate = true) => ({
  success: true,
  exists: false,
  canEdit: false,
  canCreate,
  revision: 'a'.repeat(64),
  fields: emptyFields()
});

const childUrl =
  `/api/comercios/${ref}/nodos/${child}/contrato`;
describe('Contratos pantalla independiente',()=>{
 let c:RegistroContratoComponent,http:HttpTestingController;
 let renovada: Subject<void>;
 beforeEach(()=>{
  renovada = new Subject<void>();
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),
   {provide:SessionRefreshService,useValue:{renovada$:renovada.asObservable(),esperarRenovacion:()=>of(undefined)}},
   {provide:ActivatedRoute,useValue:{snapshot:{queryParamMap:convertToParamMap({ref})}}}]});
  http=TestBed.inject(HttpTestingController);c=TestBed.runInInjectionContext(()=>new RegistroContratoComponent());c.ngOnInit();
  http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[{ref,name:'Padre',levelType:4,depth:0,status:19},{ref:child,name:'Sucursal',levelType:5,depth:1,status:19}]});
 });
 afterEach(()=>http.verify());
 it('carga fechas existentes sin valores inventados, con distribución y fechas sin zona horaria',()=>{
  http.expectOne(url).flush(response());
  expect(c.campos.dispatchDate1).toBe('2026-06-13');expect(c.campos.dispatchDate2).toBeNull();
  expect(c.nombreNodo).toBe('Padre');expect(c.puedeGuardar).toBeFalse();
 });
 it('PUT parcial de fechas y GET de confirmación conservan fecha exacta, sin campos protegidos',()=>{
  http.expectOne(url).flush(response());c.campos.dispatchDate2='2026-12-16';c.guardar();c.guardar();
  const put=http.expectOne(r=>r.method==='PUT');
  expect(put.request.body.dispatchDate2).toBe('2026-12-16');
  expect(put.request.body.articlesOfIncorporation).toBeUndefined();expect(put.request.body.costCatalogUploadDate).toBeUndefined();
  const saved={...fields(),dispatchDate2:'2026-12-16'} as any;put.flush(response(saved));
  expect(c.resultado).toBeNull();http.expectOne(url).flush(response(saved));
  expect(c.resultado?.exito).toBeTrue();expect(c.campos.dispatchDate2).toBe('2026-12-16');
 });
 it('conserva captura ante error de PUT y no reenvía automáticamente',()=>{
  http.expectOne(url).flush(response());c.campos.observations='Captura';c.guardar();
  http.expectOne(r=>r.method==='PUT').flush({}, {status:502,statusText:'Error'});
  expect(c.campos.observations).toBe('Captura');expect(c.resultado?.exito).toBeFalse();expect(c.puedeGuardar).toBeFalse();
 });
 it('detalle ausente sin autorización no permite crear', () => {
  http.expectOne(url).flush(missingResponse(false));

  expect(c.aviso).toContain('No existe detalle legal');
  expect(c.puedeCrear).toBeFalse();
  expect(c.puedeCapturarFechas).toBeFalse();
  expect(c.puedeCapturarObservaciones).toBeFalse();
  expect(c.puedeGuardar).toBeFalse();

  c.guardar();

  http.expectNone(
    r => r.method === 'POST' || r.method === 'PUT'
  );
});
 it('consulta la sucursal seleccionada y cancela la respuesta tardía del padre',()=>{
  const pending=http.expectOne(url);c.seleccionarNodo(c.arbol[0].hijos[0]);
  expect(pending.cancelled).toBeTrue();expect(c.nombreNodo).toBe('Sucursal');expect(c.campos.dispatchDate1).toBeNull();
  expect(c.autorizado).toBeFalse();
  http.expectOne(`/api/comercios/${ref}/nodos/${child}/contrato`).flush(response());
  expect(c.autorizado).toBeTrue();
  c.seleccionarNodo(c.arbol[0]);http.expectOne(url).flush(response());expect(c.campos.dispatchDate1).toBe('2026-06-13');
 });
 for(const levelType of [6,7])it(`nivel ${levelType} no consulta ni guarda contratos`,()=>{
  http.expectOne(url).flush(response());
  c.campos.observations='Captura pendiente';
  c.seleccionarNodo({...c.arbol[0].hijos[0],levelType});
  expect(c.nodoSeleccionado).toBe(ref);expect(c.nodoPendiente).toBeNull();
  expect(c.campos.observations).toBe('Captura pendiente');
  http.expectNone(r=>r.url.endsWith('/contrato'));
 });
 for(const levelType of [6,7])it(`árbol de nivel ${levelType} conserva jerarquía sin selección ni formulario`,()=>{
  http.expectOne(url).flush(response());
  const fixture=TestBed.createComponent(RegistroContratoComponent);fixture.detectChanges();
  http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[{ref,name:'No aplicable',levelType,depth:0,status:19}]});
  fixture.detectChanges();const instance=fixture.componentInstance, element:HTMLElement=fixture.nativeElement;
  expect(instance.nodoSeleccionado).toBe('');expect(instance.mostrarFormulario).toBeFalse();
  expect(element.querySelector('app-date-picker')).toBeNull();
  expect((element.querySelector('.tree-node') as HTMLButtonElement).disabled).toBeTrue();
  (element.querySelector('.tree-node') as HTMLButtonElement).click();
  instance.guardar();instance.consultarDeNuevo();
  expect(element.textContent).toContain('No aplica registro de contrato');
  http.expectNone(r=>r.url.endsWith('/contrato'));
 });
 it('cajas y operadores visibles no cambian la selección autorizada mediante click',()=>{
  http.expectOne(url).flush(response());
  const fixture=TestBed.createComponent(RegistroContratoComponent);fixture.detectChanges();
  http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[
   {ref,name:'Padre',levelType:3,depth:0,status:19},
   {ref:child,name:'Caja',levelType:6,depth:1,status:19},
   {ref:'operador',name:'Operador',levelType:7,depth:2,status:19}]});
  http.expectOne(url).flush(response());fixture.detectChanges();
  const buttons=Array.from(fixture.nativeElement.querySelectorAll('.tree-node')) as HTMLButtonElement[];
  expect(buttons.map(b=>b.disabled)).toEqual([false,true,true]);
  buttons[1].click();buttons[2].click();
  expect(fixture.componentInstance.nodoSeleccionado).toBe(ref);
  http.expectNone(r=>r.url.endsWith('/contrato'));
 });
 it('error GET no se presenta como registro inexistente',()=>{
  http.expectOne(url).flush({}, {status:503,statusText:'Error'});
  expect(c.resultado?.exito).toBeFalse();expect(c.aviso).not.toContain('No existe detalle');
 });
 it('no confirma un HTTP 200 con fechas diferentes y conserva captura',()=>{
  http.expectOne(url).flush(response());c.campos.dispatchDate2='2026-12-16';c.guardar();
  http.expectOne(r=>r.method==='PUT').flush(response());expect(c.resultado?.exito).toBeFalse();expect(c.campos.dispatchDate2).toBe('2026-12-16');
 });
 it('renderiza cuatro fechas, observaciones y controles de Afiliaciones sin modificar ese componente',()=>{
  http.expectOne(url).flush(response());
  const fixture=TestBed.createComponent(RegistroContratoComponent);
    fixture.detectChanges();
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({success:true,tree:[{ref,name:'Padre',levelType:4,depth:0,status:19}]});
    http.expectOne(url).flush(response());fixture.detectChanges();const element:HTMLElement=fixture.nativeElement;
  expect(element.querySelectorAll('app-date-picker').length).toBe(4);
  const calendars = fixture.debugElement.queryAll(By.directive(DatePickerComponent));
  for (const calendar of calendars) expect(calendar.injector.get(DatePickerComponent).maxDate).toBe(c.fechaMaxima);
  expect(element.textContent).toContain('Registro de Envío de Contratos - Padre');
  expect(element.querySelector('.tree-panel')).not.toBeNull();expect(element.textContent).toContain('Registrar fecha');
expect(element.querySelector('.accion-registrar-contrato')).not.toBeNull();
expect(element.querySelector('.accion-registrar-contrato .fa-pen')).toBeNull();
 });
 it('detalle ausente autorizado permite capturar fechas pero no observaciones', () => {
  http.expectOne(url).flush(missingResponse());

  expect(c.existeDetalle).toBeFalse();
  expect(c.autorizado).toBeFalse();
  expect(c.puedeCrear).toBeTrue();

  expect(c.puedeCapturarFechas).toBeTrue();
  expect(c.puedeCapturarObservaciones).toBeFalse();

  expect(c.puedeGuardar).toBeFalse();

  c.campos.dispatchDate1 = '2026-12-18';

  expect(c.puedeGuardar).toBeTrue();
});
it('POST registra únicamente fechas capturadas y confirma mediante GET', () => {
  http.expectOne(url).flush(missingResponse());

  c.campos.dispatchDate1 = '2026-12-18';
  c.campos.contractSignatureDate = '2026-12-17';

  c.guardar();
  c.guardar();

  const post = http.expectOne(
    r => r.method === 'POST' && r.url === url
  );

  expect(post.request.body).toEqual({
    dispatchDate1: '2026-12-18',
    contractSignatureDate: '2026-12-17',
    revision: 'a'.repeat(64)
  });

  expect(post.request.withCredentials).toBeTrue();

  expect(
    post.request.headers.get('X-Portal-Request')
  ).toBe('1');

  const saved = {
    ...emptyFields(),
    dispatchDate1: '2026-12-18',
    contractSignatureDate: '2026-12-17'
  };

  const confirmed = {
    ...response(),
    fields: saved,
    revision: 'b'.repeat(64)
  };

  post.flush(confirmed);

  expect(c.resultado).toBeNull();

  http.expectOne(url).flush(confirmed);

  expect(c.resultado?.exito).toBeTrue();
  expect(c.existeDetalle).toBeTrue();
  expect(c.puedeCrear).toBeFalse();
  expect(c.autorizado).toBeTrue();
  expect(c.puedeCapturarObservaciones).toBeTrue();
  expect(c.cambiosPendientes).toBeFalse();
  expect(c.puedeGuardar).toBeFalse();

  http.expectNone(r => r.method === 'PUT');
});
it('no ejecuta POST cuando no hay fechas capturadas', () => {
  http.expectOne(url).flush(missingResponse());

  expect(c.puedeGuardar).toBeFalse();

  c.guardar();

  http.expectNone(
    r => r.method === 'POST' || r.method === 'PUT'
  );
});
it('error POST conserva fechas y bloquea reintentos automáticos', () => {
  http.expectOne(url).flush(missingResponse());

  c.campos.dispatchDate1 = '2026-12-18';
  c.guardar();

  http.expectOne(
    r => r.method === 'POST' && r.url === url
  ).flush({}, {
    status: 502,
    statusText: 'Error'
  });

  expect(c.campos.dispatchDate1).toBe('2026-12-18');
  expect(c.resultado?.exito).toBeFalse();
  expect(c.puedeCrear).toBeFalse();
  expect(c.autorizado).toBeFalse();
  expect(c.puedeGuardar).toBeFalse();

  c.guardar();

  http.expectNone(
    r => r.method === 'POST' || r.method === 'PUT'
  );
});
it('POST con respuesta incorrecta no confirma el registro', () => {
  http.expectOne(url).flush(missingResponse());

  c.campos.dispatchDate1 = '2026-12-18';
  c.guardar();

  http.expectOne(
    r => r.method === 'POST' && r.url === url
  ).flush(response());

  expect(c.resultado?.exito).toBeFalse();
  expect(c.campos.dispatchDate1).toBe('2026-12-18');
  expect(c.puedeGuardar).toBeFalse();

  http.expectNone(url);
});
it('después de crear utiliza PUT para registrar otra fecha', () => {
  http.expectOne(url).flush(missingResponse());

  c.campos.dispatchDate1 = '2026-12-18';
  c.guardar();

  const saved = {
    ...emptyFields(),
    dispatchDate1: '2026-12-18'
  };

  const confirmed = {
    ...response(),
    fields: saved,
    revision: 'b'.repeat(64)
  };

  http.expectOne(
    r => r.method === 'POST' && r.url === url
  ).flush(confirmed);

  http.expectOne(url).flush(confirmed);

  c.resultado = null;
  c.campos.dispatchDate2 = '2026-12-17';

  c.guardar();

  const put = http.expectOne(
    r => r.method === 'PUT' && r.url === url
  );

  expect(put.request.body.dispatchDate1).toBe('2026-12-18');
  expect(put.request.body.dispatchDate2).toBe('2026-12-17');
  expect(put.request.body.revision).toBe('b'.repeat(64));

  const updated = {
    ...confirmed,
    revision: 'c'.repeat(64),
    fields: {
      ...saved,
      dispatchDate2: '2026-12-17'
    }
  };

  put.flush(updated);

  http.expectOne(url).flush(updated);

  expect(c.resultado).toEqual(jasmine.objectContaining({ exito: true }));

  http.expectNone(r => r.method === 'POST');
});
it('Siguiente consulta y selecciona la sucursal autorizada', () => {
  http.expectOne(url).flush(response());

  expect(c.haySiguiente).toBeTrue();
  expect(c.puedeContinuar).toBeTrue();

  c.siguienteComercio();

  expect(c.buscandoSiguiente).toBeTrue();

  http.expectOne(childUrl).flush(missingResponse());

  expect(c.nodoSeleccionado).toBe(child);
  expect(c.nombreNodo).toBe('Sucursal');

  http.expectOne(childUrl).flush(missingResponse());

  expect(c.campos.dispatchDate1).toBeNull();
  expect(c.puedeCrear).toBeTrue();
  expect(c.puedeCapturarFechas).toBeTrue();
  expect(c.buscandoSiguiente).toBeFalse();
  expect(c.procesando).toBeFalse();
  expect(c.haySiguiente).toBeFalse();

  http.expectNone(
    r => r.method === 'POST' || r.method === 'PUT'
  );
});
it('Siguiente no selecciona una sucursal sin autorización', () => {
  http.expectOne(url).flush(response());

  c.siguienteComercio();

  http.expectOne(childUrl).flush(missingResponse(false));

  expect(c.nodoSeleccionado).toBe(ref);
  expect(c.nombreNodo).toBe('Padre');

  expect(c.aviso).toContain(
    'No hay más comercios autorizados'
  );

  expect(c.buscandoSiguiente).toBeFalse();
  expect(c.procesando).toBeFalse();

  http.expectNone(childUrl);
});
it('Siguiente solicita confirmación cuando hay cambios pendientes', () => {
  http.expectOne(url).flush(response());

  c.campos.dispatchDate2 = '2026-12-18';

  c.siguienteComercio();

  http.expectOne(childUrl).flush(missingResponse());

  expect(c.nodoSeleccionado).toBe(ref);
  expect(c.nodoPendiente?.ref).toBe(child);
  expect(c.campos.dispatchDate2).toBe('2026-12-18');

  http.expectNone(childUrl);

  c.confirmarCambio();

  http.expectOne(childUrl).flush(missingResponse());

  expect(c.nodoSeleccionado).toBe(child);
  expect(c.nodoPendiente).toBeNull();
  expect(c.campos.dispatchDate2).toBeNull();
  expect(c.cambiosPendientes).toBeFalse();
});
it('Siguiente conserva el comercio actual si falla la consulta', () => {
  http.expectOne(url).flush(response());

  c.siguienteComercio();

  http.expectOne(childUrl).flush({}, {
    status: 503,
    statusText: 'Error'
  });

  expect(c.nodoSeleccionado).toBe(ref);
  expect(c.resultado?.exito).toBeFalse();
  expect(c.buscandoSiguiente).toBeFalse();
  expect(c.procesando).toBeFalse();

  http.expectNone(
    r => r.method === 'POST' || r.method === 'PUT'
  );
});
it('Siguiente excluye comercios fuera del estatus 19', () => {
  http.expectOne(url).flush(response());

  c.arbol[0].hijos[0].status = 33;

  expect(c.haySiguiente).toBeFalse();
  expect(c.puedeContinuar).toBeFalse();

  c.siguienteComercio();

  http.expectNone(childUrl);

  expect(c.nodoSeleccionado).toBe(ref);
});
for (const creando of [true, false]) for (const key of CAMPOS_FECHAS_CONTRATO) it(`bloquea captura futura ${key}, creación=${creando}`, () => {
  http.expectOne(url).flush(creando ? missingResponse() : response());
  c.campos[key] = '9999-12-31';c.guardar();
  expect(c.resultado).toEqual(jasmine.objectContaining({exito:false,mensaje:'La fecha no puede ser posterior al día de hoy'}));
  expect(c.campos[key]).toBe('9999-12-31');http.expectNone(r=>r.url.endsWith('/contrato'));
});
it('fecha de México no se adelanta al cambiar el día UTC', () => {
  http.expectOne(url).flush(response());const api=TestBed.inject(ContratosService);
  expect(api.hoyMexico(new Date('2026-12-19T05:59:59Z'))).toBe('2026-12-18');
  expect(api.hoyMexico(new Date('2026-12-19T06:00:00Z'))).toBe('2026-12-19');
  for (const method of ['crear','guardar'] as const) {
    expect(()=>api[method](ref,ref,{...c.campos,dispatchDate1:'9999-12-31'},'a'.repeat(64))).toThrowError('La fecha no puede ser posterior al día de hoy');
    expect(()=>api[method](ref,ref,{...c.campos,dispatchDate1:'2026-02-30'},'a'.repeat(64))).toThrowError('Fecha contractual inválida');
  }
  http.expectNone(r=>r.url.endsWith('/contrato'));
});
for (const levelType of [6, 7]) it(`Siguiente no consulta nodos de nivel ${levelType}`, () => {
  http.expectOne(url).flush(response());
  c.arbol[0].hijos[0].levelType = levelType;
  expect(c.haySiguiente).toBeFalse();
  c.siguienteComercio();
  http.expectNone(childUrl);
  expect(c.nodoSeleccionado).toBe(ref);
});
for (const fallaHttp of [true, false]) it(`GET posterior al POST no confirmado conserva captura (HTTP=${fallaHttp})`, () => {
  http.expectOne(url).flush(missingResponse());
  c.campos.dispatchDate1 = '2026-12-18';
  c.campos.observations = 'No enviar al crear';
  c.guardar();
  const post = http.expectOne(r => r.method === 'POST' && r.url === url);
  expect(post.request.body).toEqual({dispatchDate1: '2026-12-18', revision: 'a'.repeat(64)});
  post.flush({...response(), fields: {...emptyFields(), dispatchDate1: '2026-12-18'}});
  const confirmacion = http.expectOne(url);
  if (fallaHttp) confirmacion.flush({}, {status: 503, statusText: 'Unavailable'});
  else confirmacion.flush({...response(), fields: emptyFields()});
  expect(c.resultado).toEqual(jasmine.objectContaining({exito: false}));
  expect(c.campos.dispatchDate1).toBe('2026-12-18');
  expect(c.puedeGuardar).toBeFalse();
  c.guardar();
  http.expectNone(r => r.url.endsWith('/contrato'));
});
for (const fallaRenovacion of [false, true]) it(`renovación durante Siguiente no selecciona referencias obsoletas (error=${fallaRenovacion})`, () => {
  http.expectOne(url).flush(response());
  c.campos.dispatchDate2 = '2026-12-18';
  c.siguienteComercio();
  const destino = http.expectOne(childUrl);
  renovada.next();
  http.expectOne(`/api/comercios/${ref}/nodos/${ref}/vigencia-contexto`).flush({success:true,valid:true,expiresAt:Date.now()+60000});
  destino.flush(missingResponse());
  expect(c.nodoSeleccionado).toBe(ref);
  expect(c.nodoPendiente).toBeNull();
  const renovacion = http.expectOne(`/api/comercios/${ref}/nodos/${ref}/renovar-contexto`);
  const nuevoRef = '33333333-3333-4333-8333-333333333333';
  const nuevoHijo = '44444444-4444-4444-8444-444444444444';
  if (fallaRenovacion) {
    renovacion.flush({}, {status:503,statusText:'Unavailable'});
    expect(c.errorContexto).toBeTrue();
    expect(c.puedeContinuar).toBeFalse();
    expect(c.puedeGuardar).toBeFalse();
    expect(c.nodoSeleccionado).toBe(ref);
  } else {
    renovacion.flush({success:true,commerce:{ref:nuevoRef},selectedIndex:0,tree:[
      {ref:nuevoRef,name:'Padre',levelType:4,depth:0,status:19},
      {ref:nuevoHijo,name:'Sucursal',levelType:5,depth:1,status:19}
    ]});
    expect(c.nodoSeleccionado).toBe(nuevoRef);
    expect(c.puedeContinuar).toBeTrue();
  }
  expect(c.campos.dispatchDate2).toBe('2026-12-18');
  expect(c.buscandoSiguiente).toBeFalse();
  expect(c.recuperando).toBeFalse();
  http.expectNone(r => r.url.endsWith('/contrato'));
});
});
