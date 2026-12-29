import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { SeguimientoNavigationService } from './seguimiento-navigation.service';

export interface DocumentoSeguimiento {
  ref: string;
  name: string | null;
  documentType: string | null;
  status: string | null;
}

@Injectable({ providedIn: 'root' })
export class SeguimientoProspectoService {
  private readonly http = inject(HttpClient);
  private readonly navigation = inject(SeguimientoNavigationService);

verificarCorreo(
  nodeRef: string,
  email: string
): Observable<{ success: boolean; available: boolean }> {
  return this.navigation.request(options =>
    this.http.post<{ success: boolean; available: boolean }>(
      `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/verificar-correo`,
      { email },
      options
    )
  ).pipe(
    map(response => {
      if (
        response?.success !== true ||
        typeof response.available !== 'boolean'
      ) {
        throw new Error('No fue posible verificar el correo electrónico.');
      }

      return response;
    })
  );
}


  guardarAccesos(nodeRef: string, users: Array<{kind: string; name: string; paternalSurname: string; maternalSurname: string; email: string; phoneNumber: string}>): Observable<{success: boolean; registration?: {status: string}}> {
    return this.navigation.request(options => this.http.post<{success: boolean; registration?: {status: string}}>(
      `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/accesos`, { users },
      options
    )).pipe(map(response => { if (response?.success !== true) throw new Error('No fue posible confirmar los accesos.'); return response; }));
  }

  renovarAcceso(): Observable<unknown> {
  return this.navigation.request(options => this.http.post(
    '/api/seguimiento-prospecto/renovar',
    {},
    options
  ));
}
    consultarCuenta(nodeRef?: string): Observable<unknown> {
    return this.navigation.request(options => this.http.get(
      '/api/seguimiento-prospecto/cuenta',
      { ...options, ...(nodeRef ? { params: { nodeRef } } : {}) }
    ));
  }

  actualizarDatosGenerales(nodeRef: string, cambios: Record<string, unknown>): Observable<{success: boolean; catalogValues?: Record<string,string>}> {
    return this.navigation.request(options => this.http.put<{success: boolean; catalogValues?: Record<string,string>}>(
      `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/datos-generales`, { cambios }, options));
  }

  consultarArbol(): Observable<unknown> {
    return this.navigation.request(options => this.http.get(
      '/api/seguimiento-prospecto/arbol',
      options
    ));
  }

  consultarLiquidacionNodo(nodeRef: string): Observable<unknown> {
  return this.navigation.request(options => this.http.get(
    `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/liquidacion`,
    options
  ));
}

configurarLiquidacionAgrupadora(nodeRef: string): Observable<{
  success: boolean;
  nodeConfirmed: boolean;
  complete: boolean;
  idStatus: number;
  statusChanged: boolean;
}> {
  return this.navigation.request(options =>
    this.http.post<{
      success: boolean;
      nodeConfirmed: boolean;
      complete: boolean;
      idStatus: number;
      statusChanged: boolean;
    }>(
      `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/liquidacion/agrupadora`,
      {},
      options
    )
  );
}


finalizarLiquidacion(nodeRef: string): Observable<{ success: boolean; complete: boolean; idStatus: number }> {
  return this.navigation.request(options => this.http.post<{ success: boolean; complete: boolean; idStatus: number }>(
    `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/liquidacion/finalizar`, {}, options
  ));
}

guardarDispersionEnRed(nodeRef: string): Observable<unknown> {
  return this.navigation.request(options => this.http.put(
    `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/dispersion`,
    { dispersionAccount: 'NETWORK' },
    options
  ));
}

  consultarDocumentos(nodeRef?: string): Observable<{ success: true; documents: DocumentoSeguimiento[] }> {
    return this.navigation.request(options => this.http.get<{ success: boolean; documents: DocumentoSeguimiento[] }>(
      nodeRef ? `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/documentos` : '/api/seguimiento-prospecto/documentos',
      options
    )).pipe(map(response => {
      if (response?.success !== true || !Array.isArray(response.documents)
        || response.documents.some(document => !document || typeof document.ref !== 'string'
          || !document.ref || [document.name, document.documentType, document.status]
            .some(value => value !== null && typeof value !== 'string'))) {
        throw new Error('No fue posible confirmar la consulta de documentos.');
      }
      // El contrato público sólo contiene metadatos; nunca trasladar URL o claves privadas.
      return { success: true as const, documents: response.documents.map(({ ref, name, documentType, status }) => ({ ref, name, documentType, status })) };
    }));
  }

  verDocumentoNodo(nodeRef: string, documentRef: string): Observable<Blob> {
    return this.navigation.request(options => this.http.get(
      `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/documentos/${encodeURIComponent(documentRef)}/archivo`,
      {
        ...options,
        responseType: 'blob' as const
      }
    ));
  }

  descargarCatalogoNodo(nodeRef: string, documentRef: string): Observable<HttpResponse<Blob>> {
    return this.navigation.request(options => this.http.get(
      `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/documentos/${encodeURIComponent(documentRef)}/archivo`,
      { ...options, responseType: 'blob' as const, observe: 'response' as const }
    ));
  }

  subirDocumentoNodo(nodeRef: string, numeroDocumento: number, file: File): Observable<{success: boolean; documentacion?: {estado: string; idStatus?: number}}> {
    const body = new FormData();
    body.append('numeroDocumento', String(numeroDocumento));
    body.append('file', file);
    return this.navigation.request(options => this.http.post<{success: boolean; documentacion?: {estado: string; idStatus?: number}}>(
      `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/documentos`, body, options
    )).pipe(map(response => {
      if (response?.success !== true) throw new Error('No fue posible confirmar la carga.');
      return response;
    }));
  }

  finalizarDocumentosNodo(nodeRef: string): Observable<{success: boolean; statusChanged: boolean; idStatus: number; message?: string}> {
    return this.navigation.request(options => this.http.post<{success: boolean; statusChanged: boolean; idStatus: number; message?: string}>(
      `/api/seguimiento-prospecto/nodos/${encodeURIComponent(nodeRef)}/documentos/finalizar`, {}, options
    )).pipe(map(response => {
      if (response?.success !== true) throw new Error(response?.message || 'No fue posible finalizar la documentación.');
      return response;
    }));
  }

  completar(_url: string): Observable<void> {
    return this.navigation.request(options => this.http.put<{ success?: boolean; message?: string } | null>(
      '/api/seguimiento-prospecto/completar',
      {},
      options
    )).pipe(map(respuesta => {
      if (respuesta?.success !== true) {
        throw new Error('No fue posible confirmar la finalización del seguimiento del prospecto.');
      }
    }));
  }
    guardarLiquidacion(formData: FormData): Observable<{
    success: boolean;
    message?: string;
  }> {
    return this.navigation.request(options => this.http.post<{
      success: boolean;
      message?: string;
    }>(
      '/api/seguimiento-prospecto/liquidacion',
      formData,
      options
    )).pipe(
      map(respuesta => {
        if (respuesta?.success !== true) {
          throw new Error('No fue posible procesar la liquidación.');
        }

        return respuesta;
      })
    );
  }
}
