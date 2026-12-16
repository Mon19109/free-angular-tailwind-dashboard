import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map } from 'rxjs';
import { ConsultaComerciosService, ComercioArbolResponse } from './consulta-comercios.service';
export const CAMPOS_CONTRATO = ['dispatchDate1', 'dispatchDate2', 'dispatchDate3', 'contractSignatureDate', 'observations'] as const;
export type CampoContrato = typeof CAMPOS_CONTRATO[number];
export type DatosContrato = Record<CampoContrato, string | null>;
export interface ContratoResponse { success: boolean; exists: boolean; canEdit: boolean; revision: string; fields: DatosContrato; }
@Injectable({ providedIn: 'root' })
export class ContratosService {
  private readonly http = inject(HttpClient);
  private readonly contexto = inject(ConsultaComerciosService);
  private url(ref: string, node: string): string { return `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(node)}/contrato`; }
  private checked(response: ContratoResponse): ContratoResponse {
    if (response?.success !== true || typeof response.exists !== 'boolean' || typeof response.canEdit !== 'boolean'
      || (response.canEdit && !response.exists) || !/^[a-f0-9]{64}$/.test(response.revision) || !response.fields
      || CAMPOS_CONTRATO.some(key => response.fields[key] !== null && typeof response.fields[key] !== 'string')) throw new Error('Respuesta contractual no confirmada');
    return response;
  }
  arbol(ref: string) { return this.contexto.consultarArbol(ref).pipe(map(response => this.checkedTree(response, ref))); }
  checkedTree(response: ComercioArbolResponse, ref: string): ComercioArbolResponse {
    if (response?.success !== true || !Array.isArray(response.tree) || !response.tree.length || response.tree.length > 1000
      || response.tree[0].ref !== ref || new Set(response.tree.map(n => n.ref)).size !== response.tree.length
      || response.tree.some((node, i) => !node.ref || ![3,4,5,6,7].includes(node.levelType) || !Number.isInteger(node.depth)
        || (i === 0 ? node.depth !== 0 : node.depth < 1 || node.depth > response.tree[i-1].depth + 1))) throw new Error('Árbol no confirmado');
    return response;
  }
  consultar(ref: string, node: string) { return this.http.get<ContratoResponse>(this.url(ref, node), { withCredentials: true }).pipe(map(r => this.checked(r))); }
  guardar(ref: string, node: string, fields: DatosContrato, revision: string) {
    const body = Object.fromEntries(CAMPOS_CONTRATO.map(key => [key, fields[key]]));
    return this.http.put<ContratoResponse>(this.url(ref, node), { ...body, revision }, { withCredentials: true, headers: { 'X-Portal-Request': '1' } }).pipe(map(r => {
      const result = this.checked(r);
      if (!result.exists || CAMPOS_CONTRATO.some(key => result.fields[key] !== fields[key])) throw new Error('Guardado no confirmado');
      return result;
    }));
  }
  conservar(ref: string, node: string) { return this.contexto.vigenciaContexto(ref, node); }
  renovar(ref: string, node: string) { return this.contexto.renovarContexto(ref, node).pipe(map(response => {
    this.checkedTree(response, response.commerce.ref); return response;
  })); }
}
