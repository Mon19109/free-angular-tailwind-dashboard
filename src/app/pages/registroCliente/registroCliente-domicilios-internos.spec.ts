import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { RegistroClienteComponent } from './registroCliente.component';
import { DatosGeneralesAdminComponent } from './components/datos-generales-admin/datos-generales-admin.component';
import { AuthService } from '../../services/auth.service';
import { environment } from '../../environments/environments';

const ref = '11111111-1111-4111-8111-111111111111';
const branch = '22222222-2222-4222-8222-222222222222';
const accountUrl = (node = ref) => `/api/comercios/${ref}/nodos/${node}/informacion-general`;
const postalUrl = (cp: string) => `${environment.api.kashpay}api/v1/localidades/${cp}`;
const tipos = ['DF', 'DC', 'REP'] as const;
type Tipo = typeof tipos[number];
const suffix = { DF: '', DC: 'Comercial', REP: 'Representante' };
const cpInicial = { DF: '01000', DC: '02000', REP: '03000' };
const campos = (tipo: Tipo) => ['codigoPostal', 'colonia', 'municipio', 'locationID'].map(c => c + suffix[tipo])
  .concat(tipo === 'REP' ? ['estadoRepresentante'] : ['localidad' + suffix[tipo], 'entidadFederativa' + suffix[tipo]]);
const fields = tipos.flatMap(campos).concat(['tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior',
  'tipoVialidadComercial', 'nombreVialidadComercial', 'numeroExteriorComercial', 'numeroInteriorComercial',
  'nombreRepresentante', 'calleRepresentante', 'numeroExteriorRepresentante', 'numeroInteriorRepresentante']);
const localidad = (cp: string) => ({ idLocalidad: `id-${cp}`, codPostal: cp, colonia: `Colonia ${cp}`,
  municipio: `Municipio ${cp}`, estado: `Estado ${cp}` });
const direccion = (tipo: 'DF' | 'DC', cp: string) => ({ addressType: tipo, postalCode: cp, district: localidad(cp).colonia,
  location: localidad(cp).colonia, municipality: localidad(cp).municipio, federativeEntity: localidad(cp).estado,
  roadType: 'Calle', roadName: `Calle ${tipo}`, extNum: '1', intNum: '2' });
const representante = (cp: string) => ({ type: 1, name: 'Representante', address: { postalCode: cp,
  district: localidad(cp).colonia, municipality: localidad(cp).municipio, state: localidad(cp).estado,
  street: 'Calle REP', exteriorNumber: '3', interiorNumber: '4' } });
const info = (cps = cpInicial, rep = true, comercial = true, editFields = fields) => ({ success: true,
  information: { nameCommerce: 'Comercio', personType: 'PM', tipoComercio: 'Sucursales Únicas',
    commerceAddress: [direccion('DF', cps.DF), ...(comercial ? [direccion('DC', cps.DC)] : [])],
    contacts: rep ? [representante(cps.REP)] : [] },
  permissions: { editInformation: true, editFields } });
const geografia = (tipo: Tipo, cp: string) => {
  const s = suffix[tipo], row = localidad(cp);
  return { ['codigoPostal' + s]: cp, ['colonia' + s]: row.colonia, ['municipio' + s]: row.municipio,
    ['locationID' + s]: row.idLocalidad, ...(tipo === 'REP' ? { estadoRepresentante: row.estado }
      : { ['localidad' + s]: row.colonia, ['entidadFederativa' + s]: row.estado }) };
};

