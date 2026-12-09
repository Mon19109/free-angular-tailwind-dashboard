import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Component } from '@angular/core';
import { Instance } from 'flatpickr/dist/types/instance';
import { DatePickerComponent } from './date-picker.component';

@Component({
  standalone: true,
  imports: [DatePickerComponent],
  template: `<app-date-picker id="fechaConHora" locale="es" maxDate="today"
    [defaultDate]="fecha" (dateChange)="fecha = $event.dateStr" />`
})
class FechaConHoraHost {
  fecha = '';
}

describe('DatePickerComponent', () => {
  let fixture: ComponentFixture<DatePickerComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [DatePickerComponent] });
    fixture = TestBed.createComponent(DatePickerComponent);
    fixture.componentInstance.id = 'fechaPrueba';
  });

  function calendario(): Instance {
    return (fixture.nativeElement.querySelector('input') as HTMLInputElement & { _flatpickr: Instance })._flatpickr;
  }

  afterEach(() => fixture.destroy());

  it('conserva la hora de hoy al sincronizar el valor con el formulario y al reabrir', fakeAsync(() => {
    const host = TestBed.createComponent(FechaConHoraHost);
    const hoy = new Date();
    const dia = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    host.componentInstance.fecha = `${dia} 00:00`;
    host.detectChanges();
    const input = host.nativeElement.querySelector('input') as HTMLInputElement & { _flatpickr: Instance };
    const instance = input._flatpickr;
    instance.open();
    instance.hourElement!.value = '12';
    instance.minuteElement!.value = '37';
    instance.minuteElement!.dispatchEvent(new Event('blur', { bubbles: true }));
    tick(350);
    host.detectChanges();
    instance.close();
    instance.open();
    expect(input.value).toBe(`${dia} 12:37`);
    expect(host.componentInstance.fecha).toBe(`${dia} 12:37`);
    expect(instance.hourElement!.value).toBe('12');
    expect(instance.minuteElement!.value).toBe('37');
    host.destroy();
  }));

  it('muestra meses y días en español y emite solo la fecha cuando se desactiva la hora', () => {
    fixture.componentInstance.locale = 'es';
    fixture.componentInstance.enableTime = false;
    const cambio = spyOn(fixture.componentInstance.dateChange, 'emit');
    fixture.detectChanges();
    const instance = calendario();

    expect(instance.l10n.months.longhand[0]).toBe('Enero');
    expect(instance.l10n.weekdays.longhand[1]).toBe('Lunes');
    expect(instance.config.disableMobile).toBeTrue();
    expect(instance.calendarContainer.querySelector('.flatpickr-time')).toBeNull();
    instance.setDate('2026-10-12', true);
    expect(cambio).toHaveBeenCalledWith(jasmine.objectContaining({ dateStr: '2026-10-12' }));
    expect(instance.input.value).toBe('2026-10-12');
  });

  it('conserva el formato de fecha y hora para los selectores que no desactivan la hora', () => {
    const cambio = spyOn(fixture.componentInstance.dateChange, 'emit');
    fixture.detectChanges();
    const instance = calendario();
    expect(instance.config.enableTime).toBeTrue();
    expect(instance.config.closeOnSelect).toBeFalse();
    instance.open();
    instance.setDate('2026-10-12 14:30', true);
    expect(instance.isOpen).toBeTrue();
    expect(cambio).toHaveBeenCalledWith(jasmine.objectContaining({ dateStr: '2026-10-12 14:30' }));
  });

  it('permite ajustar horas y minutos sin cerrar el calendario', fakeAsync(() => {
    const cambio = spyOn(fixture.componentInstance.dateChange, 'emit');
    fixture.detectChanges();
    const instance = calendario();
    instance.setDate('2026-10-12 00:00');
    instance.open();
    instance.hourElement!.value = '14';
    instance.minuteElement!.value = '37';
    instance.minuteElement!.dispatchEvent(new Event('blur', { bubbles: true }));
    tick(350);
    expect(instance.isOpen).toBeTrue();
    expect(instance.input.value).toBe('2026-10-12 14:37');
    expect(cambio).toHaveBeenCalledWith(jasmine.objectContaining({ dateStr: '2026-10-12 14:37' }));
    instance.close();
  }));
});
