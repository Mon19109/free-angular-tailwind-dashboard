
    
  
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AccountBalanceResponse, DashboardService } from './dashboard.service';

export interface CuentaReporte {
  idSirio: string;
  guidCommerce: string;
  name: string;
  levelType?: number;
}
export interface FiltroReporte {
  periodo: string; // Ej. "2026 Octubre"
  tipoCuenta: 'Cuenta Adquirente' | 'Cuenta Emision' | 'Cuenta Emisión' | 'Cuenta Reserva';
  guid: string;
  cuenta: string;
}
export interface ArchivoReporte { key: string; name: string; size: number; }
export type TipoDescarga='estado-pdf'|'estado-excel'|'transacciones'|'diario'|'split'|'conciliacion';

@Injectable({providedIn:'root'})
export class ReportesService {
  private readonly http=inject(HttpClient);
  private readonly cuentasService=inject(DashboardService);
  private readonly base='/api/reportes';
  private readonly requestOptions = { withCredentials: true, headers: { 'X-Portal-Request': '1' } };
  obtenerSaldo():Observable<AccountBalanceResponse>{
    // El token y la entidad se resuelven en el servidor, igual que en el servicio PHP.
    return this.cuentasService.getBalanceSirio();
  }
  obtenerCuentas():Observable<{cuentas:CuentaReporte[]}>{
    return this.http.get<{cuentas:CuentaReporte[]}>(`${this.base}/cuentas`,this.requestOptions);
  }
  buscar(filtro:FiltroReporte):Observable<{rows:unknown}>{
    return this.http.post<{rows:unknown}>(`${this.base}/buscar`,filtro,this.requestOptions);
  }
  buscarReporte(filtro:FiltroReporte,reporte:string):Observable<{rows:unknown}>{
    return this.http.post<{rows:unknown}>(`${this.base}/buscar-reporte`,{...filtro,reporte},this.requestOptions);
  }
  descargar(tipo:TipoDescarga,filtro:Partial<FiltroReporte>&{fecha?:string;clabe?:string}):Observable<Blob>{
    return this.http.post(`${this.base}/descargar`,{tipo,...filtro},{...this.requestOptions,responseType:'blob'});
  }
  descargarArchivo(filtro:FiltroReporte,reporte:string,key:string):Observable<Blob>{
    return this.http.post(`${this.base}/descargar-archivo`,{...filtro,reporte,key},{...this.requestOptions,responseType:'blob'});
  }
  guardarArchivo(blob:Blob,nombre:string):void {
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download=nombre;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  generarPDF(cuenta: string, periodo: string, clabe: string) {
    return this.http.post('/api/reportes/descargar', {
      tipo: 'estado-pdf',
      cuenta,
      periodo,
      clabe
    }, {
      responseType: 'blob',
      ...this.requestOptions
    });
  }

  generarEXCEL(cuenta: string, periodo: string, clabe: string) {
    return this.http.post('/api/reportes/descargar', {
      tipo: 'estado-excel',
      cuenta,
      periodo,
      clabe
    }, {
      responseType: 'blob',
      ...this.requestOptions
    });
  }
}

