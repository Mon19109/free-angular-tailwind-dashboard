import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Observable,
  Subscription,
  finalize,
  of,
  shareReplay,
  switchMap,
  tap,
  from,
  concatMap,
  filter,
  take,
  defaultIfEmpty,
  map
} from 'rxjs';
import {
  ContratosService,
  ContratoResponse,
  DatosContrato,
  CampoFechaContrato,
  CAMPOS_CONTRATO,
  CAMPOS_FECHAS_CONTRATO
} from '../../services/contratos.service';
import { ComercioArbolResponse } from '../../services/consulta-comercios.service';
import { SessionRefreshService } from '../../services/session-refresh.service';
import { ProcessingOverlayComponent } from '../../shared/components/processing-overlay/processing-overlay.component';
import { ModalComponent } from '../../shared/components/ui/modal/modal.component';
import { DatePickerComponent } from '../../shared/components/form/date-picker/date-picker.component';
type Nodo = ComercioArbolResponse['tree'][number] & { hijos: Nodo[] };
const vacio = (): DatosContrato => ({ dispatchDate1: null, dispatchDate2: null, dispatchDate3: null, contractSignatureDate: null, observations: null });
@Component({ selector: 'app-registro-contrato', standalone: true,
  imports: [CommonModule, FormsModule, ProcessingOverlayComponent, ModalComponent, DatePickerComponent],
  templateUrl: './registroContrato.component.html', styleUrls: ['../registroAfiliacion/registroAfiliacion.component.css', './registroContrato.component.css'] })
export class RegistroContratoComponent implements OnInit {
  private readonly api = inject(ContratosService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly refresh = inject(SessionRefreshService);
  private readonly destroyRef = inject(DestroyRef);
  referencia = ''; nodoSeleccionado = ''; nombreComercio = ''; nombreNodo = '';
  arbol: Nodo[] = []; private nodos: Nodo[] = [];
  arbolMinimizado = false; nodosColapsados = new Set<string>();
  campos = vacio(); private revision = ''; private capturaConfirmada = '';

 autorizado = false;
existeDetalle = false;
puedeCrear = false;
buscandoSiguiente = false;

procesando = false;
guardando = false;
aviso = '';
textoCarga = '';
  resultado: { exito: boolean; titulo: string; mensaje: string } | null = null;
  nodoPendiente: Nodo | null = null; salidaPendiente = false;
  private consulta?: Subscription; private generacion = 0;
  private renovarPendiente = false; private retencion?: Observable<unknown>;
  recuperando = false; errorContexto = false;
  readonly fechas: { key: CampoFechaContrato; label: string }[] = [
    { key: 'dispatchDate1', label: 'Fecha de envío 1' }, { key: 'dispatchDate2', label: 'Fecha de envío 2' },
    { key: 'dispatchDate3', label: 'Fecha de envío 3' }, { key: 'contractSignatureDate', label: 'Fecha de firma de contrato' }];
  get fechaMaxima(): string { return this.api.hoyMexico(); }
  ngOnInit(): void {
    this.referencia = this.route.snapshot.queryParamMap.get('ref') || '';
    this.refresh.renovada$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (!this.nodoSeleccionado) return;
      this.renovarPendiente = true;
      this.retencion = this.api.conservar(this.referencia, this.nodoSeleccionado).pipe(shareReplay({ bufferSize: 1, refCount: false }));
      this.retencion.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ error: () => this.errorContexto = true });
      this.recuperarContexto();
    });
    this.cargarArbol();
  }
  private construir(rows: ComercioArbolResponse['tree']): void {
    this.arbol = []; this.nodos = rows.map(row => ({ ...row, hijos: [] }));
    const stack: Nodo[] = [];
    for (const node of this.nodos) { stack.length = node.depth; if (node.depth) stack[node.depth-1].hijos.push(node); else this.arbol.push(node); stack.push(node); }
    this.nombreComercio = this.nodos[0].name || 'Nombre no disponible';
  }
  cargarArbol(): void {
    if (!this.referencia || this.procesando || this.guardando) return;
    this.procesando = true; this.textoCarga = 'Consultando árbol del comercio...';
    this.refresh.esperarRenovacion().pipe(switchMap(() => this.api.arbol(this.referencia)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        this.procesando = false; this.construir(response.tree);
        const inicial = this.nodos.find(node => this.nodoAplicable(node));
        if (inicial) this.cambiarNodo(inicial);
        else {
          this.consulta?.unsubscribe(); ++this.generacion;
          this.nodoSeleccionado = '';
this.nombreNodo = '';
this.autorizado = false;
this.existeDetalle = false;
this.puedeCrear = false;
          this.campos = vacio(); this.revision = ''; this.capturaConfirmada = '';
          this.aviso = 'No hay nodos autorizados para registrar contratos en este árbol.';
        }
      },
      error: () => { this.procesando = false; this.error('No fue posible consultar el árbol autorizado. Vuelve al Dashboard.'); }
    });
  }
  get cambiosPendientes(): boolean { return !!this.capturaConfirmada && JSON.stringify(this.campos) !== this.capturaConfirmada; }
  nodoAplicable(node: Nodo): boolean { return [4,5].includes(node.levelType) || (node.levelType === 3 && node.depth === 0); }
  get mostrarFormulario(): boolean { return this.nodos.some(node => node.ref === this.nodoSeleccionado && this.nodoAplicable(node)); }
 get puedeCapturarFechas(): boolean {
  return this.mostrarFormulario &&
    (
      (this.existeDetalle && this.autorizado) ||
      (!this.existeDetalle && this.puedeCrear)
    ) &&
    !this.procesando &&
    !this.guardando &&
    !this.recuperando &&
    !this.errorContexto;
}

