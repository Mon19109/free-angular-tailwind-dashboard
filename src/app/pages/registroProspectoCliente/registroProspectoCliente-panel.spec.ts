import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute } from '@angular/router';
import { RegistroProspectoClienteComponent } from './registroProspectoCliente.component';

describe('Panel público de ubicación', () => {
  it('minimiza y expande sin recrear formularios, perder selección ni consultar servicios', async () => {
    await TestBed.configureTestingModule({imports:[RegistroProspectoClienteComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:ActivatedRoute,useValue:{}}]}).compileComponents();
    spyOn(RegistroProspectoClienteComponent.prototype,'ngOnInit');
    const fixture=TestBed.createComponent(RegistroProspectoClienteComponent);
    const c=fixture.componentInstance;
    c.cargando=false;c.enlaceAutorizado=true;
    c.arbol=[{id:'root',nombre:'Comercio padre',nivel:'entidad',levelType:4},{id:'child',nombre:'Sucursal hija',nivel:'sucursal',levelType:5}];
    c.nodoSeleccionado='root';
    const form=c.liquidacionForm;
    const values=form.getRawValue();
    fixture.detectChanges();
    const element:HTMLElement=fixture.nativeElement;
    expect(c.arbolMinimizado).toBeFalse();
    expect(element.querySelector('.tree-list')).not.toBeNull();
    (element.querySelector('.tree-collapse-btn') as HTMLButtonElement).click();fixture.detectChanges();
    expect(element.querySelector('.registro-layout.tree-collapsed')).not.toBeNull();
    expect(element.querySelector('.tree-list')).toBeNull();
    expect(element.querySelector('.selected-box')).toBeNull();
    expect(element.querySelector('.tree-collapsed-card')?.textContent).toContain('Comercio padre');
    expect(c.nodoSeleccionado).toBe('root');
    c.pasoActivo='accesos';fixture.detectChanges();expect(c.arbolMinimizado).toBeTrue();
    c.nodoSeleccionado='child';fixture.detectChanges();
    expect(element.querySelector('.tree-collapsed-card')?.textContent).toContain('Sucursal hija');
    (element.querySelector('.tree-collapse-btn') as HTMLButtonElement).click();fixture.detectChanges();
    expect(element.querySelector('.tree-list')).not.toBeNull();expect(c.nodoSeleccionado).toBe('child');
    expect(c.liquidacionForm).toBe(form);expect(form.getRawValue()).toEqual(values);
    TestBed.inject(HttpTestingController).expectNone(()=>true);
    fixture.destroy();
  });
});
