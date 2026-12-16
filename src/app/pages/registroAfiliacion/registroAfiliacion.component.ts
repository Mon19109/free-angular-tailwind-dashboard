import { CommonModule } from '@angular/common';
import { Component, OnInit, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, Subscription, Observable, of, switchMap, tap, shareReplay, throwError, catchError } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AfiliacionesService, AfiliacionesResponse, Afiliacion, NodoAfiliacion, ProgresoAfiliacion } from '../../services/afiliaciones.service';
import { ProcessingOverlayComponent } from '../../shared/components/processing-overlay/processing-overlay.component';
import { SessionRefreshService } from '../../services/session-refresh.service';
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
  private readonly refresh = inject(SessionRefreshService);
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

  recuperandoContexto = false;
  private renovarPendiente = false;
  errorRecuperacion = false;
  private contextoInvalido = false;
  private recuperacion?: Observable<void>;
  private retencion?: Observable<unknown>;
  private avanzarTrasGuardar = false;
  private reconciliando = false;

  afiliacionCompletada(nodo: NodoAfiliacion): boolean {
    const index = this.nodosOrdenados.findIndex(item => item.ref === nodo.ref);
    return this.progreso?.nodes[index]?.requiresAffiliation === true && this.progreso.nodes[index].complete;
  }
  noRequiereAfiliacion(nodo: NodoAfiliacion): boolean {
    const index = this.nodosOrdenados.findIndex(item => item.ref === nodo.ref);
    return [6, 7].includes(nodo.levelType) || this.progreso?.nodes[index]?.requiresAffiliation === false;
  }
  afiliacionPendiente(nodo: NodoAfiliacion): boolean {
    const index = this.nodosOrdenados.findIndex(item => item.ref === nodo.ref);
    const progress = this.progreso?.nodes[index];
    return !this.noRequiereAfiliacion(nodo) && progress?.requiresAffiliation === true && !progress.complete;
  }
  get afiliacionRegistrada(): boolean { return this.verificado && this.registros.length === 2; }
  get hayOtrosPendientes(): boolean {
    return !!this.progreso?.nodes.some(n => n.requiresAffiliation && !n.complete && this.nodosOrdenados[n.index]?.ref !== this.nodoSeleccionado);
  }
  get nodoAplicableSeleccionado(): boolean {
    const index = this.nodosOrdenados.findIndex(n => n.ref === this.nodoSeleccionado);
    return this.progreso?.nodes[index]?.requiresAffiliation === true;
  }
  volver(): void {
    if (this.procesando || this.guardando || this.recuperandoContexto) return;
    if (this.cambiosPendientes && !window.confirm('Hay cambios sin guardar. ¿Deseas salir sin guardarlos?')) return;
    void this.router.navigate(['/dashboard_preregistro_clientes']);
  }
 
  private conContexto<T>(operacion: () => Observable<T>): Observable<T> {
    return this.refresh.esperarRenovacion().pipe(switchMap(() => this.asegurarContexto()),
      catchError(error => throwError(() => ({ recuperacionContexto: true, causa: error }))), switchMap(operacion));
  }
  private asegurarContexto(): Observable<void> {
    if (this.contextoInvalido) return throwError(() => new Error('Selecciona nuevamente el comercio autorizado.'));
    if (this.recuperacion) return this.recuperacion;
    if (!this.renovarPendiente) return of(undefined);
    this.recuperandoContexto = true;
    const ref = this.referenciaComercio, selected = this.nodoSeleccionado;
    const previous = this.nodosOrdenados;
    const selectedIndex = previous.findIndex(n => n.ref === selected);
    this.recuperacion = (this.retencion ?? of(undefined)).pipe(
      switchMap(() => this.afiliaciones.renovarContexto(ref, selected)),
      tap(response => {
        if (response.treeRevision !== this.revisionArbol || response.tree.length !== previous.length || response.selectedIndex !== selectedIndex) {
          throw new Error('La estructura cambió. Vuelve a seleccionar el comercio; la captura se conserva.');
        }
        const replacements = new Map(previous.map((n, i) => [n.ref, response.tree[i].ref]));
        // Only replace navigation capabilities. Keep forms, revision, progress,
        // collapsed branches and selected identity exactly as they were.
        previous.forEach((node, i) => node.ref = response.tree[i].ref);
        this.nodosColapsados = new Set([...this.nodosColapsados].map(old => replacements.get(old)!).filter(Boolean));
        this.referenciaComercio = response.commerce.ref;
        this.nodoSeleccionado = response.tree[selectedIndex].ref;
        this.renovarPendiente = false;
        this.errorRecuperacion = false;
        this.aviso = '';
        void this.router.navigate([], { relativeTo: this.route, replaceUrl: true,
          queryParams: { ref: this.referenciaComercio, nodeRef: this.nodoSeleccionado }, queryParamsHandling: 'merge' });
      }),
      switchMap(() => of(undefined)),
      tap({ error: error => this.falloRecuperacion(error) }),
      finalize(() => { this.recuperandoContexto = false; this.recuperacion = undefined; this.retencion = undefined; }),
      takeUntilDestroyed(this.destroyRef),
      shareReplay({ bufferSize: 1, refCount: false })
    );
    return this.recuperacion;
  }
  private recuperarSiPendiente(): void {
    if (!this.renovarPendiente || this.procesando || this.guardando || this.recuperandoContexto || this.contextoInvalido || this.errorRecuperacion) return;
    this.conContexto(() => of(undefined)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      error: () => {}
    });
  }

  private falloRecuperacion(error: { status?: number; contextoNoConfirmado?: boolean }): void {
    this.contextoInvalido = error?.contextoNoConfirmado === true || [401, 403, 404].includes(error?.status ?? 0)
      || ![0, 429, 500, 502, 503, 504].includes(error?.status ?? -1);
    this.errorRecuperacion = !this.contextoInvalido;
    this.aviso = this.contextoInvalido
      ? 'No fue posible recuperar la selección autorizada. La captura se conserva; vuelve a seleccionar el comercio desde el Dashboard.'
      : 'No fue posible verificar el contexto temporalmente. La captura se conserva; puedes reintentar la recuperación.';
  }
  reintentarContexto(): void {
    if (!this.errorRecuperacion || this.procesando || this.guardando || this.recuperandoContexto) return;
    this.errorRecuperacion = false;
    this.retencion = undefined;
    this.recuperarSiPendiente();
  }
  private falloOperacion(error: any): void {
    if (error?.recuperacionContexto && this.errorRecuperacion) {
      this.resultado = { exito: false, titulo: 'Verificación temporalmente no disponible', mensaje: this.aviso };
      return;
    }
    this.error(this.mensajeError(error));
  }

