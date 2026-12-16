import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { RegimenFiscalService } from '../../services/regimen-fiscal.service';
import { PreRegistroComponent } from './preRegistro.component';

describe('Prerregistro: tamaño de documentos al seleccionar', () => {
  let c: PreRegistroComponent;
  let guardar: jasmine.Spy;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: ChangeDetectorRef, useValue: { detectChanges() {} } },
      { provide: RegimenFiscalService, useValue: { getAllOptions: () => of([]) } }] });
    c = TestBed.runInInjectionContext(() => new PreRegistroComponent());
    guardar = spyOn<any>(c, 'guardarDocumentoNodoActual');
    spyOn<any>(c, 'guardarBorradorSilencioso');
    spyOn<any>(c, 'invalidarGuardadoNodo');
  });
  function seleccionar(size: number, documento: any, type = 'application/pdf') {
    const file = new File(['contenido'], 'documento.pdf', { type });
    Object.defineProperty(file, 'size', { value: size });
    const input = { files: [file], value: 'seleccionado' };
    c.seleccionarArchivo({ target: input } as unknown as Event, documento);
    return { input, file };
  }
  it('rechaza inmediatamente el exceso con tamaño real y máximo dinámicos', () => {
    const doc: any = { nombre: 'Acta' };
    const { input } = seleccionar(12.5 * 1024 * 1024, doc);
    expect(c.errorPesoArchivo?.titulo).toBe('El archivo es demasiado pesado');
    expect(c.errorPesoArchivo?.mensaje).toContain('12.5 MB');
    expect(c.errorPesoArchivo?.mensaje).toContain('máximo permitido es de 10 MB');
    expect(doc.archivo).toBeUndefined(); expect(input.value).toBe('');
    expect(guardar).not.toHaveBeenCalled();
  });
  it('rechaza un byte por encima del máximo y archivos vacíos', () => {
    seleccionar(10 * 1024 * 1024 + 1, { nombre: 'Acta' });
    expect(c.errorPesoArchivo?.mensaje).toContain('10.000001 MB');
    seleccionar(0, { nombre: 'Acta' });
    expect(c.errorPesoArchivo?.titulo).toBe('El archivo está vacío');
    expect(c.errorPesoArchivo?.mensaje).toContain('mayor de 0 bytes y de hasta 10 MB');
    expect(guardar).not.toHaveBeenCalled();
  });
  it('conserva selección previa, otros archivos, formulario y reintento al cerrar el modal', () => {
    const previo = new File(['previo'], 'previo.pdf');
    const doc: any = { nombre: 'Acta', archivo: previo, archivoNombre: previo.name };
    const otros = c.documentos;
    const form = c.datosForm.getRawValue();
    c.reintentoDocumentalDisponible = true;
    seleccionar(11 * 1024 * 1024, doc);
    c.cerrarModalResultadoPreRegistro();
    expect(c.errorPesoArchivo).toBeNull(); expect(c.reintentoDocumentalDisponible).toBeTrue();
    expect(doc.archivo).toBe(previo); expect(c.documentos).toBe(otros);
    expect(c.datosForm.getRawValue()).toEqual(form);
    expect(guardar).not.toHaveBeenCalled();
  });
  it('permite seleccionar nuevamente y acepta el máximo sin cambiar formatos admitidos', () => {
    const doc: any = { nombre: 'Acta' };
    seleccionar(11 * 1024 * 1024, doc); c.cerrarModalResultadoPreRegistro();
    const { file } = seleccionar(10 * 1024 * 1024, doc);
    expect(doc.archivo).toBe(file); expect(guardar).toHaveBeenCalledTimes(1);
    seleccionar(100, { nombre: 'Acta' }, 'text/plain');
    expect(c.archivosInvalidos).toBeTrue(); expect(guardar).toHaveBeenCalledTimes(1);
    seleccionar(100, { nombre: 'Imagen exterior' }, 'image/jpeg');
    expect(guardar).toHaveBeenCalledTimes(2);
  });
});
