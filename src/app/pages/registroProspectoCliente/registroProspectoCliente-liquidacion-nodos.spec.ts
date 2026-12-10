import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { SeguimientoProspectoService } from '../../services/seguimiento-prospecto.service';
import { RegistroProspectoClienteComponent } from './registroProspectoCliente.component';

describe('Liquidación pública por nodo, independiente de accesos',()=>{
 let c:any, api:any, confirmed:Record<string,string>;
 beforeEach(()=>{
  api=jasmine.createSpyObj('Seguimiento',['consultarArbol','consultarLiquidacionNodo','guardarLiquidacion','guardarDispersionEnRed','guardarAccesos','consultarDocumentos','finalizarLiquidacion','completar','configurarLiquidacionAgrupadora']);
  TestBed.configureTestingModule({providers:[provideHttpClient(),{provide:ActivatedRoute,useValue:{}},{provide:SeguimientoProspectoService,useValue:api}]});
  c=TestBed.runInInjectionContext(()=>new RegistroProspectoClienteComponent());
  c.enlaceAutorizado=true;c.nodoSeleccionado='root';c.liquidacionConsultada=true;c.liquidacionRegistrada=true;
  c.arbol=[{id:'root',nombre:'Entidad',nivel:'entidad',levelType:4,hijos:[1,2,3].map(i=>({id:`s${i}`,nombre:`Sucursal ${i}`,nivel:'sucursal',levelType:5,hijos:[{id:`box${i}`,nivel:'caja',levelType:6},{id:`terminal${i}`,nivel:'terminal',levelType:7}]}))}];
  confirmed={root:'OTHER_BANK'};
  api.finalizarLiquidacion.and.returnValue(of({success:true,complete:true,idStatus:33}));
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({success:true,status:31,dispersionAccount:confirmed[id]||null,cuentaCLConfirmada:!!confirmed[id],hasPlatformAccess:false,permissions:{editLiquidation:true,editAccess:false}}));
  api.consultarDocumentos.and.returnValue(of({success:true,documents:[]}));
  spyOn(c,'consultarCuentaNodoPublico').and.callFake(()=>c.consultarLiquidacionNodo());
 });
 it('guardar padre avanza a la siguiente liquidación y mantiene accesos bloqueados',async()=>{
  c.modalLiquidacion='guardada';c.aceptarModalLiquidacion();await Promise.resolve();await Promise.resolve();
  expect(c.nodoSeleccionado).toBe('s1');expect(c.liquidacionPublicaBloqueada).toBeFalse();expect(c.pasoActivo).toBe('liquidacion');
  expect(api.guardarAccesos).not.toHaveBeenCalled();expect(api.consultarLiquidacionNodo).toHaveBeenCalledWith('s1');
 });
 it('Entidad + 1 sucursal + caja: omite cajas y permite guardar sucursal',async()=>{
  c.arbol[0].hijos=c.arbol[0].hijos.slice(0,1);
  await c.continuarSiguienteLiquidacion();expect(c.nodoSeleccionado).toBe('s1');expect(c.liquidacionPublicaBloqueada).toBeFalse();
  expect(api.consultarLiquidacionNodo.calls.allArgs().every((args:any[])=>!String(args[0]).includes('box'))).toBeTrue();
 });
 it('individual sucursal + caja: solo reconsulta estado final, no cambia estatus ni registra accesos',async()=>{
  c.arbol=[{id:'root',nombre:'Sucursal',nivel:'sucursal',levelType:5,hijos:[{id:'box',nivel:'caja',levelType:6}]}];
  await c.continuarSiguienteLiquidacion();expect(c.nodoSeleccionado).toBe('root');
  expect(api.consultarLiquidacionNodo.calls.allArgs()).toEqual([['root'],['root']]);expect(api.finalizarLiquidacion).toHaveBeenCalledOnceWith('root');expect(api.guardarAccesos).not.toHaveBeenCalled();
 });
 it('última sucursal vuelve a entidad pendiente cuando el BFF no confirma la finalización', async () => {
  c.nodoSeleccionado = 's3';

  confirmed = {
    s3: 'NETWORK'
  };

  api.finalizarLiquidacion.and.returnValue(
    of({
      success: true,
      complete: false,
      idStatus: 31
    })
  );

  spyOn(c, 'nodoRegistroCompleto')
    .and.throwError('No debe consultar accesos');

  await c.continuarSiguienteLiquidacion();

  expect(api.finalizarLiquidacion)
    .toHaveBeenCalledOnceWith('s3');

  expect(c.nodoSeleccionado)
    .toBe('root');

  expect(api.guardarAccesos)
    .not.toHaveBeenCalled();
});
 it('avanza directamente al siguiente nodo sin consultar todas las cuentas ni reenviar', async () => {
  confirmed = {
    root: 'OTHER_BANK',
    s1: 'NETWORK',
    s2: 'OTHER_BANK_AND_NETWORK'
  };

  c.liquidacionPorNodo = {};

  await c.continuarSiguienteLiquidacion();

  expect(c.nodoSeleccionado).toBe('s1');

  expect(api.consultarLiquidacionNodo.calls.allArgs())
    .toEqual([['s1']]);

  expect(api.finalizarLiquidacion)
    .not.toHaveBeenCalled();

  expect(api.guardarLiquidacion)
    .not.toHaveBeenCalled();

  expect(api.guardarDispersionEnRed)
    .not.toHaveBeenCalled();
});
 it('mantiene bloqueo del BFF si la sucursal no tiene permiso, sin ignorarlo',async()=>{
  api.consultarLiquidacionNodo.and.returnValue(of({success:true,status:33,dispersionAccount:null,permissions:{editLiquidation:false,editAccess:false}}));
  await c.continuarSiguienteLiquidacion();expect(c.nodoSeleccionado).toBe('s1');expect(c.liquidacionPublicaBloqueada).toBeTrue();
 });
 it('no avanza tras guardado fallido ni consulta durante escritura en curso',async()=>{
  c.liquidacionRegistrada=false;await c.continuarSiguienteLiquidacion();expect(api.consultarLiquidacionNodo).not.toHaveBeenCalled();
  c.liquidacionRegistrada=true;c.guardandoLiquidacion=true;await c.continuarSiguienteLiquidacion();expect(api.consultarLiquidacionNodo).not.toHaveBeenCalled();
 });
 it('error al consultar no navega ni pierde la confirmación del nodo actual',async()=>{
  api.consultarLiquidacionNodo.and.returnValue(throwError(()=>({status:500})));
  await c.continuarSiguienteLiquidacion();expect(c.nodoSeleccionado).toBe('root');expect(c.liquidacionCompleta).toBeTrue();expect(c.buscandoLiquidacionPendiente).toBeFalse();
 });
 it('bloquea clics duplicados mientras consulta el siguiente nodo',async()=>{
  const pending=new Subject<any>();api.consultarLiquidacionNodo.and.returnValue(pending);
  const first=c.continuarSiguienteLiquidacion();await c.continuarSiguienteLiquidacion();expect(api.consultarLiquidacionNodo).toHaveBeenCalledTimes(1);
  pending.error({status:500});await first;
 });
 it('modo interno no utiliza navegación pública',async()=>{
  c.modoInterno=true;await c.continuarSiguienteLiquidacion();expect(api.consultarLiquidacionNodo).not.toHaveBeenCalled();
 });
 function permisos(status:number, id:string, access=true) {
  return {success:true,status,dispersionAccount:confirmed[id]||null,cuentaCLConfirmada:!!confirmed[id],hasPlatformAccess:false,permissions:{editLiquidation:status===31,editAccess:access}};
 }
 it('estatus 31 impide accesos incluso si un permiso antiguo del navegador los concede',()=>{
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of(permisos(31,id)));
  c.consultarLiquidacionNodo();expect(c.accesosPublicosBloqueados).toBeTrue();expect(c.mostrarAccesosPublicos).toBeFalse();
  c.finalizar();expect(api.guardarAccesos).not.toHaveBeenCalled();
 });
 it('selección manual de hija permite su liquidación aunque el padre tenga accesos pendientes',()=>{
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of(permisos(31,id)));
  c.consultarLiquidacionNodo();expect(c.accesosCompletos).toBeFalse();
  c.seleccionarNodo('s2');expect(c.liquidacionPublicaBloqueada).toBeFalse();expect(c.pasoActivo).toBe('liquidacion');expect(api.guardarAccesos).not.toHaveBeenCalled();
 });
 for(const status of [36]) it(`individual: accesos siguen disponibles en ${status} después de última liquidación`,async()=>{
  confirmed['root']=status===34?'NETWORK':'OTHER_BANK';
  c.arbol=[{id:'root',nombre:'Sucursal',nivel:'sucursal',levelType:5,hijos:[{id:'box',nivel:'caja',levelType:6}]}];
  api.consultarLiquidacionNodo.and.returnValue(of(permisos(status,'root')));
  c.modalLiquidacion='guardada';c.aceptarModalLiquidacion();await Promise.resolve();await Promise.resolve();
  expect(c.nodoSeleccionado).toBe('root');expect(c.pasoActivo).toBe('accesos');expect(c.accesosPublicosBloqueados).toBeFalse();
  expect(c.enlaceAutorizado).toBeTrue();expect(c.registroFinalizado).toBeFalse();expect(api.completar).not.toHaveBeenCalled();
 });
 it('guardar EN RED avanza a la siguiente liquidación sin mostrar accesos',async()=>{
  confirmed={};api.consultarLiquidacionNodo.and.callFake((id:string)=>of(permisos(31,id)));
  c.consultarLiquidacionNodo();c.modalLiquidacion='en-red';
  api.guardarDispersionEnRed.and.callFake(()=>{confirmed['root']='NETWORK';return of({success:true});});
  c.aceptarModalLiquidacion();await Promise.resolve();await Promise.resolve();expect(c.nodoSeleccionado).toBe('s1');expect(c.pasoActivo).toBe('liquidacion');expect(c.guardandoLiquidacion).toBeFalse();
 });
 it('fallo al refrescar permisos no navega ni concede accesos con permisos anteriores',()=>{
  api.consultarLiquidacionNodo.and.returnValue(throwError(()=>({status:503})));
  c.modalLiquidacion='guardada';c.aceptarModalLiquidacion();
  expect(c.nodoSeleccionado).toBe('root');expect(c.accesosPublicosBloqueados).toBeTrue();expect(api.guardarAccesos).not.toHaveBeenCalled();
 });

 for(const status of [36]) it(`tras accesos de última sucursal en ${status} vuelve al padre con accesos pendientes`,async()=>{
  c.arbol[0].hijos=c.arbol[0].hijos.slice(0,1);confirmed={root:'NETWORK',s1:'NETWORK'};
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of(permisos(status,id)));
  c.consultarLiquidacionNodo();c.seleccionarNodo('s1');
  expect(c.pasoActivo).toBe('accesos');expect(c.accesosPublicosBloqueados).toBeFalse();
  c.cuentaComercio={...c.cuentaComercio,hasPlatformAccess:true};c.modalAccesos='Sucursal 1';
  c.aceptarModalAccesos();await Promise.resolve();await Promise.resolve();expect(c.nodoSeleccionado).toBe('root');expect(c.pasoActivo).toBe('accesos');
  expect(c.enlaceAutorizado).toBeTrue();expect(c.registroFinalizado).toBeFalse();expect(api.completar).not.toHaveBeenCalled();
 });

 for(const error of [
  {status:502,error:{code:'SEGUIMIENTO_UPSTREAM_REJECTED'}},
  {status:409,error:{code:'SEGUIMIENTO_BUSY'}},
  {status:401,error:{code:'UPSTREAM_UNAUTHORIZED'}}
 ]) it(`error de consulta ${error.error.code} no declara vencido el enlace ni finaliza`,()=>{
  const close=spyOn(c,'cerrarPagina');api.consultarLiquidacionNodo.and.returnValue(throwError(()=>error));
  c.modalLiquidacion='guardada';c.aceptarModalLiquidacion();
  expect(c.enlaceAutorizado).toBeTrue();expect(c.errorProspecto).toBeFalsy();expect(c.accesosPublicosBloqueados).toBeTrue();
  expect(c.nodoSeleccionado).toBe('root');expect(close).not.toHaveBeenCalled();expect(api.completar).not.toHaveBeenCalled();expect(c.registroFinalizado).toBeFalse();
 });
 for(const code of ['SEGUIMIENTO_SESSION_EXPIRED','SEGUIMIENTO_SESSION_REQUIRED']) it(`sesión realmente inválida ${code} mantiene bloqueo`,()=>{
  c.manejarErrorAutorizacionPublica({status:401,error:{code}});
  expect(c.enlaceAutorizado).toBeFalse();expect(c.errorProspecto).toContain('venció');
 });
 for(const code of ['SEGUIMIENTO_SCOPE_INVALID','SEGUIMIENTO_CONTEXT_INVALID','SEGUIMIENTO_LINK_REQUIRED']) it(`autorización ${code} sigue bloqueada sin confundirla con expiración`,()=>{
  c.manejarErrorAutorizacionPublica({status:403,error:{code}});
  expect(c.enlaceAutorizado).toBeFalse();expect(c.errorProspecto).toBeTruthy();expect(c.errorProspecto).not.toContain('venció');
 });

 for(const renewed of [false,true]) it(`árbol renovado sincroniza selección y permisos (referencia nueva: ${renewed})`,()=>{
  c.nodoSeleccionado='s1';c.accesosPorNodo={s1:{adminNombre:'Anterior'}};c.liquidacionPorNodo={s1:{}};
  c.accesosCompletadosPorNodo.add('s1');
  const tree=renewed?[{id:'new-root',nivel:'sucursal',levelType:5}]:c.arbol;
  spyOn(c,'nodosDesdeArbol').and.returnValue(tree);
  api.consultarArbol.and.returnValue(of({success:true,nodes:[]}));
  c.consultarArbolPublico();
  expect(c.nodoSeleccionado).toBe(renewed?'new-root':'s1');
  expect(api.consultarLiquidacionNodo).toHaveBeenCalledWith(c.nodoSeleccionado);
  expect(api.guardarLiquidacion).not.toHaveBeenCalled();expect(api.guardarAccesos).not.toHaveBeenCalled();
  if(renewed){expect(c.accesosPorNodo['s1']).toBeUndefined();expect(c.liquidacionPorNodo['s1']).toBeUndefined();expect(c.accesosCompletadosPorNodo.has('s1')).toBeFalse();}
 });

 for(const kind of ['individual','entidad','subafiliado']) for(const mode of ['NETWORK','OTHER_BANK','OTHER_BANK_AND_NETWORK'])
 it(`${kind} ${mode}: recorre todas las ramas y vuelve a raíz tras confirmación global`,async()=>{
  const box=(id:string)=>({id,nivel:'caja',levelType:6});
  const branch=(id:string)=>({id,nombre:id,nivel:'sucursal',levelType:5,hijos:[box(id+'c1'),box(id+'c2'),{id:id+'t',nivel:'terminal',levelType:7}]});
  const entity=(id:string)=>({id,nombre:id,nivel:'entidad',levelType:4,hijos:[branch(id+'s1'),branch(id+'s2')]});
  c.arbol=kind==='individual'?[branch('root')]:kind==='entidad'?[entity('root')]:[{id:'root',nivel:'sub-afiliado',levelType:3,hijos:[entity('e1'),entity('e2')]}];
  const flatten=(nodes:any[]):any[]=>nodes.flatMap(n=>[n,...flatten(n.hijos||[])]);
  const nodes=flatten(c.arbol).filter(n=>[3,4,5].includes(n.levelType));
  confirmed={};let status=31;
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({...permisos(status,id,status!==31),allowedLiquidationTypes:[mode]}));
  api.finalizarLiquidacion.and.callFake(()=>{status=mode==='NETWORK'?36:33;return of({success:true,complete:true,idStatus:status});});
  for(let i=0;i<nodes.length;i++) {
   expect(c.nodoSeleccionado).toBe(nodes[i].id);
   confirmed[nodes[i].id]=mode;c.liquidacionConsultada=true;c.liquidacionRegistrada=true;
   await c.continuarSiguienteLiquidacion();
  if (i < nodes.length - 1) {
  expect(status).toBe(31);

  expect(c.nodoSeleccionado)
    .toBe(nodes[i + 1].id);

  expect(c.pasoActivo)
    .toBe('liquidacion');

  expect(c.accesosPublicosBloqueados)
    .toBeTrue();

  expect(api.finalizarLiquidacion)
    .not.toHaveBeenCalled();
}}
  expect(c.nodoSeleccionado).toBe('root');expect(c.pasoActivo).toBe(mode==='NETWORK'?'accesos':'liquidacion');expect(c.accesosPublicosBloqueados).toBe(mode!=='NETWORK');
  expect(api.finalizarLiquidacion).toHaveBeenCalledTimes(1);expect(api.completar).not.toHaveBeenCalled();
  expect(api.consultarLiquidacionNodo.calls.allArgs().every((args:any[])=>nodes.some(n=>n.id===args[0]))).toBeTrue();
 });
 for(const mode of ['NETWORK','OTHER_BANK','OTHER_BANK_AND_NETWORK']) it(`opción ${mode} se restringe sin precargar ni copiar cuenta`,()=>{
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({...permisos(31,id,false),allowedLiquidationTypes:[mode]}));
  c.consultarLiquidacionNodo();c.liquidacionForm.controls.cuentaClabe.setValue('111111111111111111');
  c.seleccionarNodo('s1');
  expect(c.liquidacionForm.controls.cuentaFueraRed.value).toBe('');
  expect(c.liquidacionForm.controls.cuentaClabe.value).toBe('');
  expect(c.tiposLiquidacionPermitidos).toEqual([({NETWORK:'en-red',OTHER_BANK:'otros-bancos',OTHER_BANK_AND_NETWORK:'otros-bancos-en-red'} as Record<string,string>)[mode]]);
  c.liquidacionForm.controls.cuentaFueraRed.setValue(c.tiposLiquidacionPermitidos[0]);
  c.seleccionarNodo('root');c.seleccionarNodo('s1');
  expect(c.liquidacionForm.controls.cuentaFueraRed.value).toBe(c.tiposLiquidacionPermitidos[0]);
 });
 it('fallo de finalización conserva liquidación y permite reintentar solo finalización',async()=>{
  c.arbol=[{id:'root',nivel:'sucursal',levelType:5}];
  api.finalizarLiquidacion.and.returnValue(throwError(()=>({status:502})));
  await c.continuarSiguienteLiquidacion();expect(c.liquidacionCompleta).toBeTrue();expect(c.enlaceAutorizado).toBeTrue();
  expect(c.accesosPublicosBloqueados).toBeTrue();
  api.finalizarLiquidacion.and.returnValue(of({success:true,complete:true,idStatus:33}));
  await c.continuarSiguienteLiquidacion();expect(api.finalizarLiquidacion).toHaveBeenCalledTimes(2);
  expect(api.guardarLiquidacion).not.toHaveBeenCalled();expect(api.guardarDispersionEnRed).not.toHaveBeenCalled();
 });
 for(const status of [36]) it(`accesos ${status}: omite nodos ya completos sin copiar usuarios`,async()=>{
  confirmed={root:'NETWORK',s1:'NETWORK',s2:'NETWORK',s3:'NETWORK'};
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({...permisos(status,id),hasPlatformAccess:['root','s1'].includes(id)}));
  c.estatusPublico=status;c.permisosPublicosNodo='root';c.accesosPermitidosPublicos=true;
  c.accesosForm.controls.adminNombre.setValue('Nombre raíz');
  await c.continuarSiguienteAccesoPublico();expect(c.nodoSeleccionado).toBe('s2');expect(c.pasoActivo).toBe('accesos');
  expect(c.accesosForm.controls.adminNombre.value).toBe('');expect(api.guardarAccesos).not.toHaveBeenCalled();
 });

 it('reapertura en 31 recupera liquidación raíz y navega sin reenviar cuentas',async()=>{
  api.consultarArbol.and.returnValue(of({success:true,nodes:[]}));
  spyOn(c,'nodosDesdeArbol').and.returnValue(c.arbol);
  c.consultarArbolPublico();await Promise.resolve();await Promise.resolve();
  expect(c.nodoSeleccionado).toBe('s1');expect(c.pasoActivo).toBe('liquidacion');
  expect(api.guardarLiquidacion).not.toHaveBeenCalled();expect(api.guardarAccesos).not.toHaveBeenCalled();
 });

 for(const status of [31,33,34]) it(`estatus ${status}: no concede accesos aunque llegue permiso anterior; el mismo link reanuda con 36`,()=>{
  confirmed={root:'NETWORK'};
  api.consultarLiquidacionNodo.and.returnValue(of(permisos(status,'root',true)));
  c.consultarLiquidacionNodo();expect(c.mostrarAccesosPublicos).toBeFalse();expect(c.accesosPublicosBloqueados).toBeTrue();
  expect(c.pasoActivo).toBe('liquidacion');expect(c.enlaceAutorizado).toBeTrue();
  c.abrirAccesos();expect(c.pasoActivo).toBe('liquidacion');expect(api.guardarAccesos).not.toHaveBeenCalled();
  api.consultarLiquidacionNodo.and.returnValue(of(permisos(36,'root',true)));
  c.consultarLiquidacionNodo();expect(c.accesosPublicosBloqueados).toBeFalse();expect(c.pasoActivo).toBe('accesos');
  expect(c.enlaceAutorizado).toBeTrue();expect(api.completar).not.toHaveBeenCalled();
 });

 const settle = async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
 for(const tipo of [5,17]) it(`agrupadora ${tipo}: configura solo su nodo y pasa a sucursal sin modal`,async()=>{
  c.nodoRaizPublico='root';confirmed={};let configured=false;
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({success:true,status:31,typeOfBusiness:id==='root'?tipo:1,
   dispersionAccount:id==='root'&&configured?'NETWORK':null,liquidacionCapturaExenta:id==='root',
   liquidacionAutomaticaRequerida:id==='root'&&!configured,allowedLiquidationTypes:id==='root'?[]:['NETWORK','OTHER_BANK','OTHER_BANK_AND_NETWORK'],
   permissions:{editLiquidation:id!=='root',editAccess:false}}));
  api.configurarLiquidacionAgrupadora.and.callFake((id:string)=>{expect(id).toBe('root');configured=true;return of({success:true,nodeConfirmed:true,complete:false,idStatus:31,statusChanged:false});});
  c.consultarLiquidacionNodo();await settle();
  expect(api.configurarLiquidacionAgrupadora).toHaveBeenCalledOnceWith('root');
  expect(c.nodoSeleccionado).toBe('s1');expect(c.mostrarLiquidacionPublica).toBeTrue();
  expect(c.tiposLiquidacionPermitidos).toEqual(['en-red','otros-bancos','otros-bancos-en-red']);
  expect(c.accesosPublicosBloqueados).toBeTrue();expect(c.modalAgrupadora).toBeUndefined();
 });
 it('agrupadora NETWORK confirmada al reabrir: no vuelve a configurar',async()=>{
  c.nodoRaizPublico='root';
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({success:true,status:31,
   dispersionAccount:id==='root'?'NETWORK':null,liquidacionCapturaExenta:id==='root',liquidacionAutomaticaRequerida:false,
   permissions:{editLiquidation:id!=='root',editAccess:false}}));
  c.consultarLiquidacionNodo();await settle();expect(c.nodoSeleccionado).toBe('s1');expect(api.configurarLiquidacionAgrupadora).not.toHaveBeenCalled();
 });
 it('fallo automático: sin bucle, mantiene pendiente y permite reintento explícito',async()=>{
  api.consultarLiquidacionNodo.and.returnValue(of({success:true,status:31,dispersionAccount:null,liquidacionCapturaExenta:true,
   liquidacionAutomaticaRequerida:true,permissions:{editLiquidation:false,editAccess:false}}));
  api.configurarLiquidacionAgrupadora.and.returnValue(throwError(()=>({status:502})));
  c.consultarLiquidacionNodo();await settle();
  expect(c.liquidacionCompleta).toBeFalse();expect(c.mostrarLiquidacionPublica).toBeFalse();expect(c.errorLiquidacionAgrupadora).toBeTruthy();
  c.consultarLiquidacionNodo();await settle();expect(api.configurarLiquidacionAgrupadora).toHaveBeenCalledTimes(1);
  await c.configurarLiquidacionAgrupadora();expect(api.configurarLiquidacionAgrupadora).toHaveBeenCalledTimes(2);
  expect(c.enlaceAutorizado).toBeTrue();expect(api.finalizarLiquidacion).not.toHaveBeenCalled();
 });
 it('configuración automática en curso no duplica solicitudes',async()=>{
  const pending=new Subject<any>();api.configurarLiquidacionAgrupadora.and.returnValue(pending);
  Object.assign(c,{liquidacionCapturaExenta:true,liquidacionAutomaticaRequerida:true,permisosPublicosNodo:'root',estatusPublico:31});
  const first=c.configurarLiquidacionAgrupadora();await c.configurarLiquidacionAgrupadora();
  expect(api.configurarLiquidacionAgrupadora).toHaveBeenCalledTimes(1);
  pending.next({success:false});pending.complete();await first;expect(c.configurandoLiquidacionAgrupadora).toBeFalse();
 });
 it('agrupadora anidada usa su referencia, nunca configura padre ni hijos',async()=>{
  c.nodoRaizPublico='root';c.nodoSeleccionado='s1';
  Object.assign(c,{liquidacionCapturaExenta:true,liquidacionAutomaticaRequerida:true,permisosPublicosNodo:'s1',estatusPublico:31});
  api.configurarLiquidacionAgrupadora.and.returnValue(of({success:true,nodeConfirmed:true,complete:false,idStatus:31}));
  const query=spyOn(c,'consultarLiquidacionNodo');await c.configurarLiquidacionAgrupadora();
  expect(api.configurarLiquidacionAgrupadora).toHaveBeenCalledOnceWith('s1');expect(query).toHaveBeenCalledTimes(1);
 });
 it('modalidades independientes se recuperan sin herencia ni escrituras',()=>{
  confirmed={root:'NETWORK',s1:'OTHER_BANK',s2:'OTHER_BANK_AND_NETWORK'};
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({success:true,status:31,dispersionAccount:confirmed[id],cuentaCLConfirmada:true,
    allowedLiquidationTypes:['NETWORK','OTHER_BANK','OTHER_BANK_AND_NETWORK'],permissions:{editLiquidation:true,editAccess:false}}));
  c.consultarLiquidacionNodo();c.seleccionarNodo('s1');expect(c.liquidacionForm.controls.cuentaFueraRed.value).toBe('otros-bancos');
  c.seleccionarNodo('s2');expect(c.liquidacionForm.controls.cuentaFueraRed.value).toBe('otros-bancos-en-red');
  c.seleccionarNodo('root');expect(c.liquidacionForm.controls.cuentaFueraRed.value).toBe('en-red');
  expect(api.guardarLiquidacion).not.toHaveBeenCalled();expect(api.configurarLiquidacionAgrupadora).not.toHaveBeenCalled();
 });
 it('agrupadora pendiente forma parte de la búsqueda de pendientes; no finaliza prematuramente',async()=>{
  c.nodoSeleccionado='s3';confirmed={s1:'NETWORK',s2:'NETWORK',s3:'NETWORK'};
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({success:true,status:31,dispersionAccount:confirmed[id]||null,
    liquidacionCapturaExenta:id==='root',liquidacionAutomaticaRequerida:id==='root',permissions:{editLiquidation:id!=='root',editAccess:false}}));
  api.configurarLiquidacionAgrupadora.and.returnValue(throwError(()=>({status:502})));
  await c.continuarSiguienteLiquidacion();await settle();expect(c.nodoSeleccionado).toBe('root');expect(api.finalizarLiquidacion).not.toHaveBeenCalled();
 });
 it('terminales públicas no pueden seleccionarse',()=>{
  c.seleccionarNodo('terminal1');expect(c.nodoSeleccionado).toBe('root');
 });

 it('confirmar agrupadora con sucursales ya guardadas no finaliza globalmente',async()=>{
  api.consultarLiquidacionNodo.and.callFake((id:string)=>of({success:true,status:31,
   dispersionAccount:'NETWORK',liquidacionCapturaExenta:id==='root',liquidacionAutomaticaRequerida:false,
   permissions:{editLiquidation:id!=='root',editAccess:false}}));
  c.consultarLiquidacionNodo();await settle();
  expect(c.nodoSeleccionado).toBe('s1');expect(api.finalizarLiquidacion).not.toHaveBeenCalled();
  expect(api.consultarLiquidacionNodo.calls.allArgs()).toEqual([['root'],['s1']]);
 });
 it('pendiente detectado durante finalización vuelve al nodo sin reenviar cuentas',async()=>{
  confirmed={root:'NETWORK',s1:'NETWORK',s2:'NETWORK',s3:'NETWORK'};c.nodoSeleccionado='s3';
  api.finalizarLiquidacion.and.callFake(()=>{delete confirmed['s1'];return of({success:true,complete:false,idStatus:31});});
  await c.continuarSiguienteLiquidacion();expect(c.nodoSeleccionado).toBe('s1');
  expect(api.guardarLiquidacion).not.toHaveBeenCalled();expect(api.guardarDispersionEnRed).not.toHaveBeenCalled();
 });

});