describe('Tres domicilios internos: contrato BFF y aislamiento', () => {
  let component: RegistroClienteComponent;
  let http: HttpTestingController;
  const flushInicial = (cps = cpInicial, tiposConsulta: readonly Tipo[] = tipos) => {
    for (const tipo of tiposConsulta) http.expectOne(postalUrl(cps[tipo])).flush([localidad(cps[tipo])]);
  };
  const cambiar = (tipo: Tipo, cp: string) => {
    component.datosForm.get('codigoPostal' + suffix[tipo])!.setValue(cp);
    http.expectOne(postalUrl(cp)).flush([localidad(cp)]);
    component.seleccionarLocalidad(localidad(cp).idLocalidad, tipo);
  };
  beforeEach(() => {
    const params = new BehaviorSubject(convertToParamMap({ ref }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: params.value }, queryParamMap: params } }] });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).actualizarSesion({ success: true, authenticated: true,
      expiresAt: Date.now() + 60000, usuario: { idRol: 2 } });
    component = TestBed.runInInjectionContext(() => new RegistroClienteComponent());
    http.expectOne(`/api/comercios/${ref}/contexto`).flush({ success: true,
      commerce: { ref, nameCommerce: 'Comercio', nivel: 'Entidad' }, capabilities: { tree: true } });
    http.expectOne(`/api/comercios/${ref}/arbol`).flush({ success: true, tree: [
      { ref, name: 'Entidad', levelType: 4, depth: 0 }, { ref: branch, name: 'Sucursal', levelType: 5, depth: 1 }] });
    http.expectOne(accountUrl()).flush(info());
    flushInicial();
  });
  afterEach(() => {
    for (const req of http.match(r => /\/(pld|documentos)$/.test(r.url))) {
      if (!req.cancelled) req.flush({}, { status: 503, statusText: 'Unavailable' });
    }
    http.verify();
  });

  it('reconstruye las tres selecciones iniciales sin producir cambios', () => {
    for (const tipo of tipos) {
      expect(component.datosForm.getRawValue()).toEqual(jasmine.objectContaining(geografia(tipo, cpInicial[tipo])));
      expect(component.datosForm.get('locationID' + suffix[tipo])!.enabled).toBeTrue();
    }
    component.guardarDatosNodo();
    http.expectNone(r => r.method === 'PUT');
    expect(component.mensajeActualizacionDatos).toBe('No hay cambios para guardar.');
  });

  it('buscar fiscal no cancela comercial ni representante; repetir comercial solo cancela comercial', () => {
    component.datosForm.controls.codigoPostalComercial.setValue('04000');
    const dc = http.expectOne(postalUrl('04000'));
    component.datosForm.controls.codigoPostalRepresentante.setValue('05000');
    const rep = http.expectOne(postalUrl('05000'));
    component.datosForm.controls.codigoPostal.setValue('06000');
    const df = http.expectOne(postalUrl('06000'));
    expect(dc.cancelled).toBeFalse(); expect(rep.cancelled).toBeFalse();
    component.datosForm.controls.codigoPostalComercial.setValue('07000');
    expect(dc.cancelled).toBeTrue(); expect(rep.cancelled).toBeFalse(); expect(df.cancelled).toBeFalse();
    http.expectOne(postalUrl('07000')).flush([localidad('07000')]);
    rep.flush([localidad('05000')]); df.flush([localidad('06000')]);
    expect(component.localidadesFiscal[0].codPostal).toBe('06000');
    expect(component.localidadesComercial[0].codPostal).toBe('07000');
    expect(component.localidadesRepresentante[0].codPostal).toBe('05000');
  });

  it('cambiar de nodo cancela las tres peticiones y elimina sus opciones', () => {
    for (const tipo of tipos) component.datosForm.get('codigoPostal' + suffix[tipo])!.setValue('04000');
    const pendientes = http.match(postalUrl('04000'));
    expect(pendientes.length).toBe(3);
    component.seleccionarNodo(component.arbol[0].hijos![0]);
    expect(pendientes.every(r => r.cancelled)).toBeTrue();
    expect(component.localidadesFiscal).toEqual([]);
    expect(component.localidadesComercial).toEqual([]);
    expect(component.localidadesRepresentante).toEqual([]);
    http.expectOne(accountUrl(branch)).flush(info()); flushInicial();
  });

  for (const tipo of tipos) it(`cambiar ${tipo} cancela su carga inicial sin cancelar las otras`, () => {
    (component as any).consultarCuentaNodoBff();
    http.expectOne(accountUrl()).flush(info());
    const anteriores = tipos.map(t => http.expectOne(postalUrl(cpInicial[t])));
    cambiar(tipo, '04000');
    tipos.forEach((t, i) => {
      expect(anteriores[i].cancelled).toBe(t === tipo);
      if (t !== tipo) anteriores[i].flush([localidad(cpInicial[t])]);
    });
    expect(component.datosForm.get('locationID' + suffix[tipo])!.value).toBe('id-04000');
  });

  for (const tipo of tipos) it(`envía solo el conjunto geográfico completo de ${tipo} a la sucursal`, () => {
    component.seleccionarNodo(component.arbol[0].hijos![0]);
    http.expectOne(accountUrl(branch)).flush(info()); flushInicial();
    const antes = component.datosForm.getRawValue();
    cambiar(tipo, '04000');
    component.guardarDatosNodo();
    const put = http.expectOne(r => r.method === 'PUT');
    expect(put.request.url).toBe(accountUrl(branch));
    expect(put.request.body).toEqual({ cambios: geografia(tipo, '04000') });
    for (const otro of tipos.filter(t => t !== tipo)) for (const campo of campos(otro)) {
      expect(component.datosForm.get(campo)!.value).toBe((antes as any)[campo]);
    }
    put.flush({ success: true });
    const cps = { ...cpInicial, [tipo]: '04000' };
    http.expectOne(accountUrl(branch)).flush(info(cps)); flushInicial(cps);
    expect(component.hayCambiosNoConfirmados).toBeFalse();
    expect(component.mensajeActualizacionDatos).toBe('Datos actualizados correctamente.');
  });

  it('guarda los tres y confirma solo al terminar todos los catálogos del nuevo GET', () => {
    const cps = { DF: '04000', DC: '05000', REP: '06000' };
    for (const tipo of tipos) cambiar(tipo, cps[tipo]);
    component.guardarDatosNodo();
    const put = http.expectOne(r => r.method === 'PUT');
    expect(put.request.body).toEqual({ cambios: Object.assign({}, ...tipos.map(t => geografia(t, cps[t]))) });
    put.flush({ success: true });
    http.expectOne(accountUrl()).flush(info(cps));
    expect(component.datosForm.controls.locationIDRepresentante.value).toBe('');
    flushInicial(cps, ['REP', 'DF']);
    expect(component.hayCambiosNoConfirmados).toBeTrue();
    flushInicial(cps, ['DC']);
    expect(component.hayCambiosNoConfirmados).toBeFalse();
  });

  for (const caso of ['ausente', 'ambiguo', 'error', 'id-distinto']) it(`no confirma representante con GET/catálogo ${caso}`, () => {
    cambiar('REP', '04000');
    component.guardarDatosNodo(); http.expectOne(r => r.method === 'PUT').flush({ success: true });
    const cps = { ...cpInicial, REP: '04000' };
    http.expectOne(accountUrl()).flush(info(cps, caso !== 'ausente'));
    flushInicial(cps, ['DF', 'DC']);
    if (caso !== 'ausente') {
      const req = http.expectOne(postalUrl('04000'));
      if (caso === 'error') req.flush({}, { status: 503, statusText: 'Unavailable' });
      else req.flush(caso === 'ambiguo' ? [localidad('04000'), { ...localidad('04000'), idLocalidad: 'otro' }]
        : [{ ...localidad('04000'), idLocalidad: 'otro' }]);
    }
    expect(component.hayCambiosNoConfirmados).toBeTrue();
    expect(component.mensajeActualizacionDatos).toContain('No fue posible confirmar');
    expect(component.datosForm.controls.locationIDRepresentante.value).not.toBe('id-04000');
  });

  it('no usa la captura nueva como evidencia del GET mientras se carga otro catálogo', () => {
    cambiar('REP', '04000');
    component.guardarDatosNodo(); http.expectOne(r => r.method === 'PUT').flush({ success: true });
    const cps = { ...cpInicial, REP: '04000' };
    http.expectOne(accountUrl()).flush(info(cps));
    flushInicial(cps, ['REP']);
    cambiar('REP', '05000');
    flushInicial(cps, ['DF', 'DC']);
    // Confirma la lectura anterior, sin sustituirla por la captura posterior.
    expect(component.hayCambiosNoConfirmados).toBeFalse();
    expect(component.datosForm.controls.codigoPostalRepresentante.value).toBe('05000');
    component.guardarDatosNodo();
    const put = http.expectOne(r => r.method === 'PUT');
    expect(put.request.body).toEqual({ cambios: geografia('REP', '05000') });
    put.flush({ success: false });
  });

  it('permite crear representante ausente desde el input y selector del hijo', () => {
    (component as any).consultarCuentaNodoBff();
    http.expectOne(accountUrl()).flush(info(cpInicial, false)); flushInicial(cpInicial, ['DF', 'DC']);
    const fixture = TestBed.createComponent(DatosGeneralesAdminComponent);
    const admin = fixture.componentInstance;
    admin.form = component.datosForm; admin.campos = fields; admin.incluirRepresentantePersonaMoral = true;
    admin.conservarColoniaRepresentante = true;
    admin.seleccionarLocalidadRepresentante.subscribe(id => component.seleccionarLocalidad(id, 'REP'));
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('#codigoPostalRepresentante') as HTMLInputElement;
    expect(input).not.toBeNull(); expect(input.disabled).toBeFalse(); expect(input.value).toBe('');
    input.value = '04000'; input.dispatchEvent(new Event('input'));
    http.expectOne(postalUrl('04000')).flush([localidad('04000')]);
    admin.localidadesRepresentante = component.localidadesRepresentante;
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('app-select[formControlName="coloniaRepresentante"] select') as HTMLSelectElement;
    expect(select.disabled).toBeFalse(); select.value = localidad('04000').colonia;
    select.dispatchEvent(new Event('change'));
    component.datosForm.controls.calleRepresentante.setValue('Nueva calle');
    component.guardarDatosNodo();
    const put = http.expectOne(r => r.method === 'PUT');
    expect(put.request.body).toEqual({ cambios: { ...geografia('REP', '04000'), calleRepresentante: 'Nueva calle' } });
    put.flush({ success: false }); fixture.destroy();
  });

  for (const tipo of ['DC', 'REP'] as const) it(`rechaza selección ambigua en el hijo para ${tipo}`, () => {
    const admin = TestBed.runInInjectionContext(() => new DatosGeneralesAdminComponent());
    const rows = [localidad('04000'), { ...localidad('04000'), idLocalidad: 'otro' }];
    if (tipo === 'DC') {
      admin.localidadesComercial = rows;
      const emit = spyOn(admin.seleccionarLocalidadComercial, 'emit');
      admin.seleccionarColoniaComercial(rows[0].colonia); expect(emit).toHaveBeenCalledWith('');
    } else {
      admin.localidadesRepresentante = rows;
      const emit = spyOn(admin.seleccionarLocalidadRepresentante, 'emit');
      admin.seleccionarColoniaRepresentante(rows[0].colonia); expect(emit).toHaveBeenCalledWith('');
    }
  });

  for (const tipo of ['DC', 'REP'] as const) it(`respeta permiso del ID de ${tipo}`, () => {
    (component as any).consultarCuentaNodoBff();
    http.expectOne(accountUrl()).flush(info(cpInicial, true, true, fields.filter(f => f !== 'locationID' + suffix[tipo])));
    flushInicial(cpInicial, tipos.filter(t => t !== tipo));
    expect(component.datosForm.get('locationID' + suffix[tipo])!.disabled).toBeTrue();
    cambiar(tipo, '04000'); component.guardarDatosNodo(); http.expectNone(r => r.method === 'PUT');
  });

  for (const tipo of ['DC', 'REP'] as const) it(`fallos, CP incompleto y catálogo vacío de ${tipo} bloquean guardar sin afectar fiscal`, () => {
    const fiscal = component.localidadesFiscal;
    const control = component.datosForm.get('codigoPostal' + suffix[tipo])!;
    control.setValue('04000');
    http.expectOne(postalUrl('04000')).flush({}, { status: 503, statusText: 'Unavailable' });
    expect(control.hasError('codigoPostalServicio')).toBeTrue();
    component.guardarDatosNodo(); http.expectNone(r => r.method === 'PUT');
    control.setValue('04000'); http.expectOne(postalUrl('04000')).flush([]);
    expect(control.hasError('codigoPostalServicio')).toBeTrue();
    component.guardarDatosNodo(); http.expectNone(r => r.method === 'PUT');
    control.setValue('0400');
    component.guardarDatosNodo(); http.expectNone(r => r.method === 'PUT' || r.url.includes('/localidades/'));
    expect(component.localidadesFiscal).toEqual(fiscal);
    cambiar(tipo, '05000'); expect(control.valid).toBeTrue();
  });

  it('cambiar únicamente calles no envía geografía y conserva los otros campos', () => {
    component.datosForm.patchValue({ nombreVialidadComercial: 'Nueva calle DC', calleRepresentante: 'Nueva calle REP' });
    component.guardarDatosNodo(); const put = http.expectOne(r => r.method === 'PUT');
    expect(put.request.body).toEqual({ cambios: { nombreVialidadComercial: 'Nueva calle DC', calleRepresentante: 'Nueva calle REP' } });
    put.flush({ success: false });
  });

  it('no confirma DC ausente usando DF como respaldo', () => {
    cambiar('DC', cpInicial.DF);
    component.guardarDatosNodo(); http.expectOne(r => r.method === 'PUT').flush({ success: true });
    http.expectOne(accountUrl()).flush(info(cpInicial, true, false)); flushInicial(cpInicial, ['DF', 'REP']);
    expect(component.datosForm.controls.codigoPostalComercial.value).toBe('');
    expect(component.hayCambiosNoConfirmados).toBeTrue();
  });
});
