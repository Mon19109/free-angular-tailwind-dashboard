import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, defer, EMPTY, expand, map, last } from 'rxjs';

export interface FiltrosTransaccion {
  subafiliado?: string;
  entidad?: string;
  sucursal?: string;
  caja?: string;
  operacion?: string;
  monto?: string;
  montoDesde?: string;
  montoHasta?: string;
  email?: string;
  edoTransaccion?: string;
  fechaInicio?: string;
  fechaFin?: string;
}

export interface Transaccion {
  idOperation: number;
  terminalId?: string | number;
  terminalID?: string | number;
  idTerminal?: string | number;
  rrcext?: string;
  authorizationId?: string | number;
  context?: string | number;
  contextID?: string | number;
  idContext?: string | number;
  amount: number;
  authorizationNumber: string;
  card: string;
  authorizationRrcext: string;
  authorizationDate: string;
  concept: string;
  status: string;
  institution: string;
  brand: string;
  nature: string;
  entityName: string;
  terminalName: string;
  terminalUserName: string;
  transactiontype: string;
  transactionType?: string;
  entryMode: string;
  payEmail: string;
  payPhone: string;
  referenceOne: string;
  referenceTwo: string;
  referenceThree: string;
  feeAmount: number;
  responseDescription: string;
  qtPay: string;
  planId: string;
  graceNumber: string;
  bin: string;
  sendSirio: string;
  entityOperationId: string;
  transactionBuilder: string;
  liquidation_id: string;
  statusSirio: string;
  latitude: string;
  longitude: string;
  paymentLink: string;
  operationSirio?: any;
}

export interface TicketRequest {
  terminalId: string | number;
  rrcext: string;
  authorizationNumber: string;
  authorizationId: string | number;
  user: string;
  context: string | number;
}

export interface TicketPayload {
  success?: boolean;
  voucher?: string;
  mimeType?: string;
  contentType?: string;
  url?: string;
  ticketUrl?: string;
  voucherUrl?: string;
  data?: {
    url?: string;
    voucher?: string;
  };
}

export type TicketResponse = TicketPayload | string;

export interface Subafiliado {
  idContext: number;
  contextDescription: string;
  nodeID?: string;
}

export interface Entidad {
  idEntity: number;
  entityDescription: string;
  nodeID?: string;
}

export interface Sucursal {
  idTerminal: number;
  businessName: string;
  nodeID?: string;
}

export interface Caja {
  idTerminalUser: number;
  tuName: string;
  nodeID?: string;
}
export interface Operacion {
  idTransactionType: number;
  description: string;
}

export interface EstadoTransaccion {
  idResponseCode: number;
  responseDescription: string;
}

@Injectable({providedIn: 'root'})
export class TransaccionesAdquirenciaService {

 private readonly http=inject(HttpClient);
 private readonly base='/api/transacciones-adquirencia';
 private readonly requestOptions = { withCredentials: true, headers: { 'X-Portal-Request': '1' } };
 private nivelUrl(nivel: 'entidades' | 'sucursales' | 'cajas', nodeID?: string): string {
   const nodo = nodeID?.trim();
   // Sin seleccion explicita, el BFF obtiene el nodo de la sesion del servidor.
   return `${this.base}/${nivel}${nodo ? `/${encodeURIComponent(nodo)}` : ''}`;
 }
 getOperaciones():Observable<any>{return this.http.get(`${this.base}/operaciones`,this.requestOptions);}
 getEstadosTransaccion():Observable<any>{return this.http.get(`${this.base}/estados`,this.requestOptions);}
 getSubafiliados():Observable<any>{return this.http.get(`${this.base}/subafiliados`,this.requestOptions);}
 getSubafiliadoById():Observable<any>{return this.http.get(`${this.base}/subafiliado-sesion`,this.requestOptions);}
 getEntidades(nodeID?:string):Observable<any>{return this.http.get(this.nivelUrl('entidades',nodeID),this.requestOptions);}
 getSucursales(nodeID?:string):Observable<any>{return this.http.get(this.nivelUrl('sucursales',nodeID),this.requestOptions);}
 getCajas(nodeID?:string):Observable<any>{return this.http.get(this.nivelUrl('cajas',nodeID),this.requestOptions);}
 buscarTransacciones(filtros:FiltrosTransaccion):Observable<any>{
   const payload = {
     ...filtros,
     fechaInicio: filtros.fechaInicio?.replace('T', ' '),
     fechaFin: filtros.fechaFin?.replace('T', ' ')
   };
   // Cada pagina viaja en una peticion independiente para no acumular toda la
   // descarga dentro del tiempo de espera del gateway.
   return defer(() => {
     const content: Transaccion[] = [];
     const seen = new Set<string>();
     const fail = (code: string): never => { throw Object.assign(new Error(code), { code }); };
     const loadPage = (page: number) => this.http.post<any>(`${this.base}/buscar`, {
       ...payload, paged: true, page, size: 100
     }, this.requestOptions).pipe(map(result => {
       if (!Array.isArray(result?.content) || typeof result.last !== 'boolean') {
         return fail('ADQUIRENCIA_OPERATIONS_FORMAT_INVALID');
       }
       const rows: Transaccion[] = result.content;
       if (!rows.length && !result.last) return fail('ADQUIRENCIA_INCOMPLETE_PAGE');
       const fingerprint = JSON.stringify(rows);
       if (rows.length && seen.has(fingerprint)) return fail('ADQUIRENCIA_REPEATED_PAGE');
       if (content.length + rows.length > 10000 || page >= 1000) return fail('ADQUIRENCIA_RESULT_LIMIT');
       if (rows.length) seen.add(fingerprint);
       content.push(...rows);
       return { page, last: result.last as boolean };
     }));
     return loadPage(0).pipe(
       expand(result => result.last ? EMPTY : loadPage(result.page + 1), 1),
       last(),
       map(() => ({ content, totalElements: content.length, totalPages: 1, number: 0, size: content.length, last: true }))
     );
   });
 }
 verTicket(data:TicketRequest):Observable<TicketResponse>{return this.http.post<TicketResponse>(`${this.base}/ticket`,data,this.requestOptions);}
 
}
