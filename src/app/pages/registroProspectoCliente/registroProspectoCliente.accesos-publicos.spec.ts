import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { StepAccesosComponent } from '../preRegistro/components/accesos/step-accesos.component';
import { RegistroProspectoClienteComponent } from './registroProspectoCliente.component';

describe('FAC/TKT: validación pública antes de guardar', () => {
  function crear(interno = false, dual = true) {
    TestBed.configureTestingModule({ imports: [StepAccesosComponent], providers: [
      provideHttpClient(), { provide: ActivatedRoute, useValue: {} }
    ] });
    const parent = TestBed.runInInjectionContext(() => new RegistroProspectoClienteComponent());
    parent.modoInterno = interno;
    spyOnProperty(parent, 'nodoRequiereAccesos').and.returnValue(true);
    parent.nodoSeleccionado = 'nodo';
    parent.liquidacionForm.controls.cuentaFueraRed.setValue(dual ? 'otros-bancos-en-red' : 'en-red');
    (parent as any).actualizarValidadoresAccesos();
    const fixture = TestBed.createComponent(StepAccesosComponent);
    const c = fixture.componentInstance;
    c.form = parent.accesosForm; c.usuarios = parent.usuariosAcceso;
    c.validarCuentasFacTkt = parent.validarCuentasFacTkt;
    c.validarCorreosDisponibilidad = !interno;
    c.estadosCorreos = parent.estadosCorreos;
    function refresh() {
      c.cuentasDisponiblesConfirmadas = parent.correosAccesosDisponibles();
      fixture.detectChanges();
    }
    function fill(prefix: string, email = `${prefix}@example.com`) {
      for (const [field, value] of Object.entries({Nombre:'Ana', Paterno:'Perez', Materno:'Lopez',
        Correo:email, ConfirmarCorreo:email, Telefono:'5512345678'})) parent.accesosForm.get(prefix + field)!.setValue(value);
      parent.estadosCorreos[prefix] = 'disponible';
      (parent as any).correosVerificados[prefix] = {nodeRef:'nodo', email:email.trim()};
      refresh();
    }
    refresh();
    return {parent, fixture, c, fill, refresh,
      button: () => fixture.nativeElement.querySelector('button[type=submit]') as HTMLButtonElement};
  }
  for (const prefix of ['', 'fac', 'tkt']) it(`bloquea cuentas incompletas: ${prefix || 'ambas vacías'}`, () => {
    const f = crear(); if (prefix) f.fill(prefix);
    const emit = spyOn(f.c.continuar, 'emit'); f.c.submit();
    expect(f.button().disabled).toBeTrue(); expect(emit).not.toHaveBeenCalled();
  });
  for (const email of ['fac@example.com', '  FAC@EXAMPLE.COM  ']) it(`detecta duplicado durante captura: ${email}`, () => {
    const f = crear(); f.fill('fac'); f.fill('tkt', email);
    expect(f.parent.accesosForm.hasError('correosAccesoDuplicados')).toBeTrue();
    expect(f.button().disabled).toBeTrue();
    expect(f.fixture.nativeElement.textContent).toContain('El correo electrónico debe ser diferente para cada cuenta de acceso');
    const emit = spyOn(f.c.continuar, 'emit'); f.c.submit(); expect(emit).not.toHaveBeenCalled();
    f.fill('tkt'); expect(f.button().disabled).toBeFalse();
    expect(f.parent.accesosForm.hasError('correosAccesoDuplicados')).toBeFalse();
  });
  for (const estado of ['pendiente','verificando','registrado','error'] as const) it(`bloquea correo ${estado}`, () => {
    const f = crear(); f.fill('fac'); f.fill('tkt');
    f.parent.estadosCorreos['tkt'] = estado; f.refresh();
    expect(f.button().disabled).toBeTrue();
  });
  it('bloquea confirmación distinta, teléfono inválido y respuesta de disponibilidad para otro correo', () => {
    const f = crear(); f.fill('fac'); f.fill('tkt');
    f.parent.accesosForm.controls.tktConfirmarCorreo.setValue('otro@example.com'); f.refresh();
    expect(f.button().disabled).toBeTrue(); f.fill('tkt');
    f.parent.accesosForm.controls.facTelefono.setValue('1'); f.refresh();
    expect(f.button().disabled).toBeTrue(); f.fill('fac');
    f.parent.accesosForm.patchValue({facCorreo:'nuevo@example.com',facConfirmarCorreo:'nuevo@example.com'}); f.refresh();
    expect(f.button().disabled).toBeTrue();
  });
  it('permite guardar ambas completas con correos diferentes y confirmados', () => {
    const f = crear(); f.fill('fac'); f.fill('tkt');
    const emit = spyOn(f.c.continuar, 'emit');
    expect(f.button().disabled).toBeFalse(); f.button().click(); expect(emit).toHaveBeenCalledTimes(1);
  });
  it('conserva el comportamiento administrativo y el paquete de una cuenta', () => {
    const f = crear(true); f.fill('fac'); f.fill('tkt','fac@example.com');
    expect(f.c.validarCuentasFacTkt).toBeFalse(); expect(f.parent.accesosForm.valid).toBeTrue();
    f.fixture.destroy(); TestBed.resetTestingModule();
    const single = crear(false, false); expect(single.c.validarCuentasFacTkt).toBeFalse();
    single.fill('admin'); expect(single.parent.accesosForm.valid).toBeTrue();
    const emit = spyOn(single.c.continuar, 'emit'); single.c.submit(); expect(emit).toHaveBeenCalled();
  });
});
