import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ChangeDetectorRef } from '@angular/core';
import { of } from 'rxjs';
import { PreRegistroComponent } from './preRegistro.component';
import { PreRegistroService } from '../../services/preregistro.service';
import { PreregistroAvanceService } from '../../services/preregistro-avance.service';
import { RegimenFiscalService } from '../../services/regimen-fiscal.service';
describe('Padre agrupador exento de documentación inicial',()=>{
 let c:any, api:any;
 beforeEach(()=>{
  api=jasmine.createSpyObj('avance',['subirDocumentos','crear','actualizar']);
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),provideRouter([]),
   {provide:ChangeDetectorRef,useValue:{detectChanges(){}}},
   {provide:PreRegistroService,useValue:{getTiposComercio:()=>of([])}},
   {provide:RegimenFiscalService,useValue:{getAllOptions:()=>of([])}},
   {provide:PreregistroAvanceService,useValue:api}]});
  c=TestBed.runInInjectionContext(()=>new PreRegistroComponent());
  spyOn(c,'guardarBorradorSilencioso');spyOn(c,'cargarTiposComercioCatalogo');
  c.tipoNegocioSeleccionado={id:'auditor-unico',tipoComercio:'Empresa Grupo'};
 });
 afterEach(()=>TestBed.inject(HttpTestingController).verify());
 function preparar(tipo:string,persona:string) {
  const root=c.arbolNegocioWizard[0];
  c.arbolNegocioForm.controls.nodoSeleccionado.setValue(root.id,{emitEvent:false});
  c.comercioForm.patchValue({nivel:'Entidad',tipoComercio:tipo},{emitEvent:false});
  c.datosForm.controls.tipoPersona.setValue(persona,{emitEvent:false});
  c.arbolNegocioForm.controls.comercioPorNodo.setValue(JSON.stringify({[root.id]:{nivel:'Entidad',tipoComercio:tipo}}));
  c.arbolNegocioForm.controls.datosPorSucursal.setValue(JSON.stringify({[root.id]:{tipoPersona:persona}}));
  return root;
 }
 for(const tipo of ['Entidad Agrupadora con auditor','Entidad Agrupadora con supervisor'])for(const persona of ['PF','PM'])it(`${tipo} ${persona}: avanza sin carga a primera sucursal`,()=>{
  const root=preparar(tipo,persona);
  expect(c.documentosVisibles).toEqual([]);expect(c.mostrarPasoDocumentos).toBeFalse();
  expect(c.hayDocumentosParaNodoActual()).toBeFalse();expect(c.documentosNodoCompletos(root.id,tipo)).toBeTrue();
  expect(c.construirDocumentosPayload(root.id,tipo)).toEqual([]);
  c.prospectoCreado=true;c.guidsRegistrados={[root.id]:'confirmado'};
  spyOn(c,'guardadoNodoConfirmado').and.returnValue(true);spyOn(c,'nodoActualTieneDatosCompletos').and.returnValue(true);
  spyOn(c,'primerPasoInvalido').and.returnValue(null);
  c.avanzarDespuesDeDatos();
  expect(c.arbolNegocioForm.controls.nodoSeleccionado.value).toBe(root.hijos[0].id);
  expect(api.subirDocumentos).not.toHaveBeenCalled();expect(c.registroTerminado).toBeFalse();
  c.comercioForm.patchValue({nivel:'Sucursal',tipoComercio:'Sucursales Únicas'},{emitEvent:false});
  c.datosForm.controls.tipoPersona.setValue(persona,{emitEvent:false});
  expect(c.documentosVisibles.length).toBeGreaterThan(0);
 });
 it('no hereda documentación y mantiene pendientes reales de las sucursales',()=>{
  const root=preparar('Entidad Agrupadora con auditor','PM'),branch=root.hijos[0];
  c.arbolNegocioForm.controls.datosPorSucursal.setValue(JSON.stringify({[root.id]:{tipoPersona:'PM'},[branch.id]:{tipoPersona:'PM'}}));
  c.documentosPorNodo={[root.id]:{1:{archivoNombre:'viejo.pdf'},2:{archivoNombre:'viejo.pdf'},3:{archivoNombre:'viejo.pdf'},10:{archivoNombre:'viejo.pdf'}}};
  c.documentosSucursalMismaEntidad={[branch.id]:true};
  expect(c.puedeUsarDocumentacionEntidad(branch.id)).toBeFalse();
  expect(c.documentosNodoCompletos(branch.id,'Sucursales Únicas')).toBeFalse();
 });
 it('otras entidades y nodos bajo un holding conservan sus documentos',()=>{
  for(const tipo of ['Empresa Grupo','Empresa Agrupadora','Entidad Agrupadora']){
   preparar(tipo,'PM');expect(c.mostrarPasoDocumentos).toBeTrue();
  }
  c.tipoNegocioSeleccionado={id:'empresa-holding'};
  const entity=c.arbolNegocioWizard[0].hijos[0];
  expect(c.obtenerReglasDocumentos('Entidad Agrupadora con auditor','PM',entity.id).length).toBeGreaterThan(0);
 });
 it('reanuda sin exigir documentos al padre y no termina sin transición confirmada',()=>{
  const root=preparar('Entidad Agrupadora con supervisor','PM');
  c.arbolRegistrado=[root];c.prospectoCreado=true;c.resultadoPreRegistroExitoso=true;
  spyOn(c,'primerNodoPendienteArbol').and.returnValue(undefined);
  expect(c.puedeFinalizarPreregistro()).toBeFalse();
  c.transicionDocumentalConfirmada=true;expect(c.puedeFinalizarPreregistro()).toBeTrue();
  expect(c.documentosNodoCompletos(root.id,'Entidad Agrupadora con supervisor')).toBeTrue();
 });
});