get puedeContinuar(): boolean {
  return !this.recuperandoContexto
    && !this.contextoInvalido
    && !this.errorRecuperacion
    && !this.procesando
    && !this.guardando
    && !this.resultado
    && this.verificado
    && !this.bloqueado
    && !this.cambiosPendientes
    && !this.finalizado
    && !!this.progreso
    && !this.progreso.transitionPending
    && this.haySiguiente
    && this.registros.length === 2
    && !!this.progreso.nodes[
      this.nodosOrdenados.findIndex(
        n => n.ref === this.nodoSeleccionado
      )
    ]?.complete;
}

 get haySiguiente(): boolean {
  const actual = this.nodosOrdenados.findIndex(
    n => n.ref === this.nodoSeleccionado
  );

  return actual >= 0 && !!this.progreso?.nodes.some(
    n => n.requiresAffiliation && n.index > actual
  );
}

siguiente(): void {
  if (!this.puedeContinuar || !this.progreso) return;

  const actual = this.nodosOrdenados.findIndex(
    n => n.ref === this.nodoSeleccionado
  );

  const destino = this.progreso.nodes.find(
    n => n.requiresAffiliation && n.index > actual
  );

  if (destino) {
    this.nodosColapsados.clear();
    this.seleccionarNodo(this.nodosOrdenados[destino.index]);
  }
}
  cerrarResultado(): void {
  const failed = this.resultado?.exito === false;
  this.resultado = null;

  if (this.finalizado) {
    void this.router.navigate(['/dashboard_preregistro_clientes']);
    return;
  }

  if (this.avanzarTrasGuardar) {
    this.avanzarTrasGuardar = false;
    this.siguiente();
    return;
  }

  if (failed) {
    this.reconciliarLecturas();
    return;
  }

  if (!this.progreso) {
    this.consultarProgreso();
  }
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
        mensaje: 'Las afiliaciones de todos los nodos que requieren afiliación se registraron correctamente. El comercio se encuentra pendiente de autorización CORE.' };
    } else if (response.transitionPending) {
      this.bloqueado = true;
      this.aviso = 'Existe una actualización anterior de estatus pendiente de confirmación.';
    }
    if (response.message) this.aviso = response.message;
    return true;
  }
  consultarProgreso(): void {
    if (this.procesando || this.guardando || this.finalizado || this.cambiosPendientes) return;
    this.procesando = true; this.guardando = true; this.progreso = null; this.textoCarga = 'Consultando progreso de afiliaciones...';
    this.conContexto(() => this.afiliaciones.progreso(this.referenciaComercio)).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.recuperarSiPendiente())).subscribe({
      next: response => {
        this.procesando = false; this.guardando = false;
        if (this.aplicarProgreso(response) && !this.finalizado && !response.transitionPending) {
          const pending = this.nodosOrdenados.find(n => n.ref === this.nodoSeleccionado && this.afiliacionPendiente(n))
            ?? this.nodosOrdenados.find(n => this.afiliacionPendiente(n));
          if (pending) this.cambiarNodo(pending);
          else {
            this.bloqueado = true;
            this.aviso = response.message || (response.nodes.some(n => n.requiresAffiliation)
              ? 'Todas las afiliaciones requeridas están confirmadas.'
              : 'Ningún nodo requiere afiliación. No se modificó el estatus del comercio.');
            const existing = this.nodosOrdenados.find(n => this.afiliacionCompletada(n));
            if (existing) { const aviso = this.aviso; this.cambiarNodo(existing); this.aviso = aviso; }
          }
        }
      },
      error: error => { this.procesando = false; this.guardando = false; this.falloOperacion(error); }
    });
  }
 

  private captura(): string {
    return JSON.stringify([this.afiliacionProsa, this.giroProsa, this.afiliacionAmex, this.giroAmex]);
  }
  get cambiosPendientes(): boolean { return !!this.capturaConfirmada && this.captura() !== this.capturaConfirmada; }
  nivelNodo(nodo: NodoAfiliacion): string { return ({3:'Subafiliado',4:'Entidad',5:'Sucursal',6:'Caja',7:'Terminal'} as Record<number,string>)[nodo.levelType]; }
  alternarNodo(ref: string): void { this.nodosColapsados.has(ref) ? this.nodosColapsados.delete(ref) : this.nodosColapsados.add(ref); }
  seleccionarNodo(nodo: NodoArbolAfiliacion): void {
    if (this.noRequiereAfiliacion(nodo) || !this.progreso || this.recuperandoContexto || this.errorRecuperacion || this.guardando || this.finalizado || this.resultado || nodo.ref === this.nodoSeleccionado) return;
    if (this.cambiosPendientes) { this.nodoPendiente = nodo; return; }
    this.cambiarNodo(nodo);
  }
  confirmarCambioNodo(): void {
    const nodo = this.nodoPendiente;
    this.nodoPendiente = null;
    if (nodo && !this.noRequiereAfiliacion(nodo) && this.progreso && !this.guardando && !this.recuperandoContexto) this.cambiarNodo(nodo);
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
    this.refresh.esperarRenovacion().pipe(switchMap(() => this.afiliaciones.consultarArbol(this.referenciaComercio)), takeUntilDestroyed(this.destroyRef)).subscribe({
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
      error: error => { this.procesando = false; this.falloOperacion(error); }
    });
  }

  constructor(private route: ActivatedRoute, private afiliaciones: AfiliacionesService) {}

  ngOnInit(): void {
    this.referenciaComercio = this.route.snapshot.queryParamMap.get('ref') ?? '';
    this.refresh.renovada$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (!this.referenciaComercio || !this.nodoSeleccionado || this.finalizado) return;
      this.renovarPendiente = true;
      // Retain the old bindings during an in-flight write, without authorizing
      // expired references or interrupting/replaying the provider operation.
      this.retencion = this.afiliaciones.conservarContexto(this.referenciaComercio, this.nodoSeleccionado)
        .pipe(shareReplay({ bufferSize: 1, refCount: false }));
      this.retencion.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ error: error => { this.retencion = undefined; this.falloRecuperacion(error); } });
      this.recuperarSiPendiente();
    });
    this.cargarArbol();
  }

  get puedeGuardar(): boolean {
  const selected = this.nodosOrdenados.find(
    n => n.ref === this.nodoSeleccionado
  );

  return !!selected
    && this.nodoAplicableSeleccionado
    && !this.recuperandoContexto
    && !this.contextoInvalido
    && !this.errorRecuperacion
    && !this.finalizado
    && !this.progreso?.transitionPending
    && !this.procesando
    && !this.guardando
    && this.verificado
    && !this.bloqueado
    && !this.resultado
    && (
      this.registros.length === 0 ||
      (this.registros.length === 2 && this.cambiosPendientes)
    )
    && [
      this.afiliacionProsa,
      this.giroProsa,
      this.afiliacionAmex,
      this.giroAmex
    ].every(value => !!value.trim() && value.length <= 128);
}

  consultar(): void {
    if (this.guardando || this.finalizado) return;
    const selected = this.nodosOrdenados.find(n => n.ref === this.nodoSeleccionado);
    if (selected && this.noRequiereAfiliacion(selected)) { this.consultarProgreso(); return; }
    if (!this.nodoSeleccionado) { this.resultado = null; this.cargarArbol(); return; }
    const version = ++this.version;
    this.consulta?.unsubscribe();
    this.procesando = true;
    this.verificado = false;
    this.resultado = null;
    this.textoCarga = 'Consultando afiliaciones...';
    this.consulta = this.conContexto(() => this.afiliaciones.consultar(this.referenciaComercio, this.nodoSeleccionado)).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => { if (version === this.version) { this.procesando = false; this.recuperarSiPendiente(); } })
    ).subscribe({
      next: response => { if (version === this.version) this.aplicar(response); },
      error: error => { if (version === this.version) this.falloOperacion(error); }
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
   this.textoCarga = method === 'POST'
  ? 'Guardando afiliación...'
  : 'Actualizando afiliación...';
    this.conContexto(() => this.afiliaciones.guardar(this.referenciaComercio, method, payload, this.revision, this.nodoSeleccionado)).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => { this.guardando = false; if (!this.reconciliando) this.procesando = false; this.recuperarSiPendiente(); })
    ).subscribe({
      next: response => {
        this.aplicar(response);
        if (response.writeBlocked) {
          this.error(response.message || 'No fue posible verificar el guardado. Consulta nuevamente.');
          return;
        }
        if (response.progress && !this.aplicarProgreso(response.progress)) return;
        if (this.finalizado) return;
       if (!response.progress) {
  this.progreso = null;
  this.avanzarTrasGuardar = false;

  this.resultado = {
    exito: true,
    titulo: method === 'POST'
      ? 'Afiliación registrada correctamente'
      : 'Afiliación actualizada correctamente',
    mensaje: 'Los datos se guardaron correctamente. Vuelve a consultar el progreso para actualizar el árbol de negocio.'
  };

  return;
}

        this.avanzarTrasGuardar = !!response.progress && !response.progress.transitionPending && this.haySiguiente;
        this.resultado = {
  exito: true,
  titulo: method === 'POST'
    ? 'Afiliación registrada correctamente'
    : 'Afiliación actualizada correctamente',
  mensaje: response.progress.dataOnly
    ? 'Los datos de afiliación se guardaron correctamente sin modificar el estatus del comercio ni de sus sucursales.'
    : response.progressUnavailable
      ? response.message
      : method === 'POST'
        ? 'Las afiliaciones se guardaron correctamente.'
        : 'Las afiliaciones se actualizaron correctamente.'
};
      
        },
      error: error => { if (!error?.recuperacionContexto) this.progreso = null; this.falloOperacion(error); }
    });
  }

  private reconciliarLecturas(desdeGuardado = false): void {
    if (this.contextoInvalido || this.recuperandoContexto || (this.guardando && !desdeGuardado)) return;
    this.reconciliando = true;
    const draft = [this.afiliacionAmex, this.giroAmex, this.afiliacionProsa, this.giroProsa];
   const revisionAnterior = this.revision;
    this.procesando = true;
    this.textoCarga = 'Confirmando estado de afiliación...';
    this.conContexto(() => this.afiliaciones.progreso(this.referenciaComercio)).pipe(
      switchMap(progress => {
        if (!this.aplicarProgreso(progress) || progress.finalized || progress.transitionPending || !this.nodoAplicableSeleccionado) return of(null);
        return this.afiliaciones.consultar(this.referenciaComercio, this.nodoSeleccionado);
      }), takeUntilDestroyed(this.destroyRef),
      finalize(() => { this.reconciliando = false; this.procesando = false; this.recuperarSiPendiente(); })
    ).subscribe({
      next: response => {
        if (response) {
          this.aplicar(response);
          if (
  !response.writeBlocked &&
  (
    response.affiliations.length === 0 ||
    (
      response.affiliations.length === 2 &&
      response.revision === revisionAnterior
    )
  )
) {
  [
    this.afiliacionAmex,
    this.giroAmex,
    this.afiliacionProsa,
    this.giroProsa
  ] = draft;
}
          if (this.progreso?.message) this.aviso = this.progreso.message;
        }
       
       if (desdeGuardado && !this.finalizado) {
  const guardadoConfirmado =
    this.progreso?.dataOnly === true &&
    !this.progreso.transitionPending &&
    !!response &&
    !response.writeBlocked &&
    this.afiliacionRegistrada &&
    [
      this.afiliacionAmex,
      this.giroAmex,
      this.afiliacionProsa,
      this.giroProsa
    ].every((value, index) => value === draft[index].trim());

  if (guardadoConfirmado) {
    this.avanzarTrasGuardar = this.haySiguiente;
    this.resultado = {
      exito: true,
      titulo: 'Afiliación guardada correctamente',
      mensaje: 'Los datos de afiliación se guardaron correctamente sin modificar el estatus del comercio ni de sus sucursales.'
    };
  } else {
    this.resultado = {
      exito: false,
      titulo: 'Afiliación registrada; finalización pendiente',
      mensaje: this.progreso?.message ||
        'Los datos se guardaron. La finalización no está confirmada; no se repetirán las escrituras.'
    };
  }
}
      },
      error: () => {
        this.progreso = null; this.bloqueado = true;
        this.aviso = 'No fue posible confirmar el estado. La captura se conserva. Vuelve a ingresar desde el Dashboard para recuperar el proceso.';
        if (desdeGuardado) this.resultado = { exito: false, titulo: 'Finalización no confirmada', mensaje: this.aviso };
      }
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
