import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { EntidadEmision, EntidadesEmisionService } from './entidades-emision.service';
@Injectable({ providedIn: 'root' })
export class SaldosService {
  private readonly entidadesService = inject(EntidadesEmisionService);
  private readonly url = '/api/saldos';
  constructor(private http: HttpClient) {}
  obtenerEntidades(): Observable<EntidadEmision[]> {
    return this.entidadesService.obtenerEntidades([4, 5, 6], 1);
  }
  getSaldo(idSaldo: string): Observable<any> {
    return this.http.get(`${this.url}/saldo/${encodeURIComponent(idSaldo)}`, { withCredentials: true });
  }
  getDetalleSaldo(fatherId: string, page = 0, size = 10): Observable<any> {
    return this.http.get(`${this.url}/detalle/${encodeURIComponent(fatherId)}`, {
      params: new HttpParams().set('page', page).set('size', size), withCredentials: true
    });
  }
}