get puedeCapturarObservaciones(): boolean {
  return this.puedeCapturarFechas &&
    this.existeDetalle &&
    this.autorizado;
}

get tieneFechasCapturadas(): boolean {
  return CAMPOS_FECHAS_CONTRATO.some(key => {
    const value = this.campos[key];
    return typeof value === 'string' && value !== '';
  });
}

get puedeGuardar(): boolean {
  return this.puedeCapturarFechas &&
    this.cambiosPendientes &&
    (
      this.existeDetalle ||
      this.tieneFechasCapturadas
    );
}

private get candidatosSiguientes(): Nodo[] {
  const actual = this.nodos.findIndex(
    node => node.ref === this.nodoSeleccionado
  );

  if (actual < 0) return [];

  return this.nodos
    .slice(actual + 1)
    .filter(node =>
      this.nodoAplicable(node) &&
      node.status === 19
    );
}

get haySiguiente(): boolean {
  return this.candidatosSiguientes.length > 0;
}

get puedeContinuar(): boolean {
  return this.haySiguiente &&
    !this.procesando &&
    !this.guardando &&
    !this.recuperando &&
    !this.errorContexto &&
    !this.renovarPendiente;
}
siguienteComercio(): void {
  if (!this.puedeContinuar) return;

  const candidatos = this.candidatosSiguientes;
  const generation = this.generacion;
  const ref = this.referencia;

  this.buscandoSiguiente = true;
  this.procesando = true;
  this.textoCarga = 'Buscando siguiente comercio...';

  this.refresh.esperarRenovacion().pipe(
    switchMap(() =>
      from(candidatos).pipe(
        concatMap(node =>
          this.api.consultar(ref, node.ref).pipe(
            map(response => ({ node, response }))
          )
        ),

        filter(({ response }) =>
          response.canCreate || response.canEdit
        ),

        take(1),
        defaultIfEmpty(null)
      )
    ),

    takeUntilDestroyed(this.destroyRef),

    finalize(() => {
      this.buscandoSiguiente = false;

      if (generation === this.generacion) {
        this.procesando = false;
        this.recuperarContexto();
      }
    })
  ).subscribe({

    next: destino => {
      if (
        generation !== this.generacion ||
        ref !== this.referencia ||
        this.renovarPendiente ||
        this.errorContexto
      ) {
        return;
      }

      if (!destino) {
        this.aviso =
          'No hay más comercios autorizados para registrar fechas.';
        return;
      }

      this.buscandoSiguiente = false;
      this.nodosColapsados.clear();
      this.seleccionarNodo(destino.node);
    },

    error: () => {
      if (generation === this.generacion) {
        this.error(
          'No fue posible confirmar el siguiente comercio. Intenta nuevamente.'
        );
      }
    }
  });
}

