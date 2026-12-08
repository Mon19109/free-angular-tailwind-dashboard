import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { SessionRefreshService } from './session-refresh.service';
import { DashboardPreregistroClientesComponent } from '../pages/dashboardPreregistroClientes/dashboardPreregistroClientes.component';
import { ConsultaComerciosComponent } from '../pages/consultaComercios/consultaComercios.component';

describe('Renovación en listados internos', () => {
  for (const Component of [DashboardPreregistroClientesComponent, ConsultaComerciosComponent]) {
    it(`${Component.name}: conserva filtros, búsqueda, página y paso; descarta respuesta anterior`, () => {
      const renovada$ = new Subject<void>(), responses: Subject<any>[] = [];
      const api = { buscarComercios: jasmine.createSpy().and.callFake(() => {
        const result = new Subject<any>(); responses.push(result); return result;
      }) };
      TestBed.configureTestingModule({ providers: [{ provide: SessionRefreshService, useValue: { renovada$ } }] });
      const component: any = TestBed.runInInjectionContext(() => new Component({} as any, api as any, {} as any,
        { hasValidSession: () => true, getUserData: () => ({ idRol: 2 }) } as any));
      component.filtros.nombre = 'Captura sin buscar'; component.busquedaTabla = 'Filtro local';
      component.paginaActual = 3; component.pasoSeleccionado = 4;
      const filters = { ...component.filtros };
      renovada$.next();
      expect(responses[0].observed).toBeFalse();
      responses[0].next({ success: true, commerces: [{ ref: 'vieja' }] });
      responses[1].next({ success: true, commerces: [] }); responses[1].complete();
      expect(component.filtros).toEqual(filters); expect(component.paginaActual).toBe(3);
      expect(component.pasoSeleccionado).toBe(4); expect(component.busquedaTabla).toBe('Filtro local');
      expect(api.buscarComercios.calls.argsFor(1)).toEqual(api.buscarComercios.calls.argsFor(0));
      renovada$.next(); responses[2].error({ status: 503 });
      expect(component.filtros).toEqual(filters); expect(component.paginaActual).toBe(3);
      renovada$.next(); expect(api.buscarComercios).toHaveBeenCalledTimes(4); responses[3].complete();
    });
  }
});
