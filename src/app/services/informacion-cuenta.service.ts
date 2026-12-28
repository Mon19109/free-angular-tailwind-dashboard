import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class InformacionCuentaService {
  private readonly http = inject(HttpClient);

  obtenerCuentas(): Observable<unknown> {
    return this.http.get('/api/informacion-cuenta/cuentas', { withCredentials: true });
  }
}
