
import { Component, Input, Output, EventEmitter, ElementRef, ViewChild, SimpleChanges } from '@angular/core';
import flatpickr from 'flatpickr';
import { Spanish } from 'flatpickr/dist/l10n/es';
import { LabelComponent } from '../label/label.component';

@Component({
  selector: 'app-date-picker',
  imports: [LabelComponent],
  templateUrl: './date-picker.component.html',
  styles: ``
})
export class DatePickerComponent {

  @Input() id!: string;
  @Input() locale: 'en' | 'es' = 'en';
  @Input() enableTime = true;
  @Input() dateFormat?: string;
  @Input() disabled = false;
  @Input() mode: 'single' | 'multiple' | 'range' | 'time' = 'single';
  @Input() position: 'auto' | 'above' | 'below' | 'auto left' | 'auto center' | 'auto right' = 'auto';
  @Input() defaultDate?: string | Date | string[] | Date[];
  @Input() maxDate?: string | Date;
  @Input() label?: string;
  @Input() placeholder?: string;
  @Output() dateChange = new EventEmitter<any>();

  @ViewChild('dateInput', { static: false }) dateInput!: ElementRef<HTMLInputElement>;

  private flatpickrInstance: flatpickr.Instance | undefined;

  ngAfterViewInit() {
  let maxDate = this.maxDate;
  if (maxDate === 'today' && this.enableTime) {
    maxDate = new Date();
    maxDate.setHours(23, 59, 59, 999);
  }
  this.flatpickrInstance = flatpickr(this.dateInput.nativeElement, {
    locale: this.locale === 'es' ? Spanish : 'default',
    disableMobile: this.locale === 'es',
    mode: this.mode,
    appendTo: document.body,
    position: this.position,
    positionElement: this.dateInput.nativeElement,
    monthSelectorType: 'static',

    enableTime: this.enableTime,
    closeOnSelect: !this.enableTime,
    time_24hr: true,

    dateFormat: this.dateFormat ?? (this.enableTime ? 'Y-m-d H:i' : 'Y-m-d'),

    defaultDate: this.defaultDate,
    maxDate,

    onChange: (selectedDates, dateStr, instance) => {
      this.dateChange.emit({ selectedDates, dateStr, instance });

      if (!this.enableTime && (this.mode === 'single' || this.mode === 'time')) {
        instance.close();
      }

      if (this.mode === 'range' && selectedDates.length === 2) {
        instance.close();
      }
    }
  });
}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['defaultDate'] && this.flatpickrInstance) {
      this.flatpickrInstance.setDate(this.defaultDate || [], false);
    }
  }

  ngOnDestroy() {
    if (this.flatpickrInstance) {
      this.flatpickrInstance.destroy();
    }
  }

  clear(): void {
    this.flatpickrInstance?.clear(false);

    if (this.dateInput?.nativeElement) {
      this.dateInput.nativeElement.value = '';
    }
  }
}
