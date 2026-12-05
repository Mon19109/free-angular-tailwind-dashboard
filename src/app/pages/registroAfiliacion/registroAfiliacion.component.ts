import { CommonModule } from '@angular/common';
import { Component, OnInit, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, Subscription } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AfiliacionesService, AfiliacionesResponse, Afiliacion, NodoAfiliacion, ProgresoAfiliacion } from '../../services/afiliaciones.service';
import { ProcessingOverlayComponent } from '../../shared/components/processing-overlay/processing-overlay.component';
import { ModalComponent } from '../../shared/components/ui/modal/modal.component';

interface NodoArbolAfiliacion extends NodoAfiliacion { hijos: NodoArbolAfiliacion[]; }

@Component({
  selector: 'app-registro-afiliacion',
  standalone: true,
  imports: [CommonModule, FormsModule, ProcessingOverlayComponent, ModalComponent],
  templateUrl: './registroAfiliacion.component.html',
  styleUrls: ['./registroAfiliacion.component.css']
})
export class RegistroAfiliacionComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  referenciaComercio = '';
  nombreComercio = '';
  afiliacionProsa = '';
  giroProsa = '';
  afiliacionAmex = '';
  giroAmex = '';
  procesando = false;
  textoCarga = '';
  aviso = '';
  verificado = false;
  bloqueado = true;
  resultado: { exito: boolean; titulo: string; mensaje: string } | null = null;
  private registros: Afiliacion[] = [];
  private revision = '';
  arbol: NodoArbolAfiliacion[] = [];
  nodoSeleccionado = '';
  arbolMinimizado = false;
  nodosColapsados = new Set<string>();
  nodoPendiente: NodoArbolAfiliacion | null = null;
  guardando = false;
  private consulta?: Subscription;
  private version = 0;
  private capturaConfirmada = '';
  progreso: ProgresoAfiliacion | null = null;
  finalizado = false;
  private revisionArbol = '';
  private nodosOrdenados: NodoArbolAfiliacion[] = [];

  get puedeContinuar(): boolean {
    return !this.procesando && !this.resultado && this.verificado && !this.bloqueado && !this.cambiosPendientes
      && !this.finalizado && !!this.progreso && !this.progreso.transitionPending && this.registros.length === 2
      && !!this.progreso.nodes[this.nodosOrdenados.findIndex(n => n.ref === this.nodoSeleccionado)]?.complete;
  }
  get haySiguiente(): boolean { return !!this.progreso?.nodes.some(n => !n.complete); }
  siguiente(): void {
    if (!this.puedeContinuar || !this.progreso) return;
    const actual = this.nodosOrdenados.findIndex(n => n.ref === this.nodoSeleccionado);
    const pendientes = this.progreso.nodes.filter(n => !n.complete);
    const destino = pendientes.find(n => n.index > actual) ?? pendientes[0];
    if (destino) {
      this.nodosColapsados.clear();
      this.seleccionarNodo(this.nodosOrdenados[destino.index]);
    }
  }
  cerrarResultado(): void {
    this.resultado = null;
    if (this.finalizado) void this.router.navigate(['/dashboard_preregistro_clientes']);
  }
  private aplicarProgreso(response: ProgresoAfiliacion): boolean {
    if (response.treeRevision !== this.revisionArbol || response.nodes.length !== this.nodosOrdenados.length) {
      this.progreso = null;
      this.error('La estructura del comercio cambió. Vuelve a abrir Registro de afiliación desde el Dashboard.');
      return false;
    }
    this.progreso = response;
    this.finalizado = response.finalized;
    if (this.finalizado) {
      this.bloqueado = true;
      this.resultado = { exito: true, titulo: 'Registro de afiliación completado',
        mensaje: 'Las afiliaciones de todos los niveles del comercio se registraron correctamente. El comercio se encuentra pendiente de autorización CORE.' };
    } else if (response.transitionPending) {
      this.bloqueado = true;
      this.aviso = 'La finalización está pendiente de confirmación. Consulta el progreso; no es necesario volver a registrar las afiliaciones.';
    }
    return true;
  }
  consultarProgreso(): void {
    if (this.procesando || this.guardando || this.finalizado || this.cambiosPendientes) return;
    this.procesando = true; this.guardando = true; this.progreso = null; this.textoCarga = 'Consultando progreso de afiliaciones...';
    this.afiliaciones.progreso(this.referenciaComercio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        this.procesando = false; this.guardando = false;
        if (this.aplicarProgreso(response) && !this.finalizado && !response.transitionPending) {
          this.procesando = false;
          this.consultar();
        }
      },
      error: error => { this.procesando = false; this.guardando = false; this.error(this.mensajeError(error)); }
    });
  }
  finalizar(): void {
    if (!this.puedeContinuar || !this.progreso?.canFinalize) return;
    this.procesando = true; this.guardando = true; this.textoCarga = 'Finalizando afiliaciones...';
    this.afiliaciones.finalizar(this.referenciaComercio).pipe(takeUntilDestroyed(this.destroyRef),
      finalize(() => { this.procesando = false; this.guardando = false; })).subscribe({
      next: response => {
        if (this.aplicarProgreso(response) && !response.finalized) {
          this.aviso = response.transitionPending ? 'La transición está pendiente de confirmación. Consulta el progreso antes de continuar.'
            : 'Existen afiliaciones pendientes. Continúa con los nodos indicados.';
        }
      },
      error: error => { this.progreso = null; this.error(this.mensajeError(error)); }
    });
  }

  private captura(): string {
    return JSON.stringify([this.afiliacionProsa, this.giroProsa, this.afiliacionAmex, this.giroAmex]);
  }
  get cambiosPendientes(): boolean { return !!this.capturaConfirmada && this.captura() !== this.capturaConfirmada; }
  nivelNodo(nodo: NodoAfiliacion): string { return ({3:'Subafiliado',4:'Entidad',5:'Sucursal',6:'Caja',7:'Terminal'} as Record<number,string>)[nodo.levelType]; }
  alternarNodo(ref: string): void { this.nodosColapsados.has(ref) ? this.nodosColapsados.delete(ref) : this.nodosColapsados.add(ref); }
  seleccionarNodo(nodo: NodoArbolAfiliacion): void {
    if (this.guardando || this.finalizado || this.resultado || nodo.ref === this.nodoSeleccionado) return;
    if (this.cambiosPendientes) { this.nodoPendiente = nodo; return; }
    this.cambiarNodo(nodo);
  }
  confirmarCambioNodo(): void {
    const nodo = this.nodoPendiente;
    this.nodoPendiente = null;
    if (nodo && !this.guardando) this.cambiarNodo(nodo);
  }
  private cambiarNodo(nodo: NodoArbolAfiliacion): void {
    this.nodoSeleccionado = nodo.ref;
    this.nombreComercio = nodo.name || 'Nombre no disponible';
    this.afiliacionProsa = this.giroProsa = this.afiliacionAmex = this.giroAmex = '';
    this.registros = []; this.revision = ''; this.capturaConfirmada = '';
    this.verificado = false; this.bloqueado = true; this.aviso = '';
    this.consultar();
  }
  cargarArbol(): void {
    if (!this.referenciaComercio) { this.error('Falta la referencia del comercio. Vuelve a seleccionarlo en el Dashboard.'); return; }
    this.procesando = true; this.textoCarga = 'Consultando árbol de negocio...';
    this.afiliaciones.consultarArbol(this.referenciaComercio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        const niveles: NodoArbolAfiliacion[] = [];
        this.arbol = []; this.nodosOrdenados = []; this.progreso = null;
        this.revisionArbol = response.treeRevision;
        let seleccionado: NodoArbolAfiliacion | undefined;
        for (const row of response.tree) {
          const nodo = { ...row, hijos: [] } as NodoArbolAfiliacion;
          this.nodosOrdenados.push(nodo);
          if (row.depth === 0) this.arbol.push(nodo); else niveles[row.depth - 1].hijos.push(nodo);
          niveles.length = row.depth; niveles[row.depth] = nodo;
          if (row.ref === response.tree[response.selectedIndex].ref) seleccionado = nodo;
        }
        this.referenciaComercio = response.commerce.ref;
        this.procesando = false;
        this.nodoSeleccionado = seleccionado!.ref;
        this.nombreComercio = seleccionado!.name || 'Nombre no disponible';
        this.consultarProgreso();
      },
      error: error => { this.procesando = false; this.error(this.mensajeError(error)); }
    });
  }

  constructor(private route: ActivatedRoute, private afiliaciones: AfiliacionesService) {}

  ngOnInit(): void {
    this.referenciaComercio = this.route.snapshot.queryParamMap.get('ref') ?? '';
    this.cargarArbol();
  }

  get puedeGuardar(): boolean {
    return !this.finalizado && !this.progreso?.transitionPending && !this.procesando && this.verificado && !this.bloqueado && !this.resultado &&
      [this.afiliacionProsa, this.giroProsa, this.afiliacionAmex, this.giroAmex].every(value => !!value.trim() && value.length <= 128);
  }

  consultar(): void {
    if (this.guardando || this.finalizado) return;
    if (!this.nodoSeleccionado) { this.resultado = null; this.cargarArbol(); return; }
    const version = ++this.version;
    this.consulta?.unsubscribe();
    this.procesando = true;
    this.verificado = false;
    this.resultado = null;
    this.textoCarga = 'Consultando afiliaciones...';
    this.consulta = this.afiliaciones.consultar(this.referenciaComercio, this.nodoSeleccionado).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => { if (version === this.version) this.procesando = false; })
    ).subscribe({
      next: response => { if (version === this.version) this.aplicar(response); },
      error: error => { if (version === this.version) this.error(this.mensajeError(error)); }
    });
  }

  guardar(): void {
    if (!this.puedeGuardar) return;
    const method = this.registros.length === 0 ? 'POST' : 'PUT';
    const payload: Afiliacion[] = [
      { processor: 'AMEX', number: this.afiliacionAmex, businessLine: this.giroAmex },
      { processor: 'PROSA', number: this.afiliacionProsa, businessLine: this.giroProsa }
    ].map(row => method === 'PUT' ? { ...row, id: this.registros.find(item => item.processor === row.processor)?.id } : row) as Afiliacion[];
    this.procesando = true;
    this.resultado = null;
    this.guardando = true;
    this.textoCarga = method === 'POST' ? 'Guardando afiliaciones...' : 'Actualizando afiliaciones...';
    this.afiliaciones.guardar(this.referenciaComercio, method, payload, this.revision, this.nodoSeleccionado).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => { this.procesando = false; this.guardando = false; })
    ).subscribe({
      next: response => {
        this.aplicar(response);
        if (response.writeBlocked) {
          this.error(response.message || 'No fue posible verificar el guardado. Consulta nuevamente.');
          return;
        }
        if (response.progress && !this.aplicarProgreso(response.progress)) return;
        if (this.finalizado) return;
        if (!response.progress) this.progreso = null;
        this.resultado = { exito: true, titulo: method === 'POST' ? 'Registro exitoso' : 'Actualización exitosa',
          mensaje: response.progressUnavailable ? response.message : method === 'POST' ? 'Las afiliaciones se guardaron correctamente' : 'Las afiliaciones se actualizaron correctamente' };
      },
      error: error => this.error(this.mensajeError(error))
    });
  }

  private aplicar(response: AfiliacionesResponse): void {
    this.nombreComercio = response.name || this.nombreComercio;
    this.registros = response.affiliations;
    this.revision = response.revision;
    const prosa = this.registros.find(row => row.processor === 'PROSA');
    const amex = this.registros.find(row => row.processor === 'AMEX');
    this.afiliacionProsa = prosa?.number ?? '';
    this.giroProsa = prosa?.businessLine ?? '';
    this.afiliacionAmex = amex?.number ?? '';
    this.giroAmex = amex?.businessLine ?? '';
    this.verificado = true;
    this.bloqueado = response.writeBlocked || this.registros.length === 1;
    this.aviso = response.message;
    this.capturaConfirmada = this.captura();
  }

  private error(mensaje: string): void {
    this.verificado = false;
    this.bloqueado = true;
    this.aviso = 'Consulta las afiliaciones para verificar su estado antes de guardar.';
    this.resultado = { exito: false, titulo: 'No fue posible completar la operación', mensaje };
  }
  private mensajeError(error: any): string {
    return typeof error?.error?.message === 'string' ? error.error.message :
      'No fue posible verificar las afiliaciones. Consulta nuevamente antes de guardar.';
  }
}
