import { TestBed } from '@angular/core/testing';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';

describe('Notificación independiente de documentación en Mesa Digital', () => {
  for (const exenta of [false, true]) for (const conDocumentos of [false, true]) {
    it(`envía sin condicionar documentos (${conDocumentos}) ni exención (${exenta}); conserva las otras acciones`, () => {
      const fixture = TestBed.createComponent(StepDocumentosComponent);
      const c = fixture.componentInstance;
      Object.assign(c, { mostrarMesaDigital: true, mostrarAccionesAdministrativas: true,
        notificacionIndependiente: true, documentacionInicialExenta: exenta, permitirNotificacion: true,
        observacionesCliente: 'Comentario de sucursal', emailNotificacion: 'cliente@example.invalid',
        documentos: conDocumentos ? [{ numero: 1, nombre: 'Acta', obligatorio: true }] : [] });
      const emitted = spyOn(c.enviarNotificacion, 'emit');
      fixture.detectChanges();
      const button = [...fixture.nativeElement.querySelectorAll('button')].find((b: any) => b.textContent.includes('Enviar Notificación')) as HTMLButtonElement;
      expect(button).toBeDefined(); expect(button.disabled).toBeFalse(); button.click(); expect(emitted).toHaveBeenCalledTimes(1);
      expect(c.observacionesCliente).toBe('Comentario de sucursal');
      if (exenta) expect(fixture.nativeElement.textContent).not.toContain('Guardar Borrador');
      else expect(fixture.nativeElement.textContent).toContain('Guardar Borrador');
      c.enviandoNotificacion = true; fixture.detectChanges(); expect(button.disabled).toBeTrue(); button.click();
      expect(emitted).toHaveBeenCalledTimes(1);
      c.enviandoNotificacion = false; c.permitirNotificacion = false; fixture.detectChanges(); expect(button.disabled).toBeTrue();
      fixture.destroy();
    });
  }
  it('no habilita roles de consulta ni cambia el comportamiento de los consumidores públicos', () => {
    const f = TestBed.createComponent(StepDocumentosComponent), c = f.componentInstance;
    Object.assign(c, { mostrarMesaDigital: true, mostrarAccionesAdministrativas: true, documentacionInicialExenta: true });
    f.detectChanges(); expect(f.nativeElement.textContent).not.toContain('Enviar Notificación');
    c.notificacionIndependiente = true; c.soloConsulta = true; f.detectChanges();
    expect(f.nativeElement.textContent).not.toContain('Enviar Notificación'); f.destroy();
  });
});
