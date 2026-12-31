import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, map, throwError } from 'rxjs';
import { environment } from '../environments/environments';

export interface ConsultaComerciosFiltros {
  nameCommerce?: string;
  email?: string;
  telefono?: string;
  rfc?: string;
  status?: string;
}

export interface ConsultaComercioApi {
  contract: boolean | null;
  affiliation: boolean | null;
  ref?: string;
  referenced?: { name: string; sirioId: string } | null;
  displayId?: string;
  nivel?: string;
  jerarquia?: string;
  contextID?: number;
  entityID?: number;
  terminalID?: number;
  terminalUserID?: number;
  userID?: number;
  commerceID?: string;
  entitySonID?: string;
  fatherId?: string | null;
  issueId?: string | null;
  acquiringId?: string | null;
  nameCommerce?: string;
  businessName?: string;
  rfc?: string;
  email?: string;
  fiscalRegime?: string;
  phoneNumber?: string;
  dateTimeCreated?: string;
  idBusinessModel?: number;
  idAffilationLevel?: string;
  guid?: string;
  validate?: string;
  status?: string;
  commerceType?: string;
  typeOfBusiness?: number;
  pldID?: string;
  pldId?: string;
  PLDID?: string;
  nodeID?: number | string;
  [key: string]: unknown;
}

export interface ConsultaPasswordCajaResponse {
  success?: boolean;
  tuPassword?: string;
  password?: string;
  pwd?: string;
  data?: {
    tuPassword?: string;
    password?: string;
    pwd?: string;
    [key: string]: unknown;
  } | string;
  message?: string;
  error?: {
    name?: string;
    message?: string;
    code?: string | number;
  };
  [key: string]: unknown;
}

export interface ConsultaComerciosResponse {
  success?: boolean;
  commerces?: ConsultaComercioApi[];
  error?: {
    name?: string;
    message?: string;
    code?: string | number;
  };
  [key: string]: unknown;
}

// DTOs públicos definidos por comercios-read.service/adapters del BFF.
export interface ComercioInformacionResponse { success: boolean; information: Record<string, unknown>; permissions?: { activeMaintenance?: boolean; editInformation: boolean; editFields: string[]; editUnavailableCode?: string }; }
export interface ComercioPldResponse { success: boolean; pld: Array<{ rfc: string | null; nombre: string | null;
  fechaRegistro: string | null; coincidenciaListas: string | null; categoria: string | null; fuente: string | null }>; }
export interface ProgresoRevisionMD {
  rootStatus: number; selectedApproved: boolean; nextRef: string | null; canRegister: boolean; selectedIsLast?: boolean;
  nodes: Array<{ref:string;name:string|null;pending:number[];documentationExempt?:boolean;requiresBankReview?:boolean;reviewVerified?:boolean}>;
}
export interface ComercioRevisionPermisos {
  activeMaintenance?: boolean;
  uploadDocuments?: boolean;
  uploadCostCatalog?: boolean;
  editInternalObservations?: boolean;
  editCostCatalogDate?: boolean;
  credentialsEligible?: boolean;
  credentialsDocumentsApproved?: boolean;
  documentationExempt?: boolean;
  reviewProgress?: ProgresoRevisionMD; reviewProgressUnavailableCode?: string;
  actaConstitutiva?: boolean; selectedCommerceStatus?: number | null;
  reviewDocuments: boolean; sendObservations: boolean; registerClient?: boolean; notificationEmail: string | null; reviewUnavailableCode?: string; notificationUnavailableCode?: string;
}
export interface ComercioDocumentosResponse { success: boolean; internalObservations?: string | null;
  permissions?: ComercioRevisionPermisos; documents: Array<{
  ref: string; name: string | null; documentType: string | null; status: string | null }>;
}

export interface ComercioArbolResponse {
  success: boolean;
  tree: Array<{ ref: string; name: string | null; levelType: number; depth: number; status: number | null; referenced?: { name: string; sirioId: string } | null }>;
}

export interface ComercioContexto {
  success: boolean;
  commerce: { ref: string; nameCommerce: string | null; businessName: string | null;
    rfc: string | null; email: string | null; phoneNumber: string | null; status: string | null; nivel: string; referenced?: { name: string; sirioId: string } | null };
  navigation: { path: string; actionLabel: string };
  capabilities: Record<string, boolean>;
}

export interface EnviarCredencialesResponse {
  success: boolean;
  sent?: boolean;
  code?: string;
  message?: string;
  steps?: Record<'comercio' | 'datos' | 'documentos' | 'liquidacion' | 'accesos', boolean>;
}

