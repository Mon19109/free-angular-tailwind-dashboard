import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of, Subscription } from 'rxjs';
import { nodosDelNivelEstricto } from '../../shared/utils/niveles-operaciones';
import { obtenerNodoSesion } from '../../shared/utils/nodo-sesion';
import { AuthService } from '../../services/auth.service';
import { Component, DestroyRef, OnInit, inject, signal, ElementRef, ViewChild, AfterViewInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TransaccionesAdquirenciaService, FiltrosTransaccion, Transaccion, TicketResponse } from '../../services/transaccionesadquirencia.service';
import { DatePickerComponent } from '../../shared/components/form/date-picker/date-picker.component';
import { ProcessingOverlayComponent } from '../../shared/components/processing-overlay/processing-overlay.component';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
//import { AuthService, UserSessionData } from '../../services/auth.service';
//import { TopSidebarComponent } from '../top-sidebar/top-sidebar.component';

declare var bootbox: any;
declare var moment: any;

@Component({
  selector: 'app-transacciones',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DatePickerComponent, ProcessingOverlayComponent],
  templateUrl: './transaccionesAdquirencia.component.html',
  styleUrls: ['./transaccionesAdquirencia.component.css']
})
export class TransaccionesAdquirenciaComponent implements OnInit, AfterViewInit {
  private readonly sessionAuth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private solicitudesNiveles: Partial<Record<4 | 5 | 6, Subscription>> = {};
  private transaccionesAdquirenciaService = inject(TransaccionesAdquirenciaService);
  
  // Variables de sesión (deben venir de AuthService)
  rolId = '0';
  contId = '1';
  entiId = '1';
  subAfSelect = '0';
  entidadSelect = '0';
  sucursalSelect = '0';
  cajaSelect = '0';
  baseUrl = '';
  urlTi = '';
  keyMaps = '';
  
  // Signals
  subafiliados = signal<any[]>([]);
  entidades = signal<any[]>([]);
  sucursales = signal<any[]>([]);
  cajas = signal<any[]>([]);
  operaciones = signal<any[]>([]);
  estadosTransaccion = signal<any[]>([]);
  transacciones = signal<Transaccion[]>([]);
  
  loading = signal<boolean>(false);
  showTable = signal<boolean>(false);
  errorMessage = signal<string>('');
  subafiliadoSesionBloqueado = false;
  entidadSesionBloqueada = false;
  sucursalSesionBloqueada = false;
  cajaSesionBloqueada = false;
  // Filtros
  filtros: FiltrosTransaccion = {
    subafiliado: '',
    entidad: '',
    sucursal: '',
    caja: '',
    operacion: '',
    monto: '',
    montoDesde: '',
    montoHasta: '',
    edoTransaccion: '',
    fechaInicio: '',
    fechaFin: ''
  };
  
  //user: UserSessionData | null = null;
  elementosPorPagina = 10;
  paginaActual = 1;
  busquedaTabla = '';
  exportMenuAbierto = false;
  
  @ViewChild('map') mapElement!: ElementRef;
  @ViewChild('alertaMensaje') alertaMensaje?: ElementRef<HTMLElement>;
  @ViewChild('zonaMensajes') zonaMensajes?: ElementRef<HTMLElement>;
  @ViewChild('fechaInicioPicker') fechaInicioPicker?: DatePickerComponent;
  @ViewChild('fechaFinPicker') fechaFinPicker?: DatePickerComponent;
  
  ngOnInit() {
    this.cargarDatosSesion();
    this.inicializarFechas();
    this.cargarCatalogos();
    this.cargarDependenciasIniciales();
    this.buscarTransacciones();
  }
  
  ngAfterViewInit() {
  }

  private cargarDatosSesion() {
    this.rolId = this.sessionAuth.getSessionValue('idRol') || '0';
    this.contId = this.sessionAuth.getSessionValue('idContext') || '';
    this.entiId = this.sessionAuth.getSessionValue('entitySonID')
      || this.sessionAuth.getSessionValue('idEntity') || '';
    this.aplicarBloqueosPorRol();
  }

  onFechaInicioChange(event: any) {
    this.filtros.fechaInicio = event.dateStr;
  }

  onFechaFinChange(event: any) {
    this.filtros.fechaFin = event.dateStr;
  }
  
  inicializarFechas() {
    const hoy = new Date();
    const inicioDia = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    
    if (!this.filtros.fechaInicio) {
      this.filtros.fechaInicio = this.formatearFechaFiltro(inicioDia);
    }
    if (!this.filtros.fechaFin) {
      this.filtros.fechaFin = this.formatearFechaFiltro(hoy);
    }
  }
  
  cargarCatalogos() {

  this.transaccionesAdquirenciaService.getOperaciones().subscribe({
    next: (res) => {
      /* console.log('OPERACIONES', res); */

      this.operaciones.set(
        res.catTransactionTypes || []
      );
    },
    error: (err) => console.error(err)
  });

  this.transaccionesAdquirenciaService.getEstadosTransaccion().subscribe({
    next: (res) => {
      /* console.log('[Transacciones Adquirencia] catResponseCode/getAll:', res); */

      this.estadosTransaccion.set(
        res.catResponseCodes || []
      );
    },
    error: (err) => console.error(err)
  });

}

  get nivelUsuario(): 'sub-afiliado' | 'entidad' | 'sucursal' | 'caja' {
    if (this.rolId === '4') return 'entidad';
    if (this.rolId === '5') return 'sucursal';
    if (this.rolId === '6') return 'caja';
    return 'sub-afiliado';
  }

