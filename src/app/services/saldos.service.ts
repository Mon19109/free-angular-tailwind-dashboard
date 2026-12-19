import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { EMPTY, Observable, defer, expand, map, reduce } from 'rxjs';
import { EntidadEmision } from './entidades-emision.service';
export interface ResultadoDetalleSaldos { entities: any[]; incompleto: boolean; }
export function leerFilasSaldos(response: any): any[] {
  const entities = Array.isArray(response) ? response : response?.entities ?? response?.content ?? response?.rows;
  if (!Array.isArray(entities)) throw new Error('Formato de saldos no valido');
  return entities;
}
@Injectable({ providedIn: 'root' })
export class SaldosService {
  private readonly url = '/api/saldos';
  constructor(private http: HttpClient) {}
  obtenerEntidades(): Observable<EntidadEmision[]> {
    return this.http.get<unknown>(`${this.url}/cuentas`, { withCredentials: true }).pipe(map(response => {
      const data = response as { rows?: unknown; content?: unknown } | null;
      const lista = Array.isArray(response) ? response : data?.rows ?? data?.content;
      if (!Array.isArray(lista)) throw new Error('Formato de entidades no valido');
      return lista.filter((item): item is EntidadEmision =>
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

  getTodosDetalleSaldo(fatherId: string): Observable<ResultadoDetalleSaldos> {
    return defer(() => {
      const size = 100;
      const paginasVistas = new Set<string>();
      let recibidos = 0;
      const cargar = (page: number) => this.getDetalleSaldo(fatherId, page, size).pipe(map(response => {
        const entities = leerFilasSaldos(response);
        const fingerprint = JSON.stringify(entities);
        if (entities.length && paginasVistas.has(fingerprint)) {
          return { page, entities: [], siguiente: false, incompleto: true };
        }
        if (entities.length) paginasVistas.add(fingerprint);
        recibidos += entities.length;
        const total = response.totalElements ?? response.totalItems;
        const pages = response.totalPages;
        let siguiente: boolean;
        if (typeof response.last === 'boolean') siguiente = !response.last;
        else if (Number.isInteger(pages) && pages >= 0) siguiente = page + 1 < pages;
        else if (Number.isInteger(total) && total >= 0) siguiente = recibidos < total;
        else siguiente = entities.length >= 10;
        if (siguiente && (!entities.length || page >= 999)) throw new Error('Paginacion de saldos incompleta');
        return { page, entities, siguiente, incompleto: false };
      }));
      return cargar(0).pipe(
        expand(result => result.siguiente ? cargar(result.page + 1) : EMPTY, 1),
        reduce((all, result) => ({ entities: all.entities.concat(result.entities),
          incompleto: all.incompleto || result.incompleto }), { entities: [] as any[], incompleto: false })
      );
    });
  }
}
