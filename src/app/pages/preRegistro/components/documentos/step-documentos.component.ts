import { ACCEPT_CATALOGO_COSTOS, documentoAdicional } from '../../../../shared/utils/documentos-adicionales';
import { Component, EventEmitter, Input, Output, OnChanges, SimpleChanges } from '@angular/core';
import { DatePickerComponent } from '../../../../shared/components/form/date-picker/date-picker.component';
import { CommonModule } from '@angular/common';
import { TextFieldModule } from '@angular/cdk/text-field';
import { DocumentoRequerido } from '../../models/preregistro.models';
import { SipreladResultado } from '../../../../services/siprelad.service';
@Component({
  selector: 'app-step-documentos',
  standalone: true,
  imports: [CommonModule, DatePickerComponent, TextFieldModule],
  templateUrl: './step-documentos.component.html',
    styleUrls: ['../../preRegistro.component.css', './step-documentos.component.css']
})
export class StepDocumentosComponent implements OnChanges {
 @Input() estadoConsultaDocumentos: 'idle' | 'loading' | 'error' | 'empty' | 'ready' | null = null;
 @Input() documentos: DocumentoRequerido[] = [];
 @Input() catalogosConFecha: string[] = [];
 @Input() fechasCatalogo: Record<string, string> = {};
 @Output() fechaCatalogoChange = new EventEmitter<{ ref: string; fecha: string }>();
 capturarFechaCatalogo(ref: string, event: { dateStr: string; instance: { setDate: (date: string | never[], trigger: boolean) => void } }): void {
   this.fechaCatalogoChange.emit({ ref, fecha: event.dateStr });
   // Mantener en pantalla únicamente la fecha confirmada mientras responde el BFF.
   event.instance.setDate(this.fechasCatalogo[ref] || [], false);
 }

 @Input() documentacionInicialExenta = false;
 @Input() mostrarContinuarAgrupador = false;
@Input() deshabilitarContinuarAgrupador = false;
@Output() continuarAgrupador = new EventEmitter<void>();
 @Input() soloTablaDocumentos = false;
 @Input() notificacionIndependiente = false;
 @Input() cargaPublica = false;
  @Input() documentosCargados = 0;
  @Input() documentosPendientes = 0;
  @Input() archivosInvalidos = false;
  @Input() textoFinalizar = 'Enviar preregistro';
  @Input() mostrarMesaDigital = false;
  @Input() soloConsulta = false;
  @Input() mostrarAccionesAdministrativas = true;
  @Input() mostrarObservacionesConsulta = false;
  @Input() permitirRevision = true;
  @Input() accionesRestringidas = false;
  @Input() mantenimientoActivo = false;
  @Input() permitirComentariosInternos = false;
  @Input() permitirNotificacion = true;
  @Input() emailSoloLectura = false;
  @Input() emailMaxLength = 100;
  @Input() mostrarMismaDocumentacionEntidad = false;
  @Input() mismaDocumentacionEntidad = false;
  @Input() resultadoSiprelad = 'No se encontraron registros relacionados con PLD';
  @Input() resultadosSiprelad: SipreladResultado[] = [];
  @Input() flujoRevisionMD = false;
  @Input() cierreDocumental = false;
  @Input() accionRevisionMD: 'Continuar'|'Registrar'|null = null;
  @Input() pendientesRevisionMD = '';
  @Input() mostrarActaConstitutiva = false;
  @Input() mensajeConsultaActa = '';
  @Output() reintentarConsultaActa = new EventEmitter<void>();
  @Input() actaConstitutiva = '';
  @Input() guardandoActa = false;
  @Input() actaSoloLectura = false;
  @Output() actaConstitutivaChange = new EventEmitter<string>();
  @Output() guardarActa = new EventEmitter<void>();
  @Input() observacionesCliente = '';
  @Input() observacionesInternas = '';
  @Input() emailNotificacion = '';
  @Input() enviandoNotificacion = false;
  @Input() guardandoBorrador = false;
  @Input() deshabilitarFinalizar = false;
  @Input() mensajeNotificacion = '';
  @Input() permitirEditarFechaCatalogo = false;
  @Input() catalogoSoloConsulta = false;
  @Input() ocultarObservacionesInternas = false;
  esCatalogoSoloConsulta(documento: DocumentoRequerido): boolean {
    return this.catalogoSoloConsulta && (documento.numero === 17 || this.catalogosConFecha.includes(documento.archivoId || ''));
  }
  @Output() seleccionarArchivo = new EventEmitter<{ event: Event; documento: DocumentoRequerido }>();
  @Output() verArchivo = new EventEmitter<DocumentoRequerido>();
  @Output() validarArchivo = new EventEmitter<{ documento: DocumentoRequerido; estado: 'APPROVED' | 'REJECTED' }>();
  @Output() observacionesClienteChange = new EventEmitter<string>();
  @Output() observacionesInternasChange = new EventEmitter<string>();
  @Output() emailNotificacionChange = new EventEmitter<string>();
  @Output() enviarNotificacion = new EventEmitter<void>();
  @Output() guardarBorrador = new EventEmitter<void>();
  @Output() cambiarMismaDocumentacionEntidad = new EventEmitter<boolean>();
  @Output() finalizar = new EventEmitter<void>();
  @Output() volver = new EventEmitter<void>();

