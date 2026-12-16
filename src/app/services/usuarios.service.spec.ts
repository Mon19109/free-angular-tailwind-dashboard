import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { UsuariosService } from './usuarios.service';

describe('UsuariosService', () => {
  it('carga el mismo catalogo de entidades que operaciones de emision', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const entidad = { account: 'com.sub.onsigna.interno', name: 'Onsigna Interno', levelType: 3 };
    TestBed.inject(UsuariosService).obtenerEntidades().subscribe(result => expect(result).toEqual([entidad]));
    const request = http.expectOne('/api/operaciones-emision/catalogo-entidades');
    expect(request.request.withCredentials).toBeTrue();
    request.flush([entidad]);
    http.verify();
  });
});