  get mostrarFiltroSubafiliado(): boolean { return ['2', '3'].includes(this.rolId); }
  get mostrarFiltroEntidad(): boolean { return ['2', '3', '4'].includes(this.rolId); }
  get mostrarFiltroSucursal(): boolean { return ['2', '3', '4', '5'].includes(this.rolId); }
  get mostrarFiltroCaja(): boolean { return ['2', '3', '4', '5', '6'].includes(this.rolId); }
  get resumenTransacciones() {
    const montos = this.transacciones().map(item => this.toNumber(item.amount));
    const total = montos.reduce((acc, monto) => acc + monto, 0);
    const transaccionMasAlta = montos.length ? Math.max(...montos) : 0;

    return {
      totalTransacciones: this.transacciones().length,
      montoTotal: total,
      promedio: montos.length ? total / montos.length : 0,
      transaccionMasAlta
    };
  }

  get transaccionesFiltradasTabla(): Transaccion[] {
    const termino = this.busquedaTabla.trim().toLowerCase();
    if (!termino) return this.transacciones();

    return this.transacciones().filter(transaccion =>
      this.obtenerFilaReporte(transaccion)
        .some(valor => String(valor ?? '').toLowerCase().includes(termino))
    );
  }

  get transaccionesPaginadas(): Transaccion[] {
    const inicio = (this.paginaActual - 1) * this.elementosPorPagina;
    return this.transaccionesFiltradasTabla.slice(inicio, inicio + this.elementosPorPagina);
  }

  get totalPaginas(): number {
    return Math.max(1, Math.ceil(this.transaccionesFiltradasTabla.length / this.elementosPorPagina));
  }

  get paginas(): Array<number | string> {
    const total = this.totalPaginas;
    const actual = this.paginaActual;
    const paginasVisibles = new Set<number>([1, total]);

    for (let pagina = actual - 2; pagina <= actual + 2; pagina++) {
      if (pagina > 1 && pagina < total) {
        paginasVisibles.add(pagina);
      }
    }

    const paginasOrdenadas = Array.from(paginasVisibles).sort((a, b) => a - b);
    return paginasOrdenadas.reduce<Array<number | string>>((paginas, pagina, index) => {
      const paginaAnterior = paginasOrdenadas[index - 1];
      if (index > 0 && pagina - paginaAnterior > 1) {
        paginas.push('...');
      }
      paginas.push(pagina);
      return paginas;
    }, []);
  }
  
  cargarDependenciasIniciales() {
    const nodeIDSesion = obtenerNodoSesion(this.sessionAuth);
    this.cargarSubafiliados();

    this.cargarEntidades(nodeIDSesion);
    this.cargarSucursales(nodeIDSesion);
    this.cargarCajas(nodeIDSesion);
  }
  
  onSubafiliadoChange() {
    this.limpiarNiveles(4);
    const nodeID = this.getSelectedNodeID(this.filtros.subafiliado);
    this.cargarEntidades(nodeID);
    this.cargarSucursales(nodeID);
    this.cargarCajas(nodeID);
  }