seleccionarNodo(nodo: Nodo): void {
  if (
    !this.nodoAplicable(nodo) ||
    this.guardando ||
    this.buscandoSiguiente ||
    this.recuperando ||
    this.errorContexto ||
    nodo.ref === this.nodoSeleccionado
  ) return;
    if (this.cambiosPendientes) { this.nodoPendiente = nodo; return; }
    this.cambiarNodo(nodo);
  }
  confirmarCambio(): void { const node = this.nodoPendiente; this.nodoPendiente = null; if (node) this.cambiarNodo(node); else if (this.salidaPendiente) void this.router.navigate(['/dashboard_preregistro_clientes']); }
  private cambiarNodo(node: Nodo): void {
    if (!this.nodoAplicable(node)) return;
    this.consulta?.unsubscribe(); const generation = ++this.generacion;
    this.nodoSeleccionado = node.ref; this.nombreNodo = node.name || 'Nombre no disponible';
    this.campos = vacio();

    this.revision = '';
    this.capturaConfirmada = '';
this.autorizado = false;
this.existeDetalle = false;
this.puedeCrear = false;
this.aviso = '';
this.procesando = false;
    this.procesando = true; this.textoCarga = 'Consultando información del contrato...';
    this.consulta = this.refresh.esperarRenovacion().pipe(switchMap(() => this.api.consultar(this.referencia, node.ref)),
      takeUntilDestroyed(this.destroyRef), finalize(() => { if (generation === this.generacion) { this.procesando = false; this.recuperarContexto(); } })).subscribe({
      next: response => { if (generation === this.generacion && node.ref === this.nodoSeleccionado) this.aplicar(response); },
      error: () => { if (generation === this.generacion) this.error('No fue posible consultar el detalle legal. No se ha interpretado el error como ausencia de información.'); }
    });
  }
  private aplicar(response: ContratoResponse): void {
  this.campos = { ...response.fields };
  this.revision = response.revision;

  this.existeDetalle = response.exists;
  this.autorizado = response.canEdit;
  this.puedeCrear = response.canCreate;

  this.capturaConfirmada = JSON.stringify(this.campos);

  if (!this.existeDetalle) {
    this.aviso = this.puedeCrear
      ? 'No hay fechas registradas para este comercio.'
      : 'No existe detalle legal y su creación no está autorizada.';
  } else {
    this.aviso = !this.autorizado
      ? 'El registro de contratos no está autorizado actualmente para este comercio.'
      : '';
  }
}
guardar(): void {
  if (this.api.tieneFechasFuturas(this.campos)) {
    this.error('La fecha no puede ser posterior al día de hoy');
    return;
  }
  if (!this.puedeGuardar) return;

  const fields = { ...this.campos };
  const generation = this.generacion;
  const ref = this.referencia;
  const node = this.nodoSeleccionado;
  const revision = this.revision;
  const creando = !this.existeDetalle;

  const camposConfirmar = creando
    ? CAMPOS_FECHAS_CONTRATO.filter(
        key => fields[key] !== null && fields[key] !== ''
      )
    : CAMPOS_CONTRATO;

 this.guardando = true;
this.procesando = true;
this.textoCarga = 'Registrando fechas del contrato...';
  this.refresh.esperarRenovacion().pipe(
    switchMap(() =>
      creando
        ? this.api.crear(ref, node, fields, revision)
        : this.api.guardar(ref, node, fields, revision)
    ),

    switchMap(() => this.api.consultar(ref, node)),

    takeUntilDestroyed(this.destroyRef),

  finalize(() => {
  this.guardando = false;
  this.procesando = false;
  this.recuperarContexto();
})
  ).subscribe({

    next: response => {
      if (
        generation !== this.generacion ||
        node !== this.nodoSeleccionado
      ) {
        return;
      }

      if (
        !response.exists ||
        camposConfirmar.some(
          key => response.fields[key] !== fields[key]
        )
      ) {
        this.autorizado = false;
        this.puedeCrear = false;

        this.error(
          'El registro no pudo confirmarse mediante consulta. La captura se conserva.'
        );

        return;
      }

      this.aplicar(response);

      this.resultado = {
        exito: true,
        titulo: 'Fecha registrada correctamente',
        mensaje: 'La información del contrato quedó confirmada.'
      };
    },

    error: () => {
      this.autorizado = false;
      this.puedeCrear = false;

      this.error(
        'No fue posible confirmar el registro. La captura se conserva. Consulta nuevamente antes de repetir el guardado.'
      );
    }
  });
}
  consultarDeNuevo(): void { if (!this.procesando && !this.guardando) { const node = this.nodos.find(n => n.ref === this.nodoSeleccionado); if (node) { if (this.cambiosPendientes) this.nodoPendiente = node; else this.cambiarNodo(node); } } }
  recuperarContexto(): void {
    if (!this.renovarPendiente || this.procesando || this.guardando || this.recuperando) return;
    this.recuperando = true; this.errorContexto = false;
    const previous = this.nodos, index = previous.findIndex(n => n.ref === this.nodoSeleccionado);
    (this.retencion ?? of(undefined)).pipe(switchMap(() => this.refresh.esperarRenovacion()),
      switchMap(() => this.api.renovar(this.referencia, this.nodoSeleccionado)), takeUntilDestroyed(this.destroyRef),
      finalize(() => this.recuperando = false)).subscribe({ next: response => {
        if (response.selectedIndex !== index || response.tree.length !== previous.length || response.tree.some((node, i) => node.depth !== previous[i].depth || node.levelType !== previous[i].levelType)) { this.errorContexto = true; this.error('La estructura cambió. Vuelve al Dashboard; la captura se conserva.'); return; }
        const replacements = new Map(previous.map((node, i) => [node.ref, response.tree[i].ref]));
        this.nodosColapsados = new Set([...this.nodosColapsados].map(ref => replacements.get(ref)!).filter(Boolean));
        this.referencia = response.commerce.ref; this.construir(response.tree); this.nodoSeleccionado = response.tree[index].ref;
        this.renovarPendiente = false; this.retencion = undefined;
        void this.router.navigate([], { relativeTo: this.route, queryParams: { ref: this.referencia }, replaceUrl: true });
      }, error: () => { this.errorContexto = true; this.error('No fue posible recuperar el contexto autorizado. La captura se conserva.'); } });
  }
  volver(): void { if (this.guardando || this.procesando || this.recuperando) return; if (this.cambiosPendientes) this.salidaPendiente = true; else void this.router.navigate(['/dashboard_preregistro_clientes']); }
  alternarNodo(ref: string): void { this.nodosColapsados.has(ref) ? this.nodosColapsados.delete(ref) : this.nodosColapsados.add(ref); }
  nivelNodo(node: Nodo): string { return ({3:'Subafiliado',4:'Entidad',5:'Sucursal',6:'Caja',7:'Operador'} as Record<number,string>)[node.levelType]; }
  private error(mensaje: string): void { this.resultado = { exito: false, titulo: 'Información no confirmada', mensaje }; }
}
