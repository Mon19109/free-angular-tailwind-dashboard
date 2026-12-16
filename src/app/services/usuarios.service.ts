import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
export interface EntidadUsuario { account?: string; name?: string; }
export interface Entidad { bundle: number; bussinesName: string; }
export interface FormularioData { entidad: string; typeSearch: string; value1F: string; value2F: string; size: number; pages: number; }
@Injectable({ providedIn: 'root' })
export class UsuariosService {
  private readonly url = '/api/usuarios';
  private readonly escritura = { withCredentials: true, headers: { 'X-Portal-Request': '1' } };
  constructor(private http: HttpClient) {}
  obtenerEntidades(): Observable<EntidadUsuario[]> {
    return this.http.get<unknown>('/api/operaciones-emision/catalogo-entidades', { withCredentials: true }).pipe(map(response => {
      const data = response as { rows?: unknown; content?: unknown } | null;
      const lista = Array.isArray(response) ? response : data?.rows ?? data?.content;
      if (!Array.isArray(lista)) throw new Error('Formato de entidades no valido');
      return lista as EntidadUsuario[];
    }));
  }
  enviarFormulario(formData: FormularioData, page = 1): Observable<any> { return this.http.post(`${this.url}/buscar`, {...formData,page}, this.escritura); }
  enviarFormularioComoParams(formData: FormularioData): Observable<any> { return this.http.post(`${this.url}/buscar-params`, formData, this.escritura); }
  updateEmail(idUser: string | number, emailOrigin: string, emailUpdate: string): Observable<any> { return this.http.post(`${this.url}/actualizar-email`, {idUser,emailOrigin,emailUpdate}, this.escritura); }
  sendToken(contexto: string | number, email: string, dni: string | number): Observable<any> { return this.http.post(`${this.url}/enviar-token`, {contexto,email,dni}, this.escritura); }
  blockUser(idUser: string | number, contexto: string | number): Observable<any> { return this.http.post(`${this.url}/bloquear`, {idUser,contexto}, this.escritura); }
}