  cargarSubafiliados() {
    const idContextSesion = this.sessionAuth.getSessionValue('idContext') || '';
    const usarSesion = this.rolId !== '2' || !!(idContextSesion && idContextSesion !== '0');
    this.subafiliados.set([]);
    forkJoin({
      subafiliados: this.transaccionesAdquirenciaService.getSubafiliados().pipe(catchError(() => of(null))),
      sesion: this.transaccionesAdquirenciaService.getSubafiliadoById().pipe(catchError(() => of(null))),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ subafiliados, sesion }) => {
        const respuesta = usarSesion ? sesion : (subafiliados ?? sesion);
        const lista = nodosDelNivelEstricto(respuesta, 3, item => this.valorNodo(item));
        this.subafiliados.set(lista);
        this.seleccionarSubafiliadoSesion(lista);
      },
    });
  }

  private limpiarNiveles(desde: 4 | 5 | 6): void {
    for (const nivel of [4, 5, 6] as const) {
      if (nivel >= desde) this.solicitudesNiveles[nivel]?.unsubscribe();
    }
    if (desde <= 4) { this.entidades.set([]); this.filtros.entidad = ''; }
    if (desde <= 5) { this.sucursales.set([]); this.filtros.sucursal = ''; }
    this.cajas.set([]);
    this.filtros.caja = '';
  }

  private cargarNivel(nivel: 4 | 5 | 6, nodeID: string): void {
    this.solicitudesNiveles[nivel]?.unsubscribe();
    const opciones = nivel === 4 ? this.entidades : nivel === 5 ? this.sucursales : this.cajas;
    opciones.set([]);
    const request = nivel === 4 ? this.transaccionesAdquirenciaService.getEntidades(nodeID)
      : nivel === 5 ? this.transaccionesAdquirenciaService.getSucursales(nodeID)
      : this.transaccionesAdquirenciaService.getCajas(nodeID);
    this.solicitudesNiveles[nivel] = request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        const lista = nodosDelNivelEstricto(response, nivel, item => this.valorNodo(item));
        opciones.set(lista);
        const campo = nivel === 4 ? 'entidad' : nivel === 5 ? 'sucursal' : 'caja';
        const actual = this.filtros[campo] || '';
        const seleccion = lista.find(item => this.valorNodo(item) === actual)
          ?? (!actual.includes('|') ? lista.find(item => this.obtenerNodeId(item) === actual) : undefined);
        this.filtros[campo] = seleccion ? this.valorNodo(seleccion) : '';
        if (nivel === 4) this.seleccionarEntidadSesion(lista);
        if (nivel === 5) this.seleccionarSucursalSesion(lista);
        if (nivel === 6) this.seleccionarCajaSesion(lista);
      },
      error: () => {
        const campo = nivel === 4 ? 'entidad' : nivel === 5 ? 'sucursal' : 'caja';
        this.filtros[campo] = '';
      },
    });
  }

  cargarEntidades(nodeID: string) { this.cargarNivel(4, nodeID); }
  cargarSucursales(nodeID: string) { this.cargarNivel(5, nodeID); }
  cargarCajas(nodeID: string) { this.cargarNivel(6, nodeID); }

  onEntidadChange() {
    this.limpiarNiveles(5);
    const nodeID = this.getSelectedNodeID(this.filtros.entidad || this.filtros.subafiliado);
    this.cargarSucursales(nodeID);
    this.cargarCajas(nodeID);
  }

  onSucursalChange() {
    this.limpiarNiveles(6);
    this.cargarCajas(this.getSelectedNodeID(this.filtros.sucursal || this.filtros.entidad || this.filtros.subafiliado));
  }

  validarFechas(): boolean {
    if (!this.filtros.fechaInicio || !this.filtros.fechaFin) {
      this.errorMessage.set('Selecciona fecha inicio y fecha fin para buscar.');
      return false;
    }
    
    const fechaInicio = this.obtenerFechaFiltro(this.filtros.fechaInicio);
    const fechaFin = this.obtenerFechaFiltro(this.filtros.fechaFin);

    if (!fechaInicio || !fechaFin) {
      this.errorMessage.set('Selecciona fecha inicio y fecha fin para buscar.');
      return false;
    }

    if (fechaInicio.getTime() > Date.now() || fechaFin.getTime() > Date.now()) {
      this.errorMessage.set('No puedes seleccionar una fecha mayor a la fecha actual.');
      return false;
    }

    if (fechaFin.getTime() < fechaInicio.getTime()) {
      this.errorMessage.set('La fecha fin no puede ser anterior a la fecha inicio.');
      return false;
    }

    const limite = new Date(fechaInicio);
    const diaInicio = limite.getDate();
    limite.setDate(1);
    limite.setMonth(limite.getMonth() + 1);
    const ultimoDia = new Date(limite.getFullYear(), limite.getMonth() + 1, 0).getDate();
    limite.setDate(Math.min(diaInicio, ultimoDia));

    if (fechaFin.getTime() > limite.getTime()) {
      this.errorMessage.set('Para poder hacer una búsqueda necesitas seleccionar un rango de fecha no mayor a un mes calendario.');
      return false;
    }
    
    this.errorMessage.set('');
    return true;
  }

  private formatearFechaFiltro(fecha: Date): string {
    const pad = (valor: number) => String(valor).padStart(2, '0');
    return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())} ${pad(fecha.getHours())}:${pad(fecha.getMinutes())}`;
  }

  private obtenerFechaFiltro(value: unknown): Date | null {
    const texto = String(value ?? '').trim();
    if (!texto) return null;

    const fecha = new Date(texto.replace(' ', 'T'));
    return Number.isNaN(fecha.getTime()) ? null : fecha;
  }
  
  formatoMonto(value: string | number): string {
    if (!value) return '';
    const num = typeof value === 'string' ? parseFloat(value.replace(/[$,]/g, '')) : value;
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(num);
  }
  
  buscarTransacciones() {
    if (!this.validarFechas()) {
      return;
    }

    this.exportMenuAbierto = false;
    this.errorMessage.set('');
    this.loading.set(true);
    this.showTable.set(false);
    
    this.transaccionesAdquirenciaService.buscarTransacciones(this.filtros).subscribe({
      next: (res) => {
        this.showTable.set(true);
        this.processTransactions(res);
        this.paginaActual = 1;
        this.loading.set(false);
      },
      error: (err) => {
        console.error('Error:', err);
        this.loading.set(false);
        const mensajes: Record<string, string> = {
          ADQUIRENCIA_UPSTREAM_TIMEOUT: 'El proveedor no respondio a tiempo. Reduce el rango de fechas e intenta nuevamente.',
          ADQUIRENCIA_RESULT_LIMIT: 'Hay demasiadas transacciones. Reduce el rango de fechas.',
          ADQUIRENCIA_TREE_VALIDATION_FAILED: 'No fue posible validar el árbol de los filtros seleccionados.',
          ADQUIRENCIA_TREE_INVALID: 'El proveedor devolvió un árbol de filtros inválido.',
          ADQUIRENCIA_OPERATIONS_FORMAT_INVALID: 'El proveedor devolvió las transacciones en un formato no reconocido.',
          ADQUIRENCIA_OPERATIONS_REJECTED: 'El proveedor rechazó la consulta de transacciones.',
          ADQUIRENCIA_REPEATED_PAGE: 'El proveedor repitió una página de transacciones.',
          ADQUIRENCIA_INCOMPLETE_PAGE: 'El proveedor devolvió una página de transacciones incompleta.',
          ADQUIRENCIA_UPSTREAM_INVALID_JSON: 'El proveedor devolvió una respuesta que no es JSON.',
          ADQUIRENCIA_UPSTREAM_CONNECTION_FAILED: 'No fue posible conectar con el proveedor de transacciones.'
        };
        this.errorMessage.set(mensajes[err?.error?.code || err?.code] || (err?.status === 504
          ? 'La consulta excedio el tiempo de espera del servidor. Reduce el rango de fechas e intenta nuevamente.'
          : 'No fue posible consultar las transacciones. Intenta nuevamente.'));
      }
    });
  }
  
  processTransactions(data: any) {
    const transacciones = this.aplicarFiltrosLocales(this.obtenerTransaccionesRespuesta(data));
    /* console.log('[Transacciones Adquirencia] searchOperations response:', data); */
    /* console.log('[Transacciones Adquirencia] primeros estatus recibidos:', transacciones.slice(0, 10).map((transaccion: any) => ({
      idOperation: transaccion?.idOperation,
      status: transaccion?.status,
      statusDescription: transaccion?.statusDescription,
      responseCode: transaccion?.responseCode,
      responseCodeMaster: transaccion?.responseCodeMaster,
      responseDescription: transaccion?.responseDescription,
      respCodeDescription: transaccion?.respCodeDescription
    }))); */
    this.transacciones.set(transacciones);
  }

  private aplicarFiltrosLocales(transacciones: Transaccion[]): Transaccion[] {
    return transacciones.filter(transaccion =>
      this.coincideSeleccion(this.filtros.subafiliado, transaccion, this.subafiliados(), ['contextID', 'context', 'entityName'])
      && this.coincideSeleccion(this.filtros.entidad, transaccion, this.entidades(), ['entityName'])
      && this.coincideSeleccion(this.filtros.sucursal, transaccion, this.sucursales(), ['terminalID', 'terminalName'])
      && this.coincideSeleccion(this.filtros.caja, transaccion, this.cajas(), ['terminalUserName'])
      && this.coincideOperacion(transaccion)
      && this.coincideEstatus(transaccion)
      && this.coincideMonto(transaccion.amount)
      && this.coincideTexto(this.filtros.email, transaccion.payEmail, transaccion.terminalUserName)
    );
  }

  private coincideSeleccion(filtro: string | undefined, transaccion: Transaccion, opciones: any[], campos: string[]): boolean {
    const valor = this.normalizarFiltro(this.nodeIDSeleccionado(filtro));
    if (!valor) return true;

    const opcion = opciones.find(item => this.normalizarFiltro(item.idNode ?? item.nodeID) === valor);
    const textos = [
      valor,
      opcion?.name,
      opcion?.contextDescription,
      opcion?.entityDescription,
      opcion?.businessName,
      opcion?.tuName,
      ...campos.map(campo => (transaccion as any)[campo])
    ].map(item => this.normalizarFiltro(item)).filter(Boolean);

    return textos.some(texto => texto === valor)
      || campos.some(campo => textos.some(texto => this.normalizarFiltro((transaccion as any)[campo]).includes(texto)));
  }

  private coincideOperacion(transaccion: Transaccion): boolean {
    const valor = this.normalizarFiltro(this.filtros.operacion);
    if (!valor) return true;

    const operacion = this.operaciones().find(item => this.normalizarFiltro(this.valorOperacion(item)) === valor);
    const tipoTransaccion = this.normalizarFiltro([transaccion.transactiontype, transaccion.entryMode].filter(Boolean).join(' '));
    const textosOperacion = [valor, operacion?.tTypeInternalkey, operacion?.description]
      .map(item => this.normalizarFiltro(item))
      .filter(Boolean);

    return textosOperacion.some(texto => tipoTransaccion.includes(texto) || texto.includes(tipoTransaccion));
  }

  private coincideEstatus(transaccion: Transaccion): boolean {
    const valor = this.normalizarFiltro(this.filtros.edoTransaccion);
    if (!valor) return true;

    const estatus = this.estadosTransaccion().find(item => this.normalizarFiltro(this.valorEstadoTransaccion(item)) === valor);
    const textoTransaccion = this.normalizarFiltro([transaccion.status, transaccion.responseDescription].filter(Boolean).join(' '));
    const textosEstatus = [valor, estatus?.respCodeDescription, estatus?.responseDescription]
      .map(item => this.normalizarFiltro(item))
      .filter(Boolean);

    return textosEstatus.some(texto => textoTransaccion.includes(texto) || texto.includes(textoTransaccion));
  }

  private coincideMonto(value: string | number): boolean {
    const monto = this.toNumber(this.filtros.monto || this.filtros.montoDesde || '');
    if (!monto) return true;
    return this.toNumber(value) === monto;
  }

  private coincideTexto(filtro: unknown, ...valores: unknown[]): boolean {
    const textoFiltro = this.normalizarFiltro(filtro);
    if (!textoFiltro) return true;
    return valores.some(valor => this.normalizarFiltro(valor).includes(textoFiltro));
  }

  private normalizarFiltro(value: unknown): string {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
  }

  valorOperacion(item: any): string {
    return String(
      item?.idTransactionType
      ?? item?.transactionType
      ?? item?.id
      ?? item?.code
      ?? item?.tTypeInternalkey
      ?? item?.description
      ?? ''
    );
  }

  textoOperacion(item: any): string {
    return String(item?.tTypeInternalkey ?? item?.description ?? item?.name ?? this.valorOperacion(item));
  }

  valorEstadoTransaccion(item: any): string {
    return String(
      item?.responseCode
      ?? item?.idResponseCode
      ?? item?.status
      ?? item?.idStatus
      ?? item?.code
      ?? ''
    );
  }

  textoEstadoTransaccion(item: any): string {
    return String(item?.respCodeDescription ?? item?.responseDescription ?? item?.statusDescription ?? item?.description ?? this.valorEstadoTransaccion(item));
  }

  private obtenerTransaccionesRespuesta(data: any): Transaccion[] {
    const posiblesListas = [
      data?.rows?.content,
      data?.content,
      data?.rows,
      data?.data?.rows?.content,
      data?.data?.content,
      data?.data?.rows,
      data?.data,
      data?.operationsResponse,
      data?.operations?.content,
      data?.operations,
      data?.result?.content,
      data?.result,
      data
    ];

    const lista = posiblesListas.find(Array.isArray);
    return (lista || []) as Transaccion[];
  }

  private getSelectedNodeID(value?: string): string {
    return this.nodeIDSeleccionado(value) || obtenerNodoSesion(this.sessionAuth);
  }

  private nodeIDSeleccionado(value?: string): string {
    return String(value ?? '').split('|').pop()?.trim() || '';
  }

  valorNodo(item: any): string {
    const idSirio = String(item?.idSirio ?? '').trim();
    const idNode = this.obtenerNodeId(item);
    return idSirio && idNode ? `${idSirio}|${idNode}` : idNode;
  }

  private seleccionarSubafiliadoSesion(subafiliados: any[]): void {
    if (!['3', '4', '5', '6'].includes(this.rolId)) return;

    this.filtros.subafiliado = '';
    const nodeIDSesion = obtenerNodoSesion(this.sessionAuth);
    const subafiliadoSesion = subafiliados.find(
      subafiliado => this.obtenerNodeId(subafiliado) === nodeIDSesion
    ) || (subafiliados.length === 1 ? subafiliados[0] : null);

    if (subafiliadoSesion) {
      this.filtros.subafiliado = this.valorNodo(subafiliadoSesion);
    }
  }

  private seleccionarEntidadSesion(entidades: any[]): void {
    if (!['4', '5', '6'].includes(this.rolId)) return;

    this.filtros.entidad = '';
    const nodeIDSesion = obtenerNodoSesion(this.sessionAuth);
    const entidadSesion = entidades.find(
      entidad => this.obtenerNodeId(entidad) === nodeIDSesion
    ) || (entidades.length === 1 ? entidades[0] : null);

    if (entidadSesion) {
      this.filtros.entidad = this.valorNodo(entidadSesion);
    }
  }

  private seleccionarSucursalSesion(sucursales: any[]): void {
    if (!['5', '6'].includes(this.rolId)) return;

    this.filtros.sucursal = '';
    const nodeIDSesion = obtenerNodoSesion(this.sessionAuth);
    const sucursalSesion = sucursales.find(
      sucursal => this.obtenerNodeId(sucursal) === nodeIDSesion
    ) || (sucursales.length === 1 ? sucursales[0] : null);

    if (sucursalSesion) {
      this.filtros.sucursal = this.valorNodo(sucursalSesion);
    }
  }

  private seleccionarCajaSesion(cajas: any[]): void {
    if (this.rolId !== '6') return;

    this.filtros.caja = '';
    const nodeIDSesion = obtenerNodoSesion(this.sessionAuth);
    const cajaSesion = cajas.find(
      caja => this.obtenerNodeId(caja) === nodeIDSesion
    ) || (cajas.length === 1 ? cajas[0] : null);

    if (cajaSesion) {
      this.filtros.caja = this.valorNodo(cajaSesion);
    }
  }

  private aplicarBloqueosPorRol(): void {
    this.subafiliadoSesionBloqueado = ['4', '5', '6'].includes(this.rolId);
    this.entidadSesionBloqueada = ['5', '6'].includes(this.rolId);
    this.sucursalSesionBloqueada = this.rolId === '6';
    this.cajaSesionBloqueada = false;
  }

  private obtenerNodeId(item: any): string {
    return String(item?.idNode ?? item?.nodeID ?? item?.nodeId ?? item?.id ?? '');
  }
  
  limpiarFiltros() {
    const filtrosJerarquia = {
      subafiliado: this.filtros.subafiliado,
      entidad: this.filtros.entidad,
      sucursal: this.filtros.sucursal,
      caja: this.filtros.caja
    };
    this.filtros = {
      subafiliado: this.subafiliadoSesionBloqueado ? filtrosJerarquia.subafiliado : '',
      entidad: this.entidadSesionBloqueada ? filtrosJerarquia.entidad : '',
      sucursal: this.sucursalSesionBloqueada ? filtrosJerarquia.sucursal : '',
      caja: this.cajaSesionBloqueada ? filtrosJerarquia.caja : '',
      operacion: '',
      monto: '',
      montoDesde: '',
      montoHasta: '',
      edoTransaccion: '',
      fechaInicio: '',
      fechaFin: ''
    };
    this.cargarEntidades(this.getSelectedNodeID(this.filtros.subafiliado));
    this.cargarSucursales(this.getSelectedNodeID(this.filtros.entidad || this.filtros.subafiliado));
    this.cargarCajas(this.getSelectedNodeID(this.filtros.sucursal || this.filtros.entidad || this.filtros.subafiliado));
    this.fechaInicioPicker?.clear();
    this.fechaFinPicker?.clear();
    this.busquedaTabla = '';
    this.exportMenuAbierto = false;
    this.paginaActual = 1;
  }

  cambiarPagina(pagina: number): void {
    this.paginaActual = Math.min(Math.max(pagina, 1), this.totalPaginas);
  }

  cambiarPaginaPaginador(pagina: number | string): void {
    if (typeof pagina !== 'number') return;
    this.cambiarPagina(pagina);
  }

  formatCurrency(value: string | number): string {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(this.toNumber(value));
  }

  formatearMontoFiltro(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '');

    if (!digits) {
      this.filtros.monto = '';
      input.value = '';
      return;
    }

    const monto = Number(digits) / 100;
    const formatted = monto.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });

    this.filtros.monto = formatted;
    input.value = formatted;
  }

  tipoTransaccionClase(tipo?: string): string {
    const normalizado = this.normalizarTexto(tipo);
    if (normalizado.includes('venta')) return 'venta';
    if (normalizado.includes('pago')) return 'pago';
    if (normalizado.includes('devolucion')) return 'devolucion';
    if (normalizado.includes('transferencia')) return 'transferencia';
    return 'default';
  }

  tipoTransaccionIcono(tipo?: string): string {
    const clase = this.tipoTransaccionClase(tipo);
    const iconos: Record<string, string> = {
      venta: 'fa-cart-shopping',
      pago: 'fa-money-bill-wave',
      devolucion: 'fa-rotate-left',
      transferencia: 'fa-right-left',
      default: 'fa-receipt'
    };

    return iconos[clase];
  }

  esDevolucion(tipo?: string): boolean {
    return this.normalizarTexto(tipo).includes('devolucion');
  }

  exportarExcel(): void {
    const fecha = this.obtenerFechaArchivo();
    const rows = this.transaccionesFiltradasTabla.map(transaccion => this.obtenerFilaReporte(transaccion));
    const worksheet = XLSX.utils.aoa_to_sheet([this.encabezadosReporte, ...rows]);
    worksheet['!cols'] = this.encabezadosReporte.map(encabezado => ({
      wch: Math.max(14, Math.min(30, encabezado.length + 4))
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Transacciones Adquirencia');
    XLSX.writeFile(workbook, `Transacciones-Adquirencia-${fecha}.xlsx`);
    this.exportMenuAbierto = false;
  }

  exportarPDF(): void {
    const fecha = this.obtenerFechaArchivo();
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a2'
    });

    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');
    doc.text(`Transacciones-Adquirencia-${fecha}`, 297, 18, { align: 'center' });

    autoTable(doc, {
      startY: 24,
      styles: {
        fontSize: 5.5,
        cellPadding: 1.5,
        overflow: 'linebreak',
        valign: 'middle'
      },
      headStyles: {
        fillColor: [44, 62, 80],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center'
      },
      alternateRowStyles: {
        fillColor: [245, 245, 245]
      },
      bodyStyles: {
        textColor: [40, 40, 40]
      },
      margin: { left: 8, right: 8 },
      head: [this.encabezadosReporte],
      body: this.transaccionesFiltradasTabla.map(transaccion => this.obtenerFilaReporte(transaccion))
    });
    doc.save(`Transacciones-Adquirencia-${fecha}.pdf`);
    this.exportMenuAbierto = false;
  }

  readonly encabezadosReporte = [
    'Monto',
    'Fecha de Autorización',
    'Tipo de Transacción',
    'Estatus',
    'N. de Autorización',
    'Tarjeta',
    'Folio del Ticket',
    'Concepto',
    'Esquema Fiscal',
    'Institución',
    'Marca',
    'Naturaleza',
    'Entidad',
    'Sucursal',
    'Caja',
    'Usuario Venta',
    'Tipo',
    'Email de Cliente',
    'Teléfono de Cliente',
    'Referencia 1',
    'Referencia 2',
    'Referencia 3',
    'Propina',
    'Id Liquidación',
    'Estatus Sirio',
    'Ticket',
    'Aclaraciones'
  ];

  obtenerFilaReporte(transaccion: Transaccion): Array<string | number> {
    return [
      this.formatCurrency(transaccion.amount),
      this.valorReporte(transaccion, ['authorizationDate']),
      this.valorReporte(transaccion, ['transactiontype', 'transactionType']),
      this.obtenerEstatusTransaccion(transaccion),
      this.valorReporte(transaccion, ['authorizationNumber', 'authNumber']),
      this.valorReporte(transaccion, ['card', 'cardNumberMask', 'cardNumber']),
      this.valorReporte(transaccion, ['rrcext', 'authorizationRrcext']),
      this.valorReporte(transaccion, ['concept', 'description']),
      this.valorReporte(transaccion, ['fiscalScheme', 'taxScheme', 'taxRegime', 'qtPay']),
      this.valorReporte(transaccion, ['institution', 'institutionName']),
      this.valorReporte(transaccion, ['brand', 'brandName']),
      this.valorReporte(transaccion, ['nature']),
      this.valorReporte(transaccion, ['entityName', 'contextDescription']),
      this.valorReporte(transaccion, ['terminalName', 'branchName']),
      this.valorReporte(transaccion, ['terminalUserName']),
      this.valorReporte(transaccion, ['tuuser']),
      this.valorReporte(transaccion, ['entryMode', 'type']),
      this.valorReporte(transaccion, ['payEmail', 'email']),
      this.valorReporte(transaccion, ['payPhone', 'phone', 'telephoneNumber']),
      this.valorReporte(transaccion, ['referenceOne']),
      this.valorReporte(transaccion, ['referenceTwo']),
      this.valorReporte(transaccion, ['referenceThree']),
      this.valorReporte(transaccion, ['tipAmount', 'tip', 'gratuity', 'propina'], 0),
      this.valorReporte(transaccion, ['liquidation_id', 'liquidationId']),
      this.valorReporte(transaccion, ['statusSirio']),
      this.valorReporte(transaccion, ['paymentLink', 'ticketUrl', 'voucherUrl']),
      this.valorReporte(transaccion, ['clarifications', 'clarification', 'aclaraciones', 'clarificationStatus'])
    ];
  }

  private valorReporte(
    transaccion: Transaccion,
    propiedades: string[],
    respaldo: string | number = 'ND'
  ): string | number {
    for (const propiedad of propiedades) {
      const valor = (transaccion as any)?.[propiedad];
      if (valor !== undefined && valor !== null && valor !== '') {
        return valor;
      }
    }

    return respaldo;
  }

  private obtenerFechaArchivo(): string {
    const fecha = new Date();
    const year = fecha.getFullYear();
    const month = String(fecha.getMonth() + 1).padStart(2, '0');
    const day = String(fecha.getDate()).padStart(2, '0');
    const hour = String(fecha.getHours()).padStart(2, '0');
    const minute = String(fecha.getMinutes()).padStart(2, '0');
    const second = String(fecha.getSeconds()).padStart(2, '0');

    return `${year}-${month}-${day} ${hour}${minute}${second}`;
  }

  obtenerEstatusTransaccion(transaccion: any): string {
    return transaccion?.statusDescription
      || transaccion?.responseDescription
      || transaccion?.respCodeDescription
      || transaccion?.status
      || 'ND';
  }

  esEstatusAprobado(transaccion: any): boolean {
    return this.normalizarTexto(this.obtenerEstatusTransaccion(transaccion)).includes('aprob');
  }


  private toNumber(value: string | number): number {
    if (value === null || value === undefined || value === '') return 0;
    return typeof value === 'number' ? value : Number(String(value).replace(/[$,]/g, '')) || 0;
  }

  private normalizarTexto(value?: string): string {
    return (value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }
  
  verTicket(transaccion: Transaccion) {
    if (!this.esEstatusAprobado(transaccion)) {
      this.mostrarErrorTicket('El ticket solo está disponible para transacciones aprobadas.');
      return;
    }

    const ticketRequest = {
      terminalId: transaccion.terminalID ?? transaccion.terminalId ?? transaccion.idTerminal ?? this.sessionAuth.getSessionValue('idTerminal') ?? '',
      rrcext: transaccion.rrcext ?? transaccion.authorizationRrcext ?? '',
      authorizationNumber: transaccion.authorizationNumber ?? '',
      authorizationId: transaccion.authorizationId ?? transaccion.idOperation ?? '',
      user: this.sessionAuth.getSessionValue('mail') ?? '',
      context: transaccion.contextID ?? transaccion.context ?? transaccion.idContext ?? this.sessionAuth.getSessionValue('idContext') ?? ''
    };

    const ventanaTicket = window.open('', '_blank');

    if (!ventanaTicket) {
      this.errorMessage.set('El navegador bloqueó la ventana del ticket. Habilita las ventanas emergentes e inténtalo nuevamente.');
      return;
    }

    ventanaTicket.document.title = 'Ticket';
    ventanaTicket.document.body.textContent = 'Cargando ticket...';

    this.transaccionesAdquirenciaService.verTicket(ticketRequest).subscribe({
      next: (respuesta) => this.abrirRespuestaTicket(ventanaTicket, respuesta),
      error: (err) => {
        console.error('Error al consultar el ticket:', err);
        ventanaTicket.close();
        const mensaje = err?.status === 403
          ? 'No fue posible validar el ticket. Vuelve a consultar las transacciones e intenta nuevamente.'
          : err?.status === 400 && err?.error?.code === 'ADQUIRENCIA_TICKET_OPERATION_REQUIRED'
            ? 'La transacción no contiene el identificador necesario para consultar el ticket.'
            : 'No fue posible obtener el ticket. Intenta nuevamente.';
        this.mostrarErrorTicket(mensaje);
      }
    });
  }

  private mostrarErrorTicket(mensaje = 'No fue posible obtener el ticket'): void {
    this.errorMessage.set(mensaje);
    this.zonaMensajes?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private abrirRespuestaTicket(ventanaTicket: Window, respuesta: TicketResponse): void {
    if (respuesta?.voucher) {
      const voucherBase64 = this.convertirVoucherABase64(respuesta.voucher);
      const mimeType = respuesta.mimeType || respuesta.contentType || 'application/pdf';
      const urlVoucher = URL.createObjectURL(this.base64ABlob(voucherBase64, mimeType));
      ventanaTicket.location.href = urlVoucher;
      window.setTimeout(() => URL.revokeObjectURL(urlVoucher), 60_000);
      return;
    }

    const url = respuesta?.url || respuesta?.ticketUrl || respuesta?.voucherUrl || respuesta?.data?.url;
    if (url) {
      ventanaTicket.location.href = url;
      return;
    }

    ventanaTicket.close();
    this.mostrarErrorTicket();
  }

  private convertirVoucherABase64(voucher: unknown): string {
    if (typeof voucher === 'string') {
      const contenido = voucher.trim();
      const dataUrl = contenido.match(/^data:[^;]+;base64,(.+)$/i);
      if (dataUrl) return dataUrl[1];

      try {
        const contenidoDecodificado = atob(contenido);
        if (contenidoDecodificado.startsWith('%PDF')) return contenido;
      } catch {
        // El contenido todavía no está codificado en Base64.
      }

      return this.bytesABase64(new TextEncoder().encode(voucher));
    }

    if (voucher instanceof ArrayBuffer) {
      return this.bytesABase64(new Uint8Array(voucher));
    }

    if (Array.isArray(voucher)) {
      return this.bytesABase64(new Uint8Array(voucher));
    }

    if (voucher && typeof voucher === 'object' && Array.isArray((voucher as { data?: unknown }).data)) {
      return this.bytesABase64(new Uint8Array((voucher as { data: number[] }).data));
    }

    return this.bytesABase64(new TextEncoder().encode(JSON.stringify(voucher ?? '')));
  }

  private bytesABase64(bytes: Uint8Array): string {
    const chunkSize = 0x8000;
    let contenidoBinario = '';

    for (let index = 0; index < bytes.length; index += chunkSize) {
      contenidoBinario += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    }

    return btoa(contenidoBinario);
  }

  private base64ABlob(base64: string, mimeType: string): Blob {
    const contenidoBinario = atob(base64);
    const chunkSize = 0x8000;
    const partes: ArrayBuffer[] = [];

    for (let offset = 0; offset < contenidoBinario.length; offset += chunkSize) {
      const segmento = contenidoBinario.slice(offset, offset + chunkSize);
      const bytes = new Uint8Array(segmento.length);

      for (let index = 0; index < segmento.length; index++) {
        bytes[index] = segmento.charCodeAt(index);
      }

      partes.push(bytes.buffer);
    }

    return new Blob(partes, { type: mimeType });
  }
  
  mostrarModalDevolucion(transaccion: Transaccion) {
    const amountFormat = this.formatoMonto(transaccion.amount);
    const msg = this.generarHtmlDevolucion(transaccion, amountFormat);
    
    bootbox.dialog({
      title: "Ticket",
      message: msg,
      onEscape: true,
      backdrop: true,
      buttons: {
        confirm: {
          label: 'Imprimir',
          className: 'btn-primary',
          callback: () => this.imprimirTicket(msg)
        },
        cancel: {
          label: 'Ok',
          className: 'btn-success'
        }
      }
    });
  }
  
  generarHtmlDevolucion(transaccion: Transaccion, amountFormat: string): string {
    return `
      <div>
        <div style='font-family:Courier;'>
          <center>
            <br>
            <table border='0'>
              <tr>
                <td colspan='2' align='center' style='height:70px;background:#000; padding: 0px'>
                  <img src='https://portal-antares.kashplataforma.com/public/assets/img/logo_kashpay_sobra.png' height='50' align='center'>
                </td>
              </tr>
              <tr>
                <td colspan='2' align='center'>
                  <font style='font-size:9px;'>${transaccion.entityName} &nbsp;</font>
                </td>
              </tr>
              <tr style='font-size:9px;'>
                <td>FECHA:</td>
                <td align='right'>${transaccion.authorizationDate}</td>
              </tr>
              <tr><td>&nbsp;</td></tr>
              <tr><td>&nbsp;</td></tr>
            </table>
            <table width=248 border='0' cellspacing='0' cellpadding='0'>
              <tr style='font-size:11px;'>
                <td colspan='3' align='center' style='font-weight:bold'><center>DEVOLUCION</center></td>
              </tr>
              <tr style='font-size:9px;'>
                <td colspan=2>NUMERO DE TARJETA/CTA</td>
                <td align='right' style='font-weight:bold'>XXXX-XXXX-XXXX-${transaccion.card}</td>
              </tr>
              <tr style='font-size:9px;'>
                <td colspan=2 style='font-weight:bold'>IMPORTE</td>
                <td align='right'>${amountFormat}</td>
              </tr>
              <tr style='font-size:9px;'>
                <td colspan=3 style='font-weight:bold'>APROBACION No :${transaccion.authorizationRrcext}</td>
              </tr>
            </table>
          </center>
        </div>
      </div>
    `;
  }
  
  mostrarTicketConMapa(transaccion: Transaccion) {
    const amountFormat = this.formatoMonto(transaccion.amount);
    const cordenadas = `${transaccion.latitude},${transaccion.longitude}`;
    const imageUrl = `https://maps.googleapis.com/maps/api/staticmap?center=${cordenadas}&zoom=15&size=600x300&maptype=roadmap&markers=color:red|${cordenadas}&key=${this.keyMaps}`;
    
    const msg = `
      <div>
        <div>
          <table border='0' style='width: 100%;'>
            <tr>
              <td colspan='3' align='center' style='height:70px;background:#333f50; padding: 0px'>
                <img src='https://kashplataforma.com.mx/adquirencia2/public/assets/img/logo_kashpay_azul.png' height='50' align='center'>
              </td>
            </tr>
            <tr style='font-size:12px;'>
              <td colspan='3' align='center' style='font-weight:bold'>${transaccion.entityName}</td>
            </tr>
            <tr style='font-size:12px;'>
              <td colspan=2>FECHA:</td>
              <td style='font-weight:bold'>${transaccion.authorizationDate}</td>
            </tr>
            <tr style='font-size:14px;'>
              <td colspan='3' align='center' style='font-weight:bold'><center>VENTA</center></td>
            </tr>
            <tr style='font-size:12px;'>
              <td colspan=2>NUMERO DE TARJETA/CTA</td>
              <td style='font-weight:bold'>${transaccion.card}</td>
            </tr>
            <tr style='font-size:12px;'>
              <td colspan=2 style='font-weight:bold'>IMPORTE</td>
              <td style='font-weight:bold'>${amountFormat}</td>
            </tr>
            <tr style='font-size:12px;'>
              <td colspan=2 >APROBACION</td>
              <td style='font-weight:bold'>${transaccion.authorizationNumber}</td>
            </tr>
            <tr style='font-size:12px;'>
              <td colspan=2>FOLIO</td>
              <td style='font-weight:bold'>${transaccion.authorizationRrcext}</td>
            </tr>
            <tr>
              <td colspan=3>
                <img style='width:100%;' src='${imageUrl}'>
              </td>
            </tr>
          </table>
        </div>
      </div>
    `;
    
    bootbox.dialog({
      title: "Ticket",
      message: msg,
      onEscape: true,
      backdrop: true,
      buttons: {
        confirm: {
          label: 'Imprimir',
          className: 'btn-primary',
          callback: () => this.imprimirTicket(msg)
        },
        cancel: {
          label: 'Ok',
          className: 'btn-success'
        }
      }
    });
  }
  
  imprimirTicket(html: string) {
    const printWindow = window.open('', '_blank');
    printWindow?.document.write(html);
    printWindow?.document.write('</body></html>');
    printWindow?.print();
  }
  
  getComisiones(transaccion: Transaccion, tipo: number): number {
    const sirio = transaccion.operationSirio?.acquiringOperation;
    if (!sirio) return 0;
    
    switch(this.rolId) {
      case '2': return 0;
      case '3': return (sirio.transactionType || 0) + (sirio.transactionSubType || 0);
      case '4': return (sirio.transactionType || 0) + (sirio.transactionSubType || 0) + (sirio.transactionID || 0);
      case '5': return (sirio.transactionType || 0) + (sirio.transactionSubType || 0) + (sirio.transactionID || 0) + (sirio.timestamp || 0);
      case '6': return sirio.settleAmount || 0;
      default: return 0;
    }
  }
  
  getIVA(transaccion: Transaccion): number {
    return transaccion.operationSirio?.acquiringOperation?.systemSource || 0;
  }
  
  puedeAclarar(transaccion: Transaccion): boolean {
    return transaccion.status === 'APROBADA'
      && transaccion.transactiontype === 'VENTA'
      && transaccion.idOperation !== null
      && transaccion.idOperation !== undefined
      && (this.rolId === '2'
        || this.rolId === '3'
        || (this.rolId === '6' && this.contId === '83')
        || this.entiId === 'SUB981645'
        || (this.rolId !== '6' && this.contId === '134'));
  }
  
  maskCard(card: string): string {
    if (!card) return '';
    const last4 = card.slice(-4);
    return `XXXX-XXXX-XXXX-${last4}`;
  }
}
