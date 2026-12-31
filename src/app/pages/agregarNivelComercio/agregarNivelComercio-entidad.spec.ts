import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { AgregarNivelComercioComponent } from './agregarNivelComercio.component';
import { StepDatosComponent } from '../preRegistro/components/datos-generales/step-datos.component';

describe('Alta entidad: giro y domicilios capturados', () => {
  let c: AgregarNivelComercioComponent;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    c = TestBed.runInInjectionContext(() => new AgregarNivelComercioComponent());
    c.nivelNuevo = 'Entidad';
    c.datosForm.patchValue({ nombreComercial: 'Entidad', razonSocial: 'Sociedad', actividadId: '7', tipoPersona: 'PM' });
  });
  it('conserva el identificador elegido en el componente compartido separado del MCC y actividad', () => {
    const child = TestBed.createComponent(StepDatosComponent).componentInstance;
    child.form = c.datosForm;
    child.giroSeleccionado = { id: '45', familia: 'Familia', descripcion: 'Descripción', mcc: '5411' };
    child.guardarGiroModal();
    const payload = c['construirPayloadAlta']();
    expect(payload.idBussinesLine).toBe(45); expect(payload.businessActivityCode).toBe('5411');
    expect(payload.idActivity).toBeUndefined(); expect(payload.bussinesLineDescription).toBe('Descripción');
    expect(c.datosForm.controls.giroComercial.value).toBe('Familia');
  });
  it('usa el catálogo del representante aunque el comercial contenga el mismo ID', () => {
    c.localidadesRepresentante = [{ idLocalidad: '123', colonia: 'Representante', municipio: 'Municipio REP', estado: 'Estado REP' }];
    c.localidadesComercial = [{ idLocalidad: '123', colonia: 'Comercial', municipio: 'Otro', estado: 'Otro' }];
    c.datosForm.patchValue({ nombreRepresentante: 'Representante', apellidoPaternoRepresentante: 'Apellido',
      calleRepresentante: 'Calle', numeroExteriorRepresentante: '0', numeroInteriorRepresentante: '', codigoPostalRepresentante: '01234' });
    c.seleccionarLocalidad('123', 'REP');
    expect(c['construirPayloadAlta']().contacts?.[0]).toEqual({ type: 1, name: 'Representante', paternalSurname: 'Apellido', maternalSurname: '',
      address: { street: 'Calle', exteriorNumber: '0', interiorNumber: '', postalCode: '01234',
        district: 'Representante', municipality: 'Municipio REP', state: 'Estado REP', idLocation: '123' } });
  });
  it('conserva identificadores independientes de los domicilios y la copia fiscal autorizada', () => {
    c.localidadesFiscal = [{ idLocalidad: '11', colonia: 'Fiscal' }];
    c.localidadesComercial = [{ idLocalidad: '22', colonia: 'Comercial' }];
    c.seleccionarLocalidad('11', 'DF'); c.seleccionarLocalidad('22', 'DC');
    expect(c['construirPayloadAlta']().commerceAddress).toEqual([
      jasmine.objectContaining({ addressType: 'DF', district: 'Fiscal', locationID: '11' }),
      jasmine.objectContaining({ addressType: 'DC', district: 'Comercial', locationID: '22' })]);
    c['copiarDomicilioFiscal'](); expect(c.datosForm.controls.locationIDComercial.value).toBe('11');
    c['limpiarDomicilioComercial'](); expect(c.datosForm.controls.locationIDComercial.value).toBe('');
  });
  it('PF conserva contacto comercial y no inventa representante ni MCC usando actividad', () => {
    c.datosForm.patchValue({ tipoPersona: 'PF', nombre: 'Nombre', correoComercial: 'contacto@example.invalid', telefonoAdicionalComercial: '5555555555' });
    const payload = c['construirPayloadAlta']();
    expect(payload.businessActivityCode).toBeUndefined(); expect(payload.idBussinesLine).toBeUndefined();
    expect(payload.contacts).toEqual([{ type: 2, email: 'contacto@example.invalid', phoneNumber: '', additionaPhoneNumber: '5555555555' }]);
  });
  for (const nivel of ['Sub Afiliado', 'Sucursal', 'Caja'] as const) it(`respeta el payload correspondiente a ${nivel}`, () => {
    c.nivelNuevo = nivel; c.datosForm.patchValue({ giroId: '45', mcc: '5411', locationID: '11', coloniaRepresentante: 'Colonia' });
    const payload = c['construirPayloadAlta']();
    expect(payload.idBussinesLine).toBe(nivel === 'Sucursal' ? 45 : 5411); expect(payload.businessActivityCode).toBe('5411');
    expect(payload.commerceAddress?.[0]).toEqual(jasmine.objectContaining({ locationID: nivel === 'Sucursal' ? '11' : '' }));
    if (nivel === 'Sucursal') {
      expect(payload.contacts?.[0]).toEqual(jasmine.objectContaining({ address: {
        street: '', exteriorNumber: '', interiorNumber: '', postalCode: '', district: 'Colonia', municipality: '', state: '', idLocation: ''
      } }));
    } else if (nivel !== 'Caja') expect(payload.contacts?.[0]).toEqual(jasmine.objectContaining({ address: jasmine.objectContaining({ suburb: 'Colonia', city: null }) }));
  });
});