  @Input() permitirAgregarDocumento = false;
  @Input() permitirCargaCatalogo = false;
  @Input() documentosDisponibles: DocumentoRequerido[] = [];
  @Input() subiendoDocumento = false;
  @Input() contextoDocumento = '';
  @Input() mensajeCargaDocumento = '';
  @Input() visualizarPorReferencia = false;
  @Output() subirDocumento = new EventEmitter<{ archivo: File; documento: DocumentoRequerido }>();
  mostrarCargaDocumento = false;
  tipoDocumentoNuevo = 0;
  archivoNuevo: File | null = null;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['contextoDocumento']) this.validacionesMesaDigital = {};
    if (changes['contextoDocumento'] || (changes['subiendoDocumento']?.previousValue && !this.subiendoDocumento)) {
      this.mostrarCargaDocumento = false;
      this.tipoDocumentoNuevo = 0;
      this.archivoNuevo = null;
    }
  }

  get documentoNuevo(): DocumentoRequerido | undefined {
    return this.documentosDisponibles.find(documento => documento.numero === this.tipoDocumentoNuevo);
  }

  etiquetaDocumentoDisponible(documento: DocumentoRequerido): string {
    const adicional = documentoAdicional(documento.numero);
   return documento.nombre;
  }

  get formatosDocumentoNuevo(): string {
    if (this.documentoNuevo?.numero === 17) return ACCEPT_CATALOGO_COSTOS;
    const adicional = documentoAdicional(this.documentoNuevo?.numero);
    if (adicional) return `.${adicional.extension},${adicional.mime}`;
    return this.cargaPublica ? 'application/pdf,image/png,image/jpeg'
      : this.documentoNuevo?.nombre.toLowerCase().startsWith('imagen')
        ? '.png,.jpg,.jpeg,image/png,image/jpeg' : '.pdf,application/pdf';
  }

  get ayudaDocumentoNuevo(): string {
    if (this.documentoNuevo?.numero === 17) return 'Formato XLSM o XLSX.';
    const adicional = documentoAdicional(this.documentoNuevo?.numero);
    return adicional ? `Formato ${adicional.extension.toUpperCase()}.`
      : 'PDF para documentos; PNG o JPG para imágenes.';
  }

  formatosArchivo(documento: DocumentoRequerido): string {
    if (documento.numero === 17) return ACCEPT_CATALOGO_COSTOS;
    return documento.nombre.toLowerCase().startsWith('imagen')
      ? '.png,.jpg,.jpeg,image/png,image/jpeg' : '.pdf,application/pdf';
  }

  elegirArchivoNuevo(event: Event): void {
    this.archivoNuevo = (event.target as HTMLInputElement).files?.[0] ?? null;
  }

  cargarDocumentoNuevo(): void {
    if (!this.permitirAgregarDocumento || (this.soloConsulta && !this.cargaPublica) || this.subiendoDocumento || !this.archivoNuevo || !this.documentoNuevo) return;
    this.subirDocumento.emit({ archivo: this.archivoNuevo, documento: this.documentoNuevo });
  }

  cargarCatalogo(event: Event, documento: DocumentoRequerido): void {
    const input = event.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!this.permitirCargaCatalogo || this.soloConsulta || this.subiendoDocumento || documento.numero !== 17 || !archivo) return;
    this.subirDocumento.emit({ archivo, documento });
  }

  validacionesMesaDigital: Record<number, 'cumple' | 'no-cumple'> = {};
  private get documentosRevisables(): DocumentoRequerido[] {
    return this.documentos.filter(documento => !this.esCatalogoSoloConsulta(documento));
  }

  get documentosValidados(): number {
    return this.documentosRevisables.filter(documento => this.estadoDocumento(documento)).length;
  }

  get documentosAprobados(): number {
    return this.documentosRevisables.filter(documento => this.estadoDocumento(documento) === 'cumple').length;
  }

  get documentosRechazados(): number {
    return this.documentosRevisables.filter(documento => this.estadoDocumento(documento) === 'no-cumple').length;
  }

  get documentosSinValidar(): number {
    if (this.estadoConsultaDocumentos !== null) return this.documentosRevisables.filter(documento => documento.estatusRevision === 'IN_REVIEW').length;
    return Math.max(this.documentosRevisables.length - this.documentosValidados, 0);
  }

  get estadoGeneralMesaDigital(): string {
    if (this.estadoConsultaDocumentos !== null && this.documentos.some(documento => !documento.estatusRevision)) return 'No disponible';
    if (this.documentosSinValidar > 0) return 'En Revisión';
    return this.documentosRechazados > 0 ? 'Con Rechazos' : 'Aprobado';
  }

  validarDocumento(documento: DocumentoRequerido, estado: 'cumple' | 'no-cumple'): void {
    if (this.esCatalogoSoloConsulta(documento)) return;
    if (!this.mostrarAccionesAdministrativas || this.soloConsulta || !this.permitirRevision) return;
    this.validacionesMesaDigital[documento.numero] = estado;
    this.validarArchivo.emit({
      documento,
      estado: estado === 'cumple' ? 'APPROVED' : 'REJECTED',
    });
  }

  estadoDocumento(documento: DocumentoRequerido): 'cumple' | 'no-cumple' | undefined {
    return this.validacionesMesaDigital[documento.numero] ?? this.estadoDocumentoDesdeApi(documento);
  }

  verDocumento(documento: DocumentoRequerido): void {
    this.verArchivo.emit(documento);
  }

  private estadoDocumentoDesdeApi(documento: DocumentoRequerido): 'cumple' | 'no-cumple' | undefined {
    if (documento.estatusRevision === 'APPROVED') return 'cumple';
    if (documento.estatusRevision === 'REJECTED') return 'no-cumple';
    return undefined;
  }
}
