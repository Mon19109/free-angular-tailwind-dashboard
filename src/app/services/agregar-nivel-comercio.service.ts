import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { ArbolNodoApi } from './arbol-nodos.service';

export interface ContextoAltaNivel {
  success: boolean;
  ref: string;
  tree: (ArbolNodoApi & { ref: string; status: number | null })[];
}

export type NivelAltaComercio =
  'Sub Afiliado' | 'Entidad' | 'Sucursal' | 'Caja';

export interface AltaNivelComercioPayload {
  parentNodeId?: number;
  nameCommerce: string;
  businessName?: string;
  idBussinesLine?: number;
  businessLine?: string;
  activityDescription?: string;
  businessActivityCode?: string;
  bussinesLineDescription?: string;
  idActivity?: number;
  email?: string;
  name?: string;
  paternalSurname?: string;
  maternalSurname?: string;
  phoneNumber?: string;
  rfc?: string;
  curp?: string;
  fiscalRegime?: string;
  typePerson?: string;
  assignClabeAccount?: boolean;
  liquidationLevel: string;
  dispersionAccount: string;
  isAliasUser?: boolean;
  typeOfBusiness: number;
  commerceAddress?: unknown[];
  contacts?: unknown[];
}

@Injectable({ providedIn: 'root' })
export class AgregarNivelComercioService {

  private readonly http = inject(HttpClient);

  private readonly apiUrl = '/api/agregar-nivel-comercio';

  consultarContexto(): Observable<ContextoAltaNivel> {
    return this.http.get<ContextoAltaNivel>(
      `${this.apiUrl}/contexto`, { withCredentials: true }
    );
  }

  private crearNivel(
    tipo: 'subAffiliation' | 'entity' | 'branchOffice' | 'collaborator',
    payload: AltaNivelComercioPayload,
    ref: string,
    nodeRef: string
  ): Observable<unknown> {

    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuid.test(ref) || !uuid.test(nodeRef)) {
      return throwError(
        () => new Error('Referencia de comercio no válida')
      );
    }

    const body = { ...payload };

    delete body.parentNodeId;

    return this.http.post(
      this.apiUrl,
      { ref, nodeRef, tipo, payload: body },
      {
        withCredentials: true,
        headers: new HttpHeaders({
          'X-Portal-Request': '1'
        })
      }
    );
  }

  crearSubAfiliado(
    payload: AltaNivelComercioPayload,
    ref: string,
    nodeRef: string
  ): Observable<unknown> {
    return this.crearNivel('subAffiliation', payload, ref, nodeRef);
  }

  crearEntidad(
    payload: AltaNivelComercioPayload,
    ref: string,
    nodeRef: string
  ): Observable<unknown> {
    return this.crearNivel('entity', payload, ref, nodeRef);
  }

  crearSucursal(
    payload: AltaNivelComercioPayload,
    ref: string,
    nodeRef: string
  ): Observable<unknown> {
    return this.crearNivel('branchOffice', payload, ref, nodeRef);
  }

  crearCaja(
    payload: AltaNivelComercioPayload,
    ref: string,
    nodeRef: string
  ): Observable<unknown> {
    return this.crearNivel('collaborator', payload, ref, nodeRef);
  }

  crearPorNivel(
    nivel: NivelAltaComercio,
    payload: AltaNivelComercioPayload,
    ref: string,
    nodeRef: string
  ): Observable<unknown> {

    if (nivel === 'Sub Afiliado') {
      return this.crearSubAfiliado(payload, ref, nodeRef);
    }

    if (nivel === 'Entidad') {
      return this.crearEntidad(payload, ref, nodeRef);
    }

    if (nivel === 'Sucursal') {
      return this.crearSucursal(payload, ref, nodeRef);
    }

    return this.crearCaja(payload, ref, nodeRef);
  }
}
