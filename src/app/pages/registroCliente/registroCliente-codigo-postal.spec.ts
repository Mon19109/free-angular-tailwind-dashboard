import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { RegistroClienteComponent } from './registroCliente.component';
import { DatosGeneralesAdminComponent } from './components/datos-generales-admin/datos-generales-admin.component';
import { AuthService } from '../../services/auth.service';
import { environment } from '../../environments/environments';
import { DashboardPreregistroClientesComponent } from '../dashboardPreregistroClientes/dashboardPreregistroClientes.component';
import { ConsultaComerciosComponent } from '../consultaComercios/consultaComercios.component';

const ref = '11111111-1111-4111-8111-111111111111';
const branch = '22222222-2222-4222-8222-222222222222';
const url = (node = ref) => `/api/comercios/${ref}/nodos/${node}/informacion-general`;
const postalUrl = (cp: string) => `${environment.api.kashpay}api/v1/localidades/${cp}`;
const fields = ['codigoPostal', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'locationID',
  'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'telefono'];
const original = { addressType: 'DF', postalCode: '01000', district: 'Colonia original', location: 'Colonia original',
  municipality: 'Municipio original', federativeEntity: 'Estado original',
  roadType: 'Calle', roadName: 'Vialidad original', extNum: '1', intNum: '2' };
const locality = { idLocalidad: '20', codPostal: '02000', colonia: 'Nueva colonia', location: 'Nueva localidad',
  municipio: 'Nuevo municipio', estado: 'Nuevo estado' };
const info = (address: Record<string, unknown> = original, editFields = fields) => ({ success: true, information: {
  nameCommerce: 'Comercio', personType: 'PM', tipoComercio: 'Sucursales Únicas', commerceAddress: [address]
}, permissions: { editInformation: true, editFields } });

describe('Código postal fiscal en edición interna compartida por ambos accesos', () => {
  let component: RegistroClienteComponent;
  let http: HttpTestingController;
  beforeEach(() => {
    const params = new BehaviorSubject(convertToParamMap({ ref }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }
    ] });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true,
      expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    component = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ success: true,
      commerce: { ref, nameCommerce: 'Comercio', nivel: 'Entidad' }, capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Entidad', levelType: 4, depth: 0 },
      { ref: branch, name: 'Sucursal', levelType: 5, depth: 1 }
    ] });
    http.expectOne(url()).flush(info());
    http.expectOne(postalUrl('01000')).flush({ catLocalidadesResponse: [{ idLocalidad: '10', colonia: original.district, municipio: original.municipality, estado: original.federativeEntity }] });
  });
  afterEach(() => {
    for (const request of http.match(req => /\/(pld|documentos)$/.test(req.url))) {
      if (!request.cancelled) request.flush({}, { status: 503, statusText: 'Unavailable' });
    }
    http.verify();
  });

  it('ambos accesos navegan a la misma edición con la referencia seleccionada', () => {
    const router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    const service = jasmine.createSpyObj('Consulta', ['buscarComercios']);
    service.buscarComercios.and.returnValue(of({ success: true, commerces: [] }));
    for (const Pantalla of [ConsultaComerciosComponent, DashboardPreregistroClientesComponent]) {
      const pantalla = TestBed.runInInjectionContext(() => new Pantalla(router, service, {} as any, TestBed.inject(AuthService)));
      pantalla.ejecutarAccion('editarInformacion', { ref: branch } as any);
      expect(router.navigate).toHaveBeenCalledWith(['/registro_cliente'], { queryParams: { ref: branch } });
      router.navigate.calls.reset();
    }
  });

  it('conserva domicilio inicial y busca desde el input sin conservar colonias anteriores', () => {
    const fixture = TestBed.createComponent(DatosGeneralesAdminComponent);
    fixture.componentInstance.form = component.datosForm;
    fixture.componentInstance.campos = fields;
    fixture.componentInstance.tipoComercio = 'Sucursales Únicas';
    fixture.componentInstance.localidadesFiscal = component.localidadesFiscal;
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('#codigoPostal') as HTMLInputElement;
    expect(input.value).toBe('01000');
    expect(input.disabled).toBeFalse();
    expect(fixture.componentInstance.localidadesFiscalOptions).toEqual([{ label: original.district, value: original.district }]);
    input.value = '02000'; input.dispatchEvent(new Event('input'));
    expect(component.datosForm.controls.locationID.value).toBe('');
    expect(component.datosForm.controls.colonia.value).toBe('');
    component.guardarDatosNodo(); http.expectNone(req => req.method === 'PUT');
    http.expectOne(postalUrl('02000')).flush([locality]);
    fixture.componentInstance.localidadesFiscal = component.localidadesFiscal;
    expect(fixture.componentInstance.localidadesFiscalOptions).toEqual([{ label: locality.colonia, value: locality.colonia }]);
    expect(component.datosForm.getRawValue()).toEqual(jasmine.objectContaining({
      localidad: '', municipio: '', entidadFederativa: '',
      tipoVialidad: 'Calle', nombreVialidad: original.roadName, numeroExterior: '1', numeroInterior: '2'
    }));
    component.guardarDatosNodo(); http.expectNone(req => req.method === 'PUT');
    fixture.componentInstance.seleccionarLocalidadFiscal.subscribe(id => component.seleccionarLocalidad(id, 'DF'));
    fixture.componentInstance.seleccionarColoniaFiscal(locality.colonia);
    expect(component.datosForm.controls.locationID.value).toBe('20');
    fixture.destroy();
  });

  for (const node of [ref, branch]) it(`envía geografía completa al nodo ${node} y verifica el GET posterior`, () => {
    if (node === branch) {
      component.seleccionarNodo(component.arbol[0].hijos![0]);
      http.expectOne(url(branch)).flush(info());
      http.expectOne(postalUrl('01000')).flush([{ idLocalidad: '10', colonia: original.district, municipio: original.municipality, estado: original.federativeEntity }]);
    }
    spyOn(component as any, 'mostrarModalRegistro');
    component.datosForm.controls.codigoPostal.setValue('02000');
    http.expectOne(postalUrl('02000')).flush([locality]);
    component.seleccionarLocalidad('20', 'DF');
    component.datosForm.controls.numeroInterior.setValue('3');
    component.guardarDatosNodo();
    const put = http.expectOne(req => req.method === 'PUT');
    expect(put.request.url).toBe(url(node));
    expect(put.request.withCredentials).toBeTrue();
    expect(put.request.headers.get('X-Portal-Request')).toBe('1');
    expect(put.request.body).toEqual({ cambios: { codigoPostal: '02000', colonia: locality.colonia,
      localidad: locality.colonia, municipio: locality.municipio, entidadFederativa: locality.estado,
      locationID: '20', numeroInterior: '3' } });
    put.flush({ success: true });
    http.expectOne(url(node)).flush(info({ ...original, postalCode: '02000', district: locality.colonia,
      location: locality.colonia, municipality: locality.municipio, federativeEntity: locality.estado,
      intNum: '3' }));
    http.expectOne(postalUrl('02000')).flush({ catLocalidadesResponse: [locality] });
    expect(component.hayCambiosNoConfirmados).toBeFalse();
    expect(component.mensajeActualizacionDatos).toBe('Datos actualizados correctamente.');
  });

  it('cancela búsquedas anteriores incluso al volver al mismo CP y al cambiar de nodo', () => {
    component.datosForm.controls.codigoPostal.setValue('02000');
    const first = http.expectOne(postalUrl('02000'));
    component.datosForm.controls.codigoPostal.setValue('03000');
    const second = http.expectOne(postalUrl('03000'));
    expect(first.cancelled).toBeTrue();
    component.datosForm.controls.codigoPostal.setValue('02000');
    const third = http.expectOne(postalUrl('02000'));
    expect(second.cancelled).toBeTrue();
    component.seleccionarNodo(component.arbol[0].hijos![0]);
    expect(third.cancelled).toBeTrue();
    http.expectOne(url(branch)).flush(info());
      http.expectOne(postalUrl('01000')).flush([{ idLocalidad: '10', colonia: original.district, municipio: original.municipality, estado: original.federativeEntity }]);
    expect(component.localidadesFiscal.length).toBe(1);
    expect(component.datosForm.controls.codigoPostal.value).toBe('01000');
  });

  for (const failure of ['vacío', 'error', 'inconsistente']) it(`impide guardar con catálogo ${failure} y permite reintentar`, () => {
    component.datosForm.controls.codigoPostal.setValue('02000');
    const req = http.expectOne(postalUrl('02000'));
    if (failure === 'error') req.flush({}, { status: 500, statusText: 'Error' });
    else req.flush(failure === 'vacío' ? [] : [{ ...locality, codPostal: '99999' }]);
    expect(component.datosForm.controls.codigoPostal.hasError('codigoPostalServicio')).toBeTrue();
    expect(component.localidadesFiscal).toEqual([]);
    component.guardarDatosNodo(); http.expectNone(r => r.method === 'PUT');
    component.datosForm.controls.codigoPostal.setValue('02000');
    http.expectOne(postalUrl('02000')).flush([locality]);
    expect(component.datosForm.controls.codigoPostal.valid).toBeTrue();
  });

  it('no consulta CP inválidos ni conserva una selección al borrar el CP', () => {
    component.datosForm.controls.codigoPostal.setValue('02000');
    http.expectOne(postalUrl('02000')).flush([locality]);
    component.seleccionarLocalidad('20', 'DF');
    for (const cp of ['', '0200', 'abcde', '123456']) {
      component.datosForm.controls.codigoPostal.setValue(cp);
      expect(component.localidadesFiscal).toEqual([]);
      expect(component.datosForm.controls.locationID.value).toBe('');
      component.guardarDatosNodo();
    }
    http.expectNone(r => r.method === 'PUT' || r.url.includes('/localidades/'));
  });

  it('respeta editFields y no envía identificadores no autorizados', () => {
    component.seleccionarNodo(component.arbol[0].hijos![0]);
    http.expectOne(url(branch)).flush(info(original, fields.filter(field => field !== 'locationID')));
    http.expectNone(postalUrl('01000'));
    component.datosForm.controls.codigoPostal.setValue('02000');
    http.expectOne(postalUrl('02000')).flush([locality]);
    component.seleccionarLocalidad('20', 'DF');
    component.guardarDatosNodo();
    http.expectNone(r => r.method === 'PUT');
    expect(component.datosForm.controls.locationID.disabled).toBeTrue();
  });

  it('carga la colonia inicial sin ID en el GET y no detecta cambios geográficos', () => {
    expect(component.datosForm.controls.locationID.value).toBe('10');
    component.guardarDatosNodo();
    http.expectNone(req => req.method === 'PUT');
    expect(component.mensajeActualizacionDatos).toBe('No hay cambios para guardar.');
  });

  for (const campo of ['nombreVialidad', 'numeroExterior', 'numeroInterior', 'telefono']) it(`editar solo ${campo} no envía geografía`, () => {
    const valor = campo === 'telefono' ? '5512345678' : '9';
    component.datosForm.get(campo)!.setValue(valor);
    component.guardarDatosNodo();
    const put = http.expectOne(req => req.method === 'PUT');
    expect(put.request.body).toEqual({ cambios: { [campo]: valor } });
    http.expectNone(req => req.url.includes('/localidades/'));
    put.flush({ success: false });
  });

  it('cambiar colonia dentro del mismo CP envía los seis strings incluso con municipio y estado iguales', () => {
    (component as any).consultarCuentaNodoBff();
    http.expectOne(url()).flush(info());
    http.expectOne(postalUrl('01000')).flush({ catLocalidadesResponse: [
      { idLocalidad: '10', colonia: original.district, municipio: original.municipality, estado: original.federativeEntity },
      { idLocalidad: '00020', colonia: 'Otra colonia', municipio: original.municipality, estado: original.federativeEntity }
    ] });
    component.seleccionarLocalidad('00020', 'DF');
    component.guardarDatosNodo();
    const put = http.expectOne(req => req.method === 'PUT');
    expect(put.request.body).toEqual({ cambios: { codigoPostal: '01000', colonia: 'Otra colonia', localidad: 'Otra colonia',
      municipio: original.municipality, entidadFederativa: original.federativeEntity, locationID: '00020' } });
    expect(Object.values(put.request.body.cambios).every(value => typeof value === 'string')).toBeTrue();
    put.flush({ success: false });
  });

  it('no conserva un ID anterior ni elige una colonia inicial ambigua', () => {
    (component as any).consultarCuentaNodoBff();
    http.expectOne(url()).flush(info());
    http.expectOne(postalUrl('01000')).flush([10, 11].map(id => ({ idLocalidad: String(id), colonia: original.district,
      municipio: original.municipality, estado: original.federativeEntity })));
    expect(component.datosForm.controls.locationID.value).toBe('');
    expect(component.datosForm.controls.colonia.value).toBe(original.district);
    const admin = TestBed.runInInjectionContext(() => new DatosGeneralesAdminComponent());
    admin.localidadesFiscal = component.localidadesFiscal;
    const emit = spyOn(admin.seleccionarLocalidadFiscal, 'emit');
    admin.seleccionarColoniaFiscal(original.district);
    expect(emit).toHaveBeenCalledWith('');
    component.datosForm.controls.numeroExterior.setValue('9');
    component.guardarDatosNodo();
    const put = http.expectOne(req => req.method === 'PUT');
    expect(put.request.body).toEqual({ cambios: { numeroExterior: '9' } });
    put.flush({ success: false });
  });

  it('el catálogo inicial fallido conserva la dirección y permite cambios no geográficos', () => {
    (component as any).consultarCuentaNodoBff();
    http.expectOne(url()).flush(info());
    http.expectOne(postalUrl('01000')).flush({}, { status: 503, statusText: 'Unavailable' });
    expect(component.datosForm.controls.colonia.value).toBe(original.district);
    component.datosForm.controls.numeroExterior.setValue('9');
    component.guardarDatosNodo();
    const put = http.expectOne(req => req.method === 'PUT');
    expect(put.request.body).toEqual({ cambios: { numeroExterior: '9' } });
    put.flush({ success: false });
  });

  it('no confirma un ID guardado cuando el GET y catálogo no lo identifican de forma única', () => {
    component.datosForm.controls.codigoPostal.setValue('02000');
    http.expectOne(postalUrl('02000')).flush([locality]);
    component.seleccionarLocalidad('20', 'DF');
    component.guardarDatosNodo();
    http.expectOne(req => req.method === 'PUT').flush({ success: true });
    http.expectOne(url()).flush(info({ ...original, postalCode: '02000', district: locality.colonia,
      location: locality.colonia, municipality: locality.municipio, federativeEntity: locality.estado }));
    http.expectOne(postalUrl('02000')).flush([locality, { ...locality, idLocalidad: '21' }]);
    expect(component.hayCambiosNoConfirmados).toBeTrue();
    expect(component.mensajeActualizacionDatos).toContain('No fue posible confirmar');
    expect(component.datosForm.controls.locationID.value).toBe('');
  });

  for (const [code, status, message] of [
    ['COMERCIOS_WRITE_INVALID_ADDRESS', 400, 'cinco dígitos'],
    ['COMERCIOS_WRITE_LOCATION_MISMATCH', 400, 'no coincide'],
    ['COMERCIOS_WRITE_LOCATION_UNAVAILABLE', 503, 'catálogo no está disponible'],
  ] as const) it(`muestra un mensaje recuperable para ${code}`, () => {
    component.datosForm.controls.codigoPostal.setValue('02000');
    http.expectOne(postalUrl('02000')).flush([locality]);
    component.seleccionarLocalidad('20', 'DF');
    component.guardarDatosNodo();
    http.expectOne(req => req.method === 'PUT').flush({ success: false, code }, { status, statusText: 'Rejected' });
    expect(component.mensajeActualizacionDatos).toContain(message);
    expect(component.editandoDatosNodo).toBeTrue();
    expect(component.datosForm.controls.locationID.value).toBe('20');
  });
});
