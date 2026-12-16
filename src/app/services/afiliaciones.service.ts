import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, switchMap, tap, catchError, throwError, of } from 'rxjs';
import { ConsultaComerciosService } from './consulta-comercios.service';

export interface Afiliacion {
  id?: number;
  number: string;
  businessLine: string;
  processor: 'AMEX' | 'PROSA';
}
export interface NodoAfiliacion {
  ref: string;
  name: string | null;
  levelType: number;
  depth: number;
  status: number | null;
}
export interface ArbolAfiliacion {
  success: boolean;
  commerce: { ref: string };
  tree: NodoAfiliacion[];
  selectedIndex: number;
  treeRevision: string;
}
export interface ProgresoAfiliacion {
  dataOnly?: boolean;
  message?: string;
  success: boolean;
  treeRevision: string;
  nodes: { index: number; requiresAffiliation: boolean; complete: boolean }[];
  complete: boolean;
  finalized: boolean;
  canFinalize: boolean;
  transitionPending: boolean;
}
export interface AfiliacionesResponse {
  progress?: ProgresoAfiliacion;
  progressUnavailable?: boolean;
  success: boolean;
  name: string;
  affiliations: Afiliacion[];
  revision: string;
  writeBlocked: boolean;
  message: string;
}
@Injectable({ providedIn: 'root' })
export class AfiliacionesService {
  private readonly contexto = inject(ConsultaComerciosService);
  private readonly http = inject(HttpClient);
  private url(ref: string): string { return `/api/comercios/${encodeURIComponent(ref)}/afiliaciones`; }
  private checked(response: AfiliacionesResponse): AfiliacionesResponse {
    if (response?.success !== true || !Array.isArray(response.affiliations) || response.affiliations.length > 2 ||
        typeof response.name !== 'string' || typeof response.revision !== 'string' ||
        typeof response.writeBlocked !== 'boolean' || typeof response.message !== 'string' ||
        new Set(response.affiliations.map(row => row.processor)).size !== response.affiliations.length ||
        response.affiliations.some(row => !['AMEX', 'PROSA'].includes(row.processor) ||
          !Number.isSafeInteger(row.id) || (row.id ?? 0) <= 0 || typeof row.number !== 'string' || typeof row.businessLine !== 'string')) {
      throw new Error('No fue posible verificar las afiliaciones. Consulta nuevamente antes de guardar.');
    }
    if (response.progress) this.progresoVerificado(response.progress);
    return response;
  }
  consultarArbol(ref: string) {
    return this.http.get<ArbolAfiliacion>(`/api/comercios/${encodeURIComponent(ref)}/arbol`, {
      params: { contexto: 'afiliaciones' }, withCredentials: true
    }).pipe(map(response => {
      if (response?.success !== true || typeof response.commerce?.ref !== 'string' || !response.commerce.ref
        || !Array.isArray(response.tree) || !response.tree.length || response.tree.length > 1000
        || response.tree[0].ref !== response.commerce.ref
        || new Set(response.tree.map(n => n.ref)).size !== response.tree.length
        || !Number.isInteger(response.selectedIndex) || response.selectedIndex < 0 || response.selectedIndex >= response.tree.length) throw new Error('Árbol no confirmado');
      response.tree.forEach((node, index) => {
        if (typeof node.ref !== 'string' || !node.ref || (node.name !== null && typeof node.name !== 'string')
          || ![3,4,5,6,7].includes(node.levelType) || !Number.isInteger(node.depth) || node.depth < 0
          || (index === 0 ? node.depth !== 0 : node.depth === 0 || node.depth > response.tree[index-1].depth + 1)) throw new Error('Árbol no confirmado');
      });
      return response;
    }));
  }
  private progresoVerificado(response: ProgresoAfiliacion): ProgresoAfiliacion {
    if (response?.success !== true || typeof response.treeRevision !== 'string' || !response.treeRevision
      || !Array.isArray(response.nodes) || !response.nodes.length || response.nodes.length > 1000
      || response.nodes.some((node, index) => node.index !== index || typeof node.complete !== 'boolean' || typeof node.requiresAffiliation !== 'boolean'
        || (!node.requiresAffiliation && node.complete))
      || [response.complete, response.finalized, response.canFinalize, response.transitionPending].some(value => typeof value !== 'boolean')
      || response.complete !== response.nodes.every(node => !node.requiresAffiliation || node.complete)
      || (response.message !== undefined && typeof response.message !== 'string')
      || (response.finalized && (!response.complete || response.canFinalize || response.transitionPending || !response.nodes.some(node => node.requiresAffiliation)))
      || (response.canFinalize && (!response.complete || response.transitionPending || !response.nodes.some(node => node.requiresAffiliation)))) throw new Error('Progreso no confirmado');
    return response;
  }
  progreso(ref: string) {
    return this.http.get<ProgresoAfiliacion>(`${this.url(ref)}/progreso`, { withCredentials: true })
      .pipe(map(response => this.progresoVerificado(response)));
  }
  finalizar(ref: string) {
    return this.http.post<ProgresoAfiliacion>(`${this.url(ref)}/finalizar`, {}, {
      withCredentials: true, headers: { 'X-Portal-Request': '1' }
    }).pipe(map(response => this.progresoVerificado(response)));
  }
  private readonly contextosRenovados = new Map<string, { commerce: { ref: string }; tree: { ref: string }[]; selectedIndex: number }>();
  conservarContexto(ref: string, nodeRef: string) {
    // Existing endpoint retains only recovery evidence, never extends authorization.
    return this.contexto.vigenciaContexto(ref, nodeRef);
  }
  renovarContexto(ref: string, nodeRef: string) {
    const key = `${ref}/${nodeRef}`;
    const cached = this.contextosRenovados.get(key);
    const renewal = cached ? of(cached) : this.contexto.renovarContexto(ref, nodeRef).pipe(
      catchError(error => throwError(() => ({ status: error?.status, contextoNoConfirmado: true }))),
      tap(response => {
        if (response?.success !== true || !response.commerce?.ref) throw new Error('Contexto no confirmado');
        this.contextosRenovados.set(key, response);
      })
    );
    return renewal.pipe(switchMap(renewed => {
      if (!renewed?.commerce?.ref || !Array.isArray(renewed.tree)
        || !Number.isInteger(renewed.selectedIndex) || !renewed.tree[renewed.selectedIndex]) throw new Error('Contexto no confirmado');
      // Reuse affiliation authorization and its structure revision. Redis reuses
      // these newly registered bindings; no affiliation data is overwritten.
      return this.consultarArbol(renewed.commerce.ref).pipe(map(tree => {
        if (tree.tree.length !== renewed.tree.length || tree.tree.some((n, i) => n.ref !== renewed.tree[i].ref)) throw new Error('Árbol no confirmado');
        this.contextosRenovados.delete(key);
        return { ...tree, selectedIndex: renewed.selectedIndex };
      }));
    }));
  }
  consultar(ref: string, nodeRef?: string) {
    return this.http.get<AfiliacionesResponse>(this.url(ref), { withCredentials: true, params: nodeRef ? { nodeRef } : {} })
      .pipe(map(response => this.checked(response)));
  }
  guardar(ref: string, method: 'POST' | 'PUT', affiliations: Afiliacion[], revision: string, nodeRef?: string) {
    // The BFF keeps the operation open through its verification GET.
    return this.http.request<AfiliacionesResponse>(method, this.url(ref), {
      body: { affiliations, revision }, params: nodeRef ? { nodeRef } : {}, withCredentials: true, headers: { 'X-Portal-Request': '1' }
    }).pipe(map(response => {
      const result = this.checked(response);
      if (result.writeBlocked || result.affiliations.length !== 2 || affiliations.some(expected => {
        const actual = result.affiliations.find(row => row.processor === expected.processor);
        return !actual || actual.number !== expected.number || actual.businessLine !== expected.businessLine ||
          (method === 'PUT' && actual.id !== expected.id);
      })) throw new Error('No fue posible verificar los datos guardados. Consulta nuevamente.');
      return result;
    }));
  }
}
