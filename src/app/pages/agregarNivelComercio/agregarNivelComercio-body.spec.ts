import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AgregarNivelComercioService } from '../../services/agregar-nivel-comercio.service';
import { AgregarNivelComercioComponent } from './agregarNivelComercio.component';

describe('Alta de niveles con URL única', () => {
  const ref = '11111111-1111-4111-8111-111111111111';
  const nodeRef = '22222222-2222-4222-8222-222222222222';
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  for (const [nivel, tipo] of [['Sub Afiliado', 'subAffiliation'], ['Entidad', 'entity'],
    ['Sucursal', 'branchOffice'], ['Caja', 'collaborator']] as const) {
    it(`${tipo}: URL sin referencias y payload funcional intacto`, () => {
      const payload = { parentNodeId: 999, nameCommerce: 'Comercio', liquidationLevel: '1',
        dispersionAccount: 'NETWORK', typeOfBusiness: 1, isAliasUser: true, contacts: [] };
      TestBed.inject(AgregarNivelComercioService).crearPorNivel(nivel, payload, ref, nodeRef).subscribe();
      const req = http.expectOne('/api/agregar-nivel-comercio');
      expect(req.request.method).toBe('POST'); expect(req.request.params.keys()).toEqual([]);
      expect(req.request.withCredentials).toBeTrue(); expect(req.request.headers.get('X-Portal-Request')).toBe('1');
      expect(req.request.headers.has('Authorization')).toBeFalse();
      const { parentNodeId, ...functional } = payload;
      expect(req.request.body).toEqual({ ref, nodeRef, tipo, payload: functional });
      expect(payload.parentNodeId).toBe(parentNodeId);
      req.flush({ success: true });
    });
  }
  it('tarjeta seleccionada muestra nombre y nivel sin identificadores', () => {
    const fixture = TestBed.createComponent(AgregarNivelComercioComponent);
    fixture.detectChanges();
    http.expectOne('/api/agregar-nivel-comercio/contexto').flush({ success: true, ref,
      tree: [{ ref, name: 'Raíz', levelType: 3, depth: 0, status: 0 }] });
    http.expectOne(request => request.url.endsWith('/fiscalRegimes/getAll')).flush([]);
    fixture.componentInstance.nodoSeleccionado = { id: nodeRef, ref: nodeRef, llave: nodeRef,
      nombre: 'Comercio seleccionado', nivel: 'Sub Afiliado', nodeID: 'CORE-PRIVATE', entitySonID: 'SIRIO-PRIVATE', hijos: [] };
    fixture.detectChanges();
    const card: HTMLElement = fixture.nativeElement.querySelector('.context-strip');
    expect(card.textContent).toContain('Comercio seleccionado'); expect(card.textContent).toContain('Sub Afiliado');
    expect(card.textContent).not.toMatch(/CORE-PRIVATE|SIRIO-PRIVATE|22222222|UUID/);
    expect(fixture.componentInstance.nodoSeleccionado.ref).toBe(nodeRef);
    fixture.destroy();
  });
});
