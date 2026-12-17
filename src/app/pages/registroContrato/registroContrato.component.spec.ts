import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { RegistroContratoComponent } from './registroContrato.component';
const ref='11111111-1111-4111-8111-111111111111', child='22222222-2222-4222-8222-222222222222';
const url=`/api/comercios/${ref}/nodos/${ref}/contrato`;
const fields=()=>({dispatchDate1:'2026-06-13',dispatchDate2:null,dispatchDate3:null,contractSignatureDate:null,observations:'Original'});
const response=(data=fields())=>({success:true,exists:true,canEdit:true,revision:'a'.repeat(64),fields:data});
describe('Contratos pantalla independiente',()=>{
 let c:RegistroContratoComponent,http:HttpTestingController;
 beforeEach(()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),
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
 it('detalle ausente muestra campos vacíos y no permite crear',()=>{
  http.expectOne(url).flush({...response(),exists:false,canEdit:false,fields:{dispatchDate1:null,dispatchDate2:null,dispatchDate3:null,contractSignatureDate:null,observations:null}});
  expect(c.aviso).toContain('No existe detalle legal');expect(c.puedeGuardar).toBeFalse();c.guardar();
  http.expectNone(r=>r.method==='POST'||r.method==='PUT');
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
  c.seleccionarNodo({...c.arbol[0].hijos[0],levelType});
  expect(c.campos.dispatchDate1).toBeNull();expect(c.autorizado).toBeFalse();
  c.campos.observations='Intento';c.guardar();expect(c.puedeGuardar).toBeFalse();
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
  expect(element.textContent).toContain('Registro de Envío de Contratos - Padre');
  expect(element.querySelector('.tree-panel')).not.toBeNull();expect(element.textContent).toContain('Actualizar datos');
 });
});
