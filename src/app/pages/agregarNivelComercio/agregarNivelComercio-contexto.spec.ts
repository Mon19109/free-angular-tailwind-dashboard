import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AgregarNivelComercioComponent } from './agregarNivelComercio.component';

describe('Agregar nivel: árbol de la sesión autenticada', () => {
  let http: HttpTestingController;
  let component: AgregarNivelComercioComponent;
  const ref = '11111111-1111-4111-8111-111111111111';
  const tree = [
    { ref, name: 'Subafiliado', levelType: 3, depth: 0, status: 0 },
    { ref: '22222222-2222-4222-8222-222222222222', name: 'Entidad', levelType: 4, depth: 1, status: 0 },
    { ref: '33333333-3333-4333-8333-333333333333', name: 'Sucursal', levelType: 5, depth: 2, status: 19 },
    ...Array.from({ length: 15 }, (_, i) => ({ ref: `44444444-4444-4444-8444-${String(i).padStart(12, '0')}`,
      name: `Caja ${i}`, levelType: 6, depth: 3, status: 0 }))
  ];
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    http = TestBed.inject(HttpTestingController);
    component = TestBed.runInInjectionContext(() => new AgregarNivelComercioComponent());
  });
  afterEach(() => http.verify());
  it('consulta contexto con cookies, conserva 18 nodos y selecciona la referencia propia', () => {
    component.cargarArbolInicial();
    const req = http.expectOne('/api/agregar-nivel-comercio/contexto');
    expect(req.request.method).toBe('GET'); expect(req.request.withCredentials).toBeTrue();
    expect(req.request.params.keys()).toEqual([]);
    req.flush({ success: true, ref, tree });
    expect(component['comercioRef']).toBe(ref);
    const branch = component.arbol[0].hijos[0].hijos[0];
    expect(branch.nombre).toBe('Sucursal'); expect(branch.hijos.length).toBe(15);
    component.seleccionarNodo(branch);
    expect(component.nodoSeleccionado?.ref).toBe(tree[2].ref);
    http.expectNone(request => request.url.includes('/comercios/buscar'));
  });
  it('recargar limpia la selección anterior y no acepta una respuesta tardía', () => {
    component.cargarArbolInicial(); const first = http.expectOne('/api/agregar-nivel-comercio/contexto');
    component.cargarComercios(); const second = http.expectOne('/api/agregar-nivel-comercio/contexto');
    second.flush({ success: true, ref, tree });
    first.flush({ success: true, ref: tree[1].ref, tree: [] });
    expect(component['comercioRef']).toBe(ref); expect(component.arbol[0].nombre).toBe('Subafiliado');
    component.seleccionarNodo(component.arbol[0]); component.cargarComercios();
    expect(component.nodoSeleccionado).toBeUndefined(); expect(component['comercioRef']).toBe('');
    http.expectOne('/api/agregar-nivel-comercio/contexto').flush({}, { status: 403, statusText: 'Forbidden' });
    expect(component.arbol).toEqual([]); expect(component.errorArbol).not.toBe('');
  });
  it('no utiliza un árbol cuya referencia raíz no coincide', () => {
    component.cargarArbolInicial();
    http.expectOne('/api/agregar-nivel-comercio/contexto').flush({ success: true, ref: tree[1].ref, tree });
    expect(component.arbol).toEqual([]); expect(component['comercioRef']).toBe('');
  });
});
