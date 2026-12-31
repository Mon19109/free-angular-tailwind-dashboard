import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY } from 'rxjs';
import { AgregarNivelComercioComponent } from './agregarNivelComercio.component';
import { AgregarNivelComercioService } from '../../services/agregar-nivel-comercio.service';
import { StepDatosComponent } from '../preRegistro/components/datos-generales/step-datos.component';

describe('Alta Entidad/Sucursal PF/PM: POST final', () => {
  let c: AgregarNivelComercioComponent;
  let http: HttpTestingController;
  const ref = '11111111-1111-4111-8111-111111111111';
  const nodeRef = '22222222-2222-4222-8222-222222222222';
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    c = TestBed.runInInjectionContext(() => new AgregarNivelComercioComponent());
    http = TestBed.inject(HttpTestingController);
    spyOn(c, 'cargarArbolInicial');
    spyOn(c['regimenFiscalService'], 'getAllOptions').and.returnValue(EMPTY);
    c.ngOnInit();
  });
  afterEach(() => http.verify());

  for (const nivel of ['Entidad', 'Sucursal'] as const) {
    for (const persona of ['PF', 'PM'] as const) {
      it(`${nivel} ${persona}: envía giro/actividad separados y los domicilios con IDs propios`, () => {
        c.nivelNuevo = nivel;
        c.datosForm.patchValue({ tipoPersona: persona, nombreComercial: 'Comercio', actividad: 'Actividad', actividadId: '7',
          giroComercial: 'Familia', giroId: '45', descripcionGiro: 'Descripción', mcc: '5411',
          calleRepresentante: 'Calle REP', numeroExteriorRepresentante: '0', numeroInteriorRepresentante: '', codigoPostalRepresentante: '01234' });
        c.localidadesFiscal = [{ locationID: '11', colonia: 'Fiscal', municipio: 'Municipio DF', estado: 'Estado DF' }];
        c.localidadesComercial = [{ idLocalidad: '22', colonia: 'Comercial', municipio: 'Municipio DC', estado: 'Estado DC' }];
        c.localidadesRepresentante = [{ locationID: '33', colonia: 'Representante', municipio: 'Municipio REP', estado: 'Estado REP' }];
        const child = TestBed.createComponent(StepDatosComponent).componentInstance;
        child.form = c.datosForm;
        child.localidadesFiscal = c.localidadesFiscal;
        child.localidadesRepresentante = c.localidadesRepresentante;
        child.seleccionarLocalidadFiscal.subscribe(id => c.seleccionarLocalidad(id, 'DF'));
        child.seleccionarLocalidadRepresentante.subscribe(id => c.seleccionarLocalidad(id, 'REP'));
        c.datosForm.controls.colonia.setValue('Fiscal');
        child.seleccionarColoniaFiscal('Fiscal');
        c.seleccionarLocalidad('22', 'DC');
        c.datosForm.controls.coloniaRepresentante.setValue('Representante');
        child.seleccionarColoniaRepresentante('Representante');
        const payload = c['construirPayloadAlta']();
        payload.parentNodeId = 999;
        TestBed.inject(AgregarNivelComercioService).crearPorNivel(nivel, payload, ref, nodeRef).subscribe();
        const req = http.expectOne('/api/agregar-nivel-comercio');
        expect(req.request.method).toBe('POST');
        expect(req.request.withCredentials).toBeTrue();
        expect(req.request.headers.get('X-Portal-Request')).toBe('1');
        expect(req.request.body).toEqual(jasmine.objectContaining({ ref, nodeRef, tipo: nivel === 'Entidad' ? 'entity' : 'branchOffice' }));
        const enviado = req.request.body.payload;
        expect(enviado.parentNodeId).toBeUndefined();
        expect(enviado.commerceAddress).toEqual([
          jasmine.objectContaining({ addressType: 'DF', locationID: '11', district: 'Fiscal', location: 'Fiscal' }),
          jasmine.objectContaining({ addressType: 'DC', locationID: '22', district: 'Comercial', location: 'Comercial' })
        ]);
        if (persona === 'PM') {
          expect(enviado).toEqual(jasmine.objectContaining({ idBussinesLine: 45, businessLine: 'Familia', bussinesLineDescription: 'Descripción', businessActivityCode: '5411' }));
          expect(enviado.idActivity).toBeUndefined();
          expect(enviado.contacts[0].address).toEqual({ street: 'Calle REP', exteriorNumber: '0', interiorNumber: '', postalCode: '01234', district: 'Representante', municipality: 'Municipio REP', state: 'Estado REP', idLocation: '33' });
        } else {
          expect(enviado).toEqual(jasmine.objectContaining({ idActivity: 7, activityDescription: 'Actividad' }));
          for (const field of ['idBussinesLine', 'businessLine', 'bussinesLineDescription', 'businessActivityCode']) expect(enviado[field]).toBeUndefined();
          expect(enviado.contacts).toEqual([jasmine.objectContaining({ type: 2 })]);
        }
        req.flush({ success: true });
      });
    }

    it(`${nivel}: valida giro, actividad y localidades obligatorias sin aceptar nombres como IDs`, () => {
      c.nivelNuevo = nivel;
      c.datosForm.controls.tipoPersona.setValue('PM');
      for (const field of ['giroId', 'locationID', 'locationIDComercial', 'locationIDRepresentante']) {
        const control = c.datosForm.get(field)!;
        for (const value of ['', '0', 'Colonia', '-1', '1.5']) {
          control.setValue(value); expect(control.invalid).withContext(field + ':' + value).toBeTrue();
        }
        control.setValue('123'); expect(control.valid).toBeTrue();
      }
      c.datosForm.controls.tipoPersona.setValue('PF');
      for (const value of ['', '0', 'Actividad', '-1']) {
        c.datosForm.controls.actividadId.setValue(value); expect(c.datosForm.controls.actividadId.invalid).toBeTrue();
      }
      c.datosForm.controls.actividadId.setValue('7'); expect(c.datosForm.controls.actividadId.valid).toBeTrue();
      c.datosForm.controls.locationIDRepresentante.setValue(''); expect(c.datosForm.controls.locationIDRepresentante.valid).toBeTrue();
    });

    it(`${nivel}: limpia IDs obsoletos, conserva copia fiscal y rechaza colonias ambiguas`, () => {
      c.nivelNuevo = nivel;
      c.datosForm.patchValue({ giroId: '45', actividadId: '7', locationID: '11', locationIDComercial: '22', locationIDRepresentante: '33' });
      c.datosForm.controls.giroComercial.setValue('Otra'); expect(c.datosForm.controls.giroId.value).toBe('');
      c.datosForm.controls.actividad.setValue('Otra'); expect(c.datosForm.controls.actividadId.value).toBe('');
      c.datosForm.controls.colonia.setValue('Nueva'); expect(c.datosForm.controls.locationID.value).toBe('');
      c.datosForm.controls.codigoPostalComercial.setValue(''); expect(c.datosForm.controls.locationIDComercial.value).toBe('');
      c.datosForm.controls.coloniaRepresentante.setValue('Nueva'); expect(c.datosForm.controls.locationIDRepresentante.value).toBe('');
      c.localidadesFiscal = [{ locationID: '11', colonia: 'Fiscal' }];
      c.seleccionarLocalidad('11', 'DF'); c['copiarDomicilioFiscal']();
      expect(c.datosForm.controls.locationIDComercial.value).toBe('11');
      c.localidadesFiscal.push({ locationID: '12', colonia: 'Fiscal' });
      c.seleccionarLocalidad('11', 'DF'); expect(c.datosForm.controls.locationID.value).toBe('');
      c.localidadesFiscal = [{ idLocalidad: '11', locationID: '12', colonia: 'Fiscal' }];
      c.seleccionarLocalidad('11', 'DF'); expect(c.datosForm.controls.locationID.value).toBe('');
    });
  }
});
