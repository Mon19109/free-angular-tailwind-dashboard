import { StepLiquidacionComponent } from '../preRegistro/components/liquidacion/step-liquidacion.component';
import { BeneficiariosService } from '../../services/beneficiarios.service';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { StepAccesosComponent } from '../preRegistro/components/accesos/step-accesos.component';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { ProspectoClienteService } from '../../services/prospecto-cliente.service';
import { SeguimientoNavigationService } from '../../services/seguimiento-navigation.service';
import { SeguimientoProspectoService } from '../../services/seguimiento-prospecto.service';
import { RegistroProspectoClienteComponent } from './registroProspectoCliente.component';

describe('Seguimiento: referencia opcional de institución', () => {
  let c: RegistroProspectoClienteComponent;
  let api: jasmine.SpyObj<SeguimientoProspectoService>;
  let prospecto: jasmine.SpyObj<ProspectoClienteService>;
  let navigation: jasmine.SpyObj<SeguimientoNavigationService>;
  const root = '10000000-0000-4000-8000-000000000001';
  const child = '10000000-0000-4000-8000-000000000002';
  const document = { ref: '10000000-0000-4000-8000-000000000003', name: 'Constancia fiscal', documentType: 'CSF', status: 'APPROVED' };

  beforeEach(() => {
    api = jasmine.createSpyObj('seguimiento', ['consultarCuenta', 'consultarArbol', 'consultarLiquidacionNodo', 'consultarDocumentos', 'guardarDispersionEnRed', 'guardarLiquidacion', 'guardarAccesos', 'completar', 'renovarAcceso', 'subirDocumentoNodo']);
    prospecto = jasmine.createSpyObj('prospecto', ['obtenerProspecto']);
    navigation = jasmine.createSpyObj('navigation', ['restartForNavigation']);
    navigation.restartForNavigation.and.returnValue(of(undefined));
    prospecto.obtenerProspecto.and.returnValue(of({ success: true, accountResponse: {}, linkAuthorized: true }));
    api.consultarCuenta.and.returnValue(of({ success: true, entityInfo: {} }));
    api.consultarArbol.and.returnValue(of({ success: true, nodes: [
      { ref: root, name: 'Entidad', levelType: 4, depth: 0 },
      { ref: child, name: 'Sucursal', levelType: 5, depth: 1 }
    ] }));
    api.consultarLiquidacionNodo.and.returnValue(of({ success: true, status: 31, allowedLiquidationTypes: ['NETWORK', 'OTHER_BANK', 'OTHER_BANK_AND_NETWORK'], permissions: {editLiquidation:true,editAccess:true}, dispersionAccount: null, cuentaCLConfirmada: null, hasPlatformAccess: false }));
    api.subirDocumentoNodo.and.returnValue(of({success:true}));
    api.consultarDocumentos.and.returnValue(of({ success: true, documents: [document] }));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), { provide: ActivatedRoute, useValue: {} },
      { provide: SeguimientoProspectoService, useValue: api }, { provide: ProspectoClienteService, useValue: prospecto },
      { provide: SeguimientoNavigationService, useValue: navigation }] });
    c = TestBed.runInInjectionContext(() => new RegistroProspectoClienteComponent());
    c.link = 'fixture-link';
    c.cargando = false;
    (c as any).enlaceAutorizado = true;
    spyOn(window, 'scrollTo');
  });

  const campos = ['institutionReference', 'aditionalPhone', 'aditionalEmail', 'aditionalEmail2', 'aditionalEmail3'] as const;
  let step: StepLiquidacionComponent;
  beforeEach(() => {
    c.consultarCuentaComercio();
    api.guardarLiquidacion.and.returnValue(of({ success: true }));
    for (const control of Object.values(c.liquidacionForm.controls)) {
      control.clearValidators(); control.updateValueAndValidity({ emitEvent: false });
    }
    c.liquidacionForm.patchValue({ cuentaFueraRed: 'otros-bancos', cuentaClabe: '044000000000000000', idActivity: 2 });
    (c as any).cartaLiquidacionArchivo = new File(['%PDF-1.7'], 'carta.pdf', { type: 'application/pdf' });
    (c as any).caratulaEdcArchivo = new File(['%PDF-1.7'], 'edc.pdf', { type: 'application/pdf' });
    step = TestBed.runInInjectionContext(() => new StepLiquidacionComponent());
    step.form = c.liquidacionForm; step.preregistroPublico = true;
    spyOn(TestBed.inject(BeneficiariosService), 'buscarInstitucion').and.returnValue(of({
      institutionResponse: { institutions: [{ key: 1, name: 'SCOTIABANK' }] }
    }) as any);
    step.buscarBanco();
  });
  function adicionales() {
    expect(api.guardarLiquidacion).toHaveBeenCalledTimes(1);
    return JSON.parse(api.guardarLiquidacion.calls.mostRecent().args[0].get('datosLiquidacion') as string).aditionalData;
  }
  function seleccionarReferencia(valor: boolean) {
    c.liquidacionForm.controls.requiereReferenciaInstitucion.setValue(valor);
    c.actualizarReferenciaInstitucion();
  }
  it('los radios muestran los cinco campos únicamente al elegir Sí y No los limpia', () => {
    expect(c.liquidacionForm.controls.requiereReferenciaInstitucion.value).toBeFalse();
    const fixture = TestBed.createComponent(StepLiquidacionComponent);
    fixture.componentInstance.form = c.liquidacionForm;
    fixture.componentRef.setInput('mostrarPreguntaReferencia', c.cuentaExternaPublica);
    fixture.componentInstance.referenciaInstitucionChange.subscribe(() => {
      c.actualizarReferenciaInstitucion();
      fixture.componentRef.setInput('mostrarReferenciaInstitucion', c.mostrarReferenciaInstitucion);
    });
    fixture.detectChanges();
    const radios: NodeListOf<HTMLInputElement> = fixture.nativeElement.querySelectorAll('[formControlName="requiereReferenciaInstitucion"]');
    expect(radios.length).toBe(2);
    expect(radios[1].checked).toBeTrue();
    radios[0].click(); fixture.detectChanges();
    for (const campo of campos) expect(fixture.nativeElement.querySelector(`[formControlName="${campo}"]`)).not.toBeNull();
    c.continuarLiquidacion(); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Debes llenar este campo.');
    c.liquidacionForm.patchValue({ institutionReference: 'REF', aditionalPhone: '5512345678', aditionalEmail: 'uno@example.com', aditionalEmail2: 'dos@example.com', aditionalEmail3: 'tres@example.com' });
    radios[1].click(); fixture.detectChanges();
    expect(c.mostrarReferenciaInstitucion).toBeFalse();
    for (const campo of campos) expect(c.liquidacionForm.controls[campo].value).toBe('');
    for (const campo of campos) expect(fixture.nativeElement.querySelector(`[formControlName="${campo}"]`)).toBeNull();
    fixture.destroy();
  });
  it('impide guardar al elegir Sí con referencia vacía', () => {
    seleccionarReferencia(true);
    c.continuarLiquidacion();
    expect(api.guardarLiquidacion).not.toHaveBeenCalled();
    expect(c.liquidacionForm.controls.institutionReference.hasError('required')).toBeTrue();
  });
  it('permite solo referencia y conserva las propiedades existentes', () => {
    seleccionarReferencia(true);
    c.liquidacionForm.controls.institutionReference.setValue('REF capturada'); c.continuarLiquidacion();
    const data = adicionales(); expect(data.institutionReference).toBe('REF capturada');
    for (const campo of campos.slice(1)) expect(data[campo]).toBe('');
    expect(data.currency).toBe('484'); expect(data.aditionalReferences).toEqual(['', '', '']);
  });
  it('envía exactamente los cinco valores capturados', () => {
    seleccionarReferencia(true);
    const valores = { institutionReference: 'REF-123', aditionalPhone: '5512345678',
      aditionalEmail: 'uno@example.com', aditionalEmail2: 'dos@example.com', aditionalEmail3: 'tres@example.com' };
    c.liquidacionForm.patchValue(valores); c.continuarLiquidacion();
    const data = adicionales(); for (const campo of campos) expect(data[campo]).toBe(valores[campo]);
  });
  for (const campo of ['aditionalEmail', 'aditionalEmail2', 'aditionalEmail3'] as const) {
    it(`rechaza ${campo} con contenido inválido`, () => {
      seleccionarReferencia(true);
      c.liquidacionForm.patchValue({ institutionReference: 'REF', [campo]: 'correo inválido' }); c.continuarLiquidacion();
      expect(api.guardarLiquidacion).not.toHaveBeenCalled();
      expect(c.liquidacionForm.controls[campo].hasError('email')).toBeTrue();
    });
  }
  for (const banco of ['SCOTIABANK', 'BBVA']) {
    for (const opcion of ['otros-bancos', 'otros-bancos-en-red']) {
      for (const referencia of [false, true]) {
        it(`${banco}, ${opcion}, referencia ${referencia}: conserva el contrato sin enviar la selección`, () => {
          c.liquidacionForm.patchValue({ nombreBanco: banco, cuentaFueraRed: opcion });
          seleccionarReferencia(referencia);
          if (referencia) c.liquidacionForm.controls.institutionReference.setValue('REF');
          c.continuarLiquidacion();
          const data = adicionales();
          expect(data.institutionReference).toBe(referencia ? 'REF' : undefined);
          const payload = JSON.parse(api.guardarLiquidacion.calls.mostRecent().args[0].get('datosLiquidacion') as string);
          expect(payload.requiereReferenciaInstitucion).toBeUndefined();
          expect(data.requiereReferenciaInstitucion).toBeUndefined();
          expect(api.guardarLiquidacion.calls.mostRecent().args[0].get('nodeRef')).toBe(root);
        });
      }
    }
  }
  it('En Red conserva su operación y no envía los campos Scotiabank', () => {
    seleccionarReferencia(true);
    c.continuarLiquidacion(); // Referencia pendiente no debe bloquear En Red.
    c.liquidacionForm.controls.cuentaFueraRed.setValue('en-red');
    expect(c.cuentaExternaPublica).toBeFalse();
    api.guardarDispersionEnRed.and.returnValue(of({success:true}));
    c.continuarLiquidacion(); c.aceptarModalLiquidacion();
    expect(api.guardarLiquidacion).not.toHaveBeenCalled();
    expect(api.guardarDispersionEnRed).toHaveBeenCalledWith(root);
  });
  it('no activa la pregunta en el flujo interno ni en otros consumidores del componente', () => {
    c.modoInterno = true; expect(c.cuentaExternaPublica).toBeFalse();
    expect(step.mostrarPreguntaReferencia).toBeFalse();
    expect(step.mostrarReferenciaInstitucion).toBeFalse();
  });
  it('limpia antes del POST los valores locales al cambiar de Sí a No', () => {
    seleccionarReferencia(true);
    c.liquidacionForm.patchValue({ institutionReference: 'REF', aditionalEmail: 'inválido' });
    seleccionarReferencia(false);
    c.continuarLiquidacion();
    for (const campo of campos) {
      expect(c.liquidacionForm.controls[campo].value).toBe('');
      expect(adicionales()[campo]).toBeUndefined();
    }
  });
  it('recupera la captura por nodo sin transferir la referencia del padre a la sucursal', () => {
    seleccionarReferencia(true);
    c.liquidacionForm.patchValue({ institutionReference: 'PADRE', aditionalEmail: 'padre@example.com' });
    c.seleccionarNodo(child);
    expect(c.liquidacionForm.controls.requiereReferenciaInstitucion.value).toBeFalse();
    expect(c.liquidacionForm.controls.institutionReference.value).toBe('');
    c.liquidacionForm.controls.cuentaFueraRed.setValue('otros-bancos');
    seleccionarReferencia(true);
    c.liquidacionForm.controls.institutionReference.setValue('SUCURSAL');
    c.seleccionarNodo(root);
    expect(c.liquidacionForm.controls.requiereReferenciaInstitucion.value).toBeTrue();
    expect(c.liquidacionForm.controls.institutionReference.value).toBe('PADRE');
    expect(c.liquidacionForm.controls.aditionalEmail.value).toBe('padre@example.com');
    c.seleccionarNodo(child);
    expect(c.liquidacionForm.controls.institutionReference.value).toBe('SUCURSAL');
    seleccionarReferencia(false);
    c.seleccionarNodo(root); c.seleccionarNodo(child);
    expect(c.liquidacionForm.controls.requiereReferenciaInstitucion.value).toBeFalse();
    expect(c.liquidacionForm.controls.institutionReference.value).toBe('');
  });
  it('una cuenta confirmada conserva el bloqueo y no vuelve a registrar la cuenta', () => {
    api.consultarLiquidacionNodo.and.returnValue(of({ success: true, status: 31, allowedLiquidationTypes: ['OTHER_BANK'], permissions: {editLiquidation:true}, dispersionAccount: 'OTHER_BANK', cuentaCLConfirmada: true }));
    c.seleccionarNodo(child);
    expect(c.liquidacionCompleta).toBeTrue();
    c.continuarLiquidacion();
    expect(api.guardarLiquidacion).not.toHaveBeenCalled();
  });
});
