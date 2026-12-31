import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY } from 'rxjs';
import { AgregarNivelComercioComponent } from './agregarNivelComercio.component';
import { StepDatosComponent } from '../preRegistro/components/datos-generales/step-datos.component';

describe('Alta Entidad: validación del identificador del giro', () => {
  let c: AgregarNivelComercioComponent;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    c = TestBed.runInInjectionContext(() => new AgregarNivelComercioComponent());
    c.nivelNuevo = 'Entidad';
    spyOnProperty(c, 'puedeContinuarSeleccion', 'get').and.returnValue(true);
    c.datosForm.controls.tipoPersona.setValue('PM');
    spyOn(c, 'cargarArbolInicial');
    spyOn(c['regimenFiscalService'], 'getAllOptions').and.returnValue(EMPTY);
    c.ngOnInit();
  });

  for (const value of ['', '0', 'abc', '-1', '1.5', '9007199254740992']) {
    it(`rechaza el identificador ${JSON.stringify(value)} sin sustituirlo por MCC`, () => {
      c.datosForm.patchValue({ giroComercial: 'Familia', descripcionGiro: 'Descripción', mcc: '5411', giroId: value });
      expect(c.datosForm.controls.giroId.hasError('giroInvalido')).toBeTrue();
      c.paso = 3;
      c.continuarADocumentos();
      expect(c.paso).toBe(3);
      expect(c.datosForm.controls.giroId.touched).toBeTrue();
      expect(c['construirPayloadAlta']().idBussinesLine).not.toBe(5411);
    });
  }

  it('conserva y valida el identificador guardado por el selector y reemplaza una selección anterior', () => {
    const child = TestBed.createComponent(StepDatosComponent).componentInstance;
    child.form = c.datosForm;
    for (const id of ['45', '46']) {
      child.giroSeleccionado = { id, familia: 'Familia', descripcion: 'Descripción', mcc: '5411' };
      child.guardarGiroModal();
      expect(c.datosForm.controls.giroId.valid).toBeTrue();
      expect(c['construirPayloadAlta']().idBussinesLine).toBe(Number(id));
    }
    c.datosForm.controls.giroComercial.setValue('');
    expect(c.datosForm.controls.giroId.value).toBe('');
    expect(c.datosForm.controls.giroId.invalid).toBeTrue();
  });

  it('no agrega requisitos para persona física', () => {
    c.datosForm.controls.tipoPersona.setValue('PF');
    expect(c.datosForm.controls.giroId.valid).toBeTrue();
  });

  for (const nivel of ['Sub Afiliado', 'Sucursal', 'Caja'] as const) {
    it(nivel === 'Sucursal' ? 'exige identificador de giro para Sucursal PM' : `no agrega requisitos para ${nivel}`, () => {
      c.nivelNuevo = nivel;
      c['actualizarValidadoresDatos']();
      expect(c.datosForm.controls.giroId.valid).toBe(nivel !== 'Sucursal');
    });
  }
});