@Injectable({
  providedIn: 'root'
})
export class ConsultaComerciosService {
  private readonly sessionAuth = inject(AuthService);
  private readonly http = inject(HttpClient);

  buscarComercios(filtros: ConsultaComerciosFiltros, modulo: 'consulta' | 'dashboard' = 'consulta'): Observable<ConsultaComerciosResponse> {
    // Lista explícita: nunca reenviar identificadores ni credenciales del consumidor.
    const body = {
      nameCommerce: filtros.nameCommerce ?? '', email: filtros.email ?? '',
      telefono: filtros.telefono ?? '', rfc: filtros.rfc ?? '', status: filtros.status ?? ''
    };
    return this.http.post<ConsultaComerciosResponse>(modulo === 'dashboard' ? '/api/comercios/buscar-dashboard' : '/api/comercios/buscar', body, {
      withCredentials: true, headers: new HttpHeaders({ 'X-Portal-Request': '1' })
    });
  }

  private referenciasValidas(ref: string, nodeRef: string): boolean {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuid.test(ref) && uuid.test(nodeRef);
  }

  vigenciaContexto(ref: string, nodeRef: string): Observable<{ success: boolean; valid: boolean; expiresAt: number }> {
    if (!this.referenciasValidas(ref, nodeRef)) return throwError(() => new Error('Referencia no válida'));
    return this.http.get<{ success: boolean; valid: boolean; expiresAt: number }>(
      `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/vigencia-contexto`, { withCredentials: true });
  }

  renovarContexto(ref: string, nodeRef: string): Observable<ComercioArbolResponse & { commerce: { ref: string }; selectedIndex: number; referencesMap?: Record<string, string> }> {
    if (!this.referenciasValidas(ref, nodeRef)) return throwError(() => new Error('Referencia no válida'));
    return this.http.post<ComercioArbolResponse & { commerce: { ref: string }; selectedIndex: number; referencesMap?: Record<string, string> }>(
      `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/renovar-contexto`, {},
      { withCredentials: true, headers: new HttpHeaders({ 'X-Portal-Request': '1' }) });
  }

  consultarInformacionNodo(ref: string, nodeRef: string): Observable<ComercioInformacionResponse> {
    return this.http.get<ComercioInformacionResponse>(`/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/informacion-general`, { withCredentials: true });
  }


  actualizarInformacionNodo(
  ref: string,
  nodeRef: string,
  cambios: Record<string, unknown>
): Observable<{ success: boolean }> {
  return this.http.put<{ success: boolean }>(
    `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/informacion-general`,
    { cambios },
    {
      withCredentials: true,
      headers: new HttpHeaders({
        'X-Portal-Request': '1'
      })
    }
  );
}

  consultarPldNodo(ref: string, nodeRef: string): Observable<ComercioPldResponse> {
    return this.http.get<ComercioPldResponse>(`/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/pld`, { withCredentials: true });
  }

  consultarDocumentosNodo(ref: string, nodeRef: string): Observable<ComercioDocumentosResponse> {
    return this.http.get<ComercioDocumentosResponse>(`/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos`, { withCredentials: true }).pipe(map(response => {
      if (response?.success !== true || !Array.isArray(response.documents) ||
          response.documents.some(row => !row || typeof row !== 'object' || Array.isArray(row) ||
            typeof row.ref !== 'string' || !row.ref.trim() ||
            [row.name, row.documentType, row.status].some(value => value != null && typeof value !== 'string')) ||
          new Set(response.documents.map(row => row.ref)).size !== response.documents.length) {
        throw new Error('Respuesta documental inválida');
      }
      return response;
    }));
  }

  subirDocumentoNodo(ref: string, nodeRef: string, archivo: File, numeroDocumento: number): Observable<{ success: boolean; uploaded: number }> {
    const body = new FormData();
    body.append('documentos', JSON.stringify([{ numeroDocumento }]));
    body.append('files', archivo);
    return this.http.post<{ success: boolean; uploaded: number }>(
      `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos`, body,
      { withCredentials: true, headers: new HttpHeaders({ 'X-Portal-Request': '1' }) });
  }

  guardarRevisionNodo(
  ref: string,
  nodeRef: string,
  documents: Array<{
    ref: string;
    status: 'APPROVED' | 'REJECTED' | 'IN_REVIEW';
  }>,
  internalObservations: string | null,
  finalizarRevision = false
): Observable<{
  success: boolean;
  activeMaintenance?: boolean;
  reviewProgress?: ProgresoRevisionMD;
  message?: string;
  statusChanged?: boolean;
  idStatus?: number;
}> {
  return this.http.put<{
    success: boolean;
    reviewProgress?: ProgresoRevisionMD;
    message?: string;
  statusChanged?: boolean;
    idStatus?: number;
  }>(
    `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos/revision`,
    { documents, internalObservations, finalizarRevision },
    {
      withCredentials: true,
      headers: new HttpHeaders({ 'X-Portal-Request': '1' })
    }
  );
}

