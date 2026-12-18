import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map } from 'rxjs';
import { ConsultaComerciosService, ComercioArbolResponse } from './consulta-comercios.service';
export const CAMPOS_FECHAS_CONTRATO = [
  'dispatchDate1',
  'dispatchDate2',
  'dispatchDate3',
  'contractSignatureDate'
] as const;

export const CAMPOS_CONTRATO = [
  ...CAMPOS_FECHAS_CONTRATO,
  'observations'
] as const;
export type CampoContrato = typeof CAMPOS_CONTRATO[number];

export type CampoFechaContrato =
  typeof CAMPOS_FECHAS_CONTRATO[number];

export type DatosContrato =
  Record<CampoContrato, string | null>;

export type FechasContrato =
  Partial<Record<CampoFechaContrato, string>>;

export interface ContratoResponse {
  success: boolean;
  exists: boolean;
  canEdit: boolean;
  canCreate: boolean;
  revision: string;
  fields: DatosContrato;
}
@Injectable({ providedIn: 'root' })
export class ContratosService {
  hoyMexico(now = new Date()): string {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(now);
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-');
  }
  tieneFechasFuturas(fields: DatosContrato): boolean {
    const today = this.hoyMexico();
    return CAMPOS_FECHAS_CONTRATO.some(key => typeof fields[key] === 'string' && fields[key]! > today);
  }
  private readonly http = inject(HttpClient);
  private readonly contexto = inject(ConsultaComerciosService);
  private url(ref: string, node: string): string { return `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(node)}/contrato`; }
  private checked(response: ContratoResponse): ContratoResponse {
  if (
    response?.success !== true ||
    typeof response.exists !== 'boolean' ||
    typeof response.canEdit !== 'boolean' ||
    typeof response.canCreate !== 'boolean' ||
    (response.canEdit && !response.exists) ||
    (response.canCreate && response.exists) ||
    typeof response.revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(response.revision) ||
    !response.fields ||
    typeof response.fields !== 'object' ||
    Array.isArray(response.fields) ||
    CAMPOS_CONTRATO.some(
      key =>
        response.fields[key] !== null &&
        typeof response.fields[key] !== 'string'
    )
  ) {
    throw new Error('Respuesta contractual no confirmada');
  }

  return response;
}
private fechaValida(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(value + 'T00:00:00Z');

  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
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
  crear(
  ref: string,
  node: string,
  fields: DatosContrato,
  revision: string
) {
  const body: FechasContrato = {};
  if (this.tieneFechasFuturas(fields)) throw new Error('La fecha no puede ser posterior al día de hoy');

  for (const key of CAMPOS_FECHAS_CONTRATO) {
    const value = fields[key];

    if (value === null || value === '') {
      continue;
    }

    if (!this.fechaValida(value)) {
      throw new Error('Fecha contractual inválida');
    }

    body[key] = value;
  }

  if (
    !Object.keys(body).length ||
    !/^[a-f0-9]{64}$/.test(revision)
  ) {
    throw new Error('Captura contractual inválida');
  }

  return this.http.post<ContratoResponse>(
    this.url(ref, node),
    {
      ...body,
      revision
    },
    {
      withCredentials: true,
      headers: {
        'X-Portal-Request': '1'
      }
    }
  ).pipe(
    map(response => {
      const result = this.checked(response);

      if (
        !result.exists ||
        Object.entries(body).some(
          ([key, value]) =>
            result.fields[key as CampoFechaContrato] !== value
        )
      ) {
        throw new Error('Registro contractual no confirmado');
      }

      return result;
    })
  );
}
  guardar(ref: string, node: string, fields: DatosContrato, revision: string) {
    if (this.tieneFechasFuturas(fields)) throw new Error('La fecha no puede ser posterior al día de hoy');
    if (CAMPOS_FECHAS_CONTRATO.some(key => fields[key] !== null && fields[key] !== '' && !this.fechaValida(fields[key]))) throw new Error('Fecha contractual inválida');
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
