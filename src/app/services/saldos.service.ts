import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export interface EntidadSaldo {
  type: string | number;
  active: boolean | number | string;
  account?: string;
  bundle?: string;
  sirioId?: string;
  sirioID?: string;
  idSirio?: string;
  name?: string;
  bussinesName?: string;
  businessName?: string;
}

@Injectable({ providedIn: 'root' })
export class SaldosService {
  private readonly url = '/api/saldos';
  constructor(private http: HttpClient) {}
  obtenerCuentas(): Observable<{ cuentas: any[] }> {
    return this.http.get<unknown>(`${this.url}/cuentas`, { withCredentials: true }).pipe(map(response => {
      const data = response as { cuentas?: unknown; accounts?: unknown; rows?: unknown } | null;
      const cuentas = Array.isArray(response) ? response : data?.cuentas ?? data?.accounts ?? data?.rows;
      if (!Array.isArray(cuentas)) throw new Error('Formato de cuentas no v?lido');
      return { cuentas };
    }));
  }
  obtenerEntidades(): Observable<EntidadSaldo[]> {
    return this.http.get<unknown>(`${this.url}/entidades`, { withCredentials: true }).pipe(map(response => {
      const data = response as { rows?: unknown; content?: unknown } | null;
      const lista = Array.isArray(response) ? response : data?.rows ?? data?.content;
      if (!Array.isArray(lista)) throw new Error('Formato de entidades no v?lido');
      return lista.filter((item): item is EntidadSaldo =>
        !!item && [4, 5, 6].includes(Number(item.type)) && item.active === true);
    }));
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