 consultarFechaCatalogo(ref: string, nodeRef: string): Observable<{ success: boolean; costCatalogUploadDate: string | null }> {
  return this.http.get<{ success: boolean; costCatalogUploadDate: string | null }>(
    `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos/fecha-catalogo`, { withCredentials: true });
 }
 guardarFechaCatalogo(ref: string, nodeRef: string, costCatalogUploadDate: string): Observable<{ success: boolean; costCatalogUploadDate: string }> {
  return this.http.put<{ success: boolean; costCatalogUploadDate: string }>(
    `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos/fecha-catalogo`, { costCatalogUploadDate },
    { withCredentials: true, headers: new HttpHeaders({ 'X-Portal-Request': '1' }) });
 }

 consultarInformacionActa(
  ref: string,
  nodeRef: string
): Observable<{
  success: boolean;
  articlesOfIncorporation: string;
}> {
  return this.http.get<{
    success: boolean;
    articlesOfIncorporation: string;
  }>(
    `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos/acta-constitutiva`,
    { withCredentials: true }
  );
}

avanzarRevisionActa(
  ref: string,
  nodeRef: string,
  articlesOfIncorporation: string
): Observable<{
  success: boolean;
  informationSaved: boolean;
  statusChanged: boolean;
  idStatus: number;
}> {
  return this.http.put<{
    success: boolean;
    informationSaved: boolean;
    statusChanged: boolean;
    idStatus: number;
  }>(
    `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos/acta-constitutiva`,
    { articlesOfIncorporation },
    {
      withCredentials: true,
      headers: new HttpHeaders({
        'X-Portal-Request': '1'
      })
    }
  );
}

  registrarRevisionMD(ref: string, nodeRef: string): Observable<{success:boolean;idStatus:number}> {
    return this.http.post<{success:boolean;idStatus:number}>(`/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos/registrar`,
      {},{withCredentials:true,headers:new HttpHeaders({'X-Portal-Request':'1'})});
  }

  registrarNodo(ref: string, nodeRef: string): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>(`/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/registrar`,
      {}, { withCredentials: true, headers: new HttpHeaders({ 'X-Portal-Request': '1' }) });
  }

  enviarObservacionesNodo(ref: string, nodeRef: string, observations: string, email: string): Observable<{ success: boolean; message?: string; error?: { message?: string } }> {
    return this.http.post<{ success: boolean }>(`/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos/observaciones`,
      { observations, email }, { withCredentials: true, headers: new HttpHeaders({ 'X-Portal-Request': '1' }) });
  }

  archivoNodoUrl(ref: string, nodeRef: string, documentRef: string): string {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (![ref, nodeRef, documentRef].every(value => uuid.test(value))) return '';
    return `/api/comercios/${encodeURIComponent(ref)}/nodos/${encodeURIComponent(nodeRef)}/documentos/${encodeURIComponent(documentRef)}/archivo`;
  }

  consultarArbol(ref: string): Observable<ComercioArbolResponse> {
    return this.http.get<ComercioArbolResponse>(`/api/comercios/${encodeURIComponent(ref)}/arbol`, { withCredentials: true });
  }

  consultarContexto(ref: string): Observable<ComercioContexto> {
    return this.http.get<ComercioContexto>(`/api/comercios/${encodeURIComponent(ref)}/contexto`, { withCredentials: true });
  }

  enviarCredencialesComercio(ref: string): Observable<EnviarCredencialesResponse> {
    return this.http.post<EnviarCredencialesResponse>(
      `/api/comercios/${encodeURIComponent(ref)}/credenciales`, {},
      { withCredentials: true, headers: new HttpHeaders({ 'X-Portal-Request': '1' }) }
    );
  }

  consultarPasswordCaja(ref: string): Observable<ConsultaPasswordCajaResponse> {
    return this.http.post<ConsultaPasswordCajaResponse>(
      `/api/comercios/${encodeURIComponent(ref)}/password`, {},
      { withCredentials: true, headers: new HttpHeaders({ 'X-Portal-Request': '1' }) }
    );
  }

  private headers(): HttpHeaders {
    return new HttpHeaders({
      'Content-Type': 'application/json',
      versionApp: '3',
      Authorization: `Bearer ${this.obtenerToken()}`,
    });
  }

  private obtenerToken(): string {
    return this.sessionAuth.getToken() || '';
  }

}
